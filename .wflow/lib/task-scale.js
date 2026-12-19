'use strict';
   
                                                     
                                                                              
                                                        
                                                                    
                                            
  
                                                     
                                                         
                                                             
                                                                   
                                                    
  
                       
                                                                              
                                                    
                                                                        
                                                    
  
                                                             
                                                                
  
                                            
                                                                       
                                              
  
         
                                                 
                                                                   
                                                                              
   
const C = require('./four-symbol-card.js');

const SYMBOLS = ['S1', 'S2', 'S3', 'S4'];
   
                                     
                                                                          
                                             
                                                   
   
const ORDER = { D0: 0, D1: 1, D2: 2 };
const GATE_KEYS = ['rawSource', 'expertTool', 'externalJudge'];
   
                   
                                           
                                                            
                                                          
   
const TASK_KEYS = ['taskId', 'task', 'budget', 'blastRadius', 'verification', 'killCondition', 'humanJudged', 'reviewBy', 'rationale'];
const INFO_KEYS = ['s', 'goalAction', 'gates', 'crossDomain', 'withinBoundary', 'deltaF', 'rationale'];
   
                                              
                                                             
                                                      
   
const CROSS_DOMAIN_KEYS = ['roles', 'methods', 'outputs'];

const isNonEmptyStr = (v) => typeof v === 'string' && v.trim().length > 0;
const nonEmptyArr = (v) => Array.isArray(v) && v.length > 0 && v.every(isNonEmptyStr);

                                             
function normGates(g) {
  const out = {};
  for (const k of GATE_KEYS) {
    const v = g && g[k];
    out[k] = v === 'yes' || v === 'no' ? v : 'unknown';
  }
  return out;
}

const gatesAllPass = (g) => GATE_KEYS.every((k) => g[k] === 'yes');

                                                         
function formatD(base, d3) {
  if (!d3) return base;
  return base === 'D0' ? 'D3' : base + '+D3';
}

                                  
function degrade(base, d3) {
  if (d3) return { base, d3: false };                      
  if (base === 'D2') return { base: 'D1', d3: false };
  if (base === 'D1') return { base: 'D0', d3: false };
  return { base, d3: false };
}

                                       
function deriveRationale(s, d, info, notes) {
  if (String(d).includes('D3')) {
    const cd = info.crossDomain || {};
    return `△ ${s}×${d}：射程扩展（角色 ${cd.roles.join('/')}；方法 ${cd.methods.join('/')}；产出 ${cd.outputs.join('/')}）`;
  }
  if (s === 'S3' && d === 'D1') return '△ S3×D1：需求不确定，先以最小原型验证（S3 最低合法档）';
  return `△ ${s}×${d}：${notes.length ? notes.join('；') : '由判定树自动标注，待下窗复核'}`;
}

   
         
                                                                                                                              
                                                                                                 
                                                                    
                                                       
                                                     
                                                                
                                                 
   
function delegate(task, info, opts) {
  const schema = (opts && opts.schema) || C.loadSchema(opts || {});
  const notes = [];

                                                                           
  const unknownKeys = (obj, allowed, what) => (
    obj && typeof obj === 'object'
      ? Object.keys(obj).filter((k) => !allowed.includes(k)).map((k) => `${what}.${k}`)
      : []
  );
  const unknown = [
    ...unknownKeys(task, TASK_KEYS, 'task'),
    ...unknownKeys(info, INFO_KEYS, 'info'),
                                           
    ...unknownKeys(info && info.gates, GATE_KEYS, 'info.gates'),
    ...unknownKeys(info && info.crossDomain, CROSS_DOMAIN_KEYS, 'info.crossDomain'),
  ];
  if (unknown.length) {
    return { status: 'INVALID', errors: [`未知入参键: ${unknown.join(', ')}（拼错会被静默忽略 ⇒ 一律拒绝；允许: task[${TASK_KEYS.join('/')}] · info[${INFO_KEYS.join('/')}]）`] };
  }

                                                                          
  if (info && info.goalAction !== undefined && typeof info.goalAction !== 'boolean') {
    return { status: 'INVALID', errors: ['goalAction 须是布尔值（收到 ' + typeof info.goalAction + '）'] };
  }
  if (info && info.withinBoundary !== undefined && typeof info.withinBoundary !== 'boolean') {
    return { status: 'INVALID', errors: ['withinBoundary 须是布尔值（收到 ' + typeof info.withinBoundary + '）'] };
  }
  if (info && info.deltaF !== undefined && !(typeof info.deltaF === 'number' && Number.isFinite(info.deltaF))) {
    return { status: 'INVALID', errors: ['deltaF 须是有限数值（不传 ≠ 0；收到 ' + typeof info.deltaF + '）'] };
  }

                                                                  
                                                                
                                                            
                                                    
                                                                
                                                                                        
                                                                   
                                                                     
  const gateEnumOf = (k) => {
    const g = (((schema.fields || {}).gates || {}).props || {})[k];
    return g && Array.isArray(g.values) ? g.values : null;
  };
  if (info && info.gates !== undefined && info.gates !== null) {
                                                                                               
                                                                           
                                                   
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

                                                                   
  if (!info || !SYMBOLS.includes(info.s)) {
    return { status: 'HUMAN_OVERRIDE', reason: '状态分类不可判（info 缺失或 s 不在 S1-S4）⇒ 不猜，补全信息或找项目负责人/文档确认' };
  }
  const s = info.s;
  if (s === 'S4') {
    return { status: 'HUMAN_OVERRIDE', reason: 'S4 不确定未知 ⇒ 任何委派档都不合法，须 HUMAN_OVERRIDE' };
  }

                                                                  
  const FLOOR = schema.minDelegation;
  if (!FLOOR || ORDER[FLOOR[s]] === undefined) {
    return { status: 'INVALID', errors: [`schema.minDelegation 缺 ${s} 的最低合法档（fail-closed：不猜默认档）`] };
  }
  let base = (schema.defaults && schema.defaults.d) || 'D0';
  let d3 = false;
  if (ORDER[base] === undefined) return { status: 'INVALID', errors: ['schema.defaults.d 非法: ' + base] };
                                              
                                                       
                                                                 
                               
  let floor = FLOOR[s];
  if (ORDER[base] < ORDER[FLOOR[s]]) {
    notes.push(`最低合法档：${s} 不得落 ${base} ⇒ 抬到 ${FLOOR[s]}`);
    base = FLOOR[s];
  }

                                                                        
  const gates = normGates(info.gates);
  if (!gatesAllPass(gates)) {
    if (ORDER[floor] < ORDER.D1) floor = 'D1';
    if (ORDER[base] < ORDER.D1) {
      notes.push('三闸未全过 ⇒ 至少 D1（深化）');
      base = 'D1';
    }
  }

                                                                      
  if (info.goalAction === true && ORDER[base] < ORDER.D2) {
    notes.push('目标停在动作层 ⇒ D2（抬升）');
    base = 'D2';
  }

                                                               
  if (info.crossDomain) {
    const cd = info.crossDomain;
    if (!nonEmptyArr(cd.roles) || !nonEmptyArr(cd.methods) || !nonEmptyArr(cd.outputs)) {
      return { status: 'INVALID', errors: ['D3 须同时给出 角色/方法/预期产出（三者缺一不合法，设计文档 §6.4）'] };
    }
    d3 = true;
    notes.push('跨域需求 ⇒ 追加 D3 修饰符');
  }

                                                           
  if (base === 'D2' && info.withinBoundary !== true) {
    notes.push('D2 未证明在文档N 能力边界内 ⇒ 降 D1（不得越界承诺）');
    base = 'D1';
  }

                                                       
  if (d3) {
    const agents = task && task.budget && task.budget.agents;
    if (!(Number.isInteger(agents) && agents >= 2)) {
      d3 = false;
      notes.push('预算 agents < 2 ⇒ 移除 D3（资源约束，本机 4 核，设计文档 §6.4）');
    }
  }

                                                                
                                                           
                                                   
                                        
                                                                                                 
                                                       
                                                                  
                                                           
                                                         
                                                        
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

                                                                      
  const d = formatD(base, d3);
  const row = (schema.legalBySymbol || {})[s];
  if (!row) return { status: 'INVALID', errors: [`schema.legalBySymbol 缺 ${s} 行`] };
  const status = row[d];
  if (status === undefined) return { status: 'INVALID', errors: [`schema.legalBySymbol 缺 ${s}×${d} 格`] };
  if (status === 'illegal') return { status: 'BLOCK', reason: `非法组合 ${s}×${d} ⇒ 降档或阻断（设计文档 §5.2）`, s, d };

  const rationale = isNonEmptyStr(task && task.rationale)
    ? task.rationale
    : isNonEmptyStr(info.rationale)
      ? info.rationale
      : status === 'conditional' ? deriveRationale(s, d, info, notes) : undefined;

                                                       
  const spec = {
                                                                     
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
                                                   
                                                      
  if (notes.length) spec.notes = notes.join('；');

  const v = C.validateCard(spec, schema);
  if (!v.ok) return { status: 'INVALID', errors: v.errors };

                                                                          
                                                                        
                                                                          
                                                                
                                                 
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
                                                        
  const CONTRACT_KEYS = ['createdAt', 'author', 'basis', 'reversible', 'exposure', 'withinBoundary',
    'expected', 'plan', 'originS4', 'originS4Ref', 'notifiedTo'];
  const unknownContract = Object.keys(contract).filter((k) => !CONTRACT_KEYS.includes(k));
  if (unknownContract.length) {
    return { status: 'INVALID', errors: [`contract 含未知键: ${unknownContract.join(', ')}（允许: ${CONTRACT_KEYS.join(' / ')}）`] };
  }
                                                                     
                                                                    
                                                        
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
                                                               
    return { status: 'NEEDS_APPROVAL', spec: card, notes, approval: st };
  }
  return { status: 'OK', spec: card, notes, approval: st };
}

module.exports = { delegate, SYMBOLS, formatD, degrade, normGates };
