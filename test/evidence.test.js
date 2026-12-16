'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const E = require('../lib/external.js');
const Evi = require('../lib/evidence.js');

const OK_CMD = process.platform === 'win32' ? 'cmd /c exit 0' : 'true';

function tmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'si-xiang-evidence-'));
}
function clean(root) {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch (_) { /* best effort */ }
}
function card(taskId) {
  return {
    taskId,
    schemaVersion: '2.0',
    task: 'Do a thing',
    s: 'S1',
    basis: { confidence: 'high', anchors: [], unknowns: [] },
    approval: { tier: 'A0', required: false },
    expected: { outcome: 'done' },
    verification: { command: OK_CMD },
    killCondition: 'If it fails, stop.',
  };
}
function record(taskId, artifact) {
  return {
    taskId,
    task: 'Do a thing',
    decision: 'Do the thing with the existing endpoint.',
    state: 'known',
    confidence: 'high',
    risk: 'low',
    approval: 'none',
    needsHumanConfirmation: false,
    verification: { command: OK_CMD, artifact },
    worstCase: 'If it fails, stop.',
    assumptions: [],
    alternatives: [],
    evidence: [],
    gates: { rawSource: 'no', expertTool: 'no', externalJudge: 'no' },
    decidedBy: 'alice',
    decidedAt: '2026-12-12T14:00:00+08:00',
    reviewBy: null,
  };
}
function prepare(root, taskId) {
  fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(root, 'dist', 'app.txt'), 'hello\n');
  const rec = record(taskId, 'dist/app.txt');
  E.writeRecord(root, rec, card(taskId), { status: 'recorded' });
  E.writeJson(E.cardPath(root, taskId), card(taskId));
  return rec;
}

test('captureExecution writes command, exit code and hashes', () => {
  const root = tmpRoot();
  try {
    prepare(root, 'e1');
    const r = Evi.captureExecution(root, 'e1', { model: 'test-model', traceId: 'tr-1' });
    assert.equal(r.code, 0);
    assert.equal(r.execution.exitCode, 0);
    assert.ok(r.execution.stdout.sha256.startsWith('sha256:'));
    assert.equal(r.execution.model.name, 'test-model');
    assert.equal(Evi.verifyContentHash(r.execution), true);
    assert.ok(fs.existsSync(Evi.latestPath(root, 'e1', 'execution')));
  } finally {
    clean(root);
  }
});

test('captureArtifacts hashes files and records git availability', () => {
  const root = tmpRoot();
  try {
    prepare(root, 'a1');
    const r = Evi.captureArtifacts(root, 'a1', { paths: ['dist'] });
    assert.equal(r.code, 0);
    assert.equal(r.artifacts.files.length, 1);
    assert.equal(r.artifacts.files[0].path, 'dist/app.txt');
    assert.ok(r.artifacts.files[0].sha256.startsWith('sha256:'));
    assert.equal(Evi.verifyContentHash(r.artifacts), true);
  } finally {
    clean(root);
  }
});

test('signed signoff and bundle verify; tampering fails', () => {
  const root = tmpRoot();
  try {
    prepare(root, 's1');
    const key = path.join(root, 'reviewer.pem');
    assert.equal(Evi.generateKey(key).code, 0);
    assert.equal(Evi.captureExecution(root, 's1', {}).code, 0);
    assert.equal(Evi.captureArtifacts(root, 's1', { paths: ['dist'] }).code, 0);
    const signoff = Evi.createSignoff(root, 's1', { by: 'alice', role: 'reviewer', keyPath: key });
    assert.equal(signoff.code, 0);
    assert.equal(signoff.signed, true);
    assert.equal(Evi.buildBundle(root, 's1').code, 0);
    // ★ ：--require-signature 现在必须带 --trusted-signers；本用例验的是产物篡改，
    //   用 --allow-untrusted 显式跳过信任校验（会留 warning）。
    const verify = Evi.verifyBundle(root, 's1', { requireSignature: true, allowUntrusted: true });
    assert.equal(verify.code, 0);
    assert.equal(verify.errors.length, 0);
    // 不写恒真断言：--allow-untrusted 跳过了信任校验 ⇒ 必须有一条 trust 告警。
    assert.ok(verify.warnings.some((w) => /allow-untrusted|trust/i.test(w)), JSON.stringify(verify.warnings));

    fs.writeFileSync(path.join(root, 'dist', 'app.txt'), 'tampered\n');
    const tampered = Evi.verifyBundle(root, 's1', { requireSignature: true, allowUntrusted: true });
    assert.equal(tampered.code, 2);
    assert.ok(tampered.errors.some((e) => e.includes('artifact hash mismatch')));
  } finally {
    clean(root);
  }
});

test('unsigned bundle is rejected by default; --allow-untrusted accepts it explicitly', () => {
  const root = tmpRoot();
  try {
    prepare(root, 'u1');
    Evi.captureExecution(root, 'u1', {});
    Evi.captureArtifacts(root, 'u1', { paths: ['dist'] });
    assert.equal(Evi.createSignoff(root, 'u1', { by: 'alice' }).code, 0);
    assert.equal(Evi.buildBundle(root, 'u1').code, 0);
    // ★ 既有修复（S1-6 / D-D）：未签名 bundle 默认拒绝；唯一逃逸口要留 warning。
    assert.equal(Evi.verifyBundle(root, 'u1', {}).code, 2);
    const escaped = Evi.verifyBundle(root, 'u1', { allowUntrusted: true });
    assert.equal(escaped.code, 0);
    assert.ok(escaped.warnings.some((w) => /allow-untrusted/i.test(w)));
    assert.equal(Evi.verifyBundle(root, 'u1', { requireSignature: true }).code, 2);
  } finally {
    clean(root);
  }
});

test('trusted signer allowlist rejects an unknown fingerprint or a name mismatch', () => {
  const root = tmpRoot();
  try {
    prepare(root, 't1');
    const key = path.join(root, 'reviewer.pem');
    Evi.generateKey(key);
    Evi.captureExecution(root, 't1', {});
    Evi.captureArtifacts(root, 't1', { paths: ['dist'] });
    const s = Evi.createSignoff(root, 't1', { by: 'alice', keyPath: key });
    Evi.buildBundle(root, 't1');
    const trusted = path.join(root, 'trusted.json');
    fs.writeFileSync(trusted, JSON.stringify({ [s.signoff.signature.keyFingerprint]: { name: 'alice' } }), 'utf8');
    assert.equal(Evi.verifyBundle(root, 't1', { trustedSigners: trusted, requireSignature: true }).code, 0);
    fs.writeFileSync(trusted, JSON.stringify({ [s.signoff.signature.keyFingerprint]: { name: 'bob' } }), 'utf8');
    const mismatch = Evi.verifyBundle(root, 't1', { trustedSigners: trusted, requireSignature: true });
    assert.equal(mismatch.code, 2);
    assert.ok(mismatch.errors.some((e) => e.includes('does not match')));
  } finally {
    clean(root);
  }
});

test('bundle signature verifies and artifact tampering is detected', () => {
  const root = tmpRoot();
  try {
    prepare(root, 'b1');
    const key = path.join(root, 'reviewer.pem');
    Evi.generateKey(key);
    Evi.captureExecution(root, 'b1', {});
    Evi.captureArtifacts(root, 'b1', { paths: ['dist'] });
    Evi.createSignoff(root, 'b1', { by: 'alice', keyPath: key });
    assert.equal(Evi.buildBundle(root, 'b1').code, 0);
    assert.equal(Evi.signBundle(root, 'b1', key).code, 0);
    assert.equal(Evi.verifyBundle(root, 'b1', { requireSignature: true, allowUntrusted: true }).code, 0);
    fs.writeFileSync(path.join(root, 'dist', 'app.txt'), 'changed\n');
    assert.equal(Evi.verifyBundle(root, 'b1', { requireSignature: true, allowUntrusted: true }).code, 2);
  } finally {
    clean(root);
  }
});

test('bundle is refused when a layer is missing', () => {
  const root = tmpRoot();
  try {
    prepare(root, 'm1');
    const r = Evi.buildBundle(root, 'm1');
    assert.equal(r.code, 2);
    assert.ok(r.message.includes('--exec'));
  } finally {
    clean(root);
  }
});
