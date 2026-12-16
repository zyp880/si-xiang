'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const E = require('../lib/external.js');
const R = require('../lib/reconcile.js');

function tmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'si-xiang-test-'));
}
function clean(root) {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch (_) { /* best effort */ }
}
function base(over) {
  return Object.assign({
    taskId: 'task-1',
    task: 'Do a thing',
    decision: 'Do the thing with the existing endpoint; do not add a service.',
    state: 'known',
    confidence: 'high',
    risk: 'low',
    approval: 'none',
    needsHumanConfirmation: false,
    verification: { command: 'node -e "process.exit(0)"', artifact: '.task-preflight/task-1.json' },
    worstCase: 'If the endpoint fails, stop and ask the owner.',
    assumptions: ['The endpoint exists.'],
    alternatives: [{ option: 'Add a service', rejectedBecause: 'Too slow.' }],
    constraints: ['Ship this week.'],
    evidence: [{ ref: 'docs/api.md#export', commit: 'abc1234' }],
    gates: { rawSource: 'yes', expertTool: 'no', externalJudge: 'no' },
    decidedBy: 'alice',
    decidedAt: '2026-12-12T14:00:00+08:00',
    reviewBy: '2026-12-19',
  }, over || {});
}
function cardFor(taskId, tier) {
  return {
    taskId,
    schemaVersion: '2.0',
    task: 'Do a thing',
    s: 'S1',
    basis: { confidence: 'high', anchors: ['docs/api.md#export@abc1234'], unknowns: [] },
    approval: { tier: tier || 'A0', required: false },
    expected: { outcome: 'Do a thing — .task-preflight/' + taskId + '.json' },
    verification: { command: 'node -e "process.exit(0)"' },
    killCondition: 'If the endpoint fails, stop and ask the owner.',
  };
}

test('validateExternal accepts a complete decision record', () => {
  assert.deepStrictEqual(E.validateExternal(base()), []);
});

test('validateExternal rejects unknown fields and reserved taskIds', () => {
  assert.ok(E.validateExternal(base({ extra: 1 })).some((e) => e.includes('unknown field')));
  assert.ok(E.validateExternal(base({ taskId: 'CON' })).some((e) => e.includes('reserved')));
  assert.ok(E.validateExternal(base({ taskId: '..' })).some((e) => e.includes('taskId')));
});

test('uncertain requires decidedBy and needsHumanConfirmation', () => {
  const rec = base({ state: 'uncertain', needsHumanConfirmation: true });
  delete rec.decidedBy;
  const errors = E.validateExternal(rec);
  assert.ok(errors.some((e) => e.includes('decidedBy')));
});

test('gates only accepts yes/no in the public adapter', () => {
  const rec = base({ gates: { rawSource: 'yes', expertTool: 'unknown', externalJudge: 'no' } });
  assert.ok(E.validateExternal(rec).some((e) => e.includes('gates.expertTool')));
});

test('draft confirm records the human and the approver', () => {
  const draft = E.buildDraft({
    taskId: 'draft-1',
    task: 'Do a thing',
    decision: 'Use the existing endpoint.',
    suggested: {
      state: { value: 'uncertain', evidence: 'two readings', grounded: true },
      confidence: { value: 'medium', evidence: 'one source', grounded: true },
      risk: { value: 'medium', evidence: 'customer visible', grounded: true },
    },
  });
  const confirmed = E.confirmDraft(draft, ['state=uncertain', 'approval=single', 'verification=node -e "process.exit(0)"'], 'alice');
  assert.equal(confirmed.ok, true);
  const rec = E.draftToRecord(confirmed.draft);
  assert.equal(rec.decidedBy, 'alice');
  assert.equal(rec.approvedBy, 'alice');
  assert.equal(rec.decision, 'Use the existing endpoint.');
  assert.equal(rec.state, 'uncertain');
});

test('renderCard renders plain-language questions in English and Chinese', () => {
  const card = cardFor('task-1', 'A1');
  const record = {
    decision: 'Use the existing endpoint.',
    approval: 'single',
    status: 'pending_approval',
    risk: 'medium',
    verification: { command: 'node -e "process.exit(0)"', artifact: '.task-preflight/task-1.json' },
    decidedBy: 'alice',
    decidedAt: '2026-12-12T14:00:00+08:00',
    reviewBy: '2026-12-19',
  };
  const en = E.renderCard(card, record, { lang: 'en' });
  assert.ok(en.includes('Decision: Use the existing endpoint.'));
  assert.ok(en.includes('What this is: Do a thing'));
  assert.ok(en.includes('Where it stands: there is a known way to do this — follow it; confidence high; 1 person must approve (waiting for approval — do not start yet); impact is medium (one whole module)'));
  assert.ok(en.includes('Why we say so: docs/api.md#export@abc1234; no open questions'));
  assert.ok(en.includes('Done looks like: Do a thing (deliverable: .task-preflight/task-1.json)'));
  assert.ok(en.includes('How to verify: run node -e "process.exit(0)" — exit code 0 means it passes'));
  assert.ok(en.includes('When to stop: If the endpoint fails, stop and ask the owner.'));
  assert.ok(en.includes('Decided by: alice · 2026-12-12'));
  assert.ok(en.includes('Review by: 2026-12-19 (check again when it expires)'));
  const zh = E.renderCard(card, record, { lang: 'zh' });
  assert.ok(zh.includes('结论：Use the existing endpoint.'));
  assert.ok(zh.includes('要做什么：Do a thing'));
  assert.ok(zh.includes('现在什么情况：有现成做法，照着做就行；把握大；需要 1 个人批准（还没批准，先别动手）；影响中等（会碰一整个模块）'));
  assert.ok(zh.includes('为什么这么定：docs/api.md#export@abc1234；没有遗留问题'));
  assert.ok(zh.includes('做完是什么样：Do a thing（交付文件：.task-preflight/task-1.json）'));
  assert.ok(zh.includes('怎么算做完：运行 node -e "process.exit(0)"，退出码为 0 就算通过'));
  assert.ok(zh.includes('什么情况必须停：If the endpoint fails, stop and ask the owner.'));
  assert.ok(zh.includes('谁定的：alice · 2026-12-12'));
  assert.ok(zh.includes('什么时候再复核：2026-12-19（到期没复核，这条结论就要重新确认）'));
});

test('renderCard spells out risks, derived approval and open questions', () => {
  const card = cardFor('task-2', 'A2');
  card.basis.anchors = ['docs/a.md', 'docs/b.md'];
  card.basis.unknowns = ['the export fields'];
  const record = { approval: 'none', risk: 'high', status: 'pending_approval', decidedBy: 'alice' };
  const en = E.renderCard(card, record, { lang: 'en' });
  assert.ok(en.includes('impact is large (several modules or outside)'));
  assert.ok(en.includes('nobody else needs to approve (machine also requires: 1 person must approve)'));
  assert.ok(en.includes('Why we say so: docs/a.md (+1 more); 1 open question left: the export fields'));
  const zh = E.renderCard(card, record, { lang: 'zh' });
  assert.ok(zh.includes('影响大（会碰多个模块或对外面）'));
  assert.ok(zh.includes('不需要别人批准（按规则还要：需要 1 个人批准）'));
  assert.ok(zh.includes('为什么这么定：docs/a.md 等 2 处依据；还有 1 个问题没定：the export fields'));
});

test('writeRecord seals a hash, writes history, and check passes', () => {
  const root = tmpRoot();
  try {
    const rec = base();
    const record = E.writeRecord(root, rec, cardFor('task-1'), { status: 'recorded' });
    assert.equal(E.verifyRecordHash(record), true);
    assert.ok(fs.existsSync(E.historyPath(root, 'task-1')));
    E.writeJson(E.cardPath(root, 'task-1'), cardFor('task-1'));
    const check = E.checkRecords(root, { taskId: 'task-1' });
    assert.equal(check.code, 0);
    assert.ok(check.results[0].checks.includes('contentHash'));
  } finally {
    clean(root);
  }
});

test('tampering fails the hash check', () => {
  const root = tmpRoot();
  try {
    const record = E.writeRecord(root, base(), cardFor('task-1'), { status: 'recorded' });
    E.writeJson(E.cardPath(root, 'task-1'), cardFor('task-1'));
    const p = E.recordPath(root, 'task-1');
    const obj = JSON.parse(fs.readFileSync(p, 'utf8'));
    obj.worstCase = 'tampered';
    fs.writeFileSync(p, JSON.stringify(obj, null, 2));
    const check = E.checkRecords(root, { taskId: 'task-1' });
    assert.equal(check.code, 2);
    assert.ok(check.results[0].errors.some((e) => e.includes('contentHash mismatch')));
    assert.ok(record.contentHash);
  } finally {
    clean(root);
  }
});

test('pending approval becomes approved and check changes from 4 to 0', () => {
  const root = tmpRoot();
  try {
    const rec = base({ approval: 'single' });
    delete rec.approvedBy;
    const record = E.writeRecord(root, rec, cardFor('task-1', 'A1'), { status: 'pending_approval' });
    E.writeJson(E.cardPath(root, 'task-1'), cardFor('task-1', 'A1'));
    assert.equal(record.status, 'pending_approval');
    assert.equal(E.checkRecords(root, { taskId: 'task-1' }).code, 4);
    const approved = E.approveRecord(root, 'task-1', { by: 'bob', evidence: 'pr-42' });
    assert.equal(approved.code, 0);
    assert.equal(approved.record.approvedBy, 'bob');
    assert.equal(E.verifyRecordHash(approved.record), true);
    assert.equal(E.checkRecords(root, { taskId: 'task-1' }).code, 0);
  } finally {
    clean(root);
  }
});

test('rejected records fail the check', () => {
  const root = tmpRoot();
  try {
    E.writeRecord(root, base({ approval: 'single', approvedBy: 'bob' }), cardFor('task-1', 'A1'), { status: 'recorded' });
    E.writeJson(E.cardPath(root, 'task-1'), cardFor('task-1', 'A1'));
    const r = E.rejectRecord(root, 'task-1', { by: 'bob', reason: 'contract changed' });
    assert.equal(r.code, 0);
    const check = E.checkRecords(root, { taskId: 'task-1' });
    assert.equal(check.code, 2);
    assert.ok(check.results[0].errors.some((e) => e.includes('rejected')));
  } finally {
    clean(root);
  }
});

test('readJson strips a UTF-8 BOM', () => {
  const root = tmpRoot();
  try {
    const p = path.join(root, 'bom.json');
    fs.writeFileSync(p, '\uFEFF{"ok":true}', 'utf8');
    assert.deepStrictEqual(E.readJson(p), { ok: true });
  } finally {
    clean(root);
  }
});

test('readCard rejects path traversal', () => {
  assert.throws(() => E.readCard('.', '..\\..\\secret'), /invalid taskId/);
});

function writeEvidence(root, taskId, kind, obj) {
  const dir = path.join(root, '.task-preflight', 'evidence', taskId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, kind + '.json'), JSON.stringify(obj, null, 2));
}
function sha256Hex(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function reconcileSetup(taskId, recOver) {
  const root = tmpRoot();
  const cmd = 'node -e "process.exit(0)"';
  const rec = base(Object.assign({ taskId, approval: 'none', verification: { command: cmd, artifact: 'out.txt' } }, recOver || {}));
  E.writeRecord(root, rec, cardFor(taskId), { status: rec.approval === 'none' ? 'recorded' : 'pending_approval' });
  return { root, cmd };
}

test('reconcile reports unmeasured when no evidence has been captured', () => {
  const { root } = reconcileSetup('rec-u1');
  try {
    const r = R.reconcileRecord(root, 'rec-u1');
    assert.equal(r.verdict, 'unmeasured');
    assert.equal(r.code, 2);
    assert.ok(r.rows.some((x) => x.key === 'execution' && x.tag === 'todo'));
    assert.ok(r.rows.some((x) => x.key === 'artifact' && x.tag === 'todo'));
    const zh = R.renderReconcile(r, { lang: 'zh' });
    assert.ok(zh.includes('结论：还没测（unmeasured）'));
    assert.ok(zh.includes('验证命令还没跑——没有执行证据（先跑 --exec rec-u1）'));
    assert.ok(zh.includes('交付文件还没采集——没有产物证据（先跑 --artifacts rec-u1）'));
    assert.ok(zh.includes('没测的不能算通过'));
    const en = R.renderReconcile(r, { lang: 'en' });
    assert.ok(en.includes('Verdict: unmeasured'));
    assert.ok(en.includes('the verification command has not run yet — no execution evidence (run --exec rec-u1 first)'));
  } finally {
    clean(root);
  }
});

test('reconcile reports aligned when the recorded command and deliverable check out', () => {
  const { root, cmd } = reconcileSetup('rec-a1');
  try {
    fs.writeFileSync(path.join(root, 'out.txt'), 'hello', 'utf8');
    const sha = sha256Hex(fs.readFileSync(path.join(root, 'out.txt')));
    writeEvidence(root, 'rec-a1', 'execution', { command: cmd, exitCode: 0, startedAt: '2026-12-16T01:00:00.000Z', durationMs: 12 });
    writeEvidence(root, 'rec-a1', 'artifacts', { files: [{ path: 'out.txt', size: 5, sha256: 'sha256:' + sha }] });
    const r = R.reconcileRecord(root, 'rec-a1');
    assert.equal(r.verdict, 'aligned');
    assert.equal(r.code, 0);
    assert.ok(r.rows.every((x) => x.tag === 'ok'));
    const zh = R.renderReconcile(r, { lang: 'zh' });
    assert.ok(zh.includes('结论：对得上（aligned）'));
    assert.ok(zh.includes('验证命令跑过，退出码 0'));
    assert.ok(zh.includes('交付文件在，内容没变：out.txt'));
    assert.ok(zh.includes('当初说好要验的都验了，而且都过了。'));
    const en = R.renderReconcile(r, { lang: 'en' });
    assert.ok(en.includes('Verdict: aligned'));
    assert.ok(en.includes('the deliverable is present and unchanged: out.txt'));
  } finally {
    clean(root);
  }
});

test('reconcile reports drifted when the file changed after capture', () => {
  const { root, cmd } = reconcileSetup('rec-d1');
  try {
    fs.writeFileSync(path.join(root, 'out.txt'), 'hello', 'utf8');
    const sha = sha256Hex(fs.readFileSync(path.join(root, 'out.txt')));
    writeEvidence(root, 'rec-d1', 'execution', { command: cmd, exitCode: 0, startedAt: '2026-12-16T01:00:00.000Z', durationMs: 12 });
    writeEvidence(root, 'rec-d1', 'artifacts', { files: [{ path: 'out.txt', size: 5, sha256: 'sha256:' + sha }] });
    fs.writeFileSync(path.join(root, 'out.txt'), 'changed', 'utf8');
    const r = R.reconcileRecord(root, 'rec-d1');
    assert.equal(r.verdict, 'drifted');
    assert.equal(r.code, 2);
    assert.ok(r.rows.some((x) => x.key === 'artifact' && x.tag === 'fail'));
    const zh = R.renderReconcile(r, { lang: 'zh' });
    assert.ok(zh.includes('结论：对不上（drifted）'));
    assert.ok(zh.includes('交付文件采集之后被改过（hash 变了）：out.txt'));
    assert.ok(zh.includes('不能当完成'));
  } finally {
    clean(root);
  }
});

test('reconcile reports drifted on a failed command, a different command, or missing approval', () => {
  const a = reconcileSetup('rec-d2');
  try {
    writeEvidence(a.root, 'rec-d2', 'execution', { command: a.cmd, exitCode: 1, startedAt: '2026-12-16T01:00:00.000Z', durationMs: 7 });
    const r = R.reconcileRecord(a.root, 'rec-d2');
    assert.equal(r.verdict, 'drifted');
    assert.ok(r.rows.some((x) => x.key === 'execution' && x.tag === 'fail'));
  } finally {
    clean(a.root);
  }
  const b = reconcileSetup('rec-d3');
  try {
    writeEvidence(b.root, 'rec-d3', 'execution', { command: 'echo other', exitCode: 0, startedAt: '2026-12-16T01:00:00.000Z', durationMs: 3 });
    const r = R.reconcileRecord(b.root, 'rec-d3');
    assert.equal(r.verdict, 'drifted');
    const zh = R.renderReconcile(r, { lang: 'zh' });
    assert.ok(zh.includes('跑的命令和当初说好的不一致：实际是 echo other'));
  } finally {
    clean(b.root);
  }
  const c = reconcileSetup('rec-d4', { approval: 'single' });
  try {
    fs.writeFileSync(path.join(c.root, 'out.txt'), 'ok', 'utf8');
    const sha = sha256Hex(fs.readFileSync(path.join(c.root, 'out.txt')));
    writeEvidence(c.root, 'rec-d4', 'execution', { command: c.cmd, exitCode: 0, startedAt: '2026-12-16T01:00:00.000Z', durationMs: 4 });
    writeEvidence(c.root, 'rec-d4', 'artifacts', { files: [{ path: 'out.txt', size: 2, sha256: 'sha256:' + sha }] });
    const r = R.reconcileRecord(c.root, 'rec-d4');
    assert.equal(r.verdict, 'drifted');
    const zh = R.renderReconcile(r, { lang: 'zh' });
    assert.ok(zh.includes('还缺批准：已有 0 人，需要 1 人（状态：待批准）'));
  } finally {
    clean(c.root);
  }
});

test('reconcile fails closed on a missing or tampered record', () => {
  const root = tmpRoot();
  try {
    const missing = R.reconcileRecord(root, 'no-such-task');
    assert.equal(missing.code, 2);
    assert.equal(missing.verdict, null);
    const rec = base({ taskId: 'rec-t1' });
    E.writeRecord(root, rec, cardFor('rec-t1'), { status: 'recorded' });
    const p = E.recordPath(root, 'rec-t1');
    const obj = JSON.parse(fs.readFileSync(p, 'utf8'));
    obj.worstCase = 'tampered';
    fs.writeFileSync(p, JSON.stringify(obj, null, 2));
    const tampered = R.reconcileRecord(root, 'rec-t1');
    assert.equal(tampered.code, 2);
    assert.equal(tampered.verdict, null);
    assert.ok(/contentHash/.test(tampered.error));
  } finally {
    clean(root);
  }
});

test('delegate runs the packaged runtime end to end', (t) => {
  const root = tmpRoot();
  try {
    const rec = base({ taskId: 'e2e-1' });
    let r = E.delegate(rec, root, { timeout: 5000 });
    if (r.code !== 0 && /spawn|VirtualAlloc|UNKNOWN|EPERM|runtime/.test(String(r.message || ''))) {
      r = E.delegate(rec, root, { timeout: 5000 });
    }
    if (r.code !== 0 && /spawn|VirtualAlloc|UNKNOWN|EPERM|runtime/.test(String(r.message || ''))) {
      t.skip('runtime spawn is unavailable in this sandbox: ' + r.message);
      return;
    }
    assert.equal(r.code, 0);
    assert.ok(r.card && r.card.schemaVersion === '2.0');
    assert.ok(fs.existsSync(E.recordPath(root, 'e2e-1')));
    assert.ok(fs.existsSync(E.cardPath(root, 'e2e-1')));
    assert.equal(E.checkRecords(root, { taskId: 'e2e-1' }).code, 0);
  } finally {
    clean(root);
  }
});
