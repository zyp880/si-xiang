'use strict';
// T-P0-05：时序 + reviewBy 到期 + 审批状态机（S1-3/4/5）
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const E = require('../lib/external.js');
const Evi = require('../lib/evidence.js');
const H = require('./p0-helpers.js');

test('T-P0-05-a0 批准早于决策 ⇒ check exit 2', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 't-a0', {
      approval: 'single',
      decidedAt: '2026-12-13T10:00:00.000Z',
      approvedBy: 'bob',
      approvedAt: '2026-12-13T09:00:00.000Z',
    }, { status: 'approved', tier: 'A1' });
    const check = E.checkRecords(root, { taskId: 't-a0' });
    assert.equal(check.code, 2, check.message);
    assert.ok(check.results[0].errors.some((e) => /approval|批准|predate/i.test(e)), JSON.stringify(check.results[0].errors));
  } finally { H.clean(root); }
});

test('T-P0-05-b reviewBy 过期 ⇒ check exit 2；--allow-expired 放行', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 't-b', { reviewBy: '2020-01-01' });
    const check = E.checkRecords(root, { taskId: 't-b' });
    assert.equal(check.code, 2, check.message);
    assert.ok(check.results[0].errors.some((e) => /reviewBy|复查/i.test(e)), JSON.stringify(check.results[0].errors));
    const allowed = E.checkRecords(root, { taskId: 't-b', allowExpired: true });
    assert.equal(allowed.code, 0, JSON.stringify(allowed.results[0].errors));
  } finally { H.clean(root); }
});

test('T-P0-05-c 自批（approver = decidedBy）⇒ exit 2', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 't-c', { approval: 'single', decidedBy: 'alice' }, { status: 'pending_approval', tier: 'A1' });
    const r = E.approveRecord(root, 't-c', { by: 'alice' });
    assert.equal(r.code, 2, r.message);
  } finally { H.clean(root); }
});

test('T-P0-05-d A3 双人：重复 ID / 重复密钥 ⇒ exit 2；两名不同批准人 ⇒ approved', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 't-d', { approval: 'dual', decidedBy: 'alice' }, { status: 'pending_approval', tier: 'A2' });
    const k1 = path.join(root, 'k1.pem');
    const k2 = path.join(root, 'k2.pem');
    Evi.generateKey(k1);
    Evi.generateKey(k2);

    const first = E.approveRecord(root, 't-d', { by: 'bob', keyPath: k1 });
    assert.equal(first.code, 0, first.message);
    assert.equal(first.record.status, 'pending_approval', 'dual needs two approvers');

    const dupId = E.approveRecord(root, 't-d', { by: 'bob', keyPath: k2 });
    assert.equal(dupId.code, 2, 'duplicate approver id must be refused');

    const dupKey = E.approveRecord(root, 't-d', { by: 'carol', keyPath: k1 });
    assert.equal(dupKey.code, 2, 'same key used by two ids must be refused');

    const second = E.approveRecord(root, 't-d', { by: 'carol', keyPath: k2 });
    assert.equal(second.code, 0, second.message);
    assert.equal(second.record.status, 'approved');
    assert.equal(new Set((second.record.approvals || []).map((a) => a.by)).size, 2);
  } finally { H.clean(root); }
});

test('T-P0-05-a 先执行后批准 ⇒ bundle verify exit 2', () => {
  const root = H.tmpRoot();
  try {
    const future = new Date(Date.now() + 3600 * 1000).toISOString();
    H.prepare(root, 't-a', { approvedBy: 'bob', approvedAt: future }, { status: 'approved' });
    H.execution(root, 't-a', { startedAt: new Date(Date.now() - 600000).toISOString() });
    H.artifacts(root, 't-a');
    H.signoff(root, 't-a');
    assert.equal(Evi.buildBundle(root, 't-a').code, 0);
    const r = Evi.verifyBundle(root, 't-a', { allowUntrusted: true });
    assert.equal(r.code, 2, JSON.stringify(r.errors));
    assert.ok(r.errors.some((e) => /before approval/i.test(e)), JSON.stringify(r.errors));
  } finally { H.clean(root); }
});

test('T-P0-05-e 签收早于执行 ⇒ bundle verify exit 2', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 't-e');
    H.execution(root, 't-e', { startedAt: new Date().toISOString() });
    H.artifacts(root, 't-e');
    H.signoff(root, 't-e', { at: '2026-12-12T00:00:00.000Z' });
    assert.equal(Evi.buildBundle(root, 't-e').code, 0);
    const r = Evi.verifyBundle(root, 't-e', { allowUntrusted: true });
    assert.equal(r.code, 2, JSON.stringify(r.errors));
    assert.ok(r.errors.some((e) => /signoff.*before execution|signoff predates/i.test(e)), JSON.stringify(r.errors));
  } finally { H.clean(root); }
});

test('T-P0-05-f 被篡改的 pending 记录 ⇒ check 2（完整性失败不得读成待批准）', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 't-f', { approval: 'single' }, { status: 'pending_approval', tier: 'A1' });
    const p = E.recordPath(root, 't-f');
    const obj = JSON.parse(fs.readFileSync(p, 'utf8'));
    obj.worstCase = 'tampered';
    fs.writeFileSync(p, JSON.stringify(obj, null, 2));
    const check = E.checkRecords(root, { taskId: 't-f' });
    assert.equal(check.code, 2, check.message);
  } finally { H.clean(root); }
});

test('T-P0-05-g bundle 签名 + 可信清单 name 为空 ⇒ 拒绝', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 't-g');
    const key = path.join(root, 'k.pem');
    Evi.generateKey(key);
    Evi.captureExecution(root, 't-g', {});
    H.artifacts(root, 't-g');
    const so = Evi.createSignoff(root, 't-g', { by: 'alice', keyPath: key });
    assert.equal(Evi.buildBundle(root, 't-g').code, 0);
    const sb = Evi.signBundle(root, 't-g', key);
    assert.equal(sb.code, 0, sb.message);
    const trusted = path.join(root, 'trusted.json');
    fs.writeFileSync(trusted, JSON.stringify({ [sb.bundle.bundleSignature.keyFingerprint]: { name: '' } }), 'utf8');
    const r = Evi.verifyBundle(root, 't-g', { trustedSigners: trusted, requireSignature: true });
    assert.equal(r.code, 2, JSON.stringify(r.errors));
    assert.ok(r.errors.some((e) => /no name|unnamed/i.test(e)), JSON.stringify(r.errors));
    assert.ok(so.signoff.signature);
  } finally { H.clean(root); }
});

test('T-P0-05-h 已签名 + --allow-untrusted ⇒ 放行且留 trust 告警', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 't-h');
    const key = path.join(root, 'k.pem');
    Evi.generateKey(key);
    Evi.captureExecution(root, 't-h', {});
    H.artifacts(root, 't-h');
    Evi.createSignoff(root, 't-h', { by: 'alice', keyPath: key });
    Evi.buildBundle(root, 't-h');
    const r = Evi.verifyBundle(root, 't-h', { allowUntrusted: true });
    assert.equal(r.code, 0, JSON.stringify(r.errors));
    assert.ok(r.warnings.some((w) => /allow-untrusted|trust/i.test(w)), JSON.stringify(r.warnings));
  } finally { H.clean(root); }
});
