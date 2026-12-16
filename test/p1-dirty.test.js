'use strict';
// T-P1-S1-07：脏树 fail-closed（S1-7）
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const E = require('../lib/external.js');
const Evi = require('../lib/evidence.js');
const H = require('./p0-helpers.js');

function git(root, args) {
  return spawnSync('git', args, { cwd: root, encoding: 'utf8' });
}

function initClean(root) {
  let r = git(root, ['init', '-q']);
  if (r.status !== 0) return false;
  git(root, ['config', 'user.email', 'test@example.com']);
  git(root, ['config', 'user.name', 'test']);
  return true;
}

function commitAll(root) {
  git(root, ['add', '-A']);
  const r = git(root, ['commit', '-q', '-m', 'init']);
  return r.status === 0;
}

test('T-P1-S1-07-a 脏树：--artifacts 拒绝', () => {
  const root = H.tmpRoot();
  try {
    if (!initClean(root)) return;
    H.prepare(root, 'd-a');
    assert.equal(commitAll(root), true);
    fs.writeFileSync(path.join(root, 'dirty.txt'), 'uncommitted');
    const r = Evi.captureArtifacts(root, 'd-a', { paths: ['dist'] });
    assert.equal(r.code, 2, r.message);
    assert.match(r.message, /dirty/i);
  } finally { H.clean(root); }
});

test('T-P1-S1-07-b --allow-dirty 放行并留痕', () => {
  const root = H.tmpRoot();
  try {
    if (!initClean(root)) return;
    H.prepare(root, 'd-b');
    assert.equal(commitAll(root), true);
    fs.writeFileSync(path.join(root, 'dirty.txt'), 'uncommitted');
    const r = Evi.captureArtifacts(root, 'd-b', { paths: ['dist'], allowDirty: true });
    assert.equal(r.code, 0, r.message);
    assert.equal(r.artifacts.git.dirty, true);
    assert.ok(Array.isArray(r.artifacts.warnings) && r.artifacts.warnings.some((w) => /dirty/i.test(w)));
  } finally { H.clean(root); }
});

test('T-P1-S1-07-c 干净树：--exec 放行', () => {
  const root = H.tmpRoot();
  try {
    if (!initClean(root)) return;
    H.prepare(root, 'd-c', { verification: { command: 'node -e "console.log(1)"', artifact: 'dist/app.txt' } });
    assert.equal(commitAll(root), true);
    const r = Evi.captureExecution(root, 'd-c', {});
    assert.equal(r.code, 0, r.message);
  } finally { H.clean(root); }
});

test('T-P1-S1-07-d 脏树：--exec 拒绝且命令未执行', () => {
  const root = H.tmpRoot();
  try {
    if (!initClean(root)) return;
    H.prepare(root, 'd-d', { verification: { command: 'node -e "require(\'fs\').writeFileSync(\'EXECUTED.txt\',\'x\')"', artifact: 'dist/app.txt' } });
    assert.equal(commitAll(root), true);
    fs.writeFileSync(path.join(root, 'dirty.txt'), 'uncommitted');
    const r = Evi.captureExecution(root, 'd-d', {});
    assert.equal(r.code, 2, r.message);
    assert.equal(fs.existsSync(path.join(root, 'EXECUTED.txt')), false);
  } finally { H.clean(root); }
});

test('T-P1-S1-07-e 非 git 目录不误伤', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'd-e');
    const r = Evi.captureArtifacts(root, 'd-e', { paths: ['dist'] });
    assert.equal(r.code, 0, r.message);
  } finally { H.clean(root); }
});

test('T-P1-S1-07-i 标准流程（delegate 写卡/证据）不判脏', () => {
  const root = H.tmpRoot();
  try {
    if (!initClean(root)) return;
    H.prepare(root, 'dl-1', { verification: { command: 'node -e "0"', artifact: 'dist/app.txt' } });
    assert.equal(commitAll(root), true);
    const d = E.delegate(H.record('dl-2'), root, {});
    assert.equal(d.code, 0, d.message);
    // delegate 刚写的卡（.wflow/data/four-symbol）与记录（.task-preflight）必须被排除
    const ex = Evi.captureExecution(root, 'dl-2', {});
    assert.equal(ex.code, 0, ex.message);
  } finally { H.clean(root); }
});

test('T-P1-S1-07-g 执行层脏、产物层干净 ⇒ 验包仍 2（逐层看脏标记）', () => {
  const root = H.tmpRoot();
  try {
    if (!initClean(root)) return;
    H.prepare(root, 'd-g', { verification: { command: 'node -e "0"', artifact: 'dist/app.txt' } });
    assert.equal(commitAll(root), true);
    fs.writeFileSync(path.join(root, 'dirty.txt'), 'x');
    const ex = Evi.captureExecution(root, 'd-g', { allowDirty: true });
    assert.equal(ex.code, 0, ex.message);
    fs.unlinkSync(path.join(root, 'dirty.txt'));
    const ar = Evi.captureArtifacts(root, 'd-g', { paths: ['dist'] });
    assert.equal(ar.code, 0, ar.message);
    assert.equal(ar.artifacts.git.dirty, false);
    assert.equal(Evi.createSignoff(root, 'd-g', { by: 'rev' }).code, 0);
    assert.equal(Evi.buildBundle(root, 'd-g').code, 0);
    const v = Evi.verifyBundle(root, 'd-g', { allowUntrusted: true });
    assert.equal(v.code, 2, v.errors.join('|'));
    assert.ok(v.errors.some((e) => /execution/.test(e)), v.errors.join('|'));
  } finally { H.clean(root); }
});

test('T-P1-S1-07-h 篡改记录时 --check --run 不执行命令', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'd-h', { verification: { command: 'node -e "require(\'fs\').writeFileSync(\'PWNED.txt\',\'x\')"', artifact: 'dist/app.txt' } });
    const p = E.recordPath(root, 'd-h');
    const obj = JSON.parse(fs.readFileSync(p, 'utf8'));
    obj.worstCase = 'tampered';
    fs.writeFileSync(p, JSON.stringify(obj, null, 2));
    const r = E.checkRecords(root, { taskId: 'd-h', run: true });
    assert.equal(r.code, 2);
    assert.equal(fs.existsSync(path.join(root, 'PWNED.txt')), false, 'a tampered record must never be executed');
  } finally { H.clean(root); }
});

test('T-P1-S1-07-f signoff 记录 git 状态；脏证据验包判红', () => {
  const root = H.tmpRoot();
  try {
    if (!initClean(root)) return;
    H.prepare(root, 'd-f');
    assert.equal(commitAll(root), true);
    fs.writeFileSync(path.join(root, 'dirty.txt'), 'uncommitted');
    const ex = Evi.captureExecution(root, 'd-f', { allowDirty: true });
    assert.equal(ex.code, 0, ex.message);
    const art = Evi.captureArtifacts(root, 'd-f', { paths: ['dist'], allowDirty: true });
    assert.equal(art.code, 0, art.message);
    const so = Evi.createSignoff(root, 'd-f', { by: 'reviewer' });
    assert.equal(so.code, 0, so.message);
    assert.equal(so.signoff.git.dirty, true);
    const bundle = Evi.buildBundle(root, 'd-f');
    assert.equal(bundle.code, 0, bundle.message);
    const verify = Evi.verifyBundle(root, 'd-f', { allowUntrusted: true });
    assert.equal(verify.code, 2, 'dirty evidence must fail verification');
    assert.ok(verify.errors.some((e) => /dirty/i.test(e)), verify.errors.join('|'));
    const allowed = Evi.verifyBundle(root, 'd-f', { allowUntrusted: true, allowDirty: true });
    assert.equal(allowed.code, 0, allowed.errors.join('|'));
  } finally { H.clean(root); }
});
