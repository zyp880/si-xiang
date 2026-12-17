'use strict';
/**
 * state classification判定卡 · 结构化落盘（P268 · T1 · 090153）
 * ═══════════════════════════════════════════════════════════════════════════
 * 【它解决什么】
 *   `P1-P2-01` / `P8-P1-03` 自 2026-09-17 起挂着 `unimplemented`，理由原话是
 *   「是否做过state classification分类需语义判定（LLM 侧动作，无落盘工件）」，并写明实现路径：
 *   「让 the framework-state classification 技能产出结构化判定卡（如 `.project/data/four-symbol/<task>.json`）」。
 *   本模块就是那条路径的工件层：**判定仍然是 LLM/人的，落盘是机器的**。
 *
 * 【本模块不做的事（诚实边界）】
 *   · **不判state classification** —— `s` 由 `si-xiang` 判定；本模块只**校验它被写下来了**。
 *   · **不做语义判据** —— `goal_is_action` / `within_capability_boundary` 等仍是人判或
 *     另有算法（T2 的 `task-scale.js` 接收显式布尔入参，不猜）。
 *   · **不解除任何门禁** —— 本窗（T1）产物只让扳机 `four-symbol-cards-exist` 有物可指；
 *     转真与否见 T3（须项目负责人裁决 #4）。
 *
 * 【为什么 schema 不在卡目录里】
 *   `.project/lib/gate-pending-probes.js::probeFourSymbolCards` 的语义是「卡目录下 ≥1 个 .json」。
 *   schema 若放进卡目录，**建 schema 的那一刻扳机就转真** ⇒ 方向律判红
 *   （GENUINELY-BLOCKED ⇒ 扳机须为假）。故 schema 在 `.project/data/four-symbol-schema.json`。
 *
 * 【义务自照】
 *   · #5  注入缝只认参数 —— 本模块**不读 `process.env`**（判据 B4 真读源码核）。
 *   · #15 未测不得与通过同形 —— 坏卡（`readCard` 解析失败）与无卡（`missing`）**分开**返回；
 *     卡里缺 `d` **不得**被读成默认 D0（默认只在 `task-scale.js::delegate` 生效）。
 *   · #11 不开第二本账 —— 只写 `.project/data/four-symbol/`，不建第二个目录/文件族（判据 T8）。
 *   · #19 放宽面须两方向对照 —— `validateCard` 的正/负控制见 task-scale-card.test.js。
 * ═══════════════════════════════════════════════════════════════════════════
 */
const fs = require('fs');
const path = require('path');

const DEFAULT_ROOT = path.resolve(__dirname, '..', '..');
const SCHEMA_REL = path.join('.wflow', 'data', 'four-symbol-schema.json');
const CARD_DIR_REL = path.join('.wflow', 'data', 'four-symbol');

/** taskId 形状（**任何拼接前都要过这一关** —— 090153 对抗审计发现 `readCard` 可 `../` 穿越）。 */
const TASK_ID_RE = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,64}$/;
/** Windows 保留设备名：不是合法文件名（`CON` / `NUL` / `COM1` …，含带扩展名形态）。 */
const RESERVED_NAME_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const isSafeTaskId = (id) => typeof id === 'string' && TASK_ID_RE.test(id) && !RESERVED_NAME_RE.test(id);

/** 读取 schema。缺失/损坏 ⇒ **抛出**（fail-closed：没有 schema 就没有校验，不等于「都合法」）。 */
function loadSchema(opts) {
  const rootDir = (opts && opts.rootDir) || DEFAULT_ROOT;
  const fp = path.join(rootDir, SCHEMA_REL);
  // ★ 090277：**取消进程内缓存**。旧实现按 rootDir 缓存且无失效条件 ⇒ 同进程内 schema
  //   被改写/写坏后仍返回旧对象（长驻进程与夹具都会静默读到过期 schema；判据 B11c 实测）。
  //   mtime 比较也不可靠（同一毫秒内两次写入不可区分）。schema 很小、调用方本就复用
  //   同一份 `schema`（`verify` 只读一次），去掉缓存没有可观测成本。
  const parsed = JSON.parse(decodeJsonBuffer(fs.readFileSync(fp), SCHEMA_REL));
  // ★★ 090290 对抗审计 P2-2：JSON 合法但**形状非法**（`null` / `[]` / `{}`）时
  //   `JSON.parse` 不抛 ⇒ 调用方拿到 `null` 后在 `schema.required` / `schema.fields` 处
  //   TypeError ⇒ 退出码 1（与「用法错误」同形），违背「schema 不可读 ⇒ exit 2」的承诺。
  //   ⇒ 形状校验放在这里（唯一读取口）：缺 `required`/`fields`/`legalBySymbol` 一律抛出。
  if (!isPlainObject(parsed) || !Array.isArray(parsed.required) || !isPlainObject(parsed.fields)
    || !isPlainObject(parsed.legalBySymbol)) {
    throw new Error('schema 形状非法（须为对象且含 required[]/fields{}/legalBySymbol{}）—— 文件: ' + SCHEMA_REL);
  }
  return parsed;
}

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * JSON 文本解码（BOM 处理 · 090291 审计 P2-6）。
 * Windows PowerShell 5.1 的 `Out-File`/`Set-Content -Encoding utf8` 默认写 BOM 或 UTF-16；
 * `JSON.parse` 会把 BOM 当非法 token（报错指向乱码，用户看不出是编码问题）。
 * ⇒ UTF-8 BOM 剥掉；UTF-16 BOM 给出明确「请转 UTF-8」而不是乱码错误。
 */
function decodeJsonBuffer(buf, label) {
  if (buf.length >= 2 && buf[0] === 0xFF && buf[1] === 0xFE) {
    throw new Error(`${label} 为 UTF-16LE 编码（BOM FF FE）⇒ 请转成 UTF-8 再试`);
  }
  if (buf.length >= 2 && buf[0] === 0xFE && buf[1] === 0xFF) {
    throw new Error(`${label} 为 UTF-16BE 编码（BOM FE FF）⇒ 请转成 UTF-8 再试`);
  }
  if (buf.length >= 3 && buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF) buf = buf.subarray(3);
  return buf.toString('utf8');
}
/** 按点号路径取值（`gates.rawSource`）。路径不存在 ⇒ `undefined`（**不吞错**：只用于「取值是否等于期望」）。 */
/**
 * 边界册的**当前开窗**（最后一条的 `nextWindow`）。读不到/畸形 ⇒ `null`（未测，调用方须出声）。
 * ★ 090278 对抗审计 F3：用它把「开窗卡须 currentVersion」限定在**正在进行的窗**，
 *   历史窗的卡按它写时的规则算（否则补记上一窗会被追溯判红）。
 */
function currentOpenWindowDetail(rootDir) {
  // ★★ 090291（审计 P2-7）：复用 `window-marker.readBoundaries`（**规范读者**）——
  //   原实现自造一套更宽松的读取语义（只认尾行、只查 closedWindow 非空）：
  //   尾行不连续/重复/时间倒流在 window-marker 眼里是「整册 corrupt」，在这里却照样当权威开窗。
  //   两读者结论相反时，state classification版本门禁会按伪造窗号判。⇒ 单一读取口径。
  //
  //   与 090290 P2-1 的关系：那窗把「中间坏行 ⇒ null」改回「跳过」，理由是怕开窗门禁整体失效
  //   （fail-open）。本窗改从**消费方**关门：坏册 ⇒ `openWin=null` ⇒ `verify` 对带窗号且有卡的
  //   查询判红「未测≠通过」。这样既不会有中间坏行被静默当作权威，也不会把「未测」读成「通过」。
  try {
    const { readBoundaries } = require('./window-marker.js');
    const lb = readBoundaries({ rootDir: rootDir || DEFAULT_ROOT });
    if (!lb || lb.ok !== true) return { id: null, error: (lb && lb.error) || '边界账不可核验' };
    if (!lb.lines.length) return { id: null, error: '边界账为空（未建立）' };
    const last = lb.lines[lb.lines.length - 1];
    return { id: String(last.nextWindow), error: null };
  } catch (e) {
    return { id: null, error: (e && e.message) || '读取边界账失败' };
  }
}

const pathGet = (obj, dotted) => {
  let cur = obj;
  for (const k of String(dotted).split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = cur[k];
  }
  return cur;
};

/** 按 schema.fields 校验单个字段；返回错误串数组。 */
function checkField(name, val, rule) {
  const errs = [];
  if (!rule) return [`字段 ${name} 未在 schema 中定义`];
  switch (rule.type) {
    case 'const':
      if (val !== rule.value) errs.push(`${name} 须为常量 ${JSON.stringify(rule.value)}`);
      break;
    case 'string':
      // ★ 090294（T7）：2.0 的 `plan.planRef` 可为 null（D0/D1 无计划指针）。
      //   `nullable` 只放行 null，不放行 undefined / 空壳 —— 「没给」与「明确没有」不同形。
      if (val === null && rule.nullable) break;
      if (typeof val !== 'string') { errs.push(`${name} 须是字符串`); break; }
      // ★ 090153 对抗审计：`minLength` 原按**原长**判 ⇒ 纯空格串可通过。改为按 trim 后长度判。
      if (rule.minLength && val.trim().length < rule.minLength) errs.push(`${name} 去空白后长度须 ≥ ${rule.minLength}`);
      if (rule.pattern && !new RegExp(rule.pattern).test(val)) errs.push(`${name} 不匹配 ${rule.pattern}`);
      break;
    case 'boolean':
      if (typeof val !== 'boolean') errs.push(`${name} 须是布尔值（实得 ${typeof val}）`);
      break;
    case 'enum':
      if (!rule.values.includes(val)) errs.push(`${name} 须取值于 ${rule.values.join(' / ')}（实得 ${JSON.stringify(val)}）`);
      break;
    case 'integer':
      if (!Number.isInteger(val)) { errs.push(`${name} 须是整数`); break; }
      if (rule.min !== undefined && val < rule.min) errs.push(`${name} 须 ≥ ${rule.min}`);
      if (rule.max !== undefined && val > rule.max) errs.push(`${name} 须 ≤ ${rule.max}`);
      break;
    case 'number':
      if (typeof val !== 'number' || !Number.isFinite(val)) errs.push(`${name} 须是有限数值`);
      break;
    case 'array':
      if (!Array.isArray(val)) { errs.push(`${name} 须是数组`); break; }
      // ★ 090294（T7）：数组项校验此前只有 `allowed`（标量枚举）⇒ `basis.unknowns: [1]` 能过。
      //   `items: 'string'` 判每项为非空字符串；`items: {rule}` 逐项走 checkField（acceptanceMap）。
      if (rule.minItems !== undefined && val.length < rule.minItems) errs.push(`${name} 至少 ${rule.minItems} 项（实得 ${val.length}）`);
      if (rule.items === 'string') {
        const bad = val.filter((x) => typeof x !== 'string' || !x.trim());
        if (bad.length) errs.push(`${name} 的项须为非空字符串（实得 ${bad.length} 项不合格）`);
      } else if (rule.items && typeof rule.items === 'object') {
        val.forEach((x, i) => errs.push(...checkField(`${name}[${i}]`, x, rule.items)));
      }
      if (rule.allowed) {
        const bad = val.filter((x) => !rule.allowed.includes(x));
        if (bad.length) errs.push(`${name} 含枚举外取值: ${bad.join(', ')}（允许: ${rule.allowed.join(', ')}）`);
      }
      break;
    case 'object': {
      if (val === null && rule.nullable) break;
      if (!isPlainObject(val)) { errs.push(`${name} 须是对象`); break; }
      for (const req of rule.required || []) {
        if (!(req in val)) errs.push(`${name}.${req} 缺失`);
      }
      for (const [k, sub] of Object.entries(rule.props || {})) {
        if (k in val) errs.push(...checkField(`${name}.${k}`, val[k], sub));
      }
      // ★ 090277：顶层未知字段早已拒绝，子对象却放行 ⇒ 同一校验器两种口径。
      //   `closed: true` 的对象（budget / gates / verification）不得夹带未定义子键。
      if (rule.closed) {
        const allowed = new Set([...(rule.required || []), ...Object.keys(rule.props || {})]);
        const extra = Object.keys(val).filter((k) => !allowed.has(k));
        if (extra.length) errs.push(`${name} 含未定义子字段: ${extra.join(', ')}（该对象为封闭结构）`);
      }
      // ★ 090153 对抗审计：原写法只拦「类型是字符串且空」，`null`/数字/纯空格一律放行。
      //   验收面是**外部裁判的凭证**，空壳 = 没有裁判 ⇒ 必须非空、非空白字符串。
      if (rule.minLength) {
        for (const k of rule.required || []) {
          if (k === 'command' || k === 'artifact') {
            if (typeof val[k] !== 'string' || !val[k].trim()) errs.push(`${name}.${k} 须是非空字符串`);
          }
        }
      }
      break;
    }
    default:
      errs.push(`字段 ${name} 的 schema type 未知: ${rule.type}`);
  }
  return errs;
}

/**
 * 校验一张卡。
 * @returns {{ok: boolean, errors: string[]}}
 *
 * 判定顺序（先结构、后组合）：结构错误先报，避免「缺字段」被组合表掩成「非法组合」。
 */
function validateCardV1(card, schema) {
  const sc = schema || loadSchema();
  const errors = [];
  if (!isPlainObject(card)) return { ok: false, errors: ['卡为空或不是对象'] };

  for (const name of sc.required || []) {
    if (!(name in card)) errors.push(`必填字段缺失: ${name}`);
  }
  for (const [name, rule] of Object.entries(sc.fields || {})) {
    if (name in card) errors.push(...checkField(name, card[name], rule));
  }
  // 未知顶层字段：拒绝 —— 防止「字段悄悄分叉成第二本账」（义务 #11 第 9 类）
  const known = new Set([...(sc.required || []), ...Object.keys(sc.fields || {})]);
  const unknown = Object.keys(card).filter((k) => !known.has(k));
  if (unknown.length) errors.push(`未定义字段: ${unknown.join(', ')}`);

  if (errors.length) return { ok: false, errors };

  // ── Windows 保留设备名（正则允许、但文件系统不接受；写卡会莫名失败/指向设备） ───
  if (RESERVED_NAME_RE.test(String(card.taskId))) {
    errors.push(`taskId 为 Windows 保留设备名: ${card.taskId}`);
    return { ok: false, errors };
  }

  // ── state classification × 委派档：合法组合表（唯一真源 = schema.legalBySymbol） ─────────────
  const s = card.s;
  const d = card.d;
  if ((sc.humanOverrideSymbols || []).includes(s)) {
    errors.push(`${s} 为不确定未知 ⇒ 任何委派档都不合法，须 HUMAN_OVERRIDE，不评分`);
    return { ok: false, errors };
  }
  const row = (sc.legalBySymbol || {})[s];
  if (!row) {
    errors.push(`合法组合表缺 ${s} 行（schema 与状态枚举失同步）`);
    return { ok: false, errors };
  }
  const status = row[d];
  if (status === undefined) {
    errors.push(`合法组合表缺 ${s} × ${d} 格`);
  } else if (status === 'illegal') {
    errors.push(`非法组合 ${s} × ${d} ⇒ 降档或阻断（设计档 §5.2）`);
  } else if (status === 'conditional' && !(typeof card.rationale === 'string' && card.rationale.trim().length)) {
    errors.push(`组合 ${s} × ${d} 为 △（合法但须显式说明理由）⇒ 缺 rationale`);
  }
  // ★ 090291（审计 P3）：D3 的资源约束不能只由 `delegate` 保证 —— 手写卡同样要过。
  //   `delegate` 在 agents<2 时会移除 D3，但 `validateCard` 此前放行 D3+agents=1 的卡
  //   （「卡合法」与「能跑」两个口径）。现按设计档 §6.4 在卡层同判。
  if (String(d).includes('D3')) {
    const agents = card.budget && card.budget.agents;
    if (!(Number.isInteger(agents) && agents >= 2)) {
      errors.push(`D3 须 budget.agents ≥ 2（设计档 §6.4 资源约束；实得 ${JSON.stringify(agents)}）`);
    }
  }

  // ── 人判字段须带到期戳（设计档 §7 纪律 · 承 090113/090114） ─────────────────
  // ★ 090277：`humanJudgedRequiredFor`（schema 真源）= 「这些字段出现即为人判」。
  //   此前只在 deltaF 的 description 里写了一句「人判时须列入 humanJudged」，代码从不判
  //   ⇒ 文档承诺与实现分叉（本仓反复付学费的那一类）。现由 schema 驱动真判。
  const requiredHJ = Array.isArray(sc.humanJudgedRequiredFor) ? sc.humanJudgedRequiredFor : [];
  const hj = Array.isArray(card.humanJudged) ? card.humanJudged : [];
  for (const f of requiredHJ) {
    if (f in card && !hj.includes(f)) {
      errors.push(`${f} 出现 ⇒ 必须列入 humanJudged（不可机判字段须带复查戳，设计档 §7）`);
    }
  }
  // ★★ 090278（P548 + 机制老化「历史卡与 schema 演进」）：**取值触发**的人判规则，按版本分档。
  //   治的是什么：`gates.*=unknown` 在 schema 文案里逐字是「没判」，但机器面与「人判过这是 unknown」
  //   完全同形（deltaF 在 090277 之前的同一形态）。⇒ 取值命中即须列入 humanJudged 并带复查戳。
  //   为什么不追溯历史卡：95 张存量卡里 35 张带 unknown；一律追溯 = 「任一历史卡不合新规则 ⇒
  //   所有窗判红」（090277 已登记的机制老化项）。故规则只作用于 `currentVersion` 的卡 ——
  //   卡自己声明规则版本，`delegate` 一律产出 currentVersion ⇒ 新卡绕不过去，旧卡不被伪造戳。
  const requiredWhen = Array.isArray(sc.humanJudgedRequiredWhen) ? sc.humanJudgedRequiredWhen : [];
  if (sc.currentVersion && card.schemaVersion === sc.currentVersion) {
    for (const rule of requiredWhen) {
      const got = pathGet(card, rule.path);
      if (got === rule.equals && !hj.includes(rule.path)) {
        errors.push(`${rule.path} = ${JSON.stringify(rule.equals)} ⇒ 必须列入 humanJudged`
          + '（「没判」不得与「判了」同形；不可机判字段须带复查戳，设计档 §7）');
      }
    }
  }
  if (hj.length) {
    // ★ 090277：这里**只判必填**。格式（pattern）由上面的字段循环统一判 —— 旧实现在此再写一遍
    //   同一份正则，等于「同一个东西两份实现」：实测把字段循环里的 pattern 检查拆掉后，
    //   B14 仍全绿（被这一份掩盖）⇒ 破坏-还原失去区分力。现只留一份。
    if (!card.reviewBy) errors.push('humanJudged 非空 ⇒ reviewBy 必填（格式 【复查:<归因>:<窗号>】）');
  }

  return { ok: errors.length === 0, errors };
}

// ═══════════════════════════════════════════════════════════════════════════
// 2.0 契约卡（T7 · 090294）
// ═══════════════════════════════════════════════════════════════════════════

/** 规范 JSON：键名排序、无空白（设计 §15.6 哈希链口径）。 */
function canonicalJson(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonicalJson).join(',') + ']';
  const keys = Object.keys(v).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(v[k])).join(',') + '}';
}

const sha256Hex = (s) => require('crypto').createHash('sha256').update(s, 'utf8').digest('hex');
const genesisPrevHash = (taskId) => sha256Hex('genesis:' + String(taskId));
const revisionHash = (entry) => {
  const copy = Object.assign({}, entry);
  delete copy.hash;
  return sha256Hex(canonicalJson(copy));
};

/** 版本分派：2.0 → v2 规则；1.0/1.1 → 旧规则；未知 ⇒ 判红（不猜、不回落）。 */
function validateCard(card, schema, opts) {
  const sc = schema || loadSchema();
  if (!isPlainObject(card)) return { ok: false, errors: ['卡为空或不是对象'] };
  const ver = String(card.schemaVersion || '');
  if (ver === '2.0') {
    if (!sc.versions || !sc.versions['2.0']) return { ok: false, errors: ['schema 缺 versions["2.0"] ⇒ 2.0 卡无规则可校验（fail-closed）'] };
    return validateCardV2(card, sc, opts);
  }
  const legacy = (sc.fields && sc.fields.schemaVersion && sc.fields.schemaVersion.values) || [];
  if (!legacy.includes(ver)) {
    return { ok: false, errors: [`未知 schemaVersion: ${JSON.stringify(card.schemaVersion)}（只认 ${legacy.concat(['2.0']).join(' / ')}；不得回落旧规则）`] };
  }
  return validateCardV1(card, sc);
}

/** 合并公共字段：v2 块 inherit 的字段从 1.1 定义取，其余用 v2 自己的定义。 */
function effectiveV2Schema(sc) {
  const vs = (sc.versions || {})['2.0'];
  const fields = Object.assign({}, sc.fields || {});
  for (const name of vs.inherit || []) {
    if (!fields[name]) throw new Error(`versions["2.0"].inherit 引用了不存在的 1.1 字段: ${name}`);
  }
  Object.assign(fields, vs.fields || {});
  return {
    required: vs.required || [],
    optional: vs.optional || [],
    fields,
    replanTriggers: vs.replanTriggers || [],
    approvalExpiryDays: vs.approvalExpiryDays || 30,
    budgetOverrunRatio: vs.budgetOverrunRatio || 1.2,
    s4MaxWallMs: vs.s4MaxWallMs || 8 * 3600 * 1000,
  };
}

/** 路径安全：仓内相对路径，不含 ..、不以 / 或盘符开头。 */
function isSafeRepoRel(p) {
  if (typeof p !== 'string' || !p.trim()) return false;
  const s = p.replace(/\\/g, '/');
  if (/^[A-Za-z]:/.test(s) || s.startsWith('/')) return false;
  return !s.split('/').some((seg) => seg === '..');
}

/**
 * 批准证据解析器（090295 机制老化 · 审批身份的可机判部分）。
 * 证据只认两种形态：①仓内存在的相对路径（rootDir 或本仓真源）；②creator-rulings 的编号 `R-YYYYMMDD-NN`。
 * 它**不证明**「谁批的」（R16 不可机判），只证明「证据指针指向真实存在的载体」，消灭 `--evidence x` 式空指针。
 */
function makeEvidenceResolver(rootDir) {
  const roots = [...new Set([rootDir, DEFAULT_ROOT].filter(Boolean))];
  return (ref) => {
    if (typeof ref !== 'string' || !ref.trim()) return false;
    const s = ref.trim();
    const m = /^(R-\d{6}-\d{2})\b/.exec(s);
    if (m) {
      for (const r of roots) {
        try {
          if (fs.readFileSync(path.join(r, '.wflow', 'anchors', 'creator-rulings.md'), 'utf8').includes('## ' + m[1])) return true;
        } catch (_) { /* 该根无裁决档 ⇒ 试下一个 */ }
      }
      return false;
    }
    if (!isSafeRepoRel(s)) return false;
    return roots.some((r) => fs.existsSync(path.join(r, s)));
  };
}

/** 审批分档一致性：required 必须由 tier 派生（防手填矛盾）。 */
function checkApprovalShape(card, errors) {
  const a = card.approval;
  const A = require('./approval-tier.js');
  const tier = A.approvalTier(card);
  if (a.tier !== tier) errors.push(`approval.tier 与风险真值表不一致：卡写 ${a.tier}，按 §15.3 应为 ${tier}`);
  const req = A.tierRequiresApproval(a.tier);
  if (a.required !== req) errors.push(`approval.required 须由 tier 派生（${a.tier} ⇒ ${req}）`);
  if (a.tier === 'A1' && !(typeof a.notifiedTo === 'string' && a.notifiedTo.trim())) {
    errors.push('approval.tier=A1 ⇒ notifiedTo 必填（告知是 A1 的硬要求）');
  }
}

/** 契约检查（设计 §15.4 plan / expected；T9）。 */
function checkContract(card, opts) {
  const o = opts || {};
  const rootDir = o.rootDir || DEFAULT_ROOT;
  const schema = o.schema || loadSchema({ rootDir });
  const v2 = effectiveV2Schema(schema);
  const errors = [];
  const d = String(card.d || '');
  const plan = card.plan || {};
  const expected = card.expected || {};
  const tools = Array.isArray(plan.tools) ? plan.tools : [];
  const replans = Array.isArray(plan.replanTriggers) ? plan.replanTriggers : [];

  if (d !== 'D0') {
    if (!tools.length) errors.push('d ≥ D1 ⇒ plan.tools 不得为空（执行契约须写明用什么做）');
    if (!replans.length) errors.push('d ≥ D1 ⇒ plan.replanTriggers 不得为空（复判触发器是闭集）');
  }
  if (d.includes('D2') || d.includes('D3')) {
    if (!(typeof plan.planRef === 'string' && plan.planRef.trim())) {
      errors.push('d 含 D2/D3 ⇒ plan.planRef 必填（计划指针不得为空）');
    }
  }
  if (typeof plan.planRef === 'string' && plan.planRef.trim()) {
    if (!isSafeRepoRel(plan.planRef)) errors.push(`plan.planRef 路径非法（须为仓内相对路径）: ${plan.planRef}`);
    else {
      const refAbs = path.join(rootDir, plan.planRef);
      // ★ 090295 独立审计 P2-6：planRef 必须是**文件**（指向目录也算「存在」，但读不出计划）。
      if (!fs.existsSync(refAbs)) errors.push(`plan.planRef 指向的文件不存在: ${plan.planRef}`);
      else { try { if (fs.statSync(refAbs).isDirectory()) errors.push(`plan.planRef 指向目录而非文件: ${plan.planRef}`); } catch (_) { /* stat 失败留待读取时暴露 */ } }
    }
  }
  if ((card.reversible === 'no' || card.blastRadius >= 2) && !(typeof plan.rollback === 'string' && plan.rollback.trim())) {
    errors.push('reversible=no 或 blastRadius≥2 ⇒ plan.rollback 不得为空（最坏情况须有撤回路径）');
  }
  if (replans.some((x) => !v2.replanTriggers.includes(x))) {
    errors.push('plan.replanTriggers 含闭集外取值（不得自造触发器）');
  }

  // dependsOn：存在 + 无环
  const deps = Array.isArray(plan.dependsOn) ? plan.dependsOn : [];
  const cardDir = path.join(rootDir, CARD_DIR_REL);
  const seen = new Set();
  const visit = (id, stack) => {
    // ★ 090295 独立审计 P2-6：旧实现直接 `path.join(cardDir, id + '.json')`，
    //   `../../data/four-symbol-schema` 这类穿越值只要文件存在就会被当成依赖卡。
    //   现先过 taskId 安全校验，再要求「文件可解析且卡内 taskId 与文件名一致」——依赖的是**卡**，不是任意 JSON。
    if (!isSafeTaskId(id)) { errors.push(`plan.dependsOn 含非法 taskId（拒绝路径拼接）: ${JSON.stringify(id)}`); return; }
    if (stack.includes(id)) { errors.push(`plan.dependsOn 成环: ${stack.concat(id).join(' → ')}`); return; }
    if (seen.has(id)) return;
    seen.add(id);
    const fp = path.join(cardDir, id + '.json');
    if (!fs.existsSync(fp)) { errors.push(`plan.dependsOn 指向不存在的卡: ${id}`); return; }
    let dep;
    try { dep = JSON.parse(fs.readFileSync(fp, 'utf8')); } catch (e) { errors.push(`plan.dependsOn 依赖卡不可解析: ${id}`); return; }
    if (!dep || String(dep.taskId) !== String(id)) { errors.push(`plan.dependsOn 依赖文件的 taskId 与文件名不一致: ${id}`); return; }
    const next = dep && dep.plan && Array.isArray(dep.plan.dependsOn) ? dep.plan.dependsOn : [];
    for (const n of next) visit(n, stack.concat(id));
  };
  for (const id of deps) visit(id, []);

  // acceptanceMap 双向覆盖
  const criteria = Array.isArray(expected.successCriteria) ? expected.successCriteria : [];
  const map = Array.isArray(expected.acceptanceMap) ? expected.acceptanceMap : [];
  const mapped = map.map((m) => m && m.criterion);
  const missing = criteria.filter((c) => !mapped.includes(c));
  const extra = mapped.filter((m) => !criteria.includes(m));
  if (missing.length) errors.push(`acceptanceMap 漏映射 successCriteria: ${missing.join(' / ')}`);
  if (extra.length) errors.push(`acceptanceMap 映射了不存在的 successCriteria: ${extra.join(' / ')}`);
  const vcmd = card.verification && card.verification.command;
  const vart = card.verification && card.verification.artifact;
  const hasCheck = map.some((m) => m && typeof m.check === 'string'
    && ((vcmd && m.check.includes(vcmd)) || (vart && m.check === vart)));
  if (!hasCheck) errors.push('acceptanceMap 至少一项 check 须含 verification.command 或等于 verification.artifact（验收须落到外部裁判）');

  return { ok: errors.length === 0, errors };
}

/** 修订链校验（设计 §15.6）。 */
function validateRevisions(card) {
  const errors = [];
  const revs = card.revisions;
  if (!Array.isArray(revs) || !revs.length) return ['revisions 至少 1 项（初始 judge 修订）'];
  const actions = ['judge', 'approve', 'reject', 'rejudge', 'amend', 'outcome'];
  let prev = genesisPrevHash(card.taskId);
  revs.forEach((r, i) => {
    if (!isPlainObject(r)) { errors.push(`revisions[${i}] 不是对象`); return; }
    for (const k of ['at', 'by', 'action', 'changes', 'prevHash', 'hash']) {
      if (!(k in r)) errors.push(`revisions[${i}].${k} 缺失`);
    }
    if (typeof r.at !== 'string' || !Number.isFinite(Date.parse(r.at))) errors.push(`revisions[${i}].at 须为 ISO-8601`);
    if (typeof r.by !== 'string' || !r.by.trim()) errors.push(`revisions[${i}].by 须为非空字符串`);
    if (!actions.includes(r.action)) errors.push(`revisions[${i}].action 非法: ${JSON.stringify(r.action)}`);
    if (!isPlainObject(r.changes)) errors.push(`revisions[${i}].changes 须为对象`);
    if (i === 0 && r.action !== 'judge') errors.push('revisions[0] 须为 judge（初始判定）');
    if (r.prevHash !== prev) errors.push(`revisions[${i}].prevHash 与链不符（期望 ${String(prev).slice(0, 12)}…）`);
    if (r.hash !== revisionHash(r)) errors.push(`revisions[${i}].hash 与内容不符（链被篡改或未按规范 JSON 计算）`);
    prev = r.hash;
  });
  return errors;
}

/** outcome 校验（设计 §15.4 / §15.6）。工件哈希按**当前字节**比对。 */
function validateOutcome(card, opts) {
  const errors = [];
  const out = card.outcome;
  if (out === null || out === undefined) return errors;
  if (!isPlainObject(out)) return ['outcome 须为对象或 null'];
  const o = opts || {};
  const rootDir = o.rootDir || DEFAULT_ROOT;
  const schema = o.schema || loadSchema({ rootDir });
  const v2 = effectiveV2Schema(schema);
  if (!['done', 'killed', 'abandoned'].includes(out.status)) errors.push('outcome.status 须为 done / killed / abandoned');
  for (const k of Object.keys(out)) {
    if (!['status', 'verificationRun', 'reason', 'deviations', 'actualWallMs', 'sStayed', 'dStayed'].includes(k)) {
      errors.push(`outcome 含未定义字段: ${k}`);
    }
  }
  // ★★ 090295 独立审计 P2-9：`verificationRun` 的**封闭与类型**校验不再只在 done 分支生效 ——
  //   旧实现里 killed/abandoned 可以夹带任意 verificationRun（含伪造/错类型），sStayed:"false"（字符串）
  //   也能绕开「deviations 不得为空」。封闭对象与类型是结构事实，与 status 无关。
  const vr = out.verificationRun;
  if (vr !== undefined && vr !== null) {
    if (!isPlainObject(vr)) errors.push('verificationRun 须为对象');
    else {
      for (const k of Object.keys(vr)) {
        if (!['command', 'exitCode', 'artifact', 'artifactHash', 'at'].includes(k)) {
          errors.push(`verificationRun 含未定义字段: ${k}（该对象为封闭结构）`);
        }
      }
      if (vr.command !== undefined && (typeof vr.command !== 'string' || !vr.command.trim())) errors.push('verificationRun.command 须为非空字符串');
      if (vr.exitCode !== undefined && !Number.isInteger(vr.exitCode)) errors.push('verificationRun.exitCode 须为整数');
      if (vr.artifact !== undefined && (typeof vr.artifact !== 'string' || !vr.artifact.trim())) errors.push('verificationRun.artifact 须为非空字符串');
      if (vr.artifactHash !== undefined && (typeof vr.artifactHash !== 'string' || !/^[a-f0-9]{64}$/i.test(vr.artifactHash))) errors.push('verificationRun.artifactHash 须为 sha256 十六进制');
      if (vr.at !== undefined && (typeof vr.at !== 'string' || !Number.isFinite(Date.parse(vr.at)))) errors.push('verificationRun.at 须为 ISO-8601');
    }
  }
  if (out.status === 'done') {
    if (!isPlainObject(vr)) errors.push('outcome.status=done ⇒ verificationRun 必填');
    else {
      if (typeof vr.command !== 'string' || !vr.command.trim()) errors.push('verificationRun.command 为空');
      if (!Number.isInteger(vr.exitCode)) errors.push('verificationRun.exitCode 须为整数');
      else if (vr.exitCode !== 0) errors.push('status=done ⇒ verificationRun.exitCode 须为 0');
      if (typeof vr.artifact !== 'string' || !vr.artifact.trim()) errors.push('verificationRun.artifact 为空');
      if (typeof vr.artifactHash !== 'string' || !/^[a-f0-9]{64}$/i.test(vr.artifactHash)) errors.push('verificationRun.artifactHash 须为 sha256 十六进制');
      if (typeof vr.at !== 'string' || !Number.isFinite(Date.parse(vr.at))) errors.push('verificationRun.at 须为 ISO-8601');
      // ★★ 090295 独立审计 P2-1：done 必须证明「**卡里声明的**那条命令/工件跑过」。
      //   旧实现只核 exitCode 与任意工件的字节 ⇒ 用 no-op 命令 + 无关工件也能宣称 done。
      const declaredCmd = card.verification && card.verification.command;
      const declaredArt = card.verification && card.verification.artifact;
      if (typeof declaredCmd === 'string' && declaredCmd.trim() && vr.command !== declaredCmd) {
        errors.push(`verificationRun.command 与卡声明的 verification.command 不一致（done 须证明声称的命令跑过）`);
      }
      if (typeof declaredArt === 'string' && declaredArt.trim() && vr.artifact !== declaredArt) {
        errors.push(`verificationRun.artifact 与卡声明的 verification.artifact 不一致（不得拿无关工件充数）`);
      }
      if (isSafeRepoRel(vr.artifact)) {
        // ★★ 090297：**历史卡**不判「工件当前字节」—— 它绑的 `acceptance-stamp.json` 等是每窗重写的
        //   共享工件，新线跑过后必然失配。历史卡只保留**结构面**（命令/exitCode/路径合法性），
        //   内容面如实标未测；当前窗卡才按当前字节严判。
        if (o.historical !== true) {
          const abs = path.join(rootDir, vr.artifact);
          if (!fs.existsSync(abs)) errors.push(`verificationRun.artifact 不存在（工件被删 ⇒ INVALID）: ${vr.artifact}`);
          else {
            let real = null;
            try { real = sha256Hex(fs.readFileSync(abs)); } catch (e) {
              // ★ 090295 独立审计 P2-13：工件是目录/不可读时抛栈会让 CLI 以 exit 1 结束
              //   （破坏「exit 2 = 判定未过/受判面不可达」契约）。这里转成 INVALID。
              errors.push(`verificationRun.artifact 不可读（${(e && (e.code || e.message)) || '未知'}）: ${vr.artifact}`);
            }
            if (real && typeof vr.artifactHash === 'string' && real !== vr.artifactHash.toLowerCase()) {
              errors.push(`verificationRun.artifactHash 与工件当前字节不符（期望 ${real.slice(0, 12)}…）`);
            }
          }
        }
      } else errors.push(`verificationRun.artifact 路径非法: ${vr.artifact}`);
    }
  }
  if ((out.status === 'killed' || out.status === 'abandoned')
    && !(typeof out.reason === 'string' && out.reason.trim())) {
    errors.push(`status=${out.status} ⇒ reason 不得为空`);
  }
  if (out.reason !== undefined && typeof out.reason !== 'string') errors.push('outcome.reason 须为字符串');
  for (const k of ['sStayed', 'dStayed']) {
    if (out[k] !== undefined && typeof out[k] !== 'boolean') errors.push(`outcome.${k} 须为布尔（"false" 不等于 false）`);
  }
  if (out.deviations !== undefined && !Array.isArray(out.deviations)) errors.push('outcome.deviations 须为数组');
  if (out.sStayed === false || out.dStayed === false) {
    if (!Array.isArray(out.deviations) || !out.deviations.length) errors.push('sStayed/dStayed=false ⇒ deviations 不得为空');
  }
  if (out.actualWallMs !== undefined && (!Number.isInteger(out.actualWallMs) || out.actualWallMs < 0)) errors.push('outcome.actualWallMs 须为非负整数');
  const budget = card.budget && card.budget.wallMs;
  if (Number.isInteger(out.actualWallMs) && Number.isInteger(budget)
    && out.actualWallMs > budget * v2.budgetOverrunRatio
    && !(Array.isArray(out.deviations) && out.deviations.length)) {
    errors.push(`actualWallMs 超预算 ${Math.round(v2.budgetOverrunRatio * 100)}% 且无偏差说明（design §15.6）`);
  }
  return errors;
}

/**
 * 2.0 卡全量校验（结构 → 组合 → 契约 → 审批 → 链 → 回写）。
 * @param {object} card
 * @param {object} schema
 * @param {{rootDir?:string}} [opts]
 */
function validateCardV2(card, schema, opts) {
  const sc = schema || loadSchema();
  const o = opts || {};
  const rootDir = o.rootDir || DEFAULT_ROOT;
  const v2 = effectiveV2Schema(sc);
  const errors = [];

  for (const name of v2.required) {
    if (!(name in card)) errors.push(`必填字段缺失: ${name}`);
  }
  for (const [name, rule] of Object.entries(v2.fields)) {
    if (name in card) errors.push(...checkField(name, card[name], rule));
  }
  const known = new Set([...v2.required, ...v2.optional, ...Object.keys(v2.fields)]);
  const unknown = Object.keys(card).filter((k) => !known.has(k));
  if (unknown.length) errors.push(`未定义字段: ${unknown.join(', ')}`);
  if (errors.length) return { ok: false, errors };

  if (RESERVED_NAME_RE.test(String(card.taskId))) return { ok: false, errors: [`taskId 为 Windows 保留设备名: ${card.taskId}`] };

  // 组合表 + D3 资源约束（与 1.x 同源）
  const s = card.s;
  const d = card.d;
  if ((sc.humanOverrideSymbols || []).includes(s)) {
    return { ok: false, errors: [`${s} 为不确定未知 ⇒ 任何委派档都不合法，须 HUMAN_OVERRIDE`] };
  }
  const row = (sc.legalBySymbol || {})[s];
  if (!row) return { ok: false, errors: [`合法组合表缺 ${s} 行`] };
  const status = row[d];
  if (status === undefined) return { ok: false, errors: [`合法组合表缺 ${s} × ${d} 格`] };
  if (status === 'illegal') return { ok: false, errors: [`非法组合 ${s} × ${d} ⇒ 降档或阻断（设计档 §5.2）`] };
  if (status === 'conditional' && !(typeof card.rationale === 'string' && card.rationale.trim())) {
    errors.push(`组合 ${s} × ${d} 为 △ ⇒ 缺 rationale`);
  }
  if (String(d).includes('D3')) {
    const agents = card.budget && card.budget.agents;
    if (!(Number.isInteger(agents) && agents >= 2)) errors.push(`D3 须 budget.agents ≥ 2（实得 ${JSON.stringify(agents)}）`);
  }

  // 人判：必填、取值触发、复查戳
  const hj = Array.isArray(card.humanJudged) ? card.humanJudged : [];
  for (const f of Array.isArray(sc.humanJudgedRequiredFor) ? sc.humanJudgedRequiredFor : []) {
    if (f in card && !hj.includes(f)) errors.push(`${f} 出现 ⇒ 必须列入 humanJudged（设计档 §7）`);
  }
  for (const rule of Array.isArray(sc.humanJudgedRequiredWhen) ? sc.humanJudgedRequiredWhen : []) {
    if (pathGet(card, rule.path) === rule.equals && !hj.includes(rule.path)) {
      errors.push(`${rule.path} = ${JSON.stringify(rule.equals)} ⇒ 必须列入 humanJudged（「没判」不得与「判了」同形）`);
    }
  }
  if (card.basis && card.basis.confidence === 'unknown' && !hj.includes('basis.confidence')) {
    errors.push('basis.confidence=unknown ⇒ 必须列入 humanJudged（不得当作 high）');
  }
  if ((card.reversible === 'unknown') && !hj.includes('reversible')) errors.push('reversible=unknown ⇒ 必须列入 humanJudged（按最坏处理）');
  if ((card.exposure === 'unknown') && !hj.includes('exposure')) errors.push('exposure=unknown ⇒ 必须列入 humanJudged（按最坏处理）');
  if (hj.length && !card.reviewBy) errors.push('humanJudged 非空 ⇒ reviewBy 必填（格式 【复查:<归因>:<窗号>】）');

  // basis：S2/S3 的 unknowns 不得为空（设计 §15.4）
  if ((s === 'S2' || s === 'S3') && (!card.basis || !Array.isArray(card.basis.unknowns) || !card.basis.unknowns.length)) {
    errors.push(`${s} ⇒ basis.unknowns 不得为空（不确定的已知/未知须写明未知点）`);
  }

  // 契约（T9）
  errors.push(...checkContract(card, { rootDir, schema: sc }).errors);

  // 审批形状
  checkApprovalShape(card, errors);

  // S4 转译（设计 §15.9）
  if (card.originS4 === true) {
    if (card.s !== 'S3') errors.push('originS4=true ⇒ s 须为 S3（转译不是绕过 S4 判定）');
    if (!card.approval || card.approval.tier !== 'A3') errors.push('originS4=true ⇒ approval.tier 须为 A3');
    if (!Array.isArray(card.basis.unknowns) || !card.basis.unknowns.length) errors.push('originS4=true ⇒ basis.unknowns 不得为空');
    if (card.budget.wallMs > v2.s4MaxWallMs) errors.push(`originS4=true ⇒ budget.wallMs 须 ≤ 8h（实得 ${card.budget.wallMs}）`);
    if (!(typeof card.killCondition === 'string' && card.killCondition.trim())) errors.push('originS4=true ⇒ killCondition 不得为空');
    const hasS4 = Array.isArray(card.basis.rejectedAlternatives)
      && card.basis.rejectedAlternatives.some((x) => typeof x === 'string' && x.startsWith('S4:'));
    if (!hasS4) errors.push('originS4=true ⇒ basis.rejectedAlternatives 须含 `S4:` 前缀条目（原 S4 判定不得删除）');
    if (typeof card.originS4Ref !== 'string' || !card.originS4Ref.trim()) {
      errors.push('originS4=true ⇒ originS4Ref 必填（指向原 S4 陈述的载体）');
    } else if (!isSafeRepoRel(card.originS4Ref)) {
      errors.push('originS4Ref 路径非法（须为仓内相对路径）');
    } else {
      // ★ 090295 机制老化（S4「由人发起」的可机判部分）：来源指针必须落在**人的记录通道**——
      //   裁决档 / 移交档 / 登记档。它仍**不证明**逐字出自人之口（能力边界），但排除了
      //   「指向代理随手生成的普通文档」这种最廉价的伪证形态。
      const norm = String(card.originS4Ref).replace(/\\/g, '/');
      // 内部通道前缀以 Unicode 转义书写（取值与原字面量逐字节等价）：运行时副本会进入公开包，
      // 公开面不呈现内部框架名；此处只做前缀比对，不是人读面。
      const CHANNEL_BASE = 'docs/\u7075\u5883技能体系/';
      const humanChannel = norm === '.wflow/anchors/creator-rulings.md'
        || norm.startsWith(CHANNEL_BASE + '移交/')
        || norm.startsWith(CHANNEL_BASE + '登记/');
      if (!humanChannel) {
        errors.push('originS4Ref 须指向人的记录通道（creator-rulings / docs/…/移交/ / docs/…/登记/），不得指向代理生成的普通文档');
      }
      const abs = path.join(rootDir, card.originS4Ref);
      if (!fs.existsSync(abs)) errors.push(`originS4Ref 指向的文件不存在: ${card.originS4Ref}`);
      else {
        // ★ 090295 独立审计 P2-13：指向目录/不可读时不得抛栈（会破坏 exit 2 契约）。
        let text = null;
        try { text = fs.readFileSync(abs, 'utf8'); } catch (e) {
          errors.push(`originS4Ref 不可读（${(e && (e.code || e.message)) || '未知'}）: ${card.originS4Ref}`);
        }
        const firstUnknown = Array.isArray(card.basis.unknowns) ? String(card.basis.unknowns[0] || '') : '';
        if (text !== null && (!firstUnknown || !text.includes(firstUnknown))) {
          errors.push('originS4Ref 文件未逐字包含 basis.unknowns[0]（原 S4 陈述无可核来源）');
        }
      }
    }
  } else if ('originS4Ref' in card) {
    errors.push('originS4Ref 出现但 originS4 不为 true（悬空来源指针）');
  }

  // 修订链 + 回写
  errors.push(...validateRevisions(card));
  // ★ 090295（修 P2-15）：`--outcome` 重写回写时，旧 outcome 的工件哈希**必然**已失配
  //   （工件变了才需要重写）⇒ 若照常整卡校验，卡片永远修不回来（读卡就红，CLI 无路可走）。
  //   故允许「只为重写回写」的读卡跳过 outcome 校验；写回的最终校验仍是全量。
  if (!(o && o.skipOutcome === true)) {
    errors.push(...validateOutcome(card, { rootDir, schema: sc, historical: o.historical === true }));
  }

  return { ok: errors.length === 0, errors };
}

/**
 * 授权门（设计 §15.5 · verifyAuthorized）：本窗不存在「tier≥A2 且未获有效批准」的 v2.0 卡。
 * v1.1 历史卡不追溯（版本分档的代价，迁移窗显式登记，不得冒充「已全量授权」）。
 */
function verifyAuthorized(opts) {
  const o = opts || {};
  const rootDir = o.rootDir || DEFAULT_ROOT;
  const window = o.window;
  let A;
  try { A = require('./approval-tier.js'); } catch (e) {
    return { satisfied: false, reason: '授权门模块不可用 ⇒ 未测（未测 ≠ 通过）: ' + e.message };
  }
  let schema;
  try { schema = o.schema || loadSchema({ rootDir }); } catch (e) { return { satisfied: false, reason: 'schema 不可读 ⇒ 授权门未测: ' + e.message }; }
  const dir = path.join(rootDir, CARD_DIR_REL);
  // ★ 090295 独立审计 P2-3：目录缺失旧实现返回 satisfied:true（fail-open），与 `verify` 的
  //   fail-closed 分叉，且违背义务 #15「未测 ≠ 通过」。现一律未测即红。
  if (!fs.existsSync(dir)) return { satisfied: false, reason: '判定卡目录不存在 ⇒ 授权门未测（未测 ≠ 通过）' };
  let files;
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort(); } catch (e) {
    return { satisfied: false, reason: `判定卡目录不可读 ⇒ 授权门未测（${(e && (e.code || e.message)) || '未知'}）` };
  }
  // ★★ 090294 二次验证 P1：**授权门与判定门同一射程**。
  //   此前 `window || openDetail.id` 只取一个窗：调用方给的历史窗号会单方面缩小受判面，
  //   而边界册的真实开窗里若有未批 A2 卡，就被漏掉（与 verify 的「查询窗 ∪ 当前开窗」并集口径分叉）。
  //   现取两窗并集；开窗不可核验时**不**静默用调用方窗号冒充完整核验，而是显式标注。
  const openDetail = currentOpenWindowDetail(rootDir);
  // 射程与 `verify` 同构：**永远查当前开窗**；只有查询窗**领先**开窗时才并入（防 state 领先 —— 绕开）。
  // 查询窗**落后**（查历史窗）⇒ 只看开窗：历史 v2 卡（如迁移卡）不得让任何旧窗查询恒红。
  const qn = Number(window), on = Number(openDetail.id);
  const ahead = Number.isFinite(qn) && Number.isFinite(on) && qn > on;
  const scopes = [...new Set([openDetail.id, ahead ? window : null].filter(Boolean).map(String))];
  if (!scopes.length && window) scopes.push(String(window));
  if (!scopes.length) return { satisfied: false, reason: `当前开窗不可核验（${openDetail.error || '无窗号'}）⇒ 授权门未测（未测 ≠ 通过）` };
  const inWindow = (id) => scopes.some((w) => String(id) === w || String(id).startsWith(w + '-'));
  const scopeNote = openDetail.id ? `（射程=${scopes.join(' ∪ ')}）` : `（边界册开窗不可核验：${openDetail.error}；只按调用方窗号 ${scopes.join('/')} 判，未测部分不得读作通过）`;
  const violations = [];
  let checked = 0;
  for (const f of files) {
    let card;
    // ★ 090295 独立审计 P2-3：坏卡旧实现静默跳过 ⇒ 「读不出来」被读成「没问题」。现计为违规。
    try { card = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) {
      violations.push(`${f}（卡文件不可解析 ⇒ 授权状态未测）`);
      continue;
    }
    if (!card || card.schemaVersion !== '2.0') continue;
    if (!inWindow(card.taskId)) continue;
    checked++;
    const st = A.approvalStatus(card, {
      nowMs: o.nowMs,
      expiryDays: (schema.versions['2.0'] || {}).approvalExpiryDays,
      evidenceOk: makeEvidenceResolver(rootDir),
    });
    if (st.required && !st.approved) violations.push(`${card.taskId}(${st.tier})：${st.reasons.join('；')}`);
  }
  if (violations.length) {
    return { satisfied: false, checked, violations, reason: `本窗有 tier≥A2 且未获有效批准的 2.0 卡：${violations.join(' | ')}${scopeNote}` };
  }
  return { satisfied: true, checked, reason: `本窗 2.0 卡 ${checked} 张，授权门通过（v1.1 历史卡不追溯）${scopeNote}` };
}

/** 收口 ⑧c：本窗 v2.0 卡必须有执行回写（done/killed/abandoned）。 */
function contractCloseout(opts) {
  const o = opts || {};
  const rootDir = o.rootDir || DEFAULT_ROOT;
  const win = o.window;
  if (!win) return { ok: false, reason: '当前开窗未知 ⇒ 2.0 卡回写闭环**未测**（未测 ≠ 通过）' };
  const dir = path.join(rootDir, CARD_DIR_REL);
  // ★ 090295 独立审计 P2-3：目录缺失旧实现 fail-open（ok:true），与「未测 ≠ 通过」冲突。
  if (!fs.existsSync(dir)) return { ok: false, reason: '判定卡目录不存在 ⇒ ⑧c 未测（未测 ≠ 通过）' };
  let files;
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort(); } catch (e) {
    return { ok: false, reason: `判定卡目录不可读 ⇒ 未测（${(e && (e.code || e.message)) || '未知'}）` };
  }
  const inWindow = (id) => String(id) === String(win) || String(id).startsWith(String(win) + '-');
  // ★ schema 恒取**本仓真源**（与 CLI 同口径）；`rootDir` 只影响卡/工件路径。
  //   夹具根通常不带 schema —— 若从夹具根读，⑧c 会把「schema 不可读」误判成「done 无法核验」。
  let schema;
  try { schema = o.schema || loadSchema({ rootDir: DEFAULT_ROOT }); } catch (_) { schema = null; }
  const A = (() => { try { return require('./approval-tier.js'); } catch (_) { return null; } })();
  const open = [];
  let seen = 0;
  for (const f of files) {
    let card;
    // ★ 090295 独立审计 P2-3：坏卡不再静默跳过。
    try { card = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) {
      open.push(`${f}(卡文件不可解析 ⇒ 闭环状态未测)`);
      continue;
    }
    if (!card || card.schemaVersion !== '2.0' || !inWindow(card.taskId)) continue;
    seen++;
    // ★★ 090295 独立审计 P2-2：⑧c 旧实现只核 outcome + 授权，**从不核卡本身是否合法** ——
    //   一张缺 basis/expected/plan/revisions 的伪造 2.0 卡带合法工件也能「闭环」。现先整卡校验。
    if (schema) {
      let v = null;
      try { v = validateCardV2(card, schema, { rootDir }); } catch (e) { v = { ok: false, errors: ['校验抛错: ' + ((e && e.message) || e)] }; }
      if (!v || v.ok !== true) { open.push(`${card.taskId}(卡本身不合法: ${(v && v.errors && v.errors[0]) || '未知'})`); continue; }
    } else { open.push(`${card.taskId}(schema 不可读 ⇒ 卡合法性未测)`); continue; }
    const st = card.outcome && card.outcome.status;
    if (!['done', 'killed', 'abandoned'].includes(st)) { open.push(`${card.taskId}(${st || '未回写'})`); continue; }
    // ★★ 090294 二次验证 P1/P2：`done` 不能只看一个字符串 —— 工件被删/哈希失配 ⇒ 不算闭环；
    //   未获有效批准的 A2+ 卡写 `done` ⇒ 未经授权就「闭环」，与 §15.5 自相矛盾。
    if (st === 'done') {
      if (!schema) { open.push(`${card.taskId}(schema 不可读 ⇒ done 无法核验)`); continue; }
      const errs = validateOutcome(card, { rootDir, schema });
      if (errs.length) { open.push(`${card.taskId}(done 但回写不合法: ${errs[0]})`); continue; }
      if (A) {
        const as = A.approvalStatus(card, {
          nowMs: o.nowMs,
          expiryDays: (schema.versions['2.0'] || {}).approvalExpiryDays,
          evidenceOk: makeEvidenceResolver(rootDir),
        });
        if (as.required && !as.approved) { open.push(`${card.taskId}(done 但未获有效批准: ${as.reasons[0] || '未批准'})`); continue; }
      }
    }
  }
  if (open.length) return { ok: false, reason: `本窗 2.0 卡未闭环：${open.join(', ')}` };
  return { ok: true, reason: `本窗 2.0 卡 ${seen} 张，均已回写闭环` };
}

/**
 * 卡文件路径。
 * ★ 090153 对抗审计：原注释写「taskId 已由 schema 校验」，而 `readCard` 从**未经校验的入参**
 *   调用本函数 ⇒ `../gate-rules` 可读出卡目录外的文件。现**拼接前一律校验**（fail-closed）。
 */
function cardPath(rootDir, taskId) {
  if (!isSafeTaskId(taskId)) throw new Error('taskId 非法（拒绝路径拼接）: ' + String(taskId));
  return path.join(rootDir, CARD_DIR_REL, taskId + '.json');
}

/**
 * 原子写卡：校验 → 建目录 → 写临时文件 → rename。
 * 校验失败 ⇒ **一个字节都不写**（含不创建目录）。
 * @returns {{ok: boolean, path?: string, errors?: string[], error?: string}}
 */
function writeCard(opts) {
  const rootDir = (opts && opts.rootDir) || DEFAULT_ROOT;
  const card = opts && opts.card;
  // ★ 090277：schema **必须随 rootDir 解析**。旧实现 `validateCard(card, opts.schema)` 在未传
  //   schema 时落到 `loadSchema()`（默认根）⇒ 夹具根传进去也永远用真仓 schema 校验，
  //   「夹具与生产不同源」而判据全绿（本仓「同族实现未必同义」的同型盲区）。
  let schema = opts && opts.schema;
  if (!schema) {
    try { schema = loadSchema({ rootDir }); }
    catch (e) { return { ok: false, error: 'schema 不可读 ⇒ 无法校验（fail-closed）: ' + e.message }; }
  }
  // ★ 090294：rootDir 必须传给校验器 —— 2.0 卡的 planRef / dependsOn / originS4Ref / outcome
  //   都要按**同一落点**判路径存在；不传会让夹具用真仓校验（「同族实现未必同义」的同型盲区）。
  const v = validateCard(card, schema, { rootDir });
  if (!v.ok) return { ok: false, errors: v.errors };
  if (!isSafeTaskId(card.taskId)) return { ok: false, errors: ['taskId 非法（拒绝路径拼接）: ' + String(card.taskId)] };
  const dir = path.join(rootDir, CARD_DIR_REL);
  const fp = cardPath(rootDir, card.taskId);
  const tmp = path.join(dir, '.' + card.taskId + '.tmp-' + process.pid + '-' + (writeCard._seq = (writeCard._seq || 0) + 1));
  try {
    fs.mkdirSync(dir, { recursive: true });
    // ★ 090291（审计 P3）：fsync 落盘 —— 原 `writeFileSync` 在掉电后可能留半张卡；
    //   门禁读到的坏卡会把所有窗判红。同 fd 写 + fsync 缩小该窗口。
    const fd = fs.openSync(tmp, 'w');
    try {
      fs.writeSync(fd, JSON.stringify(card, null, 2) + '\n', null, 'utf8');
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    // Windows 杀软/并发读者可让 rename 瞬时 EPERM/EBUSY/EACCES ⇒ 有界重试（与清流写者同口径）。
    let lastErr = null;
    for (let i = 0; i < 3; i++) {
      if (i) { const sab = new Int32Array(new SharedArrayBuffer(4)); Atomics.wait(sab, 0, 0, [0, 120, 400][i]); }
      try { fs.renameSync(tmp, fp); lastErr = null; break; }
      catch (e) {
        lastErr = e;
        if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) break;
      }
    }
    if (lastErr) throw lastErr;
    return { ok: true, path: fp };
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (_) { /* 临时文件可能未创建 */ }
    return { ok: false, error: '写卡失败: ' + e.message };
  }
}

/**
 * 读卡并校验。
 * @returns {{ok: true, card: object} | {ok: false, error: string, missing: boolean}}
 *   ★ `missing` 与「坏卡」**不同形**（义务 #15）：前者是「还没写」，后者是「写了但坏了」。
 */
function readCard(opts) {
  const rootDir = (opts && opts.rootDir) || DEFAULT_ROOT;
  const taskId = opts && opts.taskId;
  if (!isSafeTaskId(taskId)) return { ok: false, missing: false, error: 'taskId 非法（拒绝路径拼接）: ' + String(taskId) };
  const fp = cardPath(rootDir, taskId);
  if (!fs.existsSync(fp)) return { ok: false, missing: true, error: '卡不存在: ' + taskId };
  let card;
  try {
    card = JSON.parse(decodeJsonBuffer(fs.readFileSync(fp), '卡文件'));
  } catch (e) {
    return { ok: false, missing: false, error: '卡不是合法 JSON: ' + e.message };
  }
  // ★ 090291（审计 P3）：与 `verify` 同口径 —— 文件名必须等于卡内 taskId，
  //   否则 `--show alias` 会打印另一张卡（而 `--check` 对该文件判红），维护者被误导。
  if (String(card && card.taskId) !== String(taskId)) {
    return { ok: false, missing: false, error: `文件名（${taskId}）与卡内 taskId（${card && card.taskId}）不一致` };
  }
  let schema = opts && opts.schema;
  if (!schema) {
    try { schema = loadSchema({ rootDir }); }
    catch (e) { return { ok: false, missing: false, error: 'schema 不可读 ⇒ 无法校验（fail-closed）: ' + e.message }; }
  }
  const v = validateCard(card, schema, { rootDir, skipOutcome: opts && opts.skipOutcome === true });
  if (!v.ok) return { ok: false, missing: false, error: '卡校验失败: ' + v.errors.join('; ') };
  return { ok: true, card };
}

/**
 * 文本判定卡 —— **由同一份 JSON 渲染**，因此结构化卡与文本卡不可能漂移（设计档 §10.5 止损线 2）。
 * 格式与 `.claude/skills/si-xiang/SKILL.md` 的固定输出一致，另加一行【委派】。
 */
function renderTextCard(card) {
  const confirm = card.reviewBy || '无';
  const cmd = card.verification && card.verification.command ? card.verification.command : '（未填）';
  return [
    `【任务判定】${card.task}`,
    `【状态】${card.s} — 结构化卡 ${card.taskId}`,
    `【委派】${card.d}`,
    `【行动】${cmd}`,
    `【需确认】${confirm}`,
  ].join('\n');
}

/**
 * 2.0 快速卡（7 行，设计 §15.8）。
 * 与 `renderTextCard` 的分工：v1.1 卡仍渲染旧 5 行（兼容一窗并行）；v2.0 卡用本函数。
 * 两处改名消灭名实不符：【行动】→【验证】（它本来就是验证命令）、【需确认】→【复查】。
 */
function renderTextCardV2(card) {
  const basis = card.basis || {};
  const anchor = (Array.isArray(basis.anchors) && basis.anchors[0]) || '（缺锚点）';
  const unknownN = Array.isArray(basis.unknowns) ? basis.unknowns.length : 0;
  const outcome = (card.expected && card.expected.outcome) || '（缺预期）';
  const cmd = (card.verification && card.verification.command) || '（未填）';
  const worst = (typeof card.killCondition === 'string' && card.killCondition)
    || (card.plan && card.plan.rollback) || '（缺最坏情况）';
  const tier = card.approval && card.approval.tier ? card.approval.tier : '（缺）';
  return [
    `【任务】${card.task}`,
    `【判定】${card.s} · ${card.d} · 审批 ${tier}`,
    `【为什么】${anchor}（未知 ${unknownN} 项）`,
    `【预期】${outcome}`,
    `【验证】${cmd}`,
    `【最坏情况】${worst}`,
    `【复查】${card.reviewBy || '无'}`,
  ].join('\n');
}

const listOrMiss = (arr) => (Array.isArray(arr) && arr.length ? arr.join('；') : '（缺）');

/**
 * 复核单（9 段，设计 §15.8）。与快速卡**同一个卡对象**渲染（禁止各写一份）。
 * @param {object} card
 * @param {{currentWindow?:string}} [opts]
 */
function renderReviewSheet(card, opts) {
  const o = opts || {};
  const parseWin = (s) => {
    const m = /(\d{5,6})/.exec(String(s || ''));
    return m ? Number(m[1]) : NaN;
  };
  const cur = Number(o.currentWindow);
  const overdue = !!card.reviewBy && Number.isFinite(cur) && parseWin(card.reviewBy) < cur;
  const b = card.basis || {};
  const e = card.expected || {};
  const p = card.plan || {};
  const a = card.approval || {};
  const approvalText = a.tier === 'A0'
    ? 'A0 · 无需批准'
    : a.tier === 'A1'
      ? `A1 · 已告知 ${a.notifiedTo || '（缺）'}`
      : `${a.tier} · ${a.approver || (Array.isArray(a.approvers) ? a.approvers.join(' / ') : '（缺）')} · 证据 ${a.evidenceRef || '（缺）'} · ${a.approvedAt || '（缺）'}`;
  const mapText = (Array.isArray(e.acceptanceMap) ? e.acceptanceMap : [])
    .map((m) => `${m.criterion} → ${m.check}`).join('；') || '（缺）';
  const revs = Array.isArray(card.revisions) ? card.revisions : [];
  return [
    `【复核单】${card.taskId}`,
    `1. 任务：${card.task}`,
    `2. 为什么这么判：锚点 ${listOrMiss(b.anchors)}；假设 ${listOrMiss(b.assumptions)}；未知 ${listOrMiss(b.unknowns)}；被否方案 ${listOrMiss(b.rejectedAlternatives)}；置信度 ${b.confidence || '（缺）'}`,
    `3. 要做什么 / 不做什么：${e.outcome || '（缺）'} / ${listOrMiss(e.nonGoals)}`,
    `4. 成功长什么样：${listOrMiss(e.successCriteria)}；验收映射 ${mapText}`,
    `5. 用什么做：策略 ${p.strategy || '（缺）'}；计划指针 ${p.planRef || '（无）'}；工具 ${Array.isArray(p.tools) && p.tools.length ? p.tools.map((t) => `${t.name}(${t.risk})`).join(' / ') : '（缺）'}；依赖 ${listOrMiss(p.dependsOn)}`,
    `6. 风险与最坏情况：影响面 ${card.blastRadius}；可逆 ${card.reversible || '（缺）'}；暴露 ${card.exposure || '（缺）'}；死因 ${card.killCondition || '（缺）'}；回滚 ${p.rollback || '（缺）'}`,
    `7. 谁批过：${approvalText}`,
    `8. 怎么验证：${(card.verification && card.verification.command) || '（缺）'} ⇒ ${(card.verification && card.verification.artifact) || '（缺）'}`,
    `9. 复查与历史：复查 ${card.reviewBy || '无'}${overdue ? '（已过期）' : ''}；修订 ${revs.length} 项（${revs.map((r) => r.action).join(' → ')}）`,
  ].join('\n');
}

/** 追加一条修订（哈希链）。返回新 entry（card.revisions 已更新）。 */
function appendRevision(card, entry) {
  const revs = Array.isArray(card.revisions) ? card.revisions : [];
  const prev = revs.length ? revs[revs.length - 1].hash : genesisPrevHash(card.taskId);
  const e = {
    at: entry.at,
    by: entry.by,
    action: entry.action,
    changes: entry.changes || {},
    prevHash: prev,
  };
  e.hash = revisionHash(e);
  revs.push(e);
  card.revisions = revs;
  return e;
}

/** 列出现有卡（供后续门禁/报告用）。目录不存在 ⇒ 返回 [] 并**出声**（不得与「零张卡」同形）。 */
function listCards(opts) {
  const rootDir = (opts && opts.rootDir) || DEFAULT_ROOT;
  const dir = path.join(rootDir, CARD_DIR_REL);
  if (!fs.existsSync(dir)) {
    console.error(`[four-symbol] 受判面不可达：${dir} ⇒ 「没有卡」不可判读（≠「尚未启用」）`);
    return [];
  }
  try {
    return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  } catch (e) {
    console.error(`[four-symbol] 受判面不可达：${dir} 不可读（${(e && (e.code || e.message)) || '未知'}）`);
    return [];
  }
}

/**
 * 门禁判据：本窗是否已有**合法**的state classification判定卡（P1-P2-01 / P8-P1-03 共用 · T3）。
 *
 * 口径（三条，缺一即判红）：
 *   ① 目录存在且至少一张 `.json`；
 *   ② **每一张**都能解析并通过 `validateCard` —— 坏卡不跳过（历史卡损坏也要判红，计划档 T3 边界）；
 *   ③ 若给 `window`（如 `090153`），至少一张合法卡的 `taskId` **以该窗号开头**（`090153-…`）。
 *
 * 诚实边界：本条判「**卡存在且结构合法**」，**不判**「卡里的 s/d 判得对不对」——
 *   后者是语义判断，本模块不冒充（设计档 §7）。故它比 `unimplemented` 强，但不是「state classification判对」的证明。
 *
 * @returns {{satisfied: boolean, reason: string, cards?: string[]}}
 */
function verify(opts) {
  const rootDir = (opts && opts.rootDir) || DEFAULT_ROOT;
  const window = opts && opts.window;
  const dir = path.join(rootDir, CARD_DIR_REL);
  let schema;
  try {
    schema = (opts && opts.schema) || loadSchema({ rootDir });
  } catch (e) {
    return { satisfied: false, reason: 'schema 不可读 ⇒ 无法校验判定卡: ' + e.message };
  }
  if (!fs.existsSync(dir)) return { satisfied: false, reason: `判定卡目录不存在（${CARD_DIR_REL}）⇒ 尚无状态分类工件` };
  // ★ 090291（审计 P2-4）：目录存在但不是目录 / 权限被拒 ⇒ 受判面不可达，不得抛栈（exit 1）。
  let files;
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  } catch (e) {
    return { satisfied: false, unavailable: true, reason: `判定卡目录不可读（${(e && (e.code || e.message)) || '未知'}）⇒ 受判面不可达（未测 ≠ 通过）` };
  }
  if (!files.length) return { satisfied: false, reason: '判定卡目录存在但零张卡 ⇒ 不得读作「已分类」' };

  // ★★ 090297 · 历史卡「工件哈希随领受戳漂移」结构性假红（机制老化）：
  //   旧实现**严格校验目录里的每一张卡**，再把结果按窗号筛。而卡里 `verificationRun.artifactHash`
  //   绑的是 `.project/data/acceptance-stamp.json` 这类**每窗重写的共享工件** ⇒ 任何新窗跑线后，
  //   历史卡的哈希必然失配 ⇒ `--check --window <本窗>` 对本仓**恒红**（实测 090294 卡）。
  //   这逼得每窗去「按新字节重跑同一命令再改写历史卡」—— 那是**抹掉历史**，不是验证。
  //   ⇒ 口径：**本窗严格校验；历史卡只做结构轻检并如实标 `historicalUnmeasured`**。
  //      「严格档只在当前开窗强制」与版本分档同一哲学（090278/090291 已立）。
  const inWindow = (win, id) => id === win || id.startsWith(win + '-');
  // 无窗号时（gate-checker 等消费方）以**当前开窗**为严格档射程；开窗不可得 ⇒ 全部严格（fail-closed）。
  let scopeWin = window ? String(window) : null;
  if (!scopeWin) {
    try { const od = currentOpenWindowDetail(rootDir); scopeWin = od && od.id ? String(od.id) : null; } catch (_) { scopeWin = null; }
  }
  // ★ 文件名**不带窗号前缀**（如 `alias.json`）无法归类 ⇒ 必须严格校验，
  //   否则「改个文件名」就能把不合规的卡挪出严格面（既有 T-B10 反例）。
  const hasWinPrefix = (name) => /^\d{5,6}(?:-|$)/.test(name);
  const scoped = scopeWin
    ? files.filter((f) => {
      const name = f.slice(0, -'.json'.length);
      return !hasWinPrefix(name) || inWindow(scopeWin, name);
    })
    : files;
  const historical = files.filter((f) => !scoped.includes(f));
  const errors = [];
  const valid = [];
  for (const f of scoped) {
    let card;
    try {
      card = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    } catch (e) {
      errors.push(`${f}: 不是合法 JSON`);
      continue;
    }
    // ★ 090295 独立审计 P2-13：校验器内部仍有文件读取（工件/来源/依赖卡）——
    //   抛栈会让 CLI 以 exit 1 收场（破坏「exit 2 = 判定未过/受判面不可达」契约），这里转成判红。
    let v;
    try { v = validateCard(card, schema, { rootDir }); } catch (e) {
      errors.push(`${f}: 校验抛错（${(e && (e.code || e.message)) || '未知'}）`);
      continue;
    }
    if (!v.ok) { errors.push(`${f}: ${v.errors.join('; ')}`); continue; }
    // ★ 对抗审计：文件名与卡内 taskId 必须一致 —— 否则改个文件名就能把任意卡「指认」成本窗卡。
    if (String(card.taskId) !== f.slice(0, -'.json'.length)) {
      errors.push(`${f}: 文件名与卡内 taskId（${card.taskId}）不一致`);
      continue;
    }
    valid.push(card);
  }
  // 历史卡：**结构面**照判（JSON/文件名=taskId/字段形状），**内容面**（随窗重写的共享工件哈希）
  //   不追溯 —— 诚实标「未测」，不冒充也不制造假红（090297 机制老化）。
  const historicalErrors = [];
  for (const f of historical) {
    let c;
    try { c = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (_) { historicalErrors.push(`${f}: 不是合法 JSON`); continue; }
    if (String(c.taskId) !== f.slice(0, -'.json'.length)) { historicalErrors.push(`${f}: 文件名与 taskId 不一致`); continue; }
    let v;
    try { v = validateCard(c, schema, { rootDir, historical: true }); } catch (e) {
      historicalErrors.push(`${f}: 校验抛错（${(e && (e.code || e.message)) || '未知'}）`); continue;
    }
    if (!v.ok) { historicalErrors.push(`${f}: ${v.errors.join('; ')}`); continue; }
    valid.push(c);
  }
  const historicalInfo = { count: historical.length, errors: historicalErrors, strictSkipped: true };
  if (errors.length) return { satisfied: false, reason: '判定卡校验未过 ⇒ ' + errors.join(' | '), cards: scoped, historical: historicalInfo };
  if (historicalErrors.length) {
    return { satisfied: false, reason: '历史判定卡结构面校验未过（不追溯内容面，但结构坏了必须出声）⇒ ' + historicalErrors.join(' | '), cards: scoped, historical: historicalInfo };
  }
  if (!valid.length) return { satisfied: false, reason: `无本窗（${window || '任意窗'}）合法判定卡`, cards: scoped, historical: historicalInfo };

  // ★ 对抗审计：`startsWith(window)` 让 `0901530-x` 冒充 `090153` ⇒ 改为「窗号本身」或「窗号 + `-`」。
  // ★★ 090153 第二轮订正：无窗号时**不再硬判红**，也**不再静默放行** ——
  //   产品册状态常常没有 `lastWindow`（`P1→P2` 按册求值时是正常形态），而「无状态产品」是
  //   既有的降级场景（`extreme-gate-wiring` T3：不误报失败）。硬判红会把这两种正常形态变成假红。
  //   ⇒ 降级为「至少一张合法卡」，但**显式回传 `windowScoped:false` 并出声**，
  //     门禁侧据此打警告；「没有任何合法卡」仍判红（fail-closed 的底线不动）。
  // （`inWindow` 已在 090297 的窗口分档处定义；同一口径，不重复声明。）

  // ★★ 090279（P551）：「开窗卡须 currentVersion」**不得**只在有窗号时生效。
  //   【它治什么】原实现把该判定放在 `if (!window)` 早退**之后** ⇒ gate-checker 在
  //   `boundary` 抛错 / 无 `lastWindow` 时传 `window: null`，直接走「任意合法卡」分支
  //   ⇒ 手写一张 `schemaVersion: 1.0` 的卡即可绕过 P548 与 090278 的版本要求
  //   （「同一事实两个口径」：有窗号时判、无窗号时不判）。
  //   【为什么可以在无窗号时判】窗号**不必来自 state** —— 当前开窗的真源是
  //   边界册最后一条的 `nextWindow`（`currentOpenWindow`），与调用方给不给 window 无关。
  //   【边界】只判**属于当前开窗**的卡（历史卡不追溯，同 090278 订正）；开窗读不到 ⇒
  //   不做该判定并**出声**（义务 #15：未测不得与「已核」同形）。
  const openDetail = currentOpenWindowDetail(rootDir);
  const openWin = openDetail.id;
  const openNote = openWin === null
    ? `｜⚠️ 当前开窗读不到（${openDetail.error}）⇒「开窗卡须 currentVersion」本条**未测**（未测 ≠ 通过）`
    : '';
  // ★ 090294（T7 · 双轨期）：开窗卡的版本规则从「须 = currentVersion」改为「须 ∈ acceptedVersions」。
  //   为什么要改：T7–T13 期间默认仍产 1.1，但 `--profile 2.0` 的卡合法 —— 若仍按单一 currentVersion
  //   判，2.0 卡会被**自己的门禁**判红。收紧语义不变：1.0 仍不在接受集内（不放宽），未知版本更不行。
  const acceptedVersions = Array.isArray(schema.acceptedVersions) && schema.acceptedVersions.length
    ? schema.acceptedVersions
    : (schema.currentVersion ? [schema.currentVersion] : []);
  /** 版本判定：返回失败原因或 null。 */
  const versionFail = (scope, label) => {
    if (!acceptedVersions.length) return null;
    const stale = scope.filter((c) => !acceptedVersions.includes(c.schemaVersion));
    if (!stale.length) return null;
    return `${label}（${openWin || '?'}）的判定卡须为 currentVersion（acceptedVersions=${acceptedVersions.join('/')}）`
      + '（分档校验不得用来绕开新规则）；不合: '
      + stale.map((c) => `${c.taskId}(schemaVersion=${c.schemaVersion})`).join(', ');
  };

  if (!window) {
    // 降级路径：收窄不到「本窗」，但**属于当前开窗**的卡仍受版本要求约束。
    const openCards = openWin === null ? [] : valid.filter((c) => inWindow(String(openWin), String(c.taskId)));
    const fail = openWin === null ? null : versionFail(openCards, '当前开窗');
    if (fail) return { satisfied: false, windowScoped: false, verifiedFully: false, reason: fail, cards: files };
    return {
      satisfied: true,
      windowScoped: false,
      verifiedFully: openWin !== null || !acceptedVersions.length,
      openWindow: openWin,
      reason: `未提供窗号（state 不可读或无 lastWindow）⇒ 只能判「任意合法卡 ${valid.length} 张」，未收窄到本窗${openNote}`,
      cards: files,
    };
  }
  const hit = valid.filter((c) => inWindow(String(window), String(c.taskId)));
  if (!hit.length) {
    return { satisfied: false, verifiedFully: false, reason: `本窗（${window}）无判定卡；现有卡: ${valid.map((c) => c.taskId).join(', ')}`, cards: files };
  }
  // ★★ 090278/090279：**当前开窗的卡必须是 currentVersion** —— 收口「手写一张 1.0 卡绕过 P548」。
  //   · 历史窗不追溯（只对**当前开窗**的卡判定）；
  //   · ★★ 090291（审计 P1）：**查询窗与边界册开窗不一致时不得整段跳过** ——
  //     原实现 `Number(window)===Number(openWin)` 才判 ⇒ state 窗号领先/滞后于边界册时，
  //     手写一张旧版本卡即可绕过。现对**两个窗号（查询窗 ∪ 当前开窗）的卡并集**判版本。
  if (acceptedVersions.length && openWin === null) {
    // 义务 #15：开窗不可核验 ⇒ 该判定「未测」，**不得**以 satisfied:true 冒充已核。
    return {
      satisfied: false, windowScoped: true, verifiedFully: false, openWindow: null,
      reason: `当前开窗不可核验（${openDetail.error}）⇒「开窗卡须 currentVersion」本条**未测**（未测 ≠ 通过）；补救：先修边界账`,
      cards: files,
    };
  }
  if (acceptedVersions.length) {
    // 版本判定射程：
    //   · 查询窗 = 当前开窗 ⇒ 判该窗；
    //   · 查询窗**领先**当前开窗（state 已推进、边界册滞后）⇒ 两窗并集都判（不能让领先窗的旧卡绕开）；
    //   · 查询窗**落后**当前开窗（查历史窗）⇒ 只判当前开窗，历史卡不追溯（090278 口径）。
    const qn = Number(window), on = Number(openWin);
    const ahead = Number.isFinite(qn) && Number.isFinite(on) && qn > on;
    const scope = ahead
      ? valid.filter((c) => inWindow(String(window), String(c.taskId)) || inWindow(String(openWin), String(c.taskId)))
      : valid.filter((c) => inWindow(String(openWin), String(c.taskId)));
    const fail = versionFail(scope, '当前开窗');
    if (fail) return { satisfied: false, windowScoped: true, verifiedFully: true, openWindow: openWin, reason: fail, cards: files };
    // ★★ 090291（审计 P1 · 人判到期）：`reviewBy` 的窗号是**复查到期窗**。当前开窗已超过它
    //   而卡片仍依赖人判 ⇒ 「人判过的 unknown」不得永久免检（义务 #21 的同族）。
    const curWin = Number(openWin);
    const overdue = scope.filter((c) => {
      if (!c.reviewBy) return false;
      const m = /(\d{5,6})/.exec(String(c.reviewBy));
      return m && Number(m[1]) < curWin;
    });
    if (overdue.length) {
      return {
        satisfied: false, windowScoped: true, verifiedFully: true, openWindow: openWin,
        reason: `人判复查已到期（reviewBy 窗号早于当前开窗 ${openWin}）⇒ 须续期或重新判定: `
          + overdue.map((c) => `${c.taskId}(${c.reviewBy})`).join(', '),
        cards: files,
      };
    }
  }
  const mismatchNote = (openWin !== null && String(openWin) !== String(window))
    ? `｜⚠️ 查询窗 ${window} ≠ 边界册开窗 ${openWin}（两源不一致；版本判定已按两窗并集执行）`
    : '';
  return {
    satisfied: true, windowScoped: true, verifiedFully: true, openWindow: openWin,
    historical: historicalInfo,
    reason: `合法判定卡 ${valid.length} 张（本窗 ${window}: ${hit.map((c) => c.taskId).join(', ')}）${mismatchNote}${openNote}`
      + (historical.length ? `｜历史卡 ${historical.length} 张只做轻检（工件哈希随共享工件漂移，不追溯：未测 ≠ 通过）` : ''),
    cards: files,
  };
}

module.exports = {
  loadSchema, validateCard, validateCardV1, validateCardV2, checkContract,
  writeCard, readCard, renderTextCard, renderTextCardV2, renderReviewSheet,
  listCards, verify, verifyAuthorized, contractCloseout, makeEvidenceResolver,
  appendRevision, canonicalJson, revisionHash, genesisPrevHash,
  currentOpenWindowDetail, decodeJsonBuffer, CARD_DIR_REL, SCHEMA_REL,
};
