'use strict';
// T-P1-S2-05：Windows 执行形态（引号/空格/管道/中文原样传递）
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Evi = require('../lib/evidence.js');
const H = require('./p0-helpers.js');

function run(cmd) { return Evi.runCaptured(cmd, [], process.cwd(), { shell: true }); }

test('T-P1-S2-05-a 含引号的 node -e 命令完整执行', () => {
  const r = run('node -e "console.log(\'a b\')"');
  assert.equal(r.status, 0, String(r.stderr).slice(0, 300));
  assert.equal(String(r.stdout).trim(), 'a b');
});

test('T-P1-S2-05-b 管道不被吞掉', () => {
  const r = run('node -e "console.log(\'x|y\')"');
  assert.equal(r.status, 0, String(r.stderr).slice(0, 300));
  assert.equal(String(r.stdout).trim(), 'x|y');
});

test('T-P1-S2-05-c 中文参数不被破坏', () => {
  const r = run('node -e "console.log(\'中文-ok\')"');
  assert.equal(r.status, 0, String(r.stderr).slice(0, 300));
  assert.equal(String(r.stdout).trim(), '中文-ok');
});

test('T-P1-S2-05-d 含空格路径的引号命令可执行', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'si-xiang space-'));
  try {
    const f = path.join(dir, 'a b.txt');
    fs.writeFileSync(f, 'hello');
    const cmd = process.platform === 'win32'
      ? 'node -e "console.log(require(\'fs\').readFileSync(process.argv[1],\'utf8\'))" "' + f + '"'
      : 'node -e "console.log(require(\'fs\').readFileSync(process.argv[1],\'utf8\'))" "' + f.replace(/"/g, '\\"') + '"';
    const r = run(cmd);
    assert.equal(r.status, 0, String(r.stderr).slice(0, 300));
    assert.equal(String(r.stdout).trim(), 'hello');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T-P1-S2-05-e check --run 走同一执行形态', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'sh-run', { verification: { command: 'node -e "console.log(\'a b\')"', artifact: 'dist/app.txt' } });
    const r = require('../lib/external.js').checkRecords(root, { taskId: 'sh-run', run: true });
    assert.equal(r.code, 0, r.message);
  } finally { H.clean(root); }
});
