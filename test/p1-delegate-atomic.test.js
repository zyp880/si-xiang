'use strict';
// T-P1-S2-02：delegate 事务化（S2-2）
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const E = require('../lib/external.js');
const H = require('./p0-helpers.js');

function corruptRecord(root, id) {
  const rec = E.readRecord(root, id);
  rec.worstCase = 'edited outside the tool';
  E.writeJsonAtomic(E.recordPath(root, id), rec); // contentHash now stale
}

test('T-P1-S2-02-a 写记录失败 ⇒ 卡还原到调用前字节', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'da-1');
    const before = fs.readFileSync(E.cardPath(root, 'da-1'));
    corruptRecord(root, 'da-1');
    const r = E.delegate(H.record('da-1'), root, {});
    assert.equal(r.code, 3, r.message);
    assert.deepEqual(fs.readFileSync(E.cardPath(root, 'da-1')), before, 'card must be restored, not left as an orphan');
  } finally { H.clean(root); }
});

test('T-P1-S2-02-b 原本没有卡 ⇒ 失败后不留孤儿卡', () => {
  const root = H.tmpRoot();
  try {
    fs.mkdirSync(root, { recursive: true });
    fs.mkdirSync(require('path').dirname(E.recordPath(root, 'da-2')), { recursive: true });
    fs.writeFileSync(E.recordPath(root, 'da-2'), JSON.stringify({ taskId: 'da-2', contentHash: 'sha256:' + '0'.repeat(64) }, null, 2));
    const r = E.delegate(H.record('da-2'), root, {});
    assert.equal(r.code, 3, r.message);
    assert.equal(fs.existsSync(E.cardPath(root, 'da-2')), false, 'no orphan card may remain');
  } finally { H.clean(root); }
});

test('T-P1-S2-02-c 成功路径不改行为', () => {
  const root = H.tmpRoot();
  try {
    const r = E.delegate(H.record('da-3'), root, {});
    assert.equal(r.code, 0, r.message);
    assert.equal(fs.existsSync(E.cardPath(root, 'da-3')), true);
    assert.equal(E.checkRecords(root, { taskId: 'da-3' }).code, 0);
  } finally { H.clean(root); }
});
