'use strict';
// T-P0-02：--exec 执行前校验（S0-1）
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const E = require('../lib/external.js');
const Evi = require('../lib/evidence.js');
const H = require('./p0-helpers.js');

test('T-P0-02-a 篡改 verification.command ⇒ --exec 拒绝执行且无副作用', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'e-a', { verification: { command: 'echo x > EXECUTED.txt', artifact: 'dist/app.txt' } });
    const p = E.recordPath(root, 'e-a');
    const obj = JSON.parse(fs.readFileSync(p, 'utf8'));
    obj.verification.command = 'echo tampered > EXECUTED.txt';
    fs.writeFileSync(p, JSON.stringify(obj, null, 2));
    const r = Evi.captureExecution(root, 'e-a', {});
    assert.equal(r.code, 2, 'tampered record must be refused; got ' + r.message);
    assert.equal(fs.existsSync(path.join(root, 'EXECUTED.txt')), false, 'the tampered command must not run');
  } finally { H.clean(root); }
});

test('T-P0-02-b 合法记录 ⇒ --exec 执行并写执行证据', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'e-b', { verification: { command: 'echo x > EXECUTED.txt', artifact: 'dist/app.txt' } });
    const r = Evi.captureExecution(root, 'e-b', {});
    assert.equal(r.code, 0, r.message);
    assert.equal(fs.existsSync(path.join(root, 'EXECUTED.txt')), true);
  } finally { H.clean(root); }
});

test('T-P0-02-c pending_approval ⇒ exit 4', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'e-c', { approval: 'single' }, { status: 'pending_approval' });
    const r = Evi.captureExecution(root, 'e-c', {});
    assert.equal(r.code, 4, r.message);
    assert.equal(fs.existsSync(path.join(root, 'EXECUTED.txt')), false);
  } finally { H.clean(root); }
});

test('T-P0-02-d rejected ⇒ exit 2', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'e-d', {}, { status: 'rejected' });
    const r = Evi.captureExecution(root, 'e-d', {});
    assert.equal(r.code, 2, r.message);
  } finally { H.clean(root); }
});

test('T-P0-02-e approval=single 但无批准证据 ⇒ exit 4', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'e-e', { approval: 'single' }, { status: 'recorded', tier: 'A1' });
    const r = Evi.captureExecution(root, 'e-e', {});
    assert.equal(r.code, 4, r.message);
    assert.equal(fs.existsSync(path.join(root, 'EXECUTED.txt')), false);
  } finally { H.clean(root); }
});

test('T-P0-02-f 批准时间在现在之后（先做后批）⇒ exit 2 且不执行', () => {
  const root = H.tmpRoot();
  try {
    const future = new Date(Date.now() + 3600 * 1000).toISOString();
    H.prepare(root, 'e-f', { approval: 'single', approvedBy: 'bob', approvedAt: future }, { status: 'approved', tier: 'A1' });
    const r = Evi.captureExecution(root, 'e-f', {});
    assert.equal(r.code, 2, r.message);
    assert.equal(fs.existsSync(path.join(root, 'EXECUTED.txt')), false);
  } finally { H.clean(root); }
});

test('T-P0-02-g 不可解析时间 / schema 不合法 ⇒ exec 拒绝（与 --check 同口径）', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'e-g', { decidedAt: 'not-a-date', verification: { command: 'echo x > EXECUTED.txt', artifact: 'dist/app.txt' } });
    const r = Evi.captureExecution(root, 'e-g', {});
    assert.equal(r.code, 2, r.message);
    assert.equal(fs.existsSync(path.join(root, 'EXECUTED.txt')), false);
  } finally { H.clean(root); }
});
