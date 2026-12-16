'use strict';
// T-P0-03：--approve/--reject 防洗白 + history 链校验（S0-2 / S1-2）
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const E = require('../lib/external.js');
const H = require('./p0-helpers.js');

test('T-P0-03-a 篡改记录后 --approve ⇒ exit 2 且记录不变', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'a-a', { approval: 'single' }, { status: 'pending_approval', tier: 'A1' });
    const p = E.recordPath(root, 'a-a');
    const obj = JSON.parse(fs.readFileSync(p, 'utf8'));
    obj.worstCase = 'tampered baseline';
    fs.writeFileSync(p, JSON.stringify(obj, null, 2));
    const before = fs.readFileSync(p, 'utf8');
    const r = E.approveRecord(root, 'a-a', { by: 'bob' });
    assert.equal(r.code, 2, 'approving a tampered record must fail; got ' + r.message);
    assert.equal(fs.readFileSync(p, 'utf8'), before, 'the tampered record must not be rewritten as approved');
  } finally { H.clean(root); }
});

test('T-P0-03-a2 篡改记录后 --reject ⇒ exit 2', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'a-a2', {}, { status: 'recorded' });
    const p = E.recordPath(root, 'a-a2');
    const obj = JSON.parse(fs.readFileSync(p, 'utf8'));
    obj.task = 'tampered';
    fs.writeFileSync(p, JSON.stringify(obj, null, 2));
    const r = E.rejectRecord(root, 'a-a2', { by: 'bob', reason: 'no' });
    assert.equal(r.code, 2, r.message);
  } finally { H.clean(root); }
});

test('T-P0-03-b 删除 history 中间行 ⇒ check exit 2', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'a-b', {}, { status: 'recorded' });
    E.writeRecord(root, H.record('a-b'), H.card('a-b'), { status: 'recorded' });
    E.approveRecord(root, 'a-b', { by: 'bob' });
    const hp = E.historyPath(root, 'a-b');
    const lines = fs.readFileSync(hp, 'utf8').split(/\r?\n/).filter(Boolean);
    assert.ok(lines.length >= 3, 'need at least 3 history lines, got ' + lines.length);
    lines.splice(1, 1);
    fs.writeFileSync(hp, lines.join('\n') + '\n');
    const check = E.checkRecords(root, { taskId: 'a-b' });
    assert.equal(check.code, 2, check.message);
    assert.ok(check.results[0].errors.some((e) => /history/i.test(e)), JSON.stringify(check.results[0].errors));
  } finally { H.clean(root); }
});

test('T-P0-03-b2 删除 history 尾行 ⇒ check exit 2', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'a-b2', {}, { status: 'recorded' });
    E.writeRecord(root, H.record('a-b2'), H.card('a-b2'), { status: 'recorded' });
    const hp = E.historyPath(root, 'a-b2');
    const lines = fs.readFileSync(hp, 'utf8').split(/\r?\n/).filter(Boolean);
    lines.pop();
    fs.writeFileSync(hp, lines.join('\n') + '\n');
    const check = E.checkRecords(root, { taskId: 'a-b2' });
    assert.equal(check.code, 2, check.message);
    assert.ok(check.results[0].errors.some((e) => /history/i.test(e)), JSON.stringify(check.results[0].errors));
  } finally { H.clean(root); }
});

test('T-P0-03-b3 正常链 ⇒ check 通过', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'a-b3', {}, { status: 'recorded' });
    E.writeRecord(root, H.record('a-b3'), H.card('a-b3'), { status: 'recorded' });
    E.approveRecord(root, 'a-b3', { by: 'bob' });
    const check = E.checkRecords(root, { taskId: 'a-b3' });
    assert.equal(check.code, 0, JSON.stringify(check.results[0] && check.results[0].errors));
  } finally { H.clean(root); }
});
