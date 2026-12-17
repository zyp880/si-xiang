'use strict';
// P3 · package.json 的 test 入口：必须走 scripts/test.js（逐文件列举）。
// 为什么：Node 24 下 `node --test test/` 报 ERR_UNSUPPORTED_DIR_IMPORT（目录 import 不受支持），
//   发布包里 `npm test` 会直接失败；scripts/test.js 已按目录 readdir 收集 *.test.js。
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const pkgPath = path.join(__dirname, '..', 'package.json');

test('P3-PKG-01 test 脚本指向 scripts/test.js（不传目录）', () => {
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  assert.strictEqual(pkg.scripts.test, 'node scripts/test.js');
});

test('P3-PKG-02 scripts/test.js 存在且按 *.test.js 收集', () => {
  const runner = path.join(__dirname, '..', 'scripts', 'test.js');
  assert.ok(fs.existsSync(runner));
  const src = fs.readFileSync(runner, 'utf8');
  assert.ok(src.includes("endsWith('.test.js')"));
});
