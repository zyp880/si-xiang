'use strict';
// T-P1-03：审批密钥绑定（SP-P1-03）
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const E = require('../lib/external.js');
const Evi = require('../lib/evidence.js');
const H = require('./p0-helpers.js');

function patchRecord(root, id, fn) {
  const rec = E.readRecord(root, id);
  fn(rec);
  delete rec.contentHash;
  rec.contentHash = E.hashRecord(rec);
  E.writeJsonAtomic(E.recordPath(root, id), rec);
  const hp = E.historyPath(root, id);
  const lines = fs.readFileSync(hp, 'utf8').split(/\r?\n/).filter(Boolean);
  const last = JSON.parse(lines[lines.length - 1]);
  last.contentHash = rec.contentHash;
  last.revision = rec.revision;
  last.status = rec.status;
  last.previousHash = rec.previousHash;
  lines[lines.length - 1] = JSON.stringify(last);
  fs.writeFileSync(hp, lines.join('\n') + '\n', 'utf8');
}

function pendingSingle(root, id) {
  H.prepare(root, id, { approval: 'single' }, { status: 'pending_approval' });
}

test('T-P1-03-a --approve --key 写入签名，check 验签通过', () => {
  const root = H.tmpRoot();
  try {
    pendingSingle(root, 'ak-1');
    const key = path.join(root, 'k1.pem');
    assert.equal(Evi.generateKey(key).code, 0);
    const r = E.approveRecord(root, 'ak-1', { by: 'bob', keyPath: key, evidence: 'ticket-1' });
    assert.equal(r.code, 0, r.message);
    const rec = E.readRecord(root, 'ak-1');
    assert.ok(rec.approvals[0].signature, 'approval must carry a signature');
    assert.equal(rec.approvals[0].keyFingerprint, rec.approvals[0].signature.keyFingerprint);
    const check = E.checkRecords(root, { taskId: 'ak-1' });
    assert.equal(check.code, 0, check.results[0] && check.results[0].errors.join('|'));
  } finally { H.clean(root); }
});

test('T-P1-03-b 篡改审批签名 ⇒ check 2', () => {
  const root = H.tmpRoot();
  try {
    pendingSingle(root, 'ak-2');
    const key = path.join(root, 'k2.pem');
    Evi.generateKey(key);
    assert.equal(E.approveRecord(root, 'ak-2', { by: 'bob', keyPath: key }).code, 0);
    patchRecord(root, 'ak-2', (rec) => { rec.approvals[0].signature.value = Buffer.from('tampered').toString('base64'); });
    const check = E.checkRecords(root, { taskId: 'ak-2' });
    assert.equal(check.code, 2);
    assert.ok(check.results[0].errors.some((e) => /signature is invalid/.test(e)), check.results[0].errors.join('|'));
  } finally { H.clean(root); }
});

test('T-P1-03-c trusted-approvers：命中通过，name 不符判红', () => {
  const root = H.tmpRoot();
  try {
    pendingSingle(root, 'ak-3');
    const key = path.join(root, 'k3.pem');
    Evi.generateKey(key);
    const r = E.approveRecord(root, 'ak-3', { by: 'bob', keyPath: key });
    assert.equal(r.code, 0);
    const fp = r.record.approvals[0].keyFingerprint;
    const trusted = path.join(root, 'trusted.json');
    fs.writeFileSync(trusted, JSON.stringify({ [fp]: { name: 'bob' } }));
    const ok = E.checkRecords(root, { taskId: 'ak-3', trustedApprovers: trusted });
    assert.equal(ok.code, 0, ok.results[0] && ok.results[0].errors.join('|'));
    fs.writeFileSync(trusted, JSON.stringify({ [fp]: { name: 'someone-else' } }));
    const bad = E.checkRecords(root, { taskId: 'ak-3', trustedApprovers: trusted });
    assert.equal(bad.code, 2);
  } finally { H.clean(root); }
});

test('T-P1-03-d trusted-approvers 要求每条审批都有签名', () => {
  const root = H.tmpRoot();
  try {
    pendingSingle(root, 'ak-4');
    assert.equal(E.approveRecord(root, 'ak-4', { by: 'bob' }).code, 0);
    const trusted = path.join(root, 'trusted4.json');
    fs.writeFileSync(trusted, JSON.stringify([]));
    const r = E.checkRecords(root, { taskId: 'ak-4', trustedApprovers: trusted });
    assert.equal(r.code, 2);
    assert.ok(r.results[0].errors.some((e) => /requires a signature/.test(e)), r.results[0].errors.join('|'));
  } finally { H.clean(root); }
});

test('T-P1-03-d2 1.1 记录 + trusted-approvers ⇒ 2（无 approvals 面不得放行）', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'ak-6', { approval: 'single', approvedBy: 'bob', approvedAt: new Date().toISOString() }, { status: 'approved' });
    patchRecord(root, 'ak-6', (rec) => {
      rec.recordVersion = '1.1';
      delete rec.approvals;
      delete rec.source;
      delete rec.policyRef;
    });
    const trusted = path.join(root, 'trusted6.json');
    fs.writeFileSync(trusted, JSON.stringify([]));
    const r = E.checkRecords(root, { taskId: 'ak-6', trustedApprovers: trusted });
    assert.equal(r.code, 2, r.results[0] && r.results[0].errors.join('|'));
    assert.ok(r.results[0].errors.some((e) => /1\.2\+/.test(e)), r.results[0].errors.join('|'));
  } finally { H.clean(root); }
});

test('T-P1-03-e A3 两把不同密钥可分别验签', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'ak-5', { approval: 'dual' }, { status: 'pending_approval' });
    const k1 = path.join(root, 'k5a.pem');
    const k2 = path.join(root, 'k5b.pem');
    Evi.generateKey(k1);
    Evi.generateKey(k2);
    assert.equal(E.approveRecord(root, 'ak-5', { by: 'bob', keyPath: k1 }).code, 0);
    const second = E.approveRecord(root, 'ak-5', { by: 'carol', keyPath: k2 });
    assert.equal(second.code, 0, second.message);
    const rec = E.readRecord(root, 'ak-5');
    const fps = rec.approvals.map((a) => a.keyFingerprint);
    assert.equal(new Set(fps).size, 2);
    const trusted = path.join(root, 'trusted5.json');
    fs.writeFileSync(trusted, JSON.stringify(Object.fromEntries(rec.approvals.map((a) => [a.keyFingerprint, { name: a.by }]))));
    const check = E.checkRecords(root, { taskId: 'ak-5', trustedApprovers: trusted });
    assert.equal(check.code, 0, check.results[0] && check.results[0].errors.join('|'));
  } finally { H.clean(root); }
});
