'use strict';
   
                                 
                                                                              
           
                                                                       
                                                                     
  
                                               
                                             
  
                                                 
                                      
  
                                                  
                                                            
                                       
  
         
                                                   
                                                     
                                                                              
   

const TIER_RANK = { A0: 0, A1: 1, A2: 2, A3: 3 };
const DEFAULT_EXPIRY_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

                                                  
const DANGER_RE = /(rollback|emergency[_ ]?stop|core[_ ]?config|回滚|紧急停止|核心配置)/i;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const nonEmpty = (v) => typeof v === 'string' && v.trim().length > 0;
const parseIso = (s) => {
  if (typeof s !== 'string') return NaN;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : NaN;
};

                     
const maxTier = (a, b) => (TIER_RANK[b] > TIER_RANK[a] ? b : a);

                          
function isDangerous(card) {
  const tools = card && card.plan && Array.isArray(card.plan.tools) ? card.plan.tools : [];
  if (tools.some((t) => t && DANGER_RE.test(String(t.name || '')))) return true;
  return DANGER_RE.test(String((card && card.task) || ''));
}

   
                     
                       
                                 
   
function approvalTier(card) {
  const c = isObj(card) ? card : {};
  let tier = 'A0';
  const br = c.blastRadius;
  const d = String(c.d || '');
            
  if (br === 2 || d === 'D2') tier = maxTier(tier, 'A1');
                 
  if (br === 3) tier = maxTier(tier, 'A2');
  if (c.reversible === 'no' || c.reversible === 'unknown') tier = maxTier(tier, 'A2');
  if (c.exposure === 'public' || c.exposure === 'unknown') tier = maxTier(tier, 'A2');
  if (d.includes('D3')) tier = maxTier(tier, 'A2');
  if (c.withinBoundary === false) tier = maxTier(tier, 'A2');
  const tools = c.plan && Array.isArray(c.plan.tools) ? c.plan.tools : [];
  if (tools.some((t) => t && t.risk === 'high')) tier = maxTier(tier, 'A2');
          
  if (isDangerous(c)) tier = maxTier(tier, 'A3');
  if (c.originS4 === true) tier = maxTier(tier, 'A3');
  if (br === 3 && c.reversible === 'no') tier = maxTier(tier, 'A3');
  return tier;
}

                  
const tierRequiresApproval = (tier) => TIER_RANK[tier] >= TIER_RANK.A2;

   
                                   
                                                                        
                                                       
                                            
   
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

   
                                          
                                                                      
                                                         
                                          
   
function approveRevisions(card) {
  const out = new Map();
  const revs = Array.isArray(card && card.revisions) ? card.revisions : [];
                                                                            
                                                                      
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

                                                       
                                                                  
                                                                    
  if (!nonEmpty(a.evidenceRef)) reasons.push('evidenceRef 为空（批准须有证据指向）');
  else if (opts && typeof opts.evidenceOk === 'function' && !opts.evidenceOk(a.evidenceRef)) {
    reasons.push(`evidenceRef 不可解析（须为仓内存在的路径或 owner-decisions 编号）: ${a.evidenceRef}`);
  }
                                                          
                                                          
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

                
const isApproved = (card, opts) => approvalStatus(card, opts).approved;

module.exports = {
  TIER_RANK, DEFAULT_EXPIRY_DAYS, DAY_MS, DANGER_RE,
  approvalTier, approvalStatus, isApproved, tierRequiresApproval, isDangerous, maxTier, lastRejudgeAt, chainApprovedAt,
};
