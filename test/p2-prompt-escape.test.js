'use strict';
// T-P2-SAFE：--prompt-file 路径逃逸拒绝（与 artifacts / bundle link 同一把尺子）
// T-P2 编号：P2 · 安全边界补齐
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Evi = require('../lib/evidence.js');
const H = require('./p0-helpers.js');

test('T-P2-SAFE-01-a --prompt-file 逃出 root ⇒ 拒绝（2）且命令不执行', () => {
  const root = H.tmpRoot();
  const outside = path.join(os.tmpdir(), 'si-xiang-outside-prompt-' + process.pid + '-' + Date.now() + '.txt');
  try {
    fs.writeFileSync(outside, 'secret prompt\n', 'utf8');
    H.prepare(root, 'pe-1', { verification: { command: 'echo x > EXECUTED.txt', artifact: 'dist/app.txt' } });
    const relOutside = path.relative(root, outside);
    const r = Evi.captureExecution(root, 'pe-1', { promptFile: relOutside });
    assert.equal(r.code, 2, r.message);
    assert.match(String(r.message), /escape/i);
    assert.equal(fs.existsSync(path.join(root, 'EXECUTED.txt')), false, 'the command must not run');
  } finally {
    try { fs.rmSync(outside, { force: true }); } catch (_) { /* best effort */ }
    H.clean(root);
  }
});

test('T-P2-SAFE-01-b --prompt-file 在 root 内 ⇒ 允许（0）且实现相对路径', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'pe-2', { verification: { command: 'echo x > EXECUTED.txt', artifact: 'dist/app.txt' } });
    fs.writeFileSync(path.join(root, 'prompt.txt'), 'in-tree prompt\n', 'utf8');
    const r = Evi.captureExecution(root, 'pe-2', { promptFile: 'prompt.txt' });
    assert.equal(r.code, 0, r.message);
    assert.equal(r.execution.prompt.path, 'prompt.txt');
  } finally { H.clean(root); }
});

test('T-P2-SAFE-01-c --prompt-file 指向目录 ⇒ 拒绝（2）不抛异常，命令不执行', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'pe-3', { verification: { command: 'echo x > EXECUTED.txt', artifact: 'dist/app.txt' } });
    let out = null;
    try { out = Evi.captureExecution(root, 'pe-3', { promptFile: '.' }); } catch (e) { out = { code: -1, message: 'THREW: ' + e.message }; }
    assert.equal(out.code, 2, out.message);
    assert.match(String(out.message), /regular file/i);
    assert.equal(fs.existsSync(path.join(root, 'EXECUTED.txt')), false, 'the command must not run');
  } finally { H.clean(root); }
});

test('T-P2-SAFE-01-d --prompt-file 经符号链接/联接逃出 root ⇒ 拒绝（2）', (t) => {
  const root = H.tmpRoot();
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'si-xiang-outside-link-'));
  try {
    fs.writeFileSync(path.join(outDir, 'secret.txt'), 'secret via link\n', 'utf8');
    let promptRel = null;
    try { fs.symlinkSync(outDir, path.join(root, 'linkdir'), 'junction'); promptRel = 'linkdir/secret.txt'; } catch (_) { /* try file symlink */ }
    if (!promptRel) {
      try { fs.symlinkSync(path.join(outDir, 'secret.txt'), path.join(root, 'link.txt'), 'file'); promptRel = 'link.txt'; } catch (_) { /* none */ }
    }
    if (!promptRel) { t.skip('symlink/junction not permitted here'); return; }
    H.prepare(root, 'pe-4', { verification: { command: 'echo x > EXECUTED.txt', artifact: 'dist/app.txt' } });
    const r = Evi.captureExecution(root, 'pe-4', { promptFile: promptRel });
    assert.equal(r.code, 2, r.message);
    assert.match(String(r.message), /escape/i);
    assert.equal(fs.existsSync(path.join(root, 'EXECUTED.txt')), false, 'the command must not run');
  } finally {
    try { fs.rmSync(outDir, { recursive: true, force: true }); } catch (_) { /* best effort */ }
    H.clean(root);
  }
});

test('T-P2-SAFE-01-e root 内以 .. 开头的普通文件名（..prompt.txt）不被误拒', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'pe-5', { verification: { command: 'echo x > EXECUTED.txt', artifact: 'dist/app.txt' } });
    fs.writeFileSync(path.join(root, '..prompt.txt'), 'ok\n', 'utf8');
    const r = Evi.captureExecution(root, 'pe-5', { promptFile: '..prompt.txt' });
    assert.equal(r.code, 0, r.message);
  } finally { H.clean(root); }
});
