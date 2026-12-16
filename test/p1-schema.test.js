'use strict';
// T-P1-01：schema 发布、semver 与迁移（SP-P1-01）
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const S = require('../lib/schema.js');
const E = require('../lib/external.js');
const H = require('./p0-helpers.js');

const SCHEMA_DIR = path.join(__dirname, '..', 'schema');

test('T-P1-01-a 五份 schema 存在且带 $id/version', () => {
  for (const f of ['decision-record-1.1.schema.json', 'decision-record-1.2.schema.json', 'decision-record-1.3.schema.json', 'evidence-layer-1.1.schema.json', 'trial-plan-1.0.schema.json', 'trial-result-1.0.schema.json']) {
    const p = path.join(SCHEMA_DIR, f);
    assert.equal(fs.existsSync(p), true, f);
    const s = JSON.parse(fs.readFileSync(p, 'utf8'));
    assert.ok(s.$id && s.$schema && s.version, f + ' missing $id/$schema/version');
  }
});

test('T-P1-01-b 未知 recordVersion 被拒', () => {
  assert.equal(S.isKnownRecordVersion('1.2'), true);
  assert.equal(S.isKnownRecordVersion('1.3'), true);
  assert.equal(S.isKnownRecordVersion('9.9'), false);
});

/** 把新写记录降级成 1.2（模拟 及更早的存量），并同步 history 尾行。 */
function downgradeTo12(root, id) {
  const rec = E.readRecord(root, id);
  rec.recordVersion = '1.2';
  delete rec.source;
  delete rec.policyRef;
  delete rec.contentHash;
  rec.contentHash = E.hashRecord(rec);
  E.writeJsonAtomic(E.recordPath(root, id), rec);
  const hp = E.historyPath(root, id);
  const lines = fs.readFileSync(hp, 'utf8').split(/\r?\n/).filter(Boolean);
  const last = JSON.parse(lines[lines.length - 1]);
  last.contentHash = rec.contentHash;
  last.revision = rec.revision;
  last.status = rec.status;
  lines[lines.length - 1] = JSON.stringify(last);
  fs.writeFileSync(hp, lines.join('\n') + '\n', 'utf8');
  return rec;
}

/** 把记录降级成 1.1（无 approvals 面）。 */
function patchTo11(root, id) {
  const rec = E.readRecord(root, id);
  rec.recordVersion = '1.1';
  delete rec.approvals;
  delete rec.source;
  delete rec.policyRef;
  delete rec.contentHash;
  rec.contentHash = E.hashRecord(rec);
  E.writeJsonAtomic(E.recordPath(root, id), rec);
  const hp = E.historyPath(root, id);
  const lines = fs.readFileSync(hp, 'utf8').split(/\r?\n/).filter(Boolean);
  const last = JSON.parse(lines[lines.length - 1]);
  last.contentHash = rec.contentHash;
  last.revision = rec.revision;
  last.status = rec.status;
  lines[lines.length - 1] = JSON.stringify(last);
  fs.writeFileSync(hp, lines.join('\n') + '\n', 'utf8');
  return rec;
}

test('T-P1-01-c 1.2 → 1.3 迁移：版本、修订号、链尾一致、备份存在', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'm-1');
    const before = downgradeTo12(root, 'm-1');
    const r = S.migrateRecord(root, 'm-1');
    assert.equal(r.code, 0, r.message || (r.errors && r.errors.join('|')));
    const after = E.readRecord(root, 'm-1');
    assert.equal(after.recordVersion, '1.3');
    assert.equal(after.revision, before.revision + 1);
    assert.equal(after.previousHash, before.contentHash);
    assert.ok(fs.existsSync(r.backupPath));
    const check = E.checkRecords(root, { taskId: 'm-1' });
    assert.equal(check.code, 0, check.message);
  } finally { H.clean(root); }
});

test('T-P1-01-d 已是最新版本时迁移拒绝（不静默空转）', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'm-2');
    downgradeTo12(root, 'm-2');
    const first = S.migrateRecord(root, 'm-2');
    assert.equal(first.code, 0);
    const second = S.migrateRecord(root, 'm-2');
    assert.equal(second.code, 2);
  } finally { H.clean(root); }
});

test('T-P1-01-f 1.1 → 1.3 迁移补 approvals，迁移后 check 0', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'm-4');
    patchTo11(root, 'm-4');
    const r = S.migrateRecord(root, 'm-4');
    assert.equal(r.code, 0, r.message);
    const rec = E.readRecord(root, 'm-4');
    assert.deepEqual(rec.approvals, []);
    const check = E.checkRecords(root, { taskId: 'm-4' });
    assert.equal(check.code, 0, check.message);
  } finally { H.clean(root); }
});

test('T-P1-01-e 新写记录直接是 1.3（版本发布与生产写方同一版）', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'm-3');
    const rec = E.readRecord(root, 'm-3');
    assert.equal(rec.recordVersion, '1.3');
    assert.equal(rec.source, 'si-xiang');
    assert.equal(E.checkRecords(root, { taskId: 'm-3' }).code, 0);
  } finally { H.clean(root); }
});
