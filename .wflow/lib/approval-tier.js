'use strict';
/**
 * state classification 2.0 · 审批分档与有效性（T8 · 090294）
 * ═══════════════════════════════════════════════════════════════════════════
 * 【它回答两件事】
 *   ① `approvalTier(card)` —— 这张卡**最低**需要哪一档授权（A0-A3，确定性真值表，设计 §15.3）。
 *   ② `isApproved(card, {nowMs})` —— 该档授权是否**已有效取得**（设计 §15.3 分档后果）。
 *
 * 【为什么分档与批准分开】「需要批准」是卡的属性（由风险三元组与判定推出）；「批准过没有」
 *   是审批事实。把二者压成一个布尔会让「高风险未批」与「低风险无需批」在机器面同形。
 *
 * 【为什么 unknown 落 A2】可逆性与暴露面未知时，系统没有资格替人判断「低风险」——
 *   fail-closed 的方向，不是过度保守（设计 §15.3）。
 *
 * 【诚实边界（R16）】审批身份真实性**不可机判**：同一人两个 id 无法区分。本模块只保证
 *   「两个**不同** id 且都不等于 author.id，且各有一条 approve 修订」；这是流程约束 +
 *   防篡改证据链，不是密码学证明。该限制随卡登记，不冒充「已独立验证」。
 *
 * 【义务自照】
 *   #5  不读 env（纯函数，时间经 opts.nowMs 注入）；#15 未批 ≠ 批过；
 *   #19 每条分档规则都有正/负控制（approval-tier.test.js A1-A27）。
 * ═══════════════════════════════════════════════════════════════════════════
 */

const TIER_RANK = { A0: 0, A1: 1, A2: 2, A3: 3 };
const DEFAULT_EXPIRY_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 危险操作识别词（设计 §15.3 · 090294 实现口径）。宁可多升档，不得漏升。 */
const DANGER_RE = /(rollback|emergency[_ ]?stop|core[_ ]?config|回滚|紧急停止|核心配置)/i;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const nonEmpty = (v) => typeof v === 'string' && v.trim().length > 0;
const parseIso = (s) => {
  if (typeof s !== 'string') return NaN;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : NaN;
};

/** 取最高档（A3 覆盖一切）。 */
const maxTier = (a, b) => (TIER_RANK[b] > TIER_RANK[a] ? b : a);

/** 危险操作：工具名或任务陈述命中危险词。 */
function isDangerous(card) {
  const tools = card && card.plan && Array.isArray(card.plan.tools) ? card.plan.tools : [];
  if (tools.some((t) => t && DANGER_RE.test(String(t.name || '')))) return true;
  return DANGER_RE.test(String((card && card.task) || ''));
}

/**
 * 审批分档真值表（设计 §15.3）。
 * @param {object} card
 * @returns {'A0'|'A1'|'A2'|'A3'}
 */
function approvalTier(card) {
  const c = isObj(card) ? card : {};
  let tier = 'A0';
  const br = c.blastRadius;
  const d = String(c.d || '');
  // A1 基线抬升
  if (br === 2 || d === 'D2') tier = maxTier(tier, 'A1');
  // A2 触发（逐条取最高）
  if (br === 3) tier = maxTier(tier, 'A2');
  if (c.reversible === 'no' || c.reversible === 'unknown') tier = maxTier(tier, 'A2');
  if (c.exposure === 'public' || c.exposure === 'unknown') tier = maxTier(tier, 'A2');
  if (d.includes('D3')) tier = maxTier(tier, 'A2');
  if (c.withinBoundary === false) tier = maxTier(tier, 'A2');
  const tools = c.plan && Array.isArray(c.plan.tools) ? c.plan.tools : [];
  if (tools.some((t) => t && t.risk === 'high')) tier = maxTier(tier, 'A2');
  // A3 触发
  if (isDangerous(c)) tier = maxTier(tier, 'A3');
  if (c.originS4 === true) tier = maxTier(tier, 'A3');
  if (br === 3 && c.reversible === 'no') tier = maxTier(tier, 'A3');
  return tier;
}

/** 该档是否要求事前授权。 */
const tierRequiresApproval = (tier) => TIER_RANK[tier] >= TIER_RANK.A2;

/**
 * 批准时刻**只从链内取**（090295 独立审计 P1-1）。
 * 设计要求「逐人时刻由 revisions[] 的 approve 项承担」；旧实现却拿未入链的 `approval.approvedAt`
 * 判 30 天有效期 ⇒ 手改该字段即可让过期批准「永不过期」。现取所需批准人各自 approve 修订的
 * 时刻，A3 取两人中**较晚**者（两人都批准才算批完）。不足以确定 ⇒ NaN。
 */
function chainApprovedAt(card) {
  const c = isObj(card) ? card : {};
  const tier = approvalTier(c);
  if (!tierRequiresApproval(tier)) return NaN;
  const a = isObj(c.approval) ? c.approval : {};
  const needed = tier === 'A2' ? [a.approver] : (Array.isArray(a.approvers) ? a.approvers.slice() : []);
  if (!needed.length || !needed.every(nonEmpty)) return NaN;
  const revs = approveRevisions(c);
  const times = needed.map((id) => revs.get(id));
  if (!times.every((t) => Number.isFinite(t))) return NaN;
  return Math.max(...times);
}

/** 最后一次复判时刻（无复判 ⇒ -Infinity）。 */
function lastRejudgeAt(card) {
  let t = -Infinity;
  const revs = Array.isArray(card && card.revisions) ? card.revisions : [];
  for (const r of revs) {
    if (!r || r.action !== 'rejudge') continue;
    const at = parseIso(r.at);
    if (Number.isFinite(at)) t = Math.max(t, at);
  }
  return t;
}

/**
 * 收集**最后一次复判之后**的 approve 修订：`by` → 最早时刻。
 * ★★ 090294 二次验证 P1：此前收集**全部历史** approve ⇒ `--rejudge` 清空 approval 后，
 *   只手改 approval 字段就能「复活」复判前的旧批准（approval 不在哈希链里，链看不出来）。
 *   现只认最后一次 rejudge 之后的 approve；复判前的一律不算。
 */
function approveRevisions(card) {
  const out = new Map();
  const revs = Array.isArray(card && card.revisions) ? card.revisions : [];
  // ★★ 090295 独立审计 P1-2：`reject` 与 `rejudge` 一样是**授权边界** —— 只认它之后的 approve。
  //   旧实现只按 rejudge 切分 ⇒ `--reject` 清掉 approval 字段后，手改字段即可让驳回前的旧批准复活。
  let start = 0;
  revs.forEach((r, i) => { if (r && (r.action === 'rejudge' || r.action === 'reject')) start = i + 1; });
  for (let i = start; i < revs.length; i++) {
    const r = revs[i];
    if (!r || r.action !== 'approve') continue;
    const by = r.by;
    if (!nonEmpty(by)) continue;
    const at = parseIso(r.at);
    if (!Number.isFinite(at)) continue;
    if (!out.has(by) || at < out.get(by)) out.set(by, at);
  }
  return out;
}

/**
 * 审批是否有效。
 * @param {object} card
 * @param {{nowMs?:number}} [opts]  nowMs 注入时间（判据用；生产缺省 Date.now()）
 * @returns {{tier:string, required:boolean, approved:boolean, reasons:string[], expired:boolean}}
 */
function approvalStatus(card, opts) {
  const c = isObj(card) ? card : {};
  const nowMs = opts && Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
  const tier = approvalTier(c);
  const required = tierRequiresApproval(tier);
  const reasons = [];
  const a = isObj(c.approval) ? c.approval : {};
  const authorId = c.author && c.author.id;
  const createdAt = parseIso(c.createdAt);
  const expiryDays = Number.isFinite(opts && opts.expiryDays) ? opts.expiryDays : DEFAULT_EXPIRY_DAYS;
  const expiryMs = expiryDays * DAY_MS;

  if (!required) {
    if (tier === 'A1' && !nonEmpty(a.notifiedTo)) {
      return { tier, required: false, approved: false, expired: false, reasons: ['A1 须记录 notifiedTo（告知对象），缺 ⇒ 卡不合法'] };
    }
    return { tier, required: false, approved: true, expired: false, reasons: [] };
  }

  const checkOne = (id, label) => {
    if (!nonEmpty(id)) { reasons.push(`${label} 为空`); return; }
    if (!nonEmpty(authorId)) reasons.push('author.id 为空 ⇒ 无法判分离职责');
    else if (id === authorId) reasons.push(`${label}（${id}）等于 author.id ⇒ 分离职责不成立`);
    const revs = approveRevisions(c);
    if (!revs.has(id)) reasons.push(`${label}（${id}）无 approve 修订 ⇒ 仅有批准字段不算授权`);
    else if (Number.isFinite(createdAt) && revs.get(id) < createdAt) reasons.push(`${label} 的批准时刻早于 createdAt`);
  };

  if (tier === 'A2') checkOne(a.approver, 'approver');
  else {
    const ids = Array.isArray(a.approvers) ? a.approvers : [];
    if (ids.length < 2) reasons.push(`A3 须 ≥ 2 名批准人（实得 ${ids.length}）`);
    if (new Set(ids).size !== ids.length) reasons.push('A3 批准人须两两不同');
    ids.forEach((id, i) => checkOne(id, `approvers[${i}]`));
  }

  // ★ 090295 机制老化（审批身份不可强证的**可机判部分**）：批准证据必须**可解析** ——
  //   旧实现只查「非空字符串」⇒ `--evidence x` 即可冒充「有证据」。现由调用方注入 `evidenceOk`
  //   （仓内存在路径 / creator-rulings 编号）；仍**不证明**身份真实性（R16），只消灭「空指针式证据」。
  if (!nonEmpty(a.evidenceRef)) reasons.push('evidenceRef 为空（批准须有证据指向）');
  else if (opts && typeof opts.evidenceOk === 'function' && !opts.evidenceOk(a.evidenceRef)) {
    reasons.push(`evidenceRef 不可解析（须为仓内存在的路径或 creator-rulings 编号）: ${a.evidenceRef}`);
  }
  // ★★ 090295 独立审计 P1-1：有效期与先后关系一律按**链内 approve 修订**的时刻判，
  //   `approval.approvedAt` 只作一致性核对（它不在哈希链里，手改即可伪造「刚批准」）。
  const chainAt = chainApprovedAt(c);
  const declaredAt = parseIso(a.approvedAt);
  let expired = false;
  if (!Number.isFinite(chainAt)) {
    reasons.push('链内 approve 修订不足以确定批准时刻（批准时刻只认 revisions[] 的 approve 项）');
  } else {
    if (!Number.isFinite(declaredAt)) reasons.push('approvedAt 缺失或非 ISO-8601（须与链内 approve 时刻一致）');
    else if (Math.abs(declaredAt - chainAt) > 1000) reasons.push(`approvedAt（${a.approvedAt}）与链内 approve 时刻不一致（批准时刻只认链）`);
    if (Number.isFinite(createdAt) && chainAt < createdAt) reasons.push('链内 approve 时刻早于 createdAt（不得用早于判定的批准）');
    const rejudged = lastRejudgeAt(c);
    if (chainAt < rejudged) reasons.push('链内 approve 时刻早于最后一次复判 ⇒ 旧批准不得复活（须重新批准）');
    if (chainAt > nowMs + 60000) reasons.push('链内 approve 时刻在未来 ⇒ 不认（时钟不可信）');
    else if (nowMs - chainAt > expiryMs) { expired = true; reasons.push(`批准已过期（超过 ${expiryDays} 天，按链内 approve 时刻）`); }
  }

  return { tier, required: true, approved: reasons.length === 0, expired, reasons };
}

/** 便捷：是否已批准。 */
const isApproved = (card, opts) => approvalStatus(card, opts).approved;

module.exports = {
  TIER_RANK, DEFAULT_EXPIRY_DAYS, DAY_MS, DANGER_RE,
  approvalTier, approvalStatus, isApproved, tierRequiresApproval, isDangerous, maxTier, lastRejudgeAt, chainApprovedAt,
};
