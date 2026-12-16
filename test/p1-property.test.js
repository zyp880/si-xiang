'use strict';
// T-P1-06：性质测试子集（SP-P1-06）
// 随机输入只断言「不崩溃 + 不变量成立」，不枚举具体错误串。
const test = require('node:test');
const assert = require('node:assert');
const E = require('../lib/external.js');
const Evi = require('../lib/evidence.js');

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
// 控制字符用 fromCharCode 生成，避免源码里出现裸控制字节（载体字节守卫）。
const CONTROL = String.fromCharCode(0) + String.fromCharCode(27);
const alphabet = 'abcXYZ019 _-.:/<>@#~' + CONTROL + '中😀"\'|%$(){}[]';
function randomString(r, max) {
  const n = Math.floor(r() * (max || 80));
  let s = '';
  for (let i = 0; i < n; i++) s += alphabet[Math.floor(r() * alphabet.length)];
  return s;
}

test('T-P1-06-a validateExternal 对 200 组随机输入不抛异常', () => {
  const r = rng(20261213);
  for (let i = 0; i < 200; i++) {
    const rec = {
      taskId: i % 3 === 0 ? randomString(r, 20) : 'prop-' + i,
      task: randomString(r, 200),
      decision: randomString(r, 200),
      state: ['known', 'unknown', 'uncertain', 'missing'][i % 4],
      confidence: ['high', 'medium', 'low'][i % 3],
      risk: ['low', 'medium', 'high'][i % 3],
      verification: { command: randomString(r, 100), artifact: randomString(r, 60) },
      worstCase: randomString(r, 120),
    };
    const out = E.validateExternal(rec);
    assert.ok(Array.isArray(out), 'must always return an array');
  }
});

test('T-P1-06-b contentHash 只依赖内容（键序无关）', () => {
  const a = { taskId: 'p-1', task: 't', nested: { a: 1, b: [2, 3] } };
  const b = { nested: { b: [2, 3], a: 1 }, task: 't', taskId: 'p-1' };
  assert.equal(E.hashRecord(a), E.hashRecord(b));
  assert.equal(Evi.hashOf(a), Evi.hashOf(b));
});

test('T-P1-06-c 证据层 contentHash 对随机载荷稳定', () => {
  const r = rng(7);
  const obj = { taskId: 'p-2', runId: 'r', payload: randomString(r, 500) };
  const h1 = Evi.hashOf(obj, ['contentHash']);
  const h2 = Evi.hashOf(JSON.parse(JSON.stringify(obj)), ['contentHash']);
  assert.equal(h1, h2);
});
