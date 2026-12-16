'use strict';
// T-P1-07：单写者锁（S2-3 / SP-P1-07）
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const L = require('../lib/lock.js');
const E = require('../lib/external.js');
const H = require('./p0-helpers.js');
function sleepSync(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

test('T-P1-07-a 同一 root 第二次获取失败（fail-closed）', () => {
  const root = H.tmpRoot();
  try {
    const first = L.acquireLock(root, {});
    assert.equal(first.ok, true);
    const second = L.acquireLock(root, {});
    assert.equal(second.ok, false);
    assert.equal(second.code, 3);
    first.release();
  } finally { H.clean(root); }
});

test('T-P1-07-b 释放后可重入', () => {
  const root = H.tmpRoot();
  try {
    const first = L.acquireLock(root, {});
    first.release();
    const second = L.acquireLock(root, {});
    assert.equal(second.ok, true);
    second.release();
  } finally { H.clean(root); }
});

test('T-P1-07-c 陈旧锁可接管并记录 tookOver', () => {
  const root = H.tmpRoot();
  try {
    const dir = L.lockDir(root);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'owner.json'), JSON.stringify({ pid: 999999, host: 'other', createdAt: new Date(Date.now() - 10 * 60 * 1000).toISOString() }));
    const lock = L.acquireLock(root, { staleMs: 1000 });
    assert.equal(lock.ok, true, JSON.stringify(lock));
    assert.equal(lock.owner.tookOver, true);
    lock.release();
  } finally { H.clean(root); }
});

test('T-P1-07-d 活跃锁不被接管', () => {
  const root = H.tmpRoot();
  try {
    const first = L.acquireLock(root, { staleMs: 3600 * 1000 });
    const second = L.acquireLock(root, { staleMs: 3600 * 1000 });
    assert.equal(second.ok, false);
    first.release();
  } finally { H.clean(root); }
});

test('T-P1-07-e withLock 返回回调结果，异常后仍释放', () => {
  const root = H.tmpRoot();
  try {
    const value = L.withLock(root, {}, () => 42);
    assert.equal(value, 42);
    assert.equal(L.isLocked(root), false);
    assert.throws(() => L.withLock(root, {}, () => { throw new Error('boom'); }));
    assert.equal(L.isLocked(root), false);
  } finally { H.clean(root); }
});

test('T-P1-07-f 锁被占用时 approve 失败（写路径真的接线）', () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'lk-1', { approval: 'single' }, { status: 'pending_approval' });
    const lock = L.acquireLock(root, {});
    assert.equal(lock.ok, true);
    const r = E.approveRecord(root, 'lk-1', { by: 'bob' });
    assert.equal(r.code, 3, r.message);
    lock.release();
    const ok = E.approveRecord(root, 'lk-1', { by: 'bob' });
    assert.equal(ok.code, 0, ok.message);
  } finally { H.clean(root); }
});

test('T-P1-07-g 被接管的旧持有者 release 不删新锁', () => {
  const root = H.tmpRoot();
  try {
    const a = L.acquireLock(root, { staleMs: 1 });
    assert.equal(a.ok, true);
    sleepSync(10);
    const b = L.acquireLock(root, { staleMs: 1 });
    assert.equal(b.ok, true);
    assert.equal(b.owner.tookOver, true);
    a.release();
    assert.equal(L.isLocked(root), true, 'the new owner must keep its lock');
    b.release();
    assert.equal(L.isLocked(root), false);
  } finally { H.clean(root); }
});

test('T-P1-07-h 另一个进程持锁时 approve 退出 3', async () => {
  const root = H.tmpRoot();
  try {
    H.prepare(root, 'lk-2', { approval: 'single' }, { status: 'pending_approval' });
    const lockModule = path.join(__dirname, '..', 'lib', 'lock.js');
    const ready = path.join(root, '.lock-ready');
    // 子进程取到锁后写 ready 信号；父进程等到信号再 approve（不用固定 sleep，避免高负载抖动）。
    const script = 'const fs=require("fs");const L=require(' + JSON.stringify(lockModule) + ');'
      + 'const l=L.acquireLock(' + JSON.stringify(root) + ',{staleMs:60000});'
      + 'if(!l.ok)process.exit(2);'
      + 'fs.writeFileSync(' + JSON.stringify(ready) + ',"1");'
      + 'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,2000);'
      + 'l.release();';
    const child = spawn(process.execPath, ['-e', script], { stdio: 'ignore' });
    const deadline = Date.now() + 5000;
    while (!fs.existsSync(ready) && Date.now() < deadline) sleepSync(20);
    assert.equal(fs.existsSync(ready), true, 'the lock holder never signalled readiness');
    const r = E.approveRecord(root, 'lk-2', { by: 'bob' });
    assert.equal(r.code, 3, r.message);
    await new Promise((r2) => child.on('exit', r2));
  } finally { H.clean(root); }
});
