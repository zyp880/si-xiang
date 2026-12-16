'use strict';
// T-P1-05：策略外化（SP-P1-05）
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const P = require('../lib/policy.js');
const H = require('./p0-helpers.js');

function writePolicy(root, obj) {
  const p = path.join(root, 'policy.json');
  fs.writeFileSync(p, JSON.stringify(obj, null, 2));
  return p;
}

test('T-P1-05-a 默认策略合法且指纹稳定', () => {
  const a = P.loadPolicy(null);
  const b = P.loadPolicy(null);
  assert.equal(a.code, 0, a.errors && a.errors.join('|'));
  assert.match(a.hash, /^sha256:[0-9a-f]{64}$/);
  assert.equal(a.hash, b.hash);
  assert.equal(P.tierApprovals(a.policy, 'A3'), 2);
});

test('T-P1-05-b 未知键拒绝', () => {
  const root = H.tmpRoot();
  try {
    const p = writePolicy(root, Object.assign({}, P.defaultPolicy(), { surprise: true }));
    const r = P.loadPolicy(p);
    assert.equal(r.code, 2);
    assert.ok(r.errors.some((e) => /unknown/i.test(e)), r.errors.join('|'));
  } finally { H.clean(root); }
});

test('T-P1-05-c 放松审批被拒（A3 不得降到 1 人）', () => {
  const root = H.tmpRoot();
  try {
    const pol = P.defaultPolicy();
    pol.tiers.A3.approvals = 1;
    const r = P.loadPolicy(writePolicy(root, pol));
    assert.equal(r.code, 2);
    assert.ok(r.errors.some((e) => /weaker|relax|approvals/i.test(e)), r.errors.join('|'));
  } finally { H.clean(root); }
});

test('T-P1-05-d 收紧审批允许（A2 提到 2 人）', () => {
  const root = H.tmpRoot();
  try {
    const pol = P.defaultPolicy();
    pol.tiers.A2.approvals = 2;
    const r = P.loadPolicy(writePolicy(root, pol));
    assert.equal(r.code, 0, r.errors && r.errors.join('|'));
    assert.equal(P.tierApprovals(r.policy, 'A2'), 2);
  } finally { H.clean(root); }
});

test('T-P1-05-e2 notify 不允许从 true 放宽为 false', () => {
  const root = H.tmpRoot();
  try {
    const pol = P.defaultPolicy();
    pol.tiers.A2.notify = false;
    const r = P.loadPolicy(writePolicy(root, pol));
    assert.equal(r.code, 2);
    assert.ok(r.errors.some((e) => /notify would be weaker/.test(e)), r.errors.join('|'));
  } finally { H.clean(root); }
});

test('T-P1-05-e3 未接线的 reviewByDays 键被拒绝（不留死配置）', () => {
  const root = H.tmpRoot();
  try {
    const pol = Object.assign(P.defaultPolicy(), { reviewByDays: 7 });
    const r = P.loadPolicy(writePolicy(root, pol));
    assert.equal(r.code, 2);
  } finally { H.clean(root); }
});

test('T-P1-05-e dirty 不允许放宽为 allow', () => {
  const root = H.tmpRoot();
  try {
    const pol = P.defaultPolicy();
    pol.dirty = 'allow';
    const r = P.loadPolicy(writePolicy(root, pol));
    assert.equal(r.code, 2);
  } finally { H.clean(root); }
});
