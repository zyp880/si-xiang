'use strict';
// T-P2-RUNLIB：delegate 进程内调用 runtime（不经子进程）与既有语义保持
// T-P2 编号：P2 · 运行时库化（去 delegate 子进程）
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const E = require('../lib/external.js');
const H = require('./p0-helpers.js');

test('T-P2-RUNLIB-01-a delegate 不再启动子进程（spawnSync 被禁仍成功）', () => {
  const root = H.tmpRoot();
  try {
    const script = [
      "const cp = require('child_process');",
      "for (const k of ['spawnSync', 'spawn', 'execFileSync', 'execSync', 'execFile', 'exec']) cp[k] = function () { throw new Error('child_process.' + k + ' called: delegate must be in-process'); };",
      'const E = require(' + JSON.stringify(path.resolve(__dirname, '..', 'lib', 'external.js')) + ');',
      'const r = E.delegate(JSON.parse(process.argv[2]), process.argv[1], {});',
      'process.stdout.write(JSON.stringify({ code: r.code, message: r.message || "" }));',
    ].join('\n');
    const r = spawnSync(process.execPath, ['-e', script, root, JSON.stringify(H.record('rl-1'))], { encoding: 'utf8', timeout: 60000 });
    assert.equal(r.status, 0, 'probe crashed: ' + String(r.stderr || '').slice(0, 400));
    const out = JSON.parse(String(r.stdout || '{}'));
    assert.equal(out.code, 0, out.message + ' :: ' + String(r.stderr || '').slice(0, 400));
    assert.ok(fs.existsSync(E.cardPath(root, 'rl-1')), 'card must be written by the in-process delegate');
    assert.equal(E.checkRecords(root, { taskId: 'rl-1' }).code, 0);
  } finally { H.clean(root); }
});

test('T-P2-RUNLIB-01-b dryRun：不写卡、不写记录', () => {
  const root = H.tmpRoot();
  try {
    const r = E.delegate(H.record('rl-2'), root, { dryRun: true });
    assert.equal(r.code, 0, r.message);
    assert.equal(fs.existsSync(E.cardPath(root, 'rl-2')), false);
    assert.equal(fs.existsSync(E.recordPath(root, 'rl-2')), false);
  } finally { H.clean(root); }
});

test('T-P2-RUNLIB-01-c 弱声明（risk high + approval none）仍被拒（code 2）且不留孤儿卡', () => {
  const root = H.tmpRoot();
  try {
    const r = E.delegate(Object.assign(H.record('rl-3'), { risk: 'high' }), root, {});
    assert.equal(r.code, 2);
    assert.match(String(r.message), /weaker than the machine-derived tier/);
    assert.equal(fs.existsSync(E.recordPath(root, 'rl-3')), false);
    assert.equal(fs.existsSync(E.cardPath(root, 'rl-3')), false, 'the rejected card must be rolled back');
  } finally { H.clean(root); }
});
