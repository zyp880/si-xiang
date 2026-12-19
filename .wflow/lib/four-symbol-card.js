'use strict';
   
                                    
                                                                              
          
                                                                   
                                            
                                                                   
                                           
  
                  
                                                        
                                                                           
                                              
                                                                  
                           
  
                      
                                                                                     
                                                 
                                                                                  
  
         
                                                           
                                                                  
                                                                 
                                                                      
                                                                       
                                                                              
   
const fs = require('fs');
const path = require('path');

const DEFAULT_ROOT = path.resolve(__dirname, '..', '..');
const SCHEMA_REL = path.join('.wflow', 'data', 'four-symbol-schema.json');
const CARD_DIR_REL = path.join('.wflow', 'data', 'four-symbol');

                                                                         
const TASK_ID_RE = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,64}$/;
                                                               
const RESERVED_NAME_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const isSafeTaskId = (id) => typeof id === 'string' && TASK_ID_RE.test(id) && !RESERVED_NAME_RE.test(id);

                                                                      
function loadSchema(opts) {
  const rootDir = (opts && opts.rootDir) || DEFAULT_ROOT;
  const fp = path.join(rootDir, SCHEMA_REL);
                                                             
                                                        
                                                    
                                               
  const parsed = JSON.parse(decodeJsonBuffer(fs.readFileSync(fp), SCHEMA_REL));
                                                                
                                                                              
                                                               
                                                                    
  if (!isPlainObject(parsed) || !Array.isArray(parsed.required) || !isPlainObject(parsed.fields)
    || !isPlainObject(parsed.legalBySymbol)) {
    throw new Error('schema 形状非法（须为对象且含 required[]/fields{}/legalBySymbol{}）—— 文件: ' + SCHEMA_REL);
  }
  return parsed;
}

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

   
                                      
                                                                                     
                                                    
                                                   
   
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
                                                                             
   
                                                               
                                                          
                                  
   
function currentOpenWindowDetail(rootDir) {
                                                                     
                                                
                                                                
                                       
    
                                                            
                                                                        
                                                    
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

                                      
function checkField(name, val, rule) {
  const errs = [];
  if (!rule) return [`字段 ${name} 未在 schema 中定义`];
  switch (rule.type) {
    case 'const':
      if (val !== rule.value) errs.push(`${name} 须为常量 ${JSON.stringify(rule.value)}`);
      break;
    case 'string':
                                                                
                                                                    
      if (val === null && rule.nullable) break;
      if (typeof val !== 'string') { errs.push(`${name} 须是字符串`); break; }
                                                                     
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
                                                
                                                                      
      if (rule.closed) {
        const allowed = new Set([...(rule.required || []), ...Object.keys(rule.props || {})]);
        const extra = Object.keys(val).filter((k) => !allowed.has(k));
        if (extra.length) errs.push(`${name} 含未定义子字段: ${extra.join(', ')}（该对象为封闭结构）`);
      }
                                                         
                                                   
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
                                               
  const known = new Set([...(sc.required || []), ...Object.keys(sc.fields || {})]);
  const unknown = Object.keys(card).filter((k) => !known.has(k));
  if (unknown.length) errors.push(`未定义字段: ${unknown.join(', ')}`);

  if (errors.length) return { ok: false, errors };

                                                     
  if (RESERVED_NAME_RE.test(String(card.taskId))) {
    errors.push(`taskId 为 Windows 保留设备名: ${card.taskId}`);
    return { ok: false, errors };
  }

                                                                 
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
    errors.push(`非法组合 ${s} × ${d} ⇒ 降档或阻断（设计文档 §5.2）`);
  } else if (status === 'conditional' && !(typeof card.rationale === 'string' && card.rationale.trim().length)) {
    errors.push(`组合 ${s} × ${d} 为 △（合法但须显式说明理由）⇒ 缺 rationale`);
  }
                                                           
                                                                         
                                         
  if (String(d).includes('D3')) {
    const agents = card.budget && card.budget.agents;
    if (!(Number.isInteger(agents) && agents >= 2)) {
      errors.push(`D3 须 budget.agents ≥ 2（设计文档 §6.4 资源约束；实得 ${JSON.stringify(agents)}）`);
    }
  }

                                                                
                                                                
                                                                
                                               
  const requiredHJ = Array.isArray(sc.humanJudgedRequiredFor) ? sc.humanJudgedRequiredFor : [];
  const hj = Array.isArray(card.humanJudged) ? card.humanJudged : [];
  for (const f of requiredHJ) {
    if (f in card && !hj.includes(f)) {
      errors.push(`${f} 出现 ⇒ 必须列入 humanJudged（不可机判字段须带复查标记，设计文档 §7）`);
    }
  }
                                                                
                                                                       
                                                                  
                                                            
                                                              
                                                                 
  const requiredWhen = Array.isArray(sc.humanJudgedRequiredWhen) ? sc.humanJudgedRequiredWhen : [];
  if (sc.currentVersion && card.schemaVersion === sc.currentVersion) {
    for (const rule of requiredWhen) {
      const got = pathGet(card, rule.path);
      if (got === rule.equals && !hj.includes(rule.path)) {
        errors.push(`${rule.path} = ${JSON.stringify(rule.equals)} ⇒ 必须列入 humanJudged`
          + '（「没判」不得与「判了」同形；不可机判字段须带复查标记，设计文档 §7）');
      }
    }
  }
  if (hj.length) {
                                                              
                                                     
                                           
    if (!card.reviewBy) errors.push('humanJudged 非空 ⇒ reviewBy 必填（格式 【到期复查:<归因>:<窗口标识>】）');
  }

  return { ok: errors.length === 0, errors };
}

                                                                              
                       
                                                                              

                                        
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

                                    
function isSafeRepoRel(p) {
  if (typeof p !== 'string' || !p.trim()) return false;
  const s = p.replace(/\\/g, '/');
  if (/^[A-Za-z]:/.test(s) || s.startsWith('/')) return false;
  return !s.split('/').some((seg) => seg === '..');
}

   
                                     
                                                                           
                                                                     
   
function makeEvidenceResolver(rootDir) {
  const roots = [...new Set([rootDir, DEFAULT_ROOT].filter(Boolean))];
  return (ref) => {
    if (typeof ref !== 'string' || !ref.trim()) return false;
    const s = ref.trim();
    const m = /^(R-\d{6}-\d{2})\b/.exec(s);
    if (m) {
      for (const r of roots) {
        try {
          if (fs.readFileSync(path.join(r, '.wflow', 'anchors', 'owner-decisions.md'), 'utf8').includes('## ' + m[1])) return true;
        } catch (_) {                     }
      }
      return false;
    }
    if (!isSafeRepoRel(s)) return false;
    return roots.some((r) => fs.existsSync(path.join(r, s)));
  };
}

                                           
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
                                                                 
      if (!fs.existsSync(refAbs)) errors.push(`plan.planRef 指向的文件不存在: ${plan.planRef}`);
      else { try { if (fs.statSync(refAbs).isDirectory()) errors.push(`plan.planRef 指向目录而非文件: ${plan.planRef}`); } catch (_) {                      } }
    }
  }
  if ((card.reversible === 'no' || card.blastRadius >= 2) && !(typeof plan.rollback === 'string' && plan.rollback.trim())) {
    errors.push('reversible=no 或 blastRadius≥2 ⇒ plan.rollback 不得为空（最坏情况须有撤回路径）');
  }
  if (replans.some((x) => !v2.replanTriggers.includes(x))) {
    errors.push('plan.replanTriggers 含闭集外取值（不得自造触发器）');
  }

                      
  const deps = Array.isArray(plan.dependsOn) ? plan.dependsOn : [];
  const cardDir = path.join(rootDir, CARD_DIR_REL);
  const seen = new Set();
  const visit = (id, stack) => {
                                                                   
                                                             
                                                                          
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
                                                           
                                                                
      const declaredCmd = card.verification && card.verification.command;
      const declaredArt = card.verification && card.verification.artifact;
      if (typeof declaredCmd === 'string' && declaredCmd.trim() && vr.command !== declaredCmd) {
        errors.push(`verificationRun.command 与卡声明的 verification.command 不一致（done 须证明声称的命令跑过）`);
      }
      if (typeof declaredArt === 'string' && declaredArt.trim() && vr.artifact !== declaredArt) {
        errors.push(`verificationRun.artifact 与卡声明的 verification.artifact 不一致（不得拿无关工件充数）`);
      }
      if (isSafeRepoRel(vr.artifact)) {
                                                                            
                                                             
                                   
        if (o.historical !== true) {
          const abs = path.join(rootDir, vr.artifact);
          if (!fs.existsSync(abs)) errors.push(`verificationRun.artifact 不存在（工件被删 ⇒ INVALID）: ${vr.artifact}`);
          else {
            let real = null;
            try { real = sha256Hex(fs.readFileSync(abs)); } catch (e) {
                                                                   
                                                             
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

                            
  const s = card.s;
  const d = card.d;
  if ((sc.humanOverrideSymbols || []).includes(s)) {
    return { ok: false, errors: [`${s} 为不确定未知 ⇒ 任何委派档都不合法，须 HUMAN_OVERRIDE`] };
  }
  const row = (sc.legalBySymbol || {})[s];
  if (!row) return { ok: false, errors: [`合法组合表缺 ${s} 行`] };
  const status = row[d];
  if (status === undefined) return { ok: false, errors: [`合法组合表缺 ${s} × ${d} 格`] };
  if (status === 'illegal') return { ok: false, errors: [`非法组合 ${s} × ${d} ⇒ 降档或阻断（设计文档 §5.2）`] };
  if (status === 'conditional' && !(typeof card.rationale === 'string' && card.rationale.trim())) {
    errors.push(`组合 ${s} × ${d} 为 △ ⇒ 缺 rationale`);
  }
  if (String(d).includes('D3')) {
    const agents = card.budget && card.budget.agents;
    if (!(Number.isInteger(agents) && agents >= 2)) errors.push(`D3 须 budget.agents ≥ 2（实得 ${JSON.stringify(agents)}）`);
  }

                   
  const hj = Array.isArray(card.humanJudged) ? card.humanJudged : [];
  for (const f of Array.isArray(sc.humanJudgedRequiredFor) ? sc.humanJudgedRequiredFor : []) {
    if (f in card && !hj.includes(f)) errors.push(`${f} 出现 ⇒ 必须列入 humanJudged（设计文档 §7）`);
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
  if (hj.length && !card.reviewBy) errors.push('humanJudged 非空 ⇒ reviewBy 必填（格式 【到期复查:<归因>:<窗口标识>】）');

                                          
  if ((s === 'S2' || s === 'S3') && (!card.basis || !Array.isArray(card.basis.unknowns) || !card.basis.unknowns.length)) {
    errors.push(`${s} ⇒ basis.unknowns 不得为空（不确定的已知/未知须写明未知点）`);
  }

           
  errors.push(...checkContract(card, { rootDir, schema: sc }).errors);

         
  checkApprovalShape(card, errors);

                    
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
                                                           
                                                      
                                     
      const norm = String(card.originS4Ref).replace(/\\/g, '/');
                                                        
                                    
      const CHANNEL_BASE = 'docs/\u7075\u5883技能体系/';
      const humanChannel = norm === '.wflow/anchors/owner-decisions.md'
        || norm.startsWith(CHANNEL_BASE + '移交/')
        || norm.startsWith(CHANNEL_BASE + '登记/');
      if (!humanChannel) {
        errors.push('originS4Ref 须指向人的记录通道（owner-decisions / docs/…/移交/ / docs/…/登记/），不得指向代理生成的普通文档');
      }
      const abs = path.join(rootDir, card.originS4Ref);
      if (!fs.existsSync(abs)) errors.push(`originS4Ref 指向的文件不存在: ${card.originS4Ref}`);
      else {
                                                            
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

             
  errors.push(...validateRevisions(card));
                                                                 
                                                    
                                               
  if (!(o && o.skipOutcome === true)) {
    errors.push(...validateOutcome(card, { rootDir, schema: sc, historical: o.historical === true }));
  }

  return { ok: errors.length === 0, errors };
}

   
                                                                   
                                            
   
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
                                                                        
                                                 
  if (!fs.existsSync(dir)) return { satisfied: false, reason: '判定记录目录不存在 ⇒ 授权门未测（未测 ≠ 通过）' };
  let files;
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort(); } catch (e) {
    return { satisfied: false, reason: `判定记录目录不可读 ⇒ 授权门未测（${(e && (e.code || e.message)) || '未知'}）` };
  }
                                       
                                                             
                                                              
                                                
  const openDetail = currentOpenWindowDetail(rootDir);
                                                                     
                                                    
  const qn = Number(window), on = Number(openDetail.id);
  const ahead = Number.isFinite(qn) && Number.isFinite(on) && qn > on;
  const scopes = [...new Set([openDetail.id, ahead ? window : null].filter(Boolean).map(String))];
  if (!scopes.length && window) scopes.push(String(window));
  if (!scopes.length) return { satisfied: false, reason: `当前活跃窗口不可核验（${openDetail.error || '无窗口标识'}）⇒ 授权门未测（未测 ≠ 通过）` };
  const inWindow = (id) => scopes.some((w) => String(id) === w || String(id).startsWith(w + '-'));
  const scopeNote = openDetail.id ? `（射程=${scopes.join(' ∪ ')}）` : `（边界记录活跃窗口不可核验：${openDetail.error}；只按调用方窗口标识 ${scopes.join('/')} 判，未测部分不得读作通过）`;
  const violations = [];
  let checked = 0;
  for (const f of files) {
    let card;
                                                           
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
    return { satisfied: false, checked, violations, reason: `当前窗口有 tier≥A2 且未获有效批准的 2.0 卡：${violations.join(' | ')}${scopeNote}` };
  }
  return { satisfied: true, checked, reason: `当前窗口 2.0 卡 ${checked} 张，授权门通过（v1.1 历史卡不追溯）${scopeNote}` };
}

                                                     
function contractCloseout(opts) {
  const o = opts || {};
  const rootDir = o.rootDir || DEFAULT_ROOT;
  const win = o.window;
  if (!win) return { ok: false, reason: '当前活跃窗口未知 ⇒ 2.0 卡回写闭环**未测**（未测 ≠ 通过）' };
  const dir = path.join(rootDir, CARD_DIR_REL);
                                                                
  if (!fs.existsSync(dir)) return { ok: false, reason: '判定记录目录不存在 ⇒ ⑧c 未测（未测 ≠ 通过）' };
  let files;
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort(); } catch (e) {
    return { ok: false, reason: `判定记录目录不可读 ⇒ 未测（${(e && (e.code || e.message)) || '未知'}）` };
  }
  const inWindow = (id) => String(id) === String(win) || String(id).startsWith(String(win) + '-');
                                                        
                                                                
  let schema;
  try { schema = o.schema || loadSchema({ rootDir: DEFAULT_ROOT }); } catch (_) { schema = null; }
  const A = (() => { try { return require('./approval-tier.js'); } catch (_) { return null; } })();
  const open = [];
  let seen = 0;
  for (const f of files) {
    let card;
                                   
    try { card = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) {
      open.push(`${f}(卡文件不可解析 ⇒ 闭环状态未测)`);
      continue;
    }
    if (!card || card.schemaVersion !== '2.0' || !inWindow(card.taskId)) continue;
    seen++;
                                                                  
                                                                       
    if (schema) {
      let v = null;
      try { v = validateCardV2(card, schema, { rootDir }); } catch (e) { v = { ok: false, errors: ['校验抛错: ' + ((e && e.message) || e)] }; }
      if (!v || v.ok !== true) { open.push(`${card.taskId}(卡本身不合法: ${(v && v.errors && v.errors[0]) || '未知'})`); continue; }
    } else { open.push(`${card.taskId}(schema 不可读 ⇒ 卡合法性未测)`); continue; }
    const st = card.outcome && card.outcome.status;
    if (!['done', 'killed', 'abandoned'].includes(st)) { open.push(`${card.taskId}(${st || '未回写'})`); continue; }
                                                                 
                                                        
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
  if (open.length) return { ok: false, reason: `当前窗口 2.0 卡未闭环：${open.join(', ')}` };
  return { ok: true, reason: `当前窗口 2.0 卡 ${seen} 张，均已回写闭环` };
}

   
         
                                                                    
                                                                  
   
function cardPath(rootDir, taskId) {
  if (!isSafeTaskId(taskId)) throw new Error('taskId 非法（拒绝路径拼接）: ' + String(taskId));
  return path.join(rootDir, CARD_DIR_REL, taskId + '.json');
}

   
                                  
                              
                                                                             
   
function writeCard(opts) {
  const rootDir = (opts && opts.rootDir) || DEFAULT_ROOT;
  const card = opts && opts.card;
                                                                                 
                                                              
                                          
  let schema = opts && opts.schema;
  if (!schema) {
    try { schema = loadSchema({ rootDir }); }
    catch (e) { return { ok: false, error: 'schema 不可读 ⇒ 无法校验（fail-closed）: ' + e.message }; }
  }
                                                                                   
                                                     
  const v = validateCard(card, schema, { rootDir });
  if (!v.ok) return { ok: false, errors: v.errors };
  if (!isSafeTaskId(card.taskId)) return { ok: false, errors: ['taskId 非法（拒绝路径拼接）: ' + String(card.taskId)] };
  const dir = path.join(rootDir, CARD_DIR_REL);
  const fp = cardPath(rootDir, card.taskId);
  const tmp = path.join(dir, '.' + card.taskId + '.tmp-' + process.pid + '-' + (writeCard._seq = (writeCard._seq || 0) + 1));
  try {
    fs.mkdirSync(dir, { recursive: true });
                                                                
                                             
    const fd = fs.openSync(tmp, 'w');
    try {
      fs.writeSync(fd, JSON.stringify(card, null, 2) + '\n', null, 'utf8');
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
                                                                       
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
    try { fs.unlinkSync(tmp); } catch (_) {                 }
    return { ok: false, error: '写卡失败: ' + e.message };
  }
}

   
         
                                                                                     
                                                          
   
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
    `【到期复查】${card.reviewBy || '无'}`,
  ].join('\n');
}

const listOrMiss = (arr) => (Array.isArray(arr) && arr.length ? arr.join('；') : '（缺）');

   
                                              
                       
                                          
   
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

   
                                                        
  
                
                         
                                                                   
                                                                        
  
                                                 
                                                               
  
                                                                    
   
function verify(opts) {
  const rootDir = (opts && opts.rootDir) || DEFAULT_ROOT;
  const window = opts && opts.window;
  const dir = path.join(rootDir, CARD_DIR_REL);
  let schema;
  try {
    schema = (opts && opts.schema) || loadSchema({ rootDir });
  } catch (e) {
    return { satisfied: false, reason: 'schema 不可读 ⇒ 无法校验判定记录: ' + e.message };
  }
  if (!fs.existsSync(dir)) return { satisfied: false, reason: `判定记录目录不存在（${CARD_DIR_REL}）⇒ 尚无状态分类工件` };
                                                              
  let files;
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  } catch (e) {
    return { satisfied: false, unavailable: true, reason: `判定记录目录不可读（${(e && (e.code || e.message)) || '未知'}）⇒ 受判面不可达（未测 ≠ 通过）` };
  }
  if (!files.length) return { satisfied: false, reason: '判定记录目录存在但零张卡 ⇒ 不得读作「已分类」' };

                                            
                                                                      
                                                                         
                                                                   
                                                  
                                                            
                                                   
  const inWindow = (win, id) => id === win || id.startsWith(win + '-');
                                                                      
  let scopeWin = window ? String(window) : null;
  if (!scopeWin) {
    try { const od = currentOpenWindowDetail(rootDir); scopeWin = od && od.id ? String(od.id) : null; } catch (_) { scopeWin = null; }
  }
                                                  
                                           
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
                                                   
                                                                 
    let v;
    try { v = validateCard(card, schema, { rootDir }); } catch (e) {
      errors.push(`${f}: 校验抛错（${(e && (e.code || e.message)) || '未知'}）`);
      continue;
    }
    if (!v.ok) { errors.push(`${f}: ${v.errors.join('; ')}`); continue; }
                                                          
    if (String(card.taskId) !== f.slice(0, -'.json'.length)) {
      errors.push(`${f}: 文件名与卡内 taskId（${card.taskId}）不一致`);
      continue;
    }
    valid.push(card);
  }
                                                             
                                             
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
  if (errors.length) return { satisfied: false, reason: '判定记录校验未过 ⇒ ' + errors.join(' | '), cards: scoped, historical: historicalInfo };
  if (historicalErrors.length) {
    return { satisfied: false, reason: '历史判定记录结构面校验未过（不追溯内容面，但结构坏了必须出声）⇒ ' + historicalErrors.join(' | '), cards: scoped, historical: historicalInfo };
  }
  if (!valid.length) return { satisfied: false, reason: `无当前窗口（${window || '任意窗'}）合法判定记录`, cards: scoped, historical: historicalInfo };

                                                                                 
                                                 
                                                           
                                                                
                                                         
                                                  
                                                

                                                         
                                                               
                                                                    
                                                             
                                 
                                                
                                                                    
                                                     
                                        
  const openDetail = currentOpenWindowDetail(rootDir);
  const openWin = openDetail.id;
  const openNote = openWin === null
    ? `｜⚠️ 当前活跃窗口读不到（${openDetail.error}）⇒「活跃窗口卡须 currentVersion」本条**未测**（未测 ≠ 通过）`
    : '';
                                                                              
                                                                             
                                                            
  const acceptedVersions = Array.isArray(schema.acceptedVersions) && schema.acceptedVersions.length
    ? schema.acceptedVersions
    : (schema.currentVersion ? [schema.currentVersion] : []);
                           
  const versionFail = (scope, label) => {
    if (!acceptedVersions.length) return null;
    const stale = scope.filter((c) => !acceptedVersions.includes(c.schemaVersion));
    if (!stale.length) return null;
    return `${label}（${openWin || '?'}）的判定记录须为 currentVersion（acceptedVersions=${acceptedVersions.join('/')}）`
      + '（分档校验不得用来绕开新规则）；不合: '
      + stale.map((c) => `${c.taskId}(schemaVersion=${c.schemaVersion})`).join(', ');
  };

  if (!window) {
                                           
    const openCards = openWin === null ? [] : valid.filter((c) => inWindow(String(openWin), String(c.taskId)));
    const fail = openWin === null ? null : versionFail(openCards, '当前活跃窗口');
    if (fail) return { satisfied: false, windowScoped: false, verifiedFully: false, reason: fail, cards: files };
    return {
      satisfied: true,
      windowScoped: false,
      verifiedFully: openWin !== null || !acceptedVersions.length,
      openWindow: openWin,
      reason: `未提供窗口标识（state 不可读或无 lastWindow）⇒ 只能判「任意合法卡 ${valid.length} 张」，未收窄到当前窗口${openNote}`,
      cards: files,
    };
  }
  const hit = valid.filter((c) => inWindow(String(window), String(c.taskId)));
  if (!hit.length) {
    return { satisfied: false, verifiedFully: false, reason: `当前窗口（${window}）无判定记录；现有卡: ${valid.map((c) => c.taskId).join(', ')}`, cards: files };
  }
                                                                            
                                
                                                    
                                                                        
                                                    
  if (acceptedVersions.length && openWin === null) {
                                                           
    return {
      satisfied: false, windowScoped: true, verifiedFully: false, openWindow: null,
      reason: `当前活跃窗口不可核验（${openDetail.error}）⇒「活跃窗口卡须 currentVersion」本条**未测**（未测 ≠ 通过）；补救：先修边界账`,
      cards: files,
    };
  }
  if (acceptedVersions.length) {
              
                            
                                                               
                                                         
    const qn = Number(window), on = Number(openWin);
    const ahead = Number.isFinite(qn) && Number.isFinite(on) && qn > on;
    const scope = ahead
      ? valid.filter((c) => inWindow(String(window), String(c.taskId)) || inWindow(String(openWin), String(c.taskId)))
      : valid.filter((c) => inWindow(String(openWin), String(c.taskId)));
    const fail = versionFail(scope, '当前活跃窗口');
    if (fail) return { satisfied: false, windowScoped: true, verifiedFully: true, openWindow: openWin, reason: fail, cards: files };
                                                                
                                                     
    const curWin = Number(openWin);
    const overdue = scope.filter((c) => {
      if (!c.reviewBy) return false;
      const m = /(\d{5,6})/.exec(String(c.reviewBy));
      return m && Number(m[1]) < curWin;
    });
    if (overdue.length) {
      return {
        satisfied: false, windowScoped: true, verifiedFully: true, openWindow: openWin,
        reason: `人判复查已到期（reviewBy 窗口标识早于当前活跃窗口 ${openWin}）⇒ 须续期或重新判定: `
          + overdue.map((c) => `${c.taskId}(${c.reviewBy})`).join(', '),
        cards: files,
      };
    }
  }
  const mismatchNote = (openWin !== null && String(openWin) !== String(window))
    ? `｜⚠️ 查询窗 ${window} ≠ 边界记录活跃窗口 ${openWin}（两源不一致；版本判定已按两窗并集执行）`
    : '';
  return {
    satisfied: true, windowScoped: true, verifiedFully: true, openWindow: openWin,
    historical: historicalInfo,
    reason: `合法判定记录 ${valid.length} 张（当前窗口 ${window}: ${hit.map((c) => c.taskId).join(', ')}）${mismatchNote}${openNote}`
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
