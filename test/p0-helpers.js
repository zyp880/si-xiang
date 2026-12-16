'use strict';
// P0 测试共用夹具（不是判据本体；判据在各 p0-*.test.js）。
const fs = require('fs');
const os = require('os');
const path = require('path');
const E = require('../lib/external.js');
const Evi = require('../lib/evidence.js');

const OK_CMD = process.platform === 'win32' ? 'cmd /c exit 0' : 'true';
const ZERO = 'sha256:' + '0'.repeat(64);

function tmpRoot() { return fs.mkdtempSync(path.join(os.tmpdir(), 'si-xiang-p0-')); }
function clean(root) { try { fs.rmSync(root, { recursive: true, force: true }); } catch (_) { /* best effort */ } }

function card(taskId, tier) {
  return {
    taskId,
    schemaVersion: '2.0',
    task: 'Do a thing',
    s: 'S1',
    basis: { confidence: 'high', anchors: [], unknowns: [] },
    approval: { tier: tier || 'A0', required: false },
    expected: { outcome: 'done' },
    verification: { command: OK_CMD },
    killCondition: 'If it fails, stop.',
  };
}

function record(taskId, over) {
  return Object.assign({
    taskId,
    task: 'Do a thing',
    decision: 'Do the thing with the existing endpoint.',
    state: 'known',
    confidence: 'high',
    risk: 'low',
    approval: 'none',
    needsHumanConfirmation: false,
    verification: { command: OK_CMD, artifact: 'dist/app.txt' },
    worstCase: 'If it fails, stop.',
    assumptions: [],
    alternatives: [],
    evidence: [],
    gates: { rawSource: 'no', expertTool: 'no', externalJudge: 'no' },
    decidedBy: 'alice',
    decidedAt: '2026-12-12T14:00:00+08:00',
    reviewBy: null,
  }, over || {});
}

function prepare(root, taskId, over, opts) {
  fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(root, 'dist', 'app.txt'), 'hello\n');
  const rec = record(taskId, over);
  const written = E.writeRecord(root, rec, card(taskId, (opts && opts.tier) || 'A0'), { status: (opts && opts.status) || 'recorded' });
  E.writeJson(E.cardPath(root, taskId), card(taskId, (opts && opts.tier) || 'A0'));
  return written;
}

function execution(root, taskId, over) {
  const obj = Object.assign({
    executionVersion: '1.0',
    runId: 'run-' + taskId,
    taskId,
    command: OK_CMD,
    cwd: root,
    startedAt: new Date(Date.now() - 60000).toISOString(),
    endedAt: new Date(Date.now() - 59000).toISOString(),
    durationMs: 1000,
    exitCode: 0,
    signal: null,
    error: null,
    timedOut: false,
    stdout: { sha256: ZERO, bytes: 0, preview: { text: '', truncated: false } },
    stderr: { sha256: ZERO, bytes: 0, preview: { text: '', truncated: false } },
    environment: { node: process.version, platform: process.platform, arch: process.arch, release: '', cwd: root, ci: {} },
    model: null,
    prompt: null,
    traceId: null,
    evalId: null,
    logs: null,
  }, over || {});
  return Evi.writeLatest(root, taskId, 'execution', obj).obj;
}

function artifacts(root, taskId) {
  fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(root, 'dist', 'app.txt'), 'hello\n');
  return Evi.captureArtifacts(root, taskId, { paths: ['dist'] }).artifacts;
}

function signoff(root, taskId, over) {
  return Evi.writeLatest(root, taskId, 'signoff', Object.assign({
    signoffVersion: '1.0',
    runId: 'so-' + taskId,
    taskId,
    by: 'reviewer',
    role: null,
    at: new Date().toISOString(),
    decisionHash: E.readRecord(root, taskId).contentHash,
    executionHash: Evi.readLatest(root, taskId, 'execution').obj.contentHash,
    artifactManifestHash: Evi.readLatest(root, taskId, 'artifacts').obj.contentHash,
    comment: null,
    evidenceRefs: [],
    signature: null,
  }, over || {})).obj;
}

module.exports = { OK_CMD, ZERO, tmpRoot, clean, card, record, prepare, execution, artifacts, signoff };
