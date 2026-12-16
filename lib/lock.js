'use strict';
// lib/lock.js — single-writer lock for the evidence directory.
//
// One lock per project root, created atomically with mkdir. The owner record is written
// inside the lock so a crashed process can be taken over after staleMs. Lock failures are
// fail-closed (the caller must not write), never silently ignored.

const fs = require('fs');
const os = require('os');
const path = require('path');

// ★ 二次验证 P2-3：exec 默认 timeout 120s 且全程持锁 —— 120s 的陈旧阈值会让
//   一个正在跑的长命令被旁人「接管」。阈值必须显著大于默认持锁时长。
const DEFAULT_STALE_MS = 10 * 60 * 1000;

function lockDir(root) { return path.join(root, '.task-preflight', '.lock'); }
function ownerPath(root) { return path.join(lockDir(root), 'owner.json'); }

function readOwner(root) {
  try { return JSON.parse(fs.readFileSync(ownerPath(root), 'utf8')); } catch (_) { return null; }
}

function sleepSync(ms) {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch (_) { /* best effort */ }
}

/**
 * Acquire the lock.
 * @returns {{ok:true, owner:object, release:function}|{ok:false, code:number, reason:string, owner:object|null}}
 */
function acquireLock(root, opts = {}) {
  const staleMs = Number.isFinite(opts.staleMs) ? opts.staleMs : DEFAULT_STALE_MS;
  const waitMs = Number.isFinite(opts.waitMs) && opts.waitMs > 0 ? opts.waitMs : 0;
  const deadline = Date.now() + waitMs;
  const dir = lockDir(root);
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  const newToken = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  // ★ 二次验证 P2-3：release 必须校验 token —— 旧实现无条件 rm，被接管的旧持有者
  //   释放时会把**新持有者**的锁删掉。token 只在本次 acquire 的 owner 里出现。
  const releaseWithToken = (token) => () => {
    const cur = readOwner(root);
    if (!cur || cur.token !== token) return; // not ours any more
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* best effort */ }
  };

  for (;;) {
    try {
      fs.mkdirSync(dir, { recursive: false });
      const token = newToken();
      const owner = {
        pid: process.pid,
        host: os.hostname(),
        createdAt: new Date().toISOString(),
        token,
        tookOver: false,
      };
      fs.writeFileSync(ownerPath(root), JSON.stringify(owner) + '\n', 'utf8');
      return { ok: true, owner, release: releaseWithToken(token) };
    } catch (err) {
      if (err.code !== 'EEXIST') {
        return { ok: false, code: 3, reason: 'cannot create lock: ' + err.message, owner: null };
      }
      const owner = readOwner(root);
      const created = owner && Date.parse(owner.createdAt);
      const stale = !owner || !Number.isFinite(created) || (Date.now() - created) > staleMs;
      if (stale) {
        // Take over: remove the stale directory and retry once. A live owner never gets
        // silently evicted before staleMs (default 10 minutes, longer than the default exec timeout).
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* best effort */ }
        try {
          fs.mkdirSync(dir, { recursive: false });
          const token = newToken();
          const next = { pid: process.pid, host: os.hostname(), createdAt: new Date().toISOString(), token, tookOver: true, previous: owner || null };
          fs.writeFileSync(ownerPath(root), JSON.stringify(next) + '\n', 'utf8');
          return { ok: true, owner: next, release: releaseWithToken(token) };
        } catch (err2) {
          if (err2.code !== 'EEXIST') return { ok: false, code: 3, reason: 'cannot take over lock: ' + err2.message, owner: null };
          // someone else won the race; fall through to wait/return
        }
      }
      if (Date.now() >= deadline) {
        return { ok: false, code: 3, reason: 'another writer holds the lock (' + (owner && (owner.pid + '@' + owner.host) || 'unknown') + ')', owner };
      }
      sleepSync(Math.min(50, Math.max(1, deadline - Date.now())));
    }
  }
}

/**
 * Run fn while holding the lock. Returns fn's value, or a fail-closed {code:3} object.
 */
function withLock(root, opts, fn) {
  const lock = acquireLock(root, opts || {});
  if (!lock.ok) return { code: lock.code, message: lock.reason, lock: 'busy' };
  try {
    return fn();
  } finally {
    lock.release();
  }
}

function isLocked(root) { return fs.existsSync(lockDir(root)); }

module.exports = { DEFAULT_STALE_MS, lockDir, ownerPath, readOwner, acquireLock, withLock, isLocked };
