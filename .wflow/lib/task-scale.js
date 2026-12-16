'use strict';
/**
 * 任务尺度判定（SV · Scale Vector）· 判定树（P268 · T2 · 090153）
 * ═══════════════════════════════════════════════════════════════════════════
 * 【它回答什么】「这个任务应该被做成多大？」—— 输出 D0-D3 委派档，**不判state classification**（state classification是输入）。
 *   设计档 §6.1；合法组合表与默认档**真读** `.project/data/four-symbol-schema.json`，
 *   本模块**不硬编码**（判据 N1/N2 用注入 schema 证明这一点）。
 *
 * 【判定边界】不读环境、不写文件、不改入参；同输入 + 同一 schema ⇒ 逐字节相同（T19）。
 *   ⚠️ 严格说它**不是**数学意义的纯函数：schema 经 `opts.schema` 注入，缺省时由
 *   `four-symbol-card.loadSchema` 读盘（090153 对抗审计指出原自述过宽，已订正；
 *   090277 起该函数**不再缓存** —— 见 four-symbol-card.js::loadSchema 的注释）。
 *   落盘部分在 `four-symbol-card.js`；本模块只产出**已过校验**的卡对象。
 *
 * 【诚实边界（不可机判的输入不在这里猜）】
 *   `goalAction` / `crossDomain` / `withinBoundary` / `deltaF` 都是**调用方给的事实**：
 *   本模块不做语义推断，也不给它们编探针（设计档 §7）。缺省时按最保守方向处理，并**出声**。
 *   · `withinBoundary` 缺省（undefined）⇒ 视为「未证明在边界内」⇒ D2 降 D1（文档N：不得越界承诺）。
 *   · 三闸缺省/unknown ⇒ 一律**不作为 yes**（义务 #15：没判 ≠ 通过）。
 *
 * 【成本闸（deltaF）】`deltaF >= 0` ⇒ 退一档（设计档 §6.1 `degrade`）。退档顺序：
 *   先去 D3 修饰符 → D2→D1 → D1→D0；随后**再抬回该state classification的最低合法档**（S2/S3 不能落 D0）。
 *
 * 【△ 组合的 rationale】设计档 §5.2 要求「合法但须显式说明理由」。
 *   本模块接受 `task.rationale` / `info.rationale`；缺省时**按判定事实自动写出一条可复核的理由**
 *   （写明是哪个事实触发了 △），而不是静默取用 —— 该理由随卡落盘、可被下一窗审。
 *
 * 【义务自照】
 *   #1③ 会红 —— T18 用注入 schema 让组合表判非法 ⇒ 当场 BLOCK；
 *   #5  不读 env（T20 真读源码）；#15 INVALID 与 BLOCK 不同形；#19 负控制 N1/N2/N3。
 * ═══════════════════════════════════════════════════════════════════════════
 */
const C = require('./four-symbol-card.js');

const SYMBOLS = ['S1', 'S2', 'S3', 'S4'];
/**
 * 每个state classification的最低合法档（设计档 §5.2：S2/S3 不得落 D0）。
 * ★ 090277：**真源移到 schema.minDelegation** —— 此前硬编码在这里，与 `legalBySymbol` 构成
 *   两份真源：只改组合表时，FLOOR 仍把该组合抬回去，两处说相反的话而无人报错。
 *   ⇒ 本模块不再保留任何硬编码档位；schema 缺该字段 ⇒ 当场 INVALID（不猜）。
 */
const ORDER = { D0: 0, D1: 1, D2: 2 };
const GATE_KEYS = ['rawSource', 'expertTool', 'externalJudge'];
/**
 * 入参白名单（★ 090277）。
 * 旧实现只读这些键、其余**静默忽略** ⇒ 拼错一个字母即 fail-open：
 *   `goal_action` 拼错 ⇒ 不抬升（少做）；`delta_f` 拼错 ⇒ 成本闸不生效（该降不降）。
 * 这与 `validateCard` 拒绝未知顶层字段是同一原则（义务 #11 第 9 类：字段不得悄悄分叉）。
 */
const TASK_KEYS = ['taskId', 'task', 'budget', 'blastRadius', 'verification', 'killCondition', 'humanJudged', 'reviewBy', 'rationale'];
const INFO_KEYS = ['s', 'goalAction', 'gates', 'crossDomain', 'withinBoundary', 'deltaF', 'rationale'];
/**
 * 嵌套白名单（★ 090277 对抗审计 F1）：顶层白名单挡不住子对象里拼错的键 ——
 *   `normGates` 只挑三个键重建、`crossDomain` 只读三要素 ⇒ 拼错的键被**静默丢弃**，
 *   而缺的那个正确闸降为 `unknown`。那正是「拼错静默降级」，比顶层更危险（它看起来像没判）。
 */
const CROSS_DOMAIN_KEYS = ['roles', 'methods', 'outputs'];

const isNonEmptyStr = (v) => typeof v === 'string' && v.trim().length > 0;
const nonEmptyArr = (v) => Array.isArray(v) && v.length > 0 && v.every(isNonEmptyStr);

/** 归一化三闸：缺省/非法取值一律降为 `unknown`（不得当作 yes）。 */
function normGates(g) {
  const out = {};
  for (const k of GATE_KEYS) {
    const v = g && g[k];
    out[k] = v === 'yes' || v === 'no' ? v : 'unknown';
  }
  return out;
}

const gatesAllPass = (g) => GATE_KEYS.every((k) => g[k] === 'yes');

/** 组合字符串：base + D3 修饰符（D0+D3 记作 D3，与设计档 §5.1 的档位名一致）。 */
function formatD(base, d3) {
  if (!d3) return base;
  return base === 'D0' ? 'D3' : base + '+D3';
}

/** 成本闸退一档（设计档 §6.1 `degrade`）。 */
function degrade(base, d3) {
  if (d3) return { base, d3: false };           // 先去最贵的修饰符
  if (base === 'D2') return { base: 'D1', d3: false };
  if (base === 'D1') return { base: 'D0', d3: false };
  return { base, d3: false };
}

/** △ 组合缺省理由（写明是什么事实触发了 △，使该取值可被复核）。 */
function deriveRationale(s, d, info, notes) {
  if (String(d).includes('D3')) {
    const cd = info.crossDomain || {};
    return `△ ${s}×${d}：射程扩展（角色 ${cd.roles.join('/')}；方法 ${cd.methods.join('/')}；产出 ${cd.outputs.join('/')}）`;
  }
  if (s === 'S3' && d === 'D1') return '△ S3×D1：需求不确定，先以最小原型验证（S3 最低合法档）';
  return `△ ${s}×${d}：${notes.length ? notes.join('；') : '由判定树自动标注，待下窗复核'}`;
}

/**
 * 判定并产卡。
 * @param {object} task - {taskId, task, budget, blastRadius, verification, killCondition, humanJudged, reviewBy?, rationale?}
 * @param {object} info - {s, goalAction, gates, crossDomain, withinBoundary, deltaF, rationale?}
 * @param {object} [opts] - {schema, rootDir}（schema 仅供注入对照，生产调用方不传）
 * @returns {{status:'OK', spec:object, notes:string[]}
 *          |{status:'HUMAN_OVERRIDE', reason:string}
 *          |{status:'BLOCK', reason:string, s:string, d:string}
 *          |{status:'INVALID', errors:string[]}}
 */
function delegate(task, info, opts) {
  const schema = (opts && opts.schema) || C.loadSchema(opts || {});
  const notes = [];

  // ── 0. 未知入参键 ⇒ INVALID（★ 090277：拼错不得静默降级 —— 见 TASK_KEYS/INFO_KEYS 注释）──
  const unknownKeys = (obj, allowed, what) => (
    obj && typeof obj === 'object'
      ? Object.keys(obj).filter((k) => !allowed.includes(k)).map((k) => `${what}.${k}`)
      : []
  );
  const unknown = [
    ...unknownKeys(task, TASK_KEYS, 'task'),
    ...unknownKeys(info, INFO_KEYS, 'info'),
    // ★ 对抗审计 F1：嵌套面同样封闭（否则拼错的闸名会被静默当成「没判」）
    ...unknownKeys(info && info.gates, GATE_KEYS, 'info.gates'),
    ...unknownKeys(info && info.crossDomain, CROSS_DOMAIN_KEYS, 'info.crossDomain'),
  ];
  if (unknown.length) {
    return { status: 'INVALID', errors: [`未知入参键: ${unknown.join(', ')}（拼错会被静默忽略 ⇒ 一律拒绝；允许: task[${TASK_KEYS.join('/')}] · info[${INFO_KEYS.join('/')}]）`] };
  }

  // ── 0. 入参类型（★ 090153 对抗审计：原先把 `"true"` / `"0"` 静默当成未提供 ⇒ fail-open） ──
  if (info && info.goalAction !== undefined && typeof info.goalAction !== 'boolean') {
    return { status: 'INVALID', errors: ['goalAction 须是布尔值（收到 ' + typeof info.goalAction + '）'] };
  }
  if (info && info.withinBoundary !== undefined && typeof info.withinBoundary !== 'boolean') {
    return { status: 'INVALID', errors: ['withinBoundary 须是布尔值（收到 ' + typeof info.withinBoundary + '）'] };
  }
  if (info && info.deltaF !== undefined && !(typeof info.deltaF === 'number' && Number.isFinite(info.deltaF))) {
    return { status: 'INVALID', errors: ['deltaF 须是有限数值（不传 ≠ 0；收到 ' + typeof info.deltaF + '）'] };
  }

  // ── 0'. 三闸**取值**白名单（★ 090278 本窗真跑抓到） ─────────────────────────
  //   B14 只封闭了**键**：值写成 `'Yes'` / `true` 时，`normGates` 的默认分支会把它
  //   **静默降成 unknown** ⇒ 调用方以为「判了 yes」，卡上却是「没判」（同一形态换了逃逸点）。
  //   `unknown` 是合法的「没判」，但**拼错不等于没判**：前者可解释，后者必须出声。
  // ★★ 090278 对抗审计 F1（**成立，当窗修**）：取值枚举**必须从 schema 读**，不得硬编码 ——
  //   首版写了 `const GATE_VALUES = ['yes','no','unknown']`，正是本提交在 090277 替 `minDelegation`
  //   刚消掉的那种「两份真源」：schema 若演化（如加 `partial`），`delegate` 会误判 INVALID
  //   而 `validateCard` 判 ok（审计实测）。现改为：缺枚举 ⇒ INVALID（fail-closed，不猜）。
  const gateEnumOf = (k) => {
    const g = (((schema.fields || {}).gates || {}).props || {})[k];
    return g && Array.isArray(g.values) ? g.values : null;
  };
  if (info && info.gates !== undefined && info.gates !== null) {
    // ★ 对抗审计 F1 第二条：`typeof === 'object'` 挡不住 `new Boolean(true)` / `new Date()` / `new Map()`
    //   —— 它们 Object.keys 为空 ⇒ 逐键全 undefined ⇒ 静默产卡「三闸都没判」（拼错 ≠ 没判的残留逃逸点）。
    //   ⇒ 只接受**纯对象**（原型为 Object.prototype 或 null）。
    const proto = typeof info.gates === 'object' ? Object.getPrototypeOf(info.gates) : undefined;
    if (typeof info.gates !== 'object' || Array.isArray(info.gates) || (proto !== Object.prototype && proto !== null)) {
      return { status: 'INVALID', errors: ['gates 须是**纯对象**（含 rawSource / expertTool / externalJudge）'] };
    }
    for (const k of GATE_KEYS) {
      const allowed = gateEnumOf(k);
      if (!allowed) {
        return { status: 'INVALID', errors: [`schema 缺 gates.${k} 的取值枚举（fail-closed：不猜合法值）`] };
      }
      const v = info.gates[k];
      if (v !== undefined && !allowed.includes(v)) {
        return { status: 'INVALID', errors: [`info.gates.${k} 取值非法: ${JSON.stringify(v)}（允许 ${allowed.join(' / ')}；不得静默降级）`] };
      }
    }
  }

  // ── 1. state classification：缺失或不可判 ⇒ HUMAN_OVERRIDE（不猜） ─────────────────────────
  if (!info || !SYMBOLS.includes(info.s)) {
    return { status: 'HUMAN_OVERRIDE', reason: '四象不可判（info 缺失或 s 不在 S1-S4）⇒ 铁律6：不猜，找清风细雨/文档确认' };
  }
  const s = info.s;
  if (s === 'S4') {
    return { status: 'HUMAN_OVERRIDE', reason: 'S4 不确定未知 ⇒ 任何委派档都不合法，须 HUMAN_OVERRIDE（铁律6）' };
  }

  // ── 2. 默认档 + 最低合法档（两者都读 schema） ──────────────────────────────
  const FLOOR = schema.minDelegation;
  if (!FLOOR || ORDER[FLOOR[s]] === undefined) {
    return { status: 'INVALID', errors: [`schema.minDelegation 缺 ${s} 的最低合法档（fail-closed：不猜默认档）`] };
  }
  let base = (schema.defaults && schema.defaults.d) || 'D0';
  let d3 = false;
  if (ORDER[base] === undefined) return { status: 'INVALID', errors: ['schema.defaults.d 非法: ' + base] };
  // ★★ 090278：**闸是下限，不是偏好**。此处记下「本次判定的真实下限」——
  //   `FLOOR[s]`（state classification下限）与「三闸下限」取高者。修复前成本闸只抬回 `FLOOR[s]`，
  //   实测 S1 三闸全 no + deltaF≥0 ⇒ 落到 D0，而 notes 同时写「三闸未全过 ⇒ 至少 D1」
  //   与「退到 D0」（自相矛盾，且违反了闸的语义）。
  let floor = FLOOR[s];
  if (ORDER[base] < ORDER[FLOOR[s]]) {
    notes.push(`最低合法档：${s} 不得落 ${base} ⇒ 抬到 ${FLOOR[s]}`);
    base = FLOOR[s];
  }

  // ── 3. 三闸缺一 ⇒ 深化 ───────────────────────────────────────────────────
  const gates = normGates(info.gates);
  if (!gatesAllPass(gates)) {
    if (ORDER[floor] < ORDER.D1) floor = 'D1';
    if (ORDER[base] < ORDER.D1) {
      notes.push('三闸未全过 ⇒ 至少 D1（深化）');
      base = 'D1';
    }
  }

  // ── 4. 目标停在动作层 ⇒ 抬升 ──────────────────────────────────────────────
  if (info.goalAction === true && ORDER[base] < ORDER.D2) {
    notes.push('目标停在动作层 ⇒ D2（抬升）');
    base = 'D2';
  }

  // ── 5. 跨域 ⇒ 射程（D3 修饰符；三要素缺一即 INVALID） ─────────────────────
  if (info.crossDomain) {
    const cd = info.crossDomain;
    if (!nonEmptyArr(cd.roles) || !nonEmptyArr(cd.methods) || !nonEmptyArr(cd.outputs)) {
      return { status: 'INVALID', errors: ['D3 须同时给出 角色/方法/预期产出（三者缺一不合法，设计档 §6.4）'] };
    }
    d3 = true;
    notes.push('跨域需求 ⇒ 追加 D3 修饰符');
  }

  // ── 6. 能力边界闸：D2 越界降 D1（只降海拔，不剥夺射程） ────────────────────
  if (base === 'D2' && info.withinBoundary !== true) {
    notes.push('D2 未证明在文档N 能力边界内 ⇒ 降 D1（不得越界承诺）');
    base = 'D1';
  }

  // ── 7. 预算闸：D3 需 ≥2 个执行体；不足则去掉修饰符（不静默保留） ───────────
  if (d3) {
    const agents = task && task.budget && task.budget.agents;
    if (!(Number.isInteger(agents) && agents >= 2)) {
      d3 = false;
      notes.push('预算 agents < 2 ⇒ 移除 D3（资源约束，本机 4 核，设计档 §6.4）');
    }
  }

  // ── 8. 成本闸：delta_F >= 0 ⇒ 退一档，再抬回**本次判定的下限**（state classification下限 ∧ 三闸下限） ──
  //   ★ 090278：修复前这里只抬回 `FLOOR[s]`，于是成本闸能越过「三闸未全过 ⇒ 至少 D1」
  //     这条闸（实测落到 D0，notes 自相矛盾）。闸是下限 ⇒ 不允许被成本退档压穿。
  //   ★★ 090279（P549）：**抬回下限同样不得越过硬闸**。
  //     形态（090279 本窗真跑，注入 schema `minDelegation.S1='D2'` + `withinBoundary:false` + `deltaF:0`）：
  //       步骤 6 因边界闸把 D2 降成 D1，步骤 8 退档后**又抬回 floor=D2**
  //       ⇒ 卡上是 D2，而 `withinBoundary` 从未被证明 —— 成本闸把「能力边界闸」的否给撤销了。
  //     ⇒ 抬回只在**退档前就已经达到下限**时成立（此时 floor ≤ 退档前的档位，不会凭空拔高）。
  //       退档前就已低于下限（= 某个降档步骤压穿了下限）⇒ 不在此处「修复」，交给步骤 9 的不变量
  //       判 BLOCK —— 那种冲突只能人来解（补边界证明或拆任务），不得由偏好类的成本闸代答。
  if (typeof info.deltaF === 'number' && Number.isFinite(info.deltaF) && info.deltaF >= 0) {
    const before = formatD(base, d3);
    const meetsFloorBefore = ORDER[base] >= ORDER[floor];
    ({ base, d3 } = degrade(base, d3));
    if (meetsFloorBefore && ORDER[base] < ORDER[floor]) base = floor;
    const after = formatD(base, d3);
    notes.push(after === before
      ? `成本闸：delta_F=${info.deltaF} ≥ 0 ⇒ 拟退档，但被下限（${floor}）挡回，维持 ${after}`
      : `成本闸：delta_F=${info.deltaF} ≥ 0 ⇒ ${before} 退到 ${after}`);
  }

  // ── 8'. 下限不变量（★ 090279 · P549）：**任何**降档步骤都不得压穿本次判定的下限 ──
  //   【它治什么】`floor`（state classification下限 ∧ 三闸下限）此前**只被步骤 8（成本闸）消费**；
  //     步骤 6（D2 → D1：能力边界闸）从不看它 ⇒ 若 schema 给 S1–S3 声明 D2 下限，
  //     判定树会**产出一张低于自己声明下限的卡**，而 notes 还写着「不得落 D0 ⇒ 抬到 D2」。
  //     本窗真跑实证：注入 `minDelegation.S1='D2'` + `withinBoundary:false` ⇒ `status:'OK', d:'D1'`。
  //   【为什么是 BLOCK 而不是「再抬回下限」】冲突的双方都是**硬约束**：
  //     · 下限（schema 声明的「这类任务最少做到多深」）
  //     · 能力边界闸（文档N：D2 须已证明在边界内，不得越界承诺）
  //     硬抬回下限 = 越界承诺；静默降档 = 违反声明。⇒ 二者都不许代答 ⇒ BLOCK，交人判
  //     （补边界证明，或把任务拆到能在下限内交付）。与「成本闸抬回下限」的差别就在这里：
  //     成本是**偏好**（退档不影响正确性），边界是**闸**。
  if (ORDER[base] < ORDER[floor]) {
    const at = formatD(base, d3);
    return {
      status: 'BLOCK',
      reason: `降档压穿下限：${s} 的最低合法档 / 闸下限 = ${floor}，而判定树最终落到 ${at}`
        + '（典型成因：「D2 未证明在文档N 能力边界内 ⇒ 降 D1」）。'
        + '下限与边界闸都是硬约束，不得静默二选一 ⇒ 须人判：补边界证明（withinBoundary=true）或把任务拆到下限内可交付',
      s,
      d: at,
    };
  }

  // ── 9. 组合表定案：illegal ⇒ BLOCK；conditional ⇒ 补 rationale ───────────
  const d = formatD(base, d3);
  const row = (schema.legalBySymbol || {})[s];
  if (!row) return { status: 'INVALID', errors: [`schema.legalBySymbol 缺 ${s} 行`] };
  const status = row[d];
  if (status === undefined) return { status: 'INVALID', errors: [`schema.legalBySymbol 缺 ${s}×${d} 格`] };
  if (status === 'illegal') return { status: 'BLOCK', reason: `非法组合 ${s}×${d} ⇒ 降档或阻断（设计档 §5.2）`, s, d };

  const rationale = isNonEmptyStr(task && task.rationale)
    ? task.rationale
    : isNonEmptyStr(info.rationale)
      ? info.rationale
      : status === 'conditional' ? deriveRationale(s, d, info, notes) : undefined;

  // ── 10. 产卡（最后统一过 validateCard：宁可直接拒绝，也不返回半张卡） ─────
  const spec = {
    // ★ 090278：一律产出 currentVersion —— 分档校验（历史卡不追溯）不得成为「新卡自报旧版本」的绕行口。
    schemaVersion: schema.currentVersion || '1.0',
    taskId: task && task.taskId,
    task: task && task.task,
    s,
    d,
    budget: task && task.budget,
    gates,
    blastRadius: task && task.blastRadius,
    verification: task && task.verification,
    killCondition: task && task.killCondition,
    humanJudged: (task && task.humanJudged) || [],
  };
  if (task && task.reviewBy) spec.reviewBy = task.reviewBy;
  if (rationale) spec.rationale = rationale;
  if (typeof info.deltaF === 'number' && Number.isFinite(info.deltaF)) spec.deltaF = info.deltaF;
  // ★ 090277：判定依据**随卡落盘**。此前 `notes` 只随返回值返回、命令层丢弃
  //   ⇒ 「为什么是 D1」在卡里查不到，下一窗只能重跑复现。空则**不写**（空串不得冒充依据）。
  if (notes.length) spec.notes = notes.join('；');

  const v = C.validateCard(spec, schema);
  if (!v.ok) return { status: 'INVALID', errors: v.errors };

  // ── 11. 2.0 契约卡（T7/T8 · 090294）───────────────────────────────────────
  //   设计 §15.5：delegate2 = delegate1（判定树一字不改）+ assemble2（补契约）+ 分档 + 校验。
  //   ★★ 090295 · D-20 裁决（R-090295-01）：**默认档翻为 2.0**（T13 + 本窗试点后由the project owner裁定）。
  //     `--profile 1.1` 仍可用（历史卡/显式回退），但不再是默认 —— 默认产 1.1 会让高风险任务
  //     天然逃过审批与 ⑧c（090295 独立审计 P2-4），这是翻默认的直接理由。
  const profile = (opts && opts.profile) || '2.0';
  if (profile === '1.1') return { status: 'OK', spec, notes };
  if (profile !== '2.0') return { status: 'INVALID', errors: [`未知 profile: ${JSON.stringify(profile)}（只认 1.1 / 2.0）`] };

  const contract = opts && opts.contract;
  if (!contract || typeof contract !== 'object' || Array.isArray(contract)) {
    return {
      status: 'INVALID',
      errors: ['默认档已是 2.0 ⇒ 任务文件须提供 contract 块（author/basis/expected/plan/reversible/exposure/withinBoundary）；'
        + '确需低版本可显式 --profile 1.1（历史/回退，不参与审批与 ⑧c）'],
    };
  }
  // ★ 090294：契约块同样封闭 —— 拼错一个键不得被静默丢弃（否则风险字段缺席却「看起来给过」）。
  const CONTRACT_KEYS = ['createdAt', 'author', 'basis', 'reversible', 'exposure', 'withinBoundary',
    'expected', 'plan', 'originS4', 'originS4Ref', 'notifiedTo'];
  const unknownContract = Object.keys(contract).filter((k) => !CONTRACT_KEYS.includes(k));
  if (unknownContract.length) {
    return { status: 'INVALID', errors: [`contract 含未知键: ${unknownContract.join(', ')}（允许: ${CONTRACT_KEYS.join(' / ')}）`] };
  }
  // ★★ 090294 二次验证 P2：`withinBoundary` 在判定树（info）与卡（contract）各有一个来源。
  //   两者不一致 ⇒ 同一事实两处说法。例：info=true 让 d 保 D2，而 contract=false 让卡落 A2
  //   ⇒ 卡上写着「不在边界内」却按「在边界内」判了档。现要求逐值一致（info 缺省按 false）。
  {
    const infoBoundary = info.withinBoundary === true;
    if (contract.withinBoundary !== infoBoundary) {
      return { status: 'INVALID', errors: [
        `withinBoundary 两处不一致：info=${JSON.stringify(info.withinBoundary)} / contract=${JSON.stringify(contract.withinBoundary)}`
        + '（判定树与卡必须同源；判定树把缺省视为 false）',
      ] };
    }
  }
  const rootDir = (opts && opts.rootDir) || undefined;
  const nowIso = (opts && opts.now) || new Date().toISOString();
  const author = contract.author;
  if (!author || typeof author !== 'object' || !author.id) {
    return { status: 'INVALID', errors: ['contract.author 必填（{kind,id}；审批分离职责的基线）'] };
  }
  const createdAt = contract.createdAt || nowIso;
  // 公共字段沿用 1.x 判定结果；契约字段只从 contract 取（不猜、不补语义）。
  const card = {
    schemaVersion: '2.0',
    taskId: spec.taskId,
    task: spec.task,
    s: spec.s,
    d: spec.d,
    createdAt,
    author,
    basis: contract.basis,
    gates: spec.gates,
    blastRadius: spec.blastRadius,
    reversible: contract.reversible,
    exposure: contract.exposure,
    withinBoundary: contract.withinBoundary,
    expected: contract.expected,
    plan: contract.plan,
    budget: spec.budget,
    verification: spec.verification,
    killCondition: spec.killCondition,
    humanJudged: spec.humanJudged,
    revisions: [],
  };
  if (contract.originS4 !== undefined) card.originS4 = contract.originS4;
  if (contract.originS4Ref !== undefined) card.originS4Ref = contract.originS4Ref;
  if (spec.reviewBy) card.reviewBy = spec.reviewBy;
  if (spec.rationale) card.rationale = spec.rationale;
  if (typeof spec.deltaF === 'number') card.deltaF = spec.deltaF;
  if (spec.notes) card.notes = spec.notes;

  const A = require('./approval-tier.js');
  const tier = A.approvalTier(card);
  card.approval = { tier, required: A.tierRequiresApproval(tier) };
  if (tier === 'A1' && typeof contract.notifiedTo === 'string' && contract.notifiedTo.trim()) {
    card.approval.notifiedTo = contract.notifiedTo;
  }
  // 初始 judge 修订（哈希链首项）
  const judge = {
    at: createdAt,
    by: String(author.id),
    action: 'judge',
    changes: { s: card.s, d: card.d, tier },
    prevHash: C.genesisPrevHash(card.taskId),
  };
  judge.hash = C.revisionHash(judge);
  card.revisions = [judge];

  const v2 = C.validateCardV2(card, schema, { rootDir });
  if (!v2.ok) return { status: 'INVALID', errors: v2.errors };

  const st = A.approvalStatus(card, { nowMs: (opts && opts.nowMs) || Date.now(), expiryDays: (schema.versions['2.0'] || {}).approvalExpiryDays });
  if (st.required && !st.approved) {
    // ★ 卡是「判定」，不是「授权」：先返回卡，由调用方落盘，再以 NEEDS_APPROVAL/exit 4 退出。
    return { status: 'NEEDS_APPROVAL', spec: card, notes, approval: st };
  }
  return { status: 'OK', spec: card, notes, approval: st };
}

module.exports = { delegate, SYMBOLS, formatD, degrade, normGates };
