'use strict';
// T-P1-SP-B-01：阶段 B 就绪门禁 / 试用包 / 回收验收
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Evi = require('../lib/evidence.js');
const SB = require('../lib/stage-b.js');
const H = require('./p0-helpers.js');

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

function makeTrial(root, id) {
  H.prepare(root, id);
  const key = path.join(root, 'trial-key.pem');
  assert.equal(Evi.generateKey(key).code, 0);
  assert.equal(Evi.captureExecution(root, id, { chainKey: key }).code, 0);
  assert.equal(Evi.captureArtifacts(root, id, { paths: ['dist'], chainKey: key }).code, 0);
  assert.equal(Evi.createSignoff(root, id, { by: 'partner-signer', keyPath: key, chainKey: key }).code, 0);
  assert.equal(Evi.buildBundle(root, id).code, 0);
  const plan = {
    planVersion: '1.0',
    partnerId: 'partner-001',
    partnerName: 'Example Studio',
    contact: 'security@example.com',
    taskId: id,
    scenario: 'Run one real release review on their own repository.',
    startBy: day(-1),
    endBy: day(1),
    dataBoundary: 'no-pii',
    successCriteria: ['The bundle verifies', 'A human signs off the decision'],
    // 计划的签署时间必须早于执行（否则 verify-trial 的 signer-time 检查会判红）。
    signer: { name: 'Signer', role: 'CTO', signedAt: new Date(Date.now() - 120000).toISOString() },
  };
  fs.writeFileSync(path.join(root, 'trial-plan.json'), JSON.stringify(plan, null, 2));
  return plan;
}

function writeReport(file, ok) {
  fs.writeFileSync(file, JSON.stringify({
    reportVersion: '1.0',
    verifiedAt: new Date().toISOString(),
    productTests: { ok, pass: ok ? 60 : 50, fail: ok ? 0 : 10, total: 60 },
    openPackCheck: { ok, exitCode: ok ? 0 : 2 },
  }, null, 2));
}

function withDirs(fn) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-b-'));
  const partners = path.join(base, 'partners');
  const trials = path.join(base, 'trials');
  fs.mkdirSync(partners, { recursive: true });
  fs.mkdirSync(trials, { recursive: true });
  try { return fn(base, partners, trials); } finally { fs.rmSync(base, { recursive: true, force: true }); }
}

test('T-P1-SP-B-01-a issue-pack 生成七件套', () => {
  withDirs((base) => {
    const out = path.join(base, 'pack');
    const r = SB.issuePack(out);
    assert.equal(r.code, 0, r.message);
    for (const f of SB.REQUIRED_PACK_FILES) assert.equal(fs.existsSync(path.join(out, f)), true, f);
    const tpl = JSON.parse(fs.readFileSync(path.join(out, 'trial-plan.template.json'), 'utf8'));
    assert.equal(tpl.planVersion, '1.0');
  });
});

test('T-P1-SP-B-01-b readiness：机器面绿但无设计伙伴/真实试用 ⇒ BLOCKED_EXTERNAL(4)', () => {
  withDirs((base, partners, trials) => {
    const report = path.join(base, 'engine-report.json');
    writeReport(report, true);
    const r = SB.readiness({ reportPath: report, partnersDir: partners, trialsDir: trials });
    assert.equal(r.status, 'BLOCKED_EXTERNAL', JSON.stringify(r.checks));
    assert.equal(r.code, 4);
    assert.deepEqual(r.missing.sort(), ['B7', 'B8']);
  });
});

test('T-P1-SP-B-01-c readiness：报告红 ⇒ NOT_READY(2)', () => {
  withDirs((base, partners, trials) => {
    const report = path.join(base, 'engine-report.json');
    writeReport(report, false);
    const r = SB.readiness({ reportPath: report, partnersDir: partners, trialsDir: trials });
    assert.equal(r.status, 'NOT_READY');
    assert.equal(r.code, 2);
  });
});

test('T-P1-SP-B-01-d readiness：伙伴 + 可重验的试用 ⇒ READY(0)', () => {
  withDirs((base, partners, trials) => {
    const report = path.join(base, 'engine-report.json');
    writeReport(report, true);
    fs.writeFileSync(path.join(partners, 'partner-001.json'), JSON.stringify({ partnerId: 'partner-001', name: 'Example Studio', contact: 'a@b.c', registeredAt: day(-2), consent: true }));
    // 真 trial：bundle 可被 readiness 重新验证（不是手写 trial-result.json）
    makeTrial(path.join(trials, 'partner-001'), 'trial-001');
    const r = SB.readiness({ reportPath: report, partnersDir: partners, trialsDir: trials });
    assert.equal(r.status, 'READY', JSON.stringify(r.checks));
    assert.equal(r.code, 0);
  });
});

test('T-P1-SP-B-01-d2 只有手写 trial-result.json 不算真实试用 ⇒ BLOCKED_EXTERNAL', () => {
  withDirs((base, partners, trials) => {
    const report = path.join(base, 'engine-report.json');
    writeReport(report, true);
    fs.writeFileSync(path.join(partners, 'partner-001.json'), JSON.stringify({ partnerId: 'partner-001', name: 'Example Studio', contact: 'a@b.c', registeredAt: day(-2), consent: true }));
    const tr = path.join(trials, 'partner-001');
    fs.mkdirSync(tr, { recursive: true });
    fs.writeFileSync(path.join(tr, 'trial-result.json'), JSON.stringify({ resultVersion: '1.0', checks: [{ id: 'bundle', ok: true }] }));
    const r = SB.readiness({ reportPath: report, partnersDir: partners, trialsDir: trials });
    assert.equal(r.status, 'BLOCKED_EXTERNAL', JSON.stringify(r.checks));
    assert.equal(r.code, 4);
  });
});

test('T-P1-SP-B-01-e verify-trial：真实正例 0，篡改 2', () => {
  const root = H.tmpRoot();
  try {
    makeTrial(root, 'trial-001');
    const ok = SB.verifyTrial(root);
    assert.equal(ok.code, 0, ok.errors.join('|'));
    assert.equal(fs.existsSync(path.join(root, 'trial-result.json')), true);
    fs.writeFileSync(path.join(root, 'dist', 'app.txt'), 'tampered');
    const bad = SB.verifyTrial(root);
    assert.equal(bad.code, 2);
    assert.ok(bad.errors.some((e) => /artifact hash mismatch|contentHash/.test(e)), bad.errors.join('|'));
  } finally { H.clean(root); }
});

test('T-P1-SP-B-01-f verify-trial：fixture 任务名被拒、无 plan 被拒', () => {
  const root = H.tmpRoot();
  try {
    makeTrial(root, 'test-001');
    const r = SB.verifyTrial(root);
    assert.equal(r.code, 2);
    assert.ok(r.errors.some((e) => /fixture/.test(e)), r.errors.join('|'));
    const root2 = H.tmpRoot();
    try {
      makeTrial(root2, 'test1');
      const r2 = SB.verifyTrial(root2);
      assert.equal(r2.code, 2, 'test1 must also be treated as a fixture');
    } finally { H.clean(root2); }
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-b-empty-'));
    try {
      const e = SB.verifyTrial(empty);
      assert.equal(e.code, 2);
    } finally { fs.rmSync(empty, { recursive: true, force: true }); }
  } finally { H.clean(root); }
});
