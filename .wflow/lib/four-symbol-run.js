'use strict';
   
                                               
                                                                              
          
                                                                   
                                                             
                                         
                                           
                                                                         
  
                            
                                                                           
                                                                              
  
         
                                                          
                                                               
                                                                       
                                                       
  
                    
                  
                      
                                                                     
                                
                                                   
                                                                              
   
const fs = require('fs');
const path = require('path');

const DEFAULT_ROOT = path.resolve(__dirname, '..', '..');

const USAGE = [
  '状态分类技能机器入口（si-xiang · 2.0）',
  '',
  '用法:',
  '  node .wflow/lib/four-symbol-run.js --delegate <任务文件.json|-> [--profile 1.1|2.0]  # 默认 2.0（D-20）',
  '  node .wflow/lib/four-symbol-run.js --check --window <窗口标识>',
  '  node .wflow/lib/four-symbol-run.js --show <taskId> [--review]',
  '  node .wflow/lib/four-symbol-run.js --list',
  '  node .wflow/lib/four-symbol-run.js --approve <taskId> --by <批准人id> --evidence <证据指针>',
  '  node .wflow/lib/four-symbol-run.js --reject <taskId> --by <id> --reason <理由>',
  '  node .wflow/lib/four-symbol-run.js --outcome <taskId> --file <outcome.json> [--by <id>]',
  '  node .wflow/lib/four-symbol-run.js --rejudge <taskId> --file <任务文件.json> [--by <id>] [--reason <触发>]',
  '  node .wflow/lib/four-symbol-run.js --contract <taskId>',
  '  node .wflow/lib/four-symbol-run.js --coverage --window <窗口标识> [--declared <声明.json|plan:计划文档>] [--report-only]',
  '',
  '选项:',
  '  --root <目录>   只换**落点**（默认本仓）；schema 恒取本仓真源（夹具里测不到 schema 变体）',
  '  --window <窗口标识>  --check/--coverage 必填：不带窗口标识就无法回答「当前窗口」',
  '  --dry-run       只判定与打印，不写盘（未授权照常 exit 4，不得读成成功）',
  '  --json          只输出结构化 JSON（不打印文本卡）',
  '  --help          显示本页',
  '',
  '退出码: 0 成功/校验通过 · 1 用法错误 · 2 判定未通过/受判面不可达 · 3 落盘失败 · 4 NEEDS_APPROVAL',
].join('\n');

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
                                                               
const nth = (a) => {
  const eq = /^--([^=]+)=(.*)$/.exec(a);
  return eq ? { name: '--' + eq[1], value: eq[2] } : { name: a, value: null };
};
const arg = (name) => {
  const i = argv.indexOf(name);
  if (i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--')) return argv[i + 1];
  const eq = argv.find((a) => a.startsWith(name + '='));
  return eq ? eq.slice(name.length + 1) : null;
};
const known = new Set([
  '--delegate', '--check', '--show', '--list', '--root', '--window', '--dry-run', '--json', '--help',
  '--profile', '--approve', '--reject', '--outcome', '--rejudge', '--contract', '--coverage',
  '--by', '--evidence', '--reason', '--file', '--declared', '--report-only', '--review',
]);
                                                               
const VALUE_OPTS = ['--delegate', '--show', '--root', '--window', '--profile', '--approve', '--reject', '--outcome', '--rejudge', '--contract', '--by', '--evidence', '--reason', '--file', '--declared'];

function fail(code, msg, extra) {
  if (has('--json')) {
    const status = code === 4 ? 'NEEDS_APPROVAL' : code === 2 ? 'UNAVAILABLE' : 'USAGE_OR_ERROR';
    const obj = { ok: false, code, status, error: msg };
    if (extra && typeof extra === 'object') Object.assign(obj, extra);
    try { process.stdout.write(JSON.stringify(obj, null, 2) + '\n'); } catch (_) {}
  }
  process.stderr.write(msg.endsWith('\n') ? msg : msg + '\n');
  process.exit(code);
}

const nowIso = () => new Date().toISOString();

function readJsonArg(fp, label) {
  let raw;
  try { raw = fp === '-' ? fs.readFileSync(0) : fs.readFileSync(path.resolve(fp)); }
  catch (e) { fail(1, `${label}不可读: ${e.message}`); }
                                                                               
  const C = require('./four-symbol-card.js');
  try { return JSON.parse(C.decodeJsonBuffer(raw, label)); }
  catch (e) { fail(1, `${label}不是合法 JSON: ${e.message}`); }
}

function printCard(card, opts) {
  const C = require('./four-symbol-card.js');
  if (opts.json) { process.stdout.write(JSON.stringify(card, null, 2) + '\n'); return; }
  if (card.schemaVersion === '2.0') {
    process.stdout.write((opts.review ? C.renderReviewSheet(card, { currentWindow: opts.window }) : C.renderTextCardV2(card)) + '\n');
  } else {
    process.stdout.write(C.renderTextCard(card) + '\n');
    if (opts.review) process.stdout.write('【复核单】（1.1 卡无复核单；2.0 起提供）\n');
  }
  if (card.notes) process.stdout.write('【依据】' + card.notes + '\n');
}

function main() {
  if (has('--help') || argv.length === 0) {
    const ok = has('--help');
    (ok ? process.stdout : process.stderr).write(USAGE + '\n');
    process.exit(ok ? 0 : 1);
  }
  const flags = argv.filter((a) => a.startsWith('--')).map((a) => nth(a).name);
  const unknown = flags.filter((f) => !known.has(f));
  if (unknown.length) fail(1, `未知选项: ${unknown.join(', ')}\n\n${USAGE}`);

  for (const opt of VALUE_OPTS) {
    if (has(opt) && !arg(opt)) fail(1, `${opt} 需要一个值（缺值 ⇒ 用法错误，不得回落默认根）\n\n${USAGE}`);
  }

  const rootDir = path.resolve(arg('--root') || DEFAULT_ROOT);
  const C = require('./four-symbol-card.js');
  let schema;
  try { schema = C.loadSchema({ rootDir: DEFAULT_ROOT }); }
  catch (e) { fail(2, `[four-symbol] schema 不可读 ⇒ 受判面不可达（未跑判定）: ${e.message}`); }

                                                                                
  if (has('--delegate')) {
    const src = arg('--delegate');
    if (!src) fail(1, '--delegate 需要任务文件路径（或 - 表示 stdin）');
    const payload = readJsonArg(src, '任务文件');
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || !payload.task || !payload.info) {
      fail(1, '任务文件须为 {"task":{…},"info":{…}} 结构（task/info 缺一不可）');
    }
    const topUnknown = Object.keys(payload).filter((k) => !['task', 'info', 'contract'].includes(k));
    if (topUnknown.length) fail(1, `任务文件含未知顶层键: ${topUnknown.join(', ')}（只允许 task / info / contract）`);

                                                                         
    const profile = arg('--profile') || '2.0';
    if (!['1.1', '2.0'].includes(profile)) fail(1, `--profile 只认 1.1 / 2.0（收到 ${JSON.stringify(profile)}）`);

    const T = require('./task-scale.js');
    const r = T.delegate(payload.task, payload.info, { schema, profile, contract: payload.contract, rootDir });
    if (r.status !== 'OK' && r.status !== 'NEEDS_APPROVAL') {
      const detail = r.errors ? r.errors.join('; ') : r.reason;
      fail(2, `[four-symbol] 判定未通过（${r.status}）：${detail}`);
    }

    printCard(r.spec, { json: has('--json'), review: false, window: arg('--window') });
    if (has('--dry-run')) {
      if (!has('--json')) process.stdout.write('【落盘】--dry-run：未写盘\n');
      if (!has('--json') && r.status === 'NEEDS_APPROVAL') {
        process.stderr.write(`【审批】${r.spec.approval.tier} 须批准后才能执行：${(r.approval && r.approval.reasons || []).join('；')}\n`);
      }
      process.exit(r.status === 'NEEDS_APPROVAL' ? 4 : 0);
    }
    const w = C.writeCard({ rootDir, card: r.spec, schema });
    if (!w.ok) fail(3, `[four-symbol] 落盘失败：${w.error || (w.errors || []).join('; ')}`);
    if (!has('--json')) process.stdout.write('【落盘】' + w.path + '\n');
    if (r.status === 'NEEDS_APPROVAL') {
      if (!has('--json')) {
        process.stderr.write(`【审批】${r.spec.approval.tier} 未获有效批准（卡已落盘，不可执行）：`
          + (r.approval && r.approval.reasons || []).join('；') + '\n'
          + `批准：node .wflow/lib/four-symbol-run.js --approve ${r.spec.taskId} --by <人> --evidence <证据>\n`);
      }
      process.exit(4);
    }
    process.exit(0);
  }

                                                                                
  if (has('--check')) {
    const window = arg('--window');
    if (!window) fail(1, '--check 必须给 --window <6 位窗口标识>（不带窗口标识只能判「任意一张合法卡」，不能回答「当前窗口有没有卡」）\n\n' + USAGE);
    if (!/^\d{6}$/.test(window)) fail(1, `--window 须为 6 位窗口标识（收到 ${JSON.stringify(window)}）`);
    const v = C.verify({ rootDir, window, schema });
    const pass = v.satisfied === true && v.verifiedFully !== false;
                                                   
    const auth = C.verifyAuthorized({ rootDir, window, schema });
    const allPass = pass && auth.satisfied === true;
    if (has('--json')) process.stdout.write(JSON.stringify({ judged: v, authorized: auth, ok: allPass }, null, 2) + '\n');
    else if (allPass) process.stdout.write(`✅ ${v.reason}｜${auth.reason}\n`);
    else {
      if (!pass) process.stderr.write(`❌ 判定记录未过：${v.reason}\n`);
      if (auth.satisfied !== true) process.stderr.write(`❌ 授权门未过：${auth.reason}\n`);
    }
    process.exit(allPass ? 0 : 2);
  }

                                                                                
  if (has('--show')) {
    const id = arg('--show');
    if (!id) fail(1, '--show 需要 taskId');
    const r = C.readCard({ rootDir, taskId: id, schema });
    if (!r.ok) fail(2, `[four-symbol] 读卡失败：${r.error}`);
    printCard(r.card, { json: has('--json'), review: has('--review'), window: arg('--window') || C.currentOpenWindowDetail(rootDir).id });
    process.exit(0);
  }

                                                                                
  if (has('--list')) {
    const dir = path.join(rootDir, C.CARD_DIR_REL);
    if (!fs.existsSync(dir)) fail(2, `[four-symbol] 受判面不可达：${dir} ⇒ 「没有卡」不可判读（≠「尚未启用」）`);
    let ents;
    try { ents = fs.readdirSync(dir); } catch (e) {
      fail(2, `[four-symbol] 受判面不可达：判定记录目录不可读（${(e && (e.code || e.message)) || '未知'}）`);
    }
    const ids = ents.filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
    if (has('--json')) process.stdout.write(JSON.stringify(ids, null, 2) + '\n');
    else if (!ids.length) process.stdout.write('0 张判定记录\n');
    else ids.forEach((id) => process.stdout.write(id + '\n'));
    process.exit(0);
  }

                                                                                
  if (has('--approve')) {
    const id = arg('--approve');
    const by = arg('--by');
    const evidence = arg('--evidence');
    if (!by) fail(1, '--approve 需要 --by <批准人id>');
    if (!evidence) fail(1, '--approve 需要 --evidence <证据指针>');
    const rr = C.readCard({ rootDir, taskId: id, schema });
    if (!rr.ok) fail(2, `[four-symbol] 读卡失败：${rr.error}`);
    const card = rr.card;
    if (card.schemaVersion !== '2.0') fail(2, `仅 2.0 卡需要/支持审批（该卡 schemaVersion=${card.schemaVersion}）`);
    const tier = card.approval.tier;
    if (!['A2', 'A3'].includes(tier)) fail(2, `该卡为 ${tier}，无需批准（A0 无要求 / A1 只告知）`);
    if (by === card.author.id) fail(2, `批准人不得等于 author.id（分离职责）：${by}`);
                                                                            
                                                               
    const evidenceResolver = C.makeEvidenceResolver(rootDir);
    if (!evidenceResolver(evidence)) {
      fail(2, `[four-symbol] 批准证据不可解析（须为仓内存在的路径或 owner-decisions 编号）：${evidence}\n`
        + '（未写入任何修订：证据不成立不得留下「已批准」的事实）');
    }
    const at = nowIso();
    if (tier === 'A3') {
      const list = Array.isArray(card.approval.approvers) ? card.approval.approvers.slice() : [];
      if (list.includes(by)) fail(2, `A3 同一批准人不得重复批准：${by}`);
      list.push(by);
      card.approval.approvers = list;
    } else {
      card.approval.approver = by;
    }
    card.approval.approvedAt = at;
    card.approval.evidenceRef = evidence;
    C.appendRevision(card, { at, by, action: 'approve', changes: { tier, evidenceRef: evidence } });
    const v = C.validateCard(card, schema, { rootDir });
    if (!v.ok) fail(2, `[four-symbol] 批准后卡校验失败：${v.errors.join('; ')}`);
    const st = require('./approval-tier.js').approvalStatus(card, { nowMs: Date.now(), expiryDays: (schema.versions['2.0'] || {}).approvalExpiryDays, evidenceOk: C.makeEvidenceResolver(rootDir) });
    const w = C.writeCard({ rootDir, card, schema });
    if (!w.ok) fail(3, `[four-symbol] 落盘失败：${w.error || (w.errors || []).join('; ')}`);
    if (has('--json')) process.stdout.write(JSON.stringify({ ok: st.approved, tier, approved: st.approved, reasons: st.reasons }, null, 2) + '\n');
    else if (st.approved) process.stdout.write(`✅ 已批准（${tier}）\n`);
    else process.stdout.write(`⏳ 仍未获有效批准（${tier}）：${st.reasons.join('；')}\n`);
    process.exit(st.approved ? 0 : 4);
  }

                                                                                
  if (has('--reject')) {
    const id = arg('--reject');
    const by = arg('--by');
    const reason = arg('--reason');
    if (!by) fail(1, '--reject 需要 --by <id>');
    if (!reason) fail(1, '--reject 需要 --reason <理由>');
    const rr = C.readCard({ rootDir, taskId: id, schema });
    if (!rr.ok) fail(2, `[four-symbol] 读卡失败：${rr.error}`);
    const card = rr.card;
    if (card.schemaVersion !== '2.0') fail(2, '仅 2.0 卡支持驳回');
    const at = nowIso();
    C.appendRevision(card, { at, by, action: 'reject', changes: { reason } });
                                                    
    delete card.approval.approver;
    delete card.approval.approvers;
    delete card.approval.approvedAt;
    delete card.approval.evidenceRef;
    const v = C.validateCard(card, schema, { rootDir });
    if (!v.ok) fail(2, `[four-symbol] 驳回后卡校验失败：${v.errors.join('; ')}`);
    const w = C.writeCard({ rootDir, card, schema });
    if (!w.ok) fail(3, `[four-symbol] 落盘失败：${w.error || (w.errors || []).join('; ')}`);
    process.stdout.write(`已驳回：${card.taskId}（${card.approval.tier}，卡保持不可执行）\n`);
    process.exit(0);
  }

                                                                                
  if (has('--outcome')) {
    const id = arg('--outcome');
    const file = arg('--file');
    if (!file) fail(1, '--outcome 需要 --file <outcome.json>');
    const outcome = readJsonArg(file, 'outcome 文件');
    if (!outcome || typeof outcome !== 'object' || Array.isArray(outcome)) fail(1, 'outcome 文件须为 JSON 对象');
                                                        
                                          
    const rr = C.readCard({ rootDir, taskId: id, schema, skipOutcome: true });
    if (!rr.ok) fail(2, `[four-symbol] 读卡失败：${rr.error}`);
    const card = rr.card;
    if (card.schemaVersion !== '2.0') fail(2, '仅 2.0 卡支持执行回写');
    const by = arg('--by') || card.author.id;
    const at = nowIso();
                                                           
                                                                
    if (outcome.status === 'done' && card.approval && card.approval.required) {
      const st = require('./approval-tier.js').approvalStatus(card, {
        nowMs: Date.now(), expiryDays: (schema.versions['2.0'] || {}).approvalExpiryDays,
        evidenceOk: C.makeEvidenceResolver(rootDir),
      });
      if (!st.approved) fail(2, `[four-symbol] 该卡为 ${card.approval.tier} 且未获有效批准 ⇒ 不得回写 done（killed/abandoned 可豁免）：${st.reasons.join('；')}`);
    }
    card.outcome = outcome;
    C.appendRevision(card, { at, by, action: 'outcome', changes: { status: outcome.status } });
    const v = C.validateCard(card, schema, { rootDir });
    if (!v.ok) fail(2, `[four-symbol] 回写未通过：${v.errors.join('; ')}`);
    const w = C.writeCard({ rootDir, card, schema });
    if (!w.ok) fail(3, `[four-symbol] 落盘失败：${w.error || (w.errors || []).join('; ')}`);
    process.stdout.write(`✅ 已回写：${card.taskId}（${outcome.status}）\n`);
    process.exit(0);
  }

                                                                                
  if (has('--rejudge')) {
    const id = arg('--rejudge');
    const file = arg('--file');
    if (!file) fail(1, '--rejudge 需要 --file <任务文件.json>');
    const rr = C.readCard({ rootDir, taskId: id, schema });
    if (!rr.ok) fail(2, `[four-symbol] 读卡失败：${rr.error}`);
    const old = rr.card;
    if (old.schemaVersion !== '2.0') fail(2, '仅 2.0 卡支持复判');
    const payload = readJsonArg(file, '任务文件');
    if (!payload || !payload.task || !payload.info) fail(1, '任务文件须为 {"task":{…},"info":{…}} 结构');
                                                               
    const REJUDGE_TRIGGERS = (schema.versions['2.0'] || {}).replanTriggers || [];
    const reasonArg = arg('--reason');
    if (!reasonArg) fail(1, `--rejudge 需要 --reason <触发器>（闭集：${REJUDGE_TRIGGERS.join(' / ')}）`);
    if (!REJUDGE_TRIGGERS.includes(reasonArg)) fail(1, `--reason 须为闭集触发器之一：${REJUDGE_TRIGGERS.join(' / ')}（实得 ${JSON.stringify(reasonArg)}）`);
    const T = require('./task-scale.js');
    const r = T.delegate(payload.task, payload.info, { schema, profile: '2.0', contract: payload.contract, rootDir });
    if (r.status !== 'OK' && r.status !== 'NEEDS_APPROVAL') {
      fail(2, `[four-symbol] 复判未通过（${r.status}）：${(r.errors || []).join('; ') || r.reason}`);
    }
    const card = r.spec;
    if (card.taskId !== id) fail(2, `复判产出的 taskId（${card.taskId}）须与原卡一致（${id}）`);
    const at = nowIso();
    const by = arg('--by') || card.author.id;
    card.revisions = old.revisions.slice();
    C.appendRevision(card, { at, by, action: 'rejudge', changes: { s: card.s, d: card.d, tier: card.approval.tier, reason: reasonArg } });
                                                              
    const v = C.validateCard(card, schema, { rootDir });
    if (!v.ok) fail(2, `[four-symbol] 复判后卡校验失败：${v.errors.join('; ')}`);
    const w = C.writeCard({ rootDir, card, schema });
    if (!w.ok) fail(3, `[four-symbol] 落盘失败：${w.error || (w.errors || []).join('; ')}`);
    printCard(card, { json: has('--json'), review: false, window: null });
    process.exit(r.status === 'NEEDS_APPROVAL' ? 4 : 0);
  }

                                                                                
  if (has('--contract')) {
    const id = arg('--contract');
    const rr = C.readCard({ rootDir, taskId: id, schema });
    if (!rr.ok) fail(2, `[four-symbol] 读卡失败：${rr.error}`);
    const card = rr.card;
    if (card.schemaVersion !== '2.0') fail(2, '仅 2.0 卡有执行契约');
    const c = C.checkContract(card, { rootDir, schema });
    if (!c.ok) fail(2, `[four-symbol] 执行契约不合法：${c.errors.join('; ')}`);
    const st = require('./approval-tier.js').approvalStatus(card, { nowMs: Date.now(), expiryDays: (schema.versions['2.0'] || {}).approvalExpiryDays, evidenceOk: C.makeEvidenceResolver(rootDir) });
                                                             
                                             
    const out = {
      taskId: card.taskId, task: card.task, s: card.s, d: card.d,
      plan: card.plan, expected: card.expected, verification: card.verification,
      killCondition: card.killCondition,
      approval: { tier: st.tier, required: st.required, approved: st.approved },
      executable: !st.required || st.approved,
      replanTriggers: card.plan.replanTriggers,
    };
    process.stdout.write(JSON.stringify(out, null, 2) + '\n');
    process.exit(0);
  }

                                                                                
  if (has('--coverage')) {
    const window = arg('--window');
    if (!window) fail(1, '--coverage 需要 --window <6 位窗口标识>');
    if (!/^\d{6}$/.test(window)) fail(1, `--window 须为 6 位窗口标识（收到 ${JSON.stringify(window)}）`);
    const dir = path.join(rootDir, C.CARD_DIR_REL);
    if (!fs.existsSync(dir)) fail(2, `[four-symbol] 受判面不可达：${dir} ⇒ 覆盖读数不可判读`);
    let files;
    try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort(); } catch (e) {
      fail(2, `[four-symbol] 判定记录目录不可读（${(e && (e.code || e.message)) || '未知'}）`);
    }
    const inWindow = (id) => String(id) === String(window) || String(id).startsWith(String(window) + '-');
    const cards = [];
    let unreadable = 0;
    for (const f of files) {
                                                              
      try { cards.push(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))); } catch (_) { unreadable++; }
    }
    const winCards = cards.filter((c) => c && inWindow(c.taskId));
    const curWin = Number(C.currentOpenWindowDetail(rootDir).id || NaN);
    const A = require('./approval-tier.js');
    const evOk = C.makeEvidenceResolver(rootDir);
    const l1 = {
      cards: winCards.length,
      unreadable,
      outcomes: winCards.filter((c) => c.outcome && ['done', 'killed', 'abandoned'].includes(c.outcome.status)).length,
                                                                                     
      pendingApproval: winCards.filter((c) => {
        if (c.schemaVersion !== '2.0') return false;
        const st = A.approvalStatus(c, { nowMs: Date.now(), expiryDays: (schema.versions['2.0'] || {}).approvalExpiryDays, evidenceOk: evOk });
        return st.required && !st.approved;
      }).length,
                                                           
      reviewOverdue: Number.isFinite(curWin) ? winCards.filter((c) => {
        if (!c.reviewBy) return false;
        const m = /(\d{5,6})/.exec(String(c.reviewBy));
        return !!m && Number(m[1]) < curWin;
      }).length : null,
    };
    let declared = null;
    let declaredError = null;
    const declArg = arg('--declared');
    if (declArg) {
      if (declArg.startsWith('plan:')) {
        const planPath = declArg.slice('plan:'.length);
        try {
          const text = fs.readFileSync(path.resolve(planPath), 'utf8');
                                                                 
                                                                       
                                                                     
          const tasks = [...text.matchAll(/^### (T\d+) · (.+)$/gm)].map((m) => ({ taskId: m[1], title: m[2].trim() }));
          declared = { window, tasks, source: declArg };
        } catch (e) { declaredError = `声明面（计划文档）不可读：${e.message}`; }
      } else {
                                                                    
        let j = null;
        try {
          const raw = fs.readFileSync(path.resolve(declArg));
          j = JSON.parse(C.decodeJsonBuffer(raw, '声明文件'));
        } catch (e) { declaredError = '声明文件不可读/非法 JSON：' + e.message; }
        if (!declaredError) {
          if (!j || typeof j !== 'object' || !Array.isArray(j.tasks)) {
            declaredError = '声明文件须为 {window, tasks:[{taskId,title}]}（缺 tasks 数组）';
          } else if (j.tasks.some((t) => !t || typeof t.taskId !== 'string' || !t.taskId.trim())) {
            declaredError = '声明文件的 tasks[] 每项须含非空 taskId';
          } else if (j.window && String(j.window) !== String(window)) {
            declaredError = `声明文件 window（${j.window}）≠ --window（${window}）`;
          } else {
            declared = { window: j.window || window, tasks: j.tasks, source: declArg };
          }
        }
      }
    }
    const boundaryNote = '能力边界：本读数只证「声明面 ↔ 判定记录」一致，不证声明面本身完整（声明面漏项 ⇒ 本读数看不出）。';
    let l2;
    let l2Exit = 0;
    if (declaredError) { l2 = { status: 'INVALID', error: declaredError }; l2Exit = 2; }
    else if (!declared) l2 = { status: '未测（缺声明面）' };
    else {
                                                                  
      const coversOf = (c) => (Array.isArray(c.covers) ? c.covers : []);
                                                                 
      const claims = (c, id) => c.taskId === id || c.taskId === `${window}-${id}` || coversOf(c).includes(id);
      const judged = winCards.filter((c) => declared.tasks.some((t) => claims(c, t.taskId)));
      const undecided = declared.tasks.filter((t) => !winCards.some((c) => claims(c, t.taskId))).map((t) => t.taskId);
      const extra = winCards.filter((c) => !declared.tasks.some((t) => claims(c, t.taskId))).map((c) => c.taskId);
      l2 = { status: 'measured', declared: declared.tasks.length, judged: judged.length, undecided, extra, source: declared.source };
      if (undecided.length || extra.length) l2Exit = has('--report-only') ? 0 : 2;
    }
    const out = { window, L1: l1, L2: l2, boundary: boundaryNote };
    if (has('--json')) process.stdout.write(JSON.stringify(out, null, 2) + '\n');
    else {
      process.stdout.write(`覆盖读数（窗 ${window}）\n`);
      process.stdout.write(`L1 判定面：卡 ${l1.cards} · 不可读卡 ${l1.unreadable} · 已回写 ${l1.outcomes} · 待批 ${l1.pendingApproval} · 复查过期 ${l1.reviewOverdue === null ? '未测（活跃窗口不可核验）' : l1.reviewOverdue}\n`);
      if (l2.status === '未测（缺声明面）') process.stdout.write('L2 任务面：未测（缺声明面）\n');
      else if (l2.status === 'INVALID') process.stdout.write(`L2 任务面：INVALID — ${l2.error}\n`);
      else process.stdout.write(`L2 任务面：声明 ${l2.declared} · 已判 ${l2.judged} · 未判 ${l2.undecided.length ? l2.undecided.join(', ') : '无'} · 多余卡 ${l2.extra.length ? l2.extra.join(', ') : '无'}\n`);
      process.stdout.write(boundaryNote + '\n');
    }
    process.exit(l2Exit);
  }

  fail(1, `缺少子命令\n\n${USAGE}`);
}

main();
