'use strict';
// lib/schema.js — published schemas, record versions and explicit migration.
//
// Schemas live in ./schema and are shipped with the package. Migration is opt-in:
// `--migrate <taskId>` moves 1.1/1.2 records to the current version, writes a *.bak
// first, appends one history line and keeps the revision chain contiguous.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const E = require('./external.js');
const L = require('./lock.js');

const SCHEMA_DIR = path.join(__dirname, '..', 'schema');
const LATEST_RECORD_VERSION = '1.3';
const KNOWN_RECORD_VERSIONS = ['1.1', '1.2', '1.3'];

function listSchemas() {
  if (!fs.existsSync(SCHEMA_DIR)) return [];
  return fs.readdirSync(SCHEMA_DIR).filter((f) => f.endsWith('.schema.json')).sort();
}

function loadSchema(name) {
  const file = name.endsWith('.json') ? name : name + '.schema.json';
  return JSON.parse(fs.readFileSync(path.join(SCHEMA_DIR, file), 'utf8'));
}

function isKnownRecordVersion(v) { return KNOWN_RECORD_VERSIONS.includes(String(v)); }

function schemaHash(name) {
  const buf = fs.readFileSync(path.join(SCHEMA_DIR, name.endsWith('.json') ? name : name + '.schema.json'));
  return 'sha256:' + crypto.createHash('sha256').update(buf).digest('hex');
}

/**
 * Migrate a record to LATEST_RECORD_VERSION.
 * @returns {{code:number, message?:string, record?:object, backupPath?:string, from?:string, to?:string}}
 */
function migrateRecord(root, taskId) {
  const lock = L.acquireLock(root, {});
  if (!lock.ok) return { code: 3, message: lock.reason };
  try { return migrateRecordLocked(root, taskId); } finally { lock.release(); }
}

function migrateRecordLocked(root, taskId) {
  let record;
  try { record = E.readRecord(root, taskId); } catch (err) { return { code: 2, message: 'cannot read record: ' + err.message }; }
  if (!record) return { code: 2, message: 'no record for "' + taskId + '"' };
  if (!E.verifyRecordHash(record)) return { code: 2, message: 'record contentHash mismatch; refusing to migrate a tampered record' };
  const from = String(record.recordVersion || '');
  if (!isKnownRecordVersion(from)) return { code: 2, message: 'unknown recordVersion: ' + from };
  if (from === LATEST_RECORD_VERSION) return { code: 2, message: 'record is already ' + LATEST_RECORD_VERSION };

  const src = E.recordPath(root, taskId);
  const backupPath = src + '.bak-' + from;
  fs.copyFileSync(src, backupPath);

  const next = Object.assign({}, record);
  delete next.contentHash;
  next.recordVersion = LATEST_RECORD_VERSION;
  if (next.source == null) next.source = 'si-xiang';
  if (next.policyRef === undefined) next.policyRef = null;
  // ★ 二次验证 P2-1：1.1 记录没有 approvals 面；1.3 的校验要求它是数组。
  if (!Array.isArray(next.approvals)) next.approvals = [];
  next.updatedAt = new Date().toISOString();
  next.revision = (record.revision || 0) + 1;
  next.previousHash = record.contentHash || null;
  next.contentHash = E.hashRecord(next);

  // 顺序：先落记录、再追加 history。若在两步之间崩溃，会留下「新记录 + history 缺尾行」——
  // 这不是半迁移静默通过，而是 check 的 history 链当场判红（fail-closed）；`.bak-<from>`
  // 始终可回滚。锁保证迁移期间没有第二个写者插入 revision。
  E.writeJsonAtomic(src, next);
  E.appendHistory(root, next, 'migrated-' + from + '-to-' + LATEST_RECORD_VERSION);
  return { code: 0, record: next, backupPath, from, to: LATEST_RECORD_VERSION, message: 'migrated ' + taskId + ': ' + from + ' -> ' + LATEST_RECORD_VERSION + ' (backup ' + backupPath + ')' };
}

module.exports = {
  SCHEMA_DIR, LATEST_RECORD_VERSION, KNOWN_RECORD_VERSIONS,
  listSchemas, loadSchema, isKnownRecordVersion, schemaHash, migrateRecord,
};
