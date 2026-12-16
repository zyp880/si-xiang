'use strict';
// lib/evidence.js — execution, artifact, signoff and bundle evidence.
//
// This module deliberately stays outside the decision record: each layer is its own JSON file
// with its own contentHash, and delivery.json links the four layers. The decision record remains
// narrow; the bundle is the only place that knows all of them.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const E = require('./external.js');
const L = require('./lock.js');

const EVIDENCE_VERSION = '1.0';
const PREVIEW_CHARS = 2000;
const MAX_FILES = 5000;
const MAX_BYTES = 200 * 1024 * 1024;
const DEFAULT_RETENTION = 20;
const LAYER_ORDER = { execution: 1, artifacts: 2, signoff: 3 };
const SKIP_DIRS = new Set(['.git', '.task-preflight', 'node_modules', '.wflow']);

function nowIso() { return new Date().toISOString(); }
function newRunId() {
  return nowIso().replace(/[-:.TZ]/g, '').slice(0, 14) + '-' + process.pid.toString(36) + Math.random().toString(36).slice(2, 6);
}
function hashOf(obj, omit) {
  const copy = Object.assign({}, obj);
  for (const k of omit || []) delete copy[k];
  return 'sha256:' + crypto.createHash('sha256').update(E.stableStringify(copy), 'utf8').digest('hex');
}
function sha256(buf) {
  return 'sha256:' + crypto.createHash('sha256').update(buf).digest('hex');
}
function sha256File(p) {
  return sha256(fs.readFileSync(p));
}
function verifyContentHash(obj) {
  return !!obj && typeof obj.contentHash === 'string' && hashOf(obj, ['contentHash', 'layerChain']) === obj.contentHash;
}
function ensureDir(p) { fs.mkdirSync(p, { recursive: true }); }
function rel(root, p) { return path.relative(root, p).split(path.sep).join('/'); }
function preview(buf) {
  const text = buf.toString('utf8');
  return { text: text.slice(0, PREVIEW_CHARS), truncated: text.length > PREVIEW_CHARS };
}
function ciEnv() {
  const keys = ['CI', 'GITHUB_ACTIONS', 'GITHUB_RUN_ID', 'GITHUB_SHA', 'GITHUB_REF', 'GITHUB_WORKFLOW', 'GITLAB_CI', 'CI_PIPELINE_ID', 'CI_JOB_ID', 'BUILD_BUILDID', 'BUILD_SOURCEVERSION', 'TF_BUILD'];
  const out = {};
  for (const k of keys) if (process.env[k]) out[k] = process.env[k];
  return out;
}

function evidenceDir(root, taskId) { E.safeTaskId(taskId); return path.join(root, '.task-preflight', 'evidence', taskId); }
function latestPath(root, taskId, kind) { return path.join(evidenceDir(root, taskId), kind + '.json'); }
function archivePath(root, taskId, kind, id) { return path.join(evidenceDir(root, taskId), kind + '-' + id + '.json'); }

/**
 * The tip of the layer before `kind` (S1-8). Returns null when that layer is absent; the
 * signoff path refuses to sign a chain with a missing predecessor.
 */
function previousLayerTip(root, taskId, kind) {
  if (kind === 'execution') {
    const rec = E.readRecord(root, taskId);
    return rec && rec.contentHash ? rec.contentHash : null;
  }
  if (kind === 'artifacts') {
    const ex = readLatest(root, taskId, 'execution');
    if (!ex) return null;
    return ex.obj.layerChain ? ex.obj.layerChain.layerTip : ex.obj.contentHash;
  }
  if (kind === 'signoff') {
    const ar = readLatest(root, taskId, 'artifacts');
    if (!ar) return null;
    return ar.obj.layerChain ? ar.obj.layerChain.layerTip : ar.obj.contentHash;
  }
  return null;
}

function layerTipOf(kind, contentHash, previous, sequence) {
  return hashOf({ kind, contentHash, previous: previous || null, sequence });
}

/** Seal one evidence layer: contentHash + layerChain (+ optional per-layer signature). */
function sealLayer(root, taskId, kind, obj, opts) {
  const sequence = LAYER_ORDER[kind];
  if (!sequence) return { obj: Object.assign({}, obj, { contentHash: hashOf(obj, ['contentHash']) }), layerTip: null };
  const previous = previousLayerTip(root, taskId, kind);
  const contentHash = hashOf(obj, ['contentHash', 'layerChain']);
  const layerChain = { sequence, kind, previous: previous || null, layerTip: layerTipOf(kind, contentHash, previous, sequence) };
  if (opts && opts.chainKey) {
    const signature = signPayload({ kind, contentHash, previous: previous || null, sequence }, opts.chainKey);
    layerChain.signature = signature;
  }
  return { obj: Object.assign({}, obj, { contentHash, layerChain }), layerTip: layerChain.layerTip };
}

function archiveFiles(root, taskId, kind) {
  const dir = evidenceDir(root, taskId);
  if (!fs.existsSync(dir)) return [];
  const prefix = kind + '-';
  return fs.readdirSync(dir)
    .filter((f) => f.startsWith(prefix) && f.endsWith('.json'))
    .map((f) => ({ name: f, path: path.join(dir, f), mtimeMs: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => a.mtimeMs - b.mtimeMs || a.name.localeCompare(b.name));
}

/** Keep the newest `retention` archives of one kind (the *.json latest file is never touched). */
function pruneKind(root, taskId, kind, keep, protect) {
  const limit = Number.isInteger(keep) && keep > 0 ? keep : DEFAULT_RETENTION;
  const files = archiveFiles(root, taskId, kind);
  const keepSet = protect instanceof Set ? protect : new Set();
  const removed = [];
  const candidates = files.filter((f) => !keepSet.has(f.name));
  // Protected archives always survive, so the effective total may stay above the limit.
  let excess = Math.max(0, files.length - limit);
  for (const f of candidates) {
    if (excess <= 0) break;
    try { fs.unlinkSync(f.path); removed.push(f.name); excess -= 1; } catch (_) { /* best effort */ }
  }
  return removed;
}

/** Archives referenced by any delivery*.json (link paths) are never pruned. */
function protectedArchives(root, taskId) {
  const dir = evidenceDir(root, taskId);
  const protect = new Set();
  if (!fs.existsSync(dir)) return protect;
  for (const f of fs.readdirSync(dir)) {
    if (!/^delivery(-.*)?\.json$/.test(f)) continue;
    let d;
    try { d = E.readJson(path.join(dir, f)); } catch (_) { continue; }
    for (const k of ['decision', 'execution', 'artifacts', 'signoff']) {
      const link = d && d[k];
      if (link && typeof link.path === 'string') protect.add(path.basename(link.path));
    }
  }
  return protect;
}

/**
 * Explicit retention command: prune each evidence kind to `keep` archives.
 * @returns {{code:number, removed:string[], kept:string[], dryRun:boolean}}
 */
function pruneEvidence(root, taskId, opts = {}) {
  const lock = L.acquireLock(root, { waitMs: opts.lockWaitMs });
  if (!lock.ok) return { code: 3, message: lock.reason, removed: [], kept: [], protected: [] };
  try { return pruneEvidenceLocked(root, taskId, opts); } finally { lock.release(); }
}

function pruneEvidenceLocked(root, taskId, opts) {
  const keep = Number.isInteger(opts.keep) && opts.keep > 0 ? opts.keep : DEFAULT_RETENTION;
  const protect = protectedArchives(root, taskId);
  const kinds = ['execution', 'artifacts', 'signoff'];
  const plan = [];
  for (const kind of kinds) {
    const files = archiveFiles(root, taskId, kind);
    const keepSet = protect;
    const candidates = files.filter((f) => !keepSet.has(f.name));
    const excess = Math.max(0, candidates.length - keep);
    plan.push({ kind, remove: candidates.slice(0, excess).map((f) => f.name), keep: files.map((f) => f.name).filter((n) => !candidates.slice(0, excess).some((c) => c.name === n)) });
  }
  const removed = [];
  if (!opts.dryRun) {
    for (const p of plan) for (const name of p.remove) {
      try { fs.unlinkSync(path.join(evidenceDir(root, taskId), name)); removed.push(name); } catch (_) { /* best effort */ }
    }
  }
  return {
    code: 0,
    dryRun: !!opts.dryRun,
    removed: opts.dryRun ? plan.flatMap((p) => p.remove) : removed,
    kept: plan.flatMap((p) => p.keep),
    protected: Array.from(protect),
  };
}

/**
 * Write a latest+archive evidence file. For execution/artifacts/signoff this also seals the
 * linear layer chain. opts: { retry?, retention?, chainKey? }
 */
function writeLatest(root, taskId, kind, obj, opts) {
  opts = opts || {};
  const dir = evidenceDir(root, taskId);
  ensureDir(dir);
  const sealedLayer = sealLayer(root, taskId, kind, obj, opts);
  const sealed = sealedLayer.obj;
  const id = sealed.runId || nowIso().replace(/[-:.TZ]/g, '').slice(0, 14);
  E.writeJsonAtomic(path.join(dir, kind + '.json'), sealed);
  E.writeJsonAtomic(path.join(dir, kind + '-' + id + '.json'), sealed);
  // ★ 二次验证 P2-4：自动裁剪也必须尊重 delivery 保护集（原实现只保护显式 --prune）。
  const pruned = pruneKind(root, taskId, kind, opts.retention, protectedArchives(root, taskId));
  return { obj: sealed, path: path.join(dir, kind + '.json'), pruned };
}

function readLatest(root, taskId, kind) {
  const p = latestPath(root, taskId, kind);
  if (!fs.existsSync(p)) return null;
  const obj = E.readJson(p);
  return { obj, path: p };
}

/**
 * Run a command with stdout/stderr captured through temporary file descriptors, not pipes.
 * DSH's Windows sandbox denies pipe creation for child processes; fd capture works in both
 * confined and normal shells.
 */
function runCaptured(command, args, cwd, opts) {
  opts = opts || {};
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'si-xiang-run-'));
  const out = path.join(tmp, 'stdout');
  const err = path.join(tmp, 'stderr');
  const outFd = fs.openSync(out, 'w');
  const errFd = fs.openSync(err, 'w');
  const startedAt = nowIso();
  const t0 = Date.now();
  let r;
  try {
    // ★ 本版（S2-5）：shell 模式必须把命令**原样**交给 shell。旧实现用
    //   spawnSync(cmd.exe, ['/d','/s','/c', command])，Node 会对 argv 做一次转义，
    //   cmd /s 再剥一层引号 ⇒ `node -e "console.log('a b')"` 被截成 `"console.log('a`。
    //   Node 的 shell:true 直接构造 `cmd /d /s /c "<command>"`，不二次转义。
    const spawnOpts = {
      cwd,
      stdio: ['ignore', outFd, errFd],
      timeout: opts.timeout || 120000,
      windowsHide: true,
    };
    if (opts.shell === true) {
      r = spawnSync(command, Object.assign({ shell: true }, spawnOpts));
    } else {
      r = spawnSync(command, args, Object.assign({ shell: false }, spawnOpts));
    }
  } finally {
    try { fs.closeSync(outFd); } catch (_) { /* best effort */ }
    try { fs.closeSync(errFd); } catch (_) { /* best effort */ }
  }
  const stdout = fs.existsSync(out) ? fs.readFileSync(out) : Buffer.alloc(0);
  const stderr = fs.existsSync(err) ? fs.readFileSync(err) : Buffer.alloc(0);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* best effort */ }
  return {
    startedAt,
    endedAt: nowIso(),
    durationMs: Date.now() - t0,
    status: r.status,
    signal: r.signal,
    error: r.error ? r.error.message : null,
    errorCode: r.error ? r.error.code : null,
    timedOut: !!(r.error && r.error.code === 'ETIMEDOUT'),
    stdout,
    stderr,
  };
}

function currentUser() { return E.currentUser(); }

function captureExecution(root, taskId, opts) {
  opts = opts || {};
  const lock = L.acquireLock(root, { waitMs: opts.lockWaitMs });
  if (!lock.ok) return { code: 3, message: lock.reason };
  try { return captureExecutionLocked(root, taskId, opts); } finally { lock.release(); }
}

function captureExecutionLocked(root, taskId, opts) {
  let record;
  try { record = E.readRecord(root, taskId); } catch (err) { return { code: 2, message: 'cannot read decision record: ' + err.message }; }
  if (!record) return { code: 2, message: 'no decision record for "' + taskId + '"; run --delegate first' };
  // ★ 既有修复（S0-1）：执行前必须校验记录哈希 —— 旧实现只查 status，篡改 verification.command
  //   会直接被执行（可变成任意命令执行）。
  if (!E.verifyRecordHash(record)) {
    return { code: 2, message: 'record contentHash mismatch (record was edited outside the tool); refusing to execute' };
  }
  // ★ 既有修复（二次复核 P2）：执行侧必须与 --check 同口径 —— schema 不合法的记录不得执行，
  //   否则「--check 判失败、--exec 照跑」会出现两套尺子。
  const schemaErrors = E.validateStoredRecord(record);
  if (schemaErrors.length) {
    return { code: 2, message: 'record fails schema validation: ' + schemaErrors.join('; ') };
  }
  if (record.status === 'pending_approval') return { code: 4, message: 'record is pending approval; run --approve first' };
  if (record.status === 'rejected') return { code: 2, message: 'record was rejected; execution evidence is not collected' };
  if (record.status !== 'recorded' && record.status !== 'approved') {
    return { code: 2, message: 'record status "' + record.status + '" is not executable' };
  }
  // ★ 既有修复（S1-3）：先判后做 —— 决策/批准时间在"现在"之后 ⇒ 拒绝执行。
  const nowMs = Date.now();
  const decidedMs = Date.parse(record.decidedAt || '');
  if (record.decidedAt != null && !Number.isFinite(decidedMs)) {
    return { code: 2, message: 'decidedAt is not parseable; refusing to execute an unverifiable timing claim' };
  }
  if (Number.isFinite(decidedMs) && nowMs < decidedMs) {
    return { code: 2, message: 'execution would start before the decision time (decidedAt is in the future)' };
  }
  const needApprovals = E.requiredApprovals(record, opts.policy);
  const approvedMs = Date.parse(record.approvedAt || '');
  if (record.approvedAt != null && !Number.isFinite(approvedMs)) {
    return { code: 2, message: 'approvedAt is not parseable; refusing to execute an unverifiable timing claim' };
  }
  if (needApprovals > 0 && Number.isFinite(approvedMs) && nowMs < approvedMs) {
    return { code: 2, message: 'execution would start before approval (approvedAt is in the future)' };
  }
  if (needApprovals > 0) {
    const enough = record.recordVersion === '1.1'
      ? !!record.approvedBy
      : E.distinctApprovers(record) >= needApprovals;
    if (!enough) {
      return { code: 4, message: 'approval evidence is missing; need ' + needApprovals + ' distinct approver(s) — run --approve first' };
    }
  }
  const command = record.verification && record.verification.command;
  if (typeof command !== 'string' || command.trim().length === 0) return { code: 2, message: 'record has no verification.command' };

  // The prompt file is hashed into execution evidence; like artifacts and bundle links it must
  // stay inside the project root, and the check + hash happen before the command runs (fail-closed).
  let promptInfo = null;
  if (opts.promptFile) {
    const abs = path.resolve(root, opts.promptFile);
    const relPrompt = path.relative(root, abs);
    if (relPrompt === '..' || relPrompt.startsWith('..' + path.sep) || path.isAbsolute(relPrompt)) {
      return { code: 2, message: 'prompt file escapes the project root: ' + opts.promptFile };
    }
    if (!fs.existsSync(abs)) return { code: 2, message: 'prompt file not found: ' + opts.promptFile };
    // Lexical containment is not enough: a symlink inside the root can point outside.
    let realRoot, realAbs;
    try { realRoot = fs.realpathSync(root); realAbs = fs.realpathSync(abs); } catch (e) {
      return { code: 2, message: 'prompt file unreadable: ' + opts.promptFile };
    }
    const realRel = path.relative(realRoot, realAbs);
    if (realRel === '..' || realRel.startsWith('..' + path.sep) || path.isAbsolute(realRel)) {
      return { code: 2, message: 'prompt file escapes the project root: ' + opts.promptFile };
    }
    let st;
    try { st = fs.statSync(abs); } catch (e) { return { code: 2, message: 'prompt file unreadable: ' + opts.promptFile }; }
    if (!st.isFile()) return { code: 2, message: 'prompt file is not a regular file: ' + opts.promptFile };
    let promptHash;
    try { promptHash = sha256File(abs); } catch (e) { return { code: 2, message: 'prompt file unreadable: ' + opts.promptFile }; }
    promptInfo = { path: rel(root, abs), sha256: promptHash };
  }

  // ★ 本版（S1-7）：脏树默认 fail-closed —— 命令可来自未提交状态，证据便不能代表一个可复现的树。
  const gate = dirtyGate(root, opts);
  if (gate.code !== 0) return { code: 2, message: gate.message };

  const run = runCaptured(command, [], root, { shell: true, timeout: opts.timeout || 120000 });
  const runId = newRunId();
  const dir = evidenceDir(root, taskId);
  ensureDir(dir);
  const execution = {
    executionVersion: EVIDENCE_VERSION,
    runId,
    taskId,
    command,
    cwd: root,
    startedAt: run.startedAt,
    endedAt: run.endedAt,
    durationMs: run.durationMs,
    exitCode: run.status,
    signal: run.signal,
    error: run.error,
    timedOut: run.timedOut,
    stdout: { sha256: sha256(run.stdout), bytes: run.stdout.length, preview: preview(run.stdout) },
    stderr: { sha256: sha256(run.stderr), bytes: run.stderr.length, preview: preview(run.stderr) },
    environment: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      release: os.release(),
      cwd: root,
      ci: ciEnv(),
    },
    model: opts.model ? { name: opts.model } : null,
    prompt: null,
    traceId: opts.traceId || null,
    evalId: opts.evalId || null,
    logs: null,
    git: gate.git,
    policyRef: opts.policyRef || null,
    warnings: gate.git.dirty ? ['execution captured from a dirty working tree (explicitly allowed)'] : [],
  };
  if (promptInfo) execution.prompt = promptInfo;
  if (opts.keepLogs) {
    const outName = 'execution-' + runId + '.stdout.log';
    const errName = 'execution-' + runId + '.stderr.log';
    fs.writeFileSync(path.join(dir, outName), run.stdout);
    fs.writeFileSync(path.join(dir, errName), run.stderr);
    execution.logs = { stdout: rel(root, path.join(dir, outName)), stderr: rel(root, path.join(dir, errName)) };
  }
  const written = writeLatest(root, taskId, 'execution', execution, { retention: opts.retention, chainKey: opts.chainKey });
  const ok = run.status === 0 && !run.error;
  return {
    code: ok ? 0 : 2,
    execution: written.obj,
    path: written.path,
    message: 'execution captured: ' + written.path + ' (exit ' + String(run.status) + ')',
  };
}

function gitInfo(root) {
  const head = runCaptured('git', ['rev-parse', 'HEAD'], root, {});
  if (head.status !== 0) {
    return { available: false, error: head.stderr.toString('utf8').trim().split(/\r?\n/)[0] || 'not a git repository' };
  }
  const branch = runCaptured('git', ['branch', '--show-current'], root, {});
  // ★ 二次验证 P1-a：`--porcelain` 会把未跟踪目录**折叠**成 `?? .wflow/`，按子树排除就失效；
  //   必须 `-uall` 展开成逐文件路径，工具自写路径才能真正从 dirty 判定中剔除。
  const status = runCaptured('git', ['status', '--porcelain', '-uall'], root, {});
  const raw = status.stdout.toString('utf8');
  // The evidence directory itself is written by this tool; counting it as "dirty" would
  // make every capture self-defeating. Only paths outside .task-preflight count.
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  // ★ 二次验证 P1-1：工具**自己写的**两条路径不能把树判脏 —— 否则标准流程（delegate 写卡）
  //   之后 --exec 必红，S1-7 的正常路径只能靠 --allow-dirty 走，门禁等于失效。
  const isToolPath = (p) => {
    const rel = p.replace(/\\/g, '/');
    return rel === '.task-preflight' || rel.startsWith('.task-preflight/')
      || rel === '.wflow/data/four-symbol' || rel.startsWith('.wflow/data/four-symbol/');
  };
  const dirtyLines = lines.filter((l) => !isToolPath(l.slice(3).trim()));
  const statusText = dirtyLines.join('\n');
  return {
    available: true,
    commit: head.stdout.toString('utf8').trim(),
    branch: branch.status === 0 ? branch.stdout.toString('utf8').trim() : null,
    dirty: dirtyLines.length > 0,
    dirtyFiles: dirtyLines.length,
    statusSha256: sha256(Buffer.from(statusText, 'utf8')),
  };
}

/** Policy + allow-dirty gate shared by --exec and --artifacts (S1-7). */
function dirtyGate(root, opts) {
  const git = gitInfo(root);
  if (git.available && git.dirty && !(opts && opts.allowDirty)) {
    return {
      code: 2,
      git,
      message: 'working tree is dirty (' + git.dirtyFiles + ' uncommitted path(s)); commit first or pass --allow-dirty to capture evidence with an explicit warning',
    };
  }
  return { code: 0, git };
}

function collectFiles(root, abs, files, state) {
  const st = fs.lstatSync(abs);
  if (st.isSymbolicLink()) return;
  if (st.isDirectory()) {
    const base = path.basename(abs);
    if (SKIP_DIRS.has(base)) return;
    for (const name of fs.readdirSync(abs)) collectFiles(root, path.join(abs, name), files, state);
    return;
  }
  if (!st.isFile()) return;
  state.count += 1;
  state.bytes += st.size;
  if (state.count > MAX_FILES) throw new Error('too many artifact files (max ' + MAX_FILES + ')');
  if (state.bytes > MAX_BYTES) throw new Error('artifacts exceed ' + MAX_BYTES + ' bytes');
  files.push({ path: rel(root, abs), size: st.size, sha256: sha256File(abs) });
}

function captureArtifacts(root, taskId, opts) {
  opts = opts || {};
  const lock = L.acquireLock(root, { waitMs: opts.lockWaitMs });
  if (!lock.ok) return { code: 3, message: lock.reason };
  try { return captureArtifactsLocked(root, taskId, opts); } finally { lock.release(); }
}

function captureArtifactsLocked(root, taskId, opts) {
  let record;
  try { record = E.readRecord(root, taskId); } catch (err) { return { code: 2, message: 'cannot read decision record: ' + err.message }; }
  if (!record) return { code: 2, message: 'no decision record for "' + taskId + '"; run --delegate first' };
  if (record.status === 'pending_approval') return { code: 4, message: 'record is pending approval; run --approve first' };
  if (record.status === 'rejected') return { code: 2, message: 'record was rejected; artifact evidence is not collected' };

  const gate = dirtyGate(root, opts);
  if (gate.code !== 0) return { code: 2, message: gate.message };

  const inputs = [];
  if (record.verification && typeof record.verification.artifact === 'string') inputs.push(record.verification.artifact);
  for (const p of opts.paths || []) if (typeof p === 'string' && p.trim()) inputs.push(p);
  const unique = Array.from(new Set(inputs));
  if (!unique.length) return { code: 2, message: 'no artifact paths; pass --add <path> or set verification.artifact' };

  const files = [];
  const state = { count: 0, bytes: 0 };
  try {
    for (const input of unique) {
      const abs = path.resolve(root, input);
      const r = path.relative(root, abs);
      if (r.startsWith('..') || path.isAbsolute(r)) return { code: 2, message: 'artifact escapes the project root: ' + input };
      if (!fs.existsSync(abs)) return { code: 2, message: 'artifact not found: ' + input };
      collectFiles(root, abs, files, state);
    }
  } catch (err) {
    return { code: 2, message: 'artifact capture failed: ' + err.message };
  }
  const seen = new Set();
  const uniqueFiles = [];
  for (const f of files) {
    if (seen.has(f.path)) continue;
    seen.add(f.path);
    uniqueFiles.push(f);
  }
  uniqueFiles.sort((a, b) => a.path.localeCompare(b.path));
  const artifacts = {
    artifactsVersion: EVIDENCE_VERSION,
    runId: newRunId(),
    taskId,
    generatedAt: nowIso(),
    git: gate.git,
    ci: ciEnv(),
    files: uniqueFiles,
    filesHash: hashOf(uniqueFiles),
    policyRef: opts.policyRef || null,
    warnings: gate.git.dirty ? ['artifacts captured from a dirty working tree (explicitly allowed)'] : [],
  };
  const written = writeLatest(root, taskId, 'artifacts', artifacts, { retention: opts.retention, chainKey: opts.chainKey });
  return { code: 0, artifacts: written.obj, path: written.path, message: 'artifacts captured: ' + written.path + ' (' + uniqueFiles.length + ' files)' };
}

// ★ 本版（SP-P1-03）：签名原语抽到 lib/signing.js —— 证据层与审批层共用一份实现，
//   避免「同一算法两处各写一份」的漂移（设计档 D-P1-05）。
const S = require('./signing.js');
const fingerprint = S.fingerprint;
const signPayload = S.signPayload;
const verifyPayload = S.verifyPayload;
const generateKey = S.generateKey;

function createSignoff(root, taskId, opts) {
  opts = opts || {};
  const lock = L.acquireLock(root, { waitMs: opts.lockWaitMs });
  if (!lock.ok) return { code: 3, message: lock.reason };
  try { return createSignoffLocked(root, taskId, opts); } finally { lock.release(); }
}

function createSignoffLocked(root, taskId, opts) {
  if (typeof opts.by !== 'string' || opts.by.trim().length === 0) return { code: 1, message: '--signoff requires --by <name>' };
  let record;
  try { record = E.readRecord(root, taskId); } catch (err) { return { code: 2, message: 'cannot read decision record: ' + err.message }; }
  if (!record) return { code: 2, message: 'no decision record for "' + taskId + '"' };
  if (record.status === 'pending_approval') return { code: 4, message: 'record is pending approval; run --approve first' };
  if (record.status === 'rejected') return { code: 2, message: 'record was rejected; signoff is not allowed' };
  const execution = readLatest(root, taskId, 'execution');
  if (!execution) return { code: 2, message: 'no execution evidence; run --exec ' + taskId + ' first' };
  const artifacts = readLatest(root, taskId, 'artifacts');
  if (!artifacts) return { code: 2, message: 'no artifact evidence; run --artifacts ' + taskId + ' first' };

  // ★ 本版（S1-8）：签收前必须验前序链 —— 未签名阶段被整体替换（并重算 contentHash）
  //   时，前一层记录的 layerTip 会对不上；只认链，不认"看起来一致的哈希"。
  const chain = verifyLayerChain(root, taskId, record);
  if (chain.errors.length) return { code: 2, message: 'evidence layer chain is broken; refusing to sign: ' + chain.errors.join('; ') };

  const payload = {
    signoffVersion: EVIDENCE_VERSION,
    runId: newRunId(),
    taskId,
    by: opts.by.trim(),
    role: typeof opts.role === 'string' && opts.role.trim() ? opts.role.trim() : null,
    at: nowIso(),
    decisionHash: record.contentHash,
    executionHash: execution.obj.contentHash,
    artifactManifestHash: artifacts.obj.contentHash,
    comment: typeof opts.comment === 'string' && opts.comment.trim() ? opts.comment.trim() : null,
    evidenceRefs: Array.isArray(opts.evidenceRefs) ? opts.evidenceRefs.filter((x) => typeof x === 'string' && x.trim()) : [],
    git: artifacts.obj.git || null,
    policyRef: opts.policyRef || null,
  };
  let signature = null;
  if (opts.keyPath) {
    try {
      signature = signPayload(payload, opts.keyPath);
    } catch (err) {
      return { code: 2, message: 'signing failed: ' + err.message };
    }
  }
  const signoff = Object.assign({}, payload, { signature });
  const written = writeLatest(root, taskId, 'signoff', signoff, { retention: opts.retention, chainKey: opts.chainKey });
  return {
    code: 0,
    signoff: written.obj,
    path: written.path,
    signed: !!written.obj.signature,
    chainTip: written.obj.layerChain ? written.obj.layerChain.layerTip : null,
    message: 'signoff written: ' + written.path + (written.obj.signature ? ' (signed ' + written.obj.signature.keyFingerprint + ')' : ' (unsigned; pass --key to sign)'),
  };
}

/** Verify the linear decision→execution→artifacts chain. Returns errors (empty = OK). */
function verifyLayerChain(root, taskId, record) {
  const errors = [];
  const execution = readLatest(root, taskId, 'execution');
  const artifacts = readLatest(root, taskId, 'artifacts');
  if (!execution) return { errors: ['execution evidence is missing'] };
  if (!artifacts) return { errors: ['artifact evidence is missing'] };
  const ex = execution.obj;
  const ar = artifacts.obj;
  if (!ex.layerChain) errors.push('execution evidence has no layer chain (re-capture it with this version)');
  if (!ar.layerChain) errors.push('artifact evidence has no layer chain (re-capture it with this version)');
  if (errors.length) return { errors };
  if (ex.layerChain.sequence !== 1) errors.push('execution layer sequence must be 1');
  if (ex.layerChain.previous !== record.contentHash) errors.push('execution layer does not descend from the current decision record');
  if (ar.layerChain.sequence !== 2) errors.push('artifact layer sequence must be 2');
  if (ar.layerChain.previous !== ex.layerChain.layerTip) errors.push('artifact layer does not descend from the current execution layer');
  if (ex.layerChain.layerTip !== layerTipOf('execution', ex.contentHash, ex.layerChain.previous, ex.layerChain.sequence)) errors.push('execution layerTip is invalid');
  if (ar.layerChain.layerTip !== layerTipOf('artifacts', ar.contentHash, ar.layerChain.previous, ar.layerChain.sequence)) errors.push('artifact layerTip is invalid');
  return { errors };
}

function readDelivery(root, taskId) {
  const p = latestPath(root, taskId, 'delivery');
  if (!fs.existsSync(p)) return null;
  return { obj: E.readJson(p), path: p };
}

function buildBundle(root, taskId, opts) {
  const lock = L.acquireLock(root, { waitMs: opts && opts.lockWaitMs });
  if (!lock.ok) return { code: 3, message: lock.reason };
  try { return buildBundleLocked(root, taskId); } finally { lock.release(); }
}

function buildBundleLocked(root, taskId) {
  let record;
  try { record = E.readRecord(root, taskId); } catch (err) { return { code: 2, message: 'cannot read decision record: ' + err.message }; }
  if (!record) return { code: 2, message: 'no decision record for "' + taskId + '"' };
  const execution = readLatest(root, taskId, 'execution');
  const artifacts = readLatest(root, taskId, 'artifacts');
  const signoff = readLatest(root, taskId, 'signoff');
  const missing = [];
  if (!execution) missing.push('--exec ' + taskId);
  if (!artifacts) missing.push('--artifacts ' + taskId);
  if (!signoff) missing.push('--signoff ' + taskId + ' --by <name>');
  if (missing.length) return { code: 2, message: 'bundle is incomplete; run: ' + missing.join('; ') };

  const delivery = {
    bundleVersion: EVIDENCE_VERSION,
    runId: newRunId(),
    taskId,
    generatedAt: nowIso(),
    decision: { path: rel(root, E.recordPath(root, taskId)), contentHash: record.contentHash },
    execution: { path: rel(root, execution.path), contentHash: execution.obj.contentHash },
    artifacts: { path: rel(root, artifacts.path), contentHash: artifacts.obj.contentHash },
    signoff: { path: rel(root, signoff.path), contentHash: signoff.obj.contentHash },
    chainTip: signoff.obj.layerChain ? signoff.obj.layerChain.layerTip : null,
    git: artifacts.obj.git || null,
  };
  delivery.bundleHash = hashOf(delivery, ['bundleHash', 'bundleSignature']);
  const dir = evidenceDir(root, taskId);
  ensureDir(dir);
  const p = path.join(dir, 'delivery.json');
  E.writeJsonAtomic(p, delivery);
  E.writeJsonAtomic(path.join(dir, 'delivery-' + delivery.runId + '.json'), delivery);
  return { code: 0, bundle: delivery, path: p, message: 'bundle written: ' + p + ' (bundleHash ' + delivery.bundleHash + ')' };
}

function signBundle(root, taskId, keyPath, opts) {
  const lock = L.acquireLock(root, { waitMs: opts && opts.lockWaitMs });
  if (!lock.ok) return { code: 3, message: lock.reason };
  try { return signBundleLocked(root, taskId, keyPath); } finally { lock.release(); }
}

function signBundleLocked(root, taskId, keyPath) {
  const latest = readDelivery(root, taskId);
  if (!latest) return { code: 2, message: 'no delivery bundle; run --bundle ' + taskId + ' first' };
  if (typeof keyPath !== 'string' || !keyPath.trim()) return { code: 1, message: '--sign-bundle requires --key <private key>' };
  const delivery = Object.assign({}, latest.obj);
  delete delivery.bundleSignature;
  delivery.bundleHash = hashOf(delivery, ['bundleHash', 'bundleSignature']);
  try {
    delivery.bundleSignature = signPayload({ bundleHash: delivery.bundleHash }, keyPath);
  } catch (err) {
    return { code: 2, message: 'signing failed: ' + err.message };
  }
  E.writeJsonAtomic(latest.path, delivery);
  return { code: 0, bundle: delivery, path: latest.path, message: 'bundle signed: ' + latest.path + ' (' + delivery.bundleSignature.keyFingerprint + ')' };
}

function loadTrustedSigners(p) {
  const data = E.readJson(path.resolve(p));
  const map = new Map();
  if (Array.isArray(data)) {
    for (const e of data) if (e && typeof e.fingerprint === 'string') map.set(e.fingerprint, { name: e.name || null, role: e.role || null });
  } else if (data && typeof data === 'object') {
    for (const [fp, v] of Object.entries(data)) map.set(fp, { name: v && v.name ? v.name : null, role: v && v.role ? v.role : null });
  }
  return map;
}

function verifyBundle(root, taskId, opts) {
  opts = opts || {};
  const latest = readDelivery(root, taskId);
  if (!latest) return { code: 2, errors: ['no delivery bundle; run --bundle ' + taskId + ' first'], warnings: [] };
  const delivery = latest.obj;
  const errors = [];
  const warnings = [];

  const expectedBundleHash = hashOf(delivery, ['bundleHash', 'bundleSignature']);
  if (delivery.bundleHash !== expectedBundleHash) errors.push('bundleHash mismatch (delivery.json was edited)');

  function readLink(name) {
    const link = delivery[name];
    if (!link || typeof link.path !== 'string' || typeof link.contentHash !== 'string') {
      errors.push(name + ' link is missing or malformed');
      return null;
    }
    const abs = path.resolve(root, link.path);
    const r = path.relative(root, abs);
    if (r.startsWith('..') || path.isAbsolute(r)) { errors.push(name + ' path escapes the project root'); return null; }
    if (!fs.existsSync(abs)) { errors.push(name + ' file not found: ' + link.path); return null; }
    let obj;
    try { obj = E.readJson(abs); } catch (err) { errors.push('cannot read ' + name + ': ' + err.message); return null; }
    if (obj.contentHash !== link.contentHash) errors.push(name + ' contentHash does not match the link');
    if (!verifyContentHash(obj)) errors.push(name + ' contentHash is invalid (file was edited)');
    return obj;
  }

  const decision = readLink('decision');
  const execution = readLink('execution');
  const artifacts = readLink('artifacts');
  const signoff = readLink('signoff');

  if (decision) {
    if (decision.status === 'pending_approval') { errors.push('decision is pending approval'); }
    else if (decision.status === 'rejected') { errors.push('decision was rejected'); }
    const check = E.checkRecords(root, { taskId, allowExpired: opts.allowExpired });
    if (check.code !== 0) errors.push('decision check failed: ' + check.message);
  }
  // ★ 既有修复（S1-3）：时序断言 —— decision ≤ approval ≤ execution ≤ signoff。
  if (decision && execution) {
    const dAt = Date.parse(decision.decidedAt || '');
    const aAt = Date.parse(decision.approvedAt || '');
    const eAt = Date.parse(execution.startedAt || '');
    if (Number.isFinite(dAt) && Number.isFinite(aAt) && aAt < dAt) errors.push('approval predates the decision (approvedAt < decidedAt)');
    if (Number.isFinite(aAt) && Number.isFinite(eAt) && eAt < aAt) errors.push('execution started before approval (execution.startedAt < approvedAt)');
    if (Number.isFinite(dAt) && Number.isFinite(eAt) && eAt < dAt) errors.push('execution started before the decision (execution.startedAt < decidedAt)');
  }
  if (execution && signoff) {
    const eAt = Date.parse(execution.startedAt || '');
    const sAt = Date.parse(signoff.at || '');
    if (Number.isFinite(eAt) && Number.isFinite(sAt) && sAt < eAt) errors.push('signoff predates execution (signoff.at < execution.startedAt)');
  }
  if (execution) {
    if (execution.taskId !== taskId) errors.push('execution taskId does not match');
    if (execution.exitCode !== 0 && !opts.allowFailed) errors.push('execution exited ' + String(execution.exitCode) + '; pass --allow-failed to bundle it');
  }
  if (artifacts) {
    if (artifacts.taskId !== taskId) errors.push('artifacts taskId does not match');
    if (!Array.isArray(artifacts.files)) errors.push('artifacts.files is not an array');
    else {
      for (const f of artifacts.files) {
        if (!f || typeof f.path !== 'string' || typeof f.sha256 !== 'string') { errors.push('artifact entry is malformed'); continue; }
        const abs = path.resolve(root, f.path);
        const rr = path.relative(root, abs);
        if (rr.startsWith('..') || path.isAbsolute(rr)) { errors.push('artifact path escapes the project root: ' + f.path); continue; }
        if (!fs.existsSync(abs)) { errors.push('artifact missing: ' + f.path); continue; }
        const actual = sha256File(abs);
        if (actual !== f.sha256) errors.push('artifact hash mismatch: ' + f.path);
      }
    }
  }

  // ★ 本版（S1-8 / SP-P1-02）：四层链 + 链尖 + 逐层签名。
  if (decision && execution && artifacts && signoff) {
    if (!execution.layerChain || !artifacts.layerChain || !signoff.layerChain) {
      errors.push('evidence layer chain is missing (re-capture with this version)');
    } else {
      if (execution.layerChain.sequence !== 1) errors.push('execution layer sequence must be 1');
      if (execution.layerChain.previous !== decision.contentHash) errors.push('execution layer does not descend from the decision record');
      if (artifacts.layerChain.sequence !== 2) errors.push('artifact layer sequence must be 2');
      if (artifacts.layerChain.previous !== execution.layerChain.layerTip) errors.push('artifact layer does not descend from the execution layer');
      if (signoff.layerChain.sequence !== 3) errors.push('signoff layer sequence must be 3');
      if (signoff.layerChain.previous !== artifacts.layerChain.layerTip) errors.push('signoff layer does not descend from the artifact layer');
      const layers = [[execution, 'execution'], [artifacts, 'artifacts'], [signoff, 'signoff']];
      for (const [layer, expectedKind] of layers) {
        const lc = layer.layerChain;
        // ★ 二次验证 P3-3：kind 必须等于层名，否则「一致地重标 kind」也能通过。
        if (lc.kind !== expectedKind) errors.push(expectedKind + ' layer reports kind "' + lc.kind + '"');
        if (lc.layerTip !== layerTipOf(lc.kind, layer.contentHash, lc.previous, lc.sequence)) errors.push(lc.kind + ' layerTip is invalid');
        if (lc.signature) {
          const p = { kind: lc.kind, contentHash: layer.contentHash, previous: lc.previous, sequence: lc.sequence };
          if (!verifyPayload(p, lc.signature)) errors.push(lc.kind + ' layer signature is invalid');
        }
      }
      if (delivery.chainTip == null) errors.push('delivery.chainTip is missing');
      else if (delivery.chainTip !== signoff.layerChain.layerTip) errors.push('delivery.chainTip does not match the signoff layer tip');
    }
  }
  // ★ 本版（S1-7）：脏树证据默认不可交付。
  //   ★ 二次验证 P1-2：必须**逐层**看 —— 旧实现用 `||` 只取第一个存在的层，
  //   于是「执行时脏、采产物时已清」的执行层脏标记会被产物层覆盖。
  {
    const dirtyLayers = [];
    if (execution && execution.git && execution.git.dirty === true) dirtyLayers.push('execution');
    if (artifacts && artifacts.git && artifacts.git.dirty === true) dirtyLayers.push('artifacts');
    if (signoff && signoff.git && signoff.git.dirty === true) dirtyLayers.push('signoff');
    if (dirtyLayers.length) {
      if (opts.allowDirty) warnings.push('evidence captured from a dirty working tree (' + dirtyLayers.join(', ') + ') accepted via --allow-dirty');
      else errors.push('evidence was captured from a dirty working tree (' + dirtyLayers.join(', ') + '); pass --allow-dirty to accept explicitly');
    }
  }

  if (signoff) {
    if (signoff.taskId !== taskId) errors.push('signoff taskId does not match');
    if (decision && signoff.decisionHash !== decision.contentHash) errors.push('signoff decisionHash does not match');
    if (execution && signoff.executionHash !== execution.contentHash) errors.push('signoff executionHash does not match');
    if (artifacts && signoff.artifactManifestHash !== artifacts.contentHash) errors.push('signoff artifactManifestHash does not match');
    const payload = Object.assign({}, signoff);
    delete payload.signature;
    delete payload.contentHash;
    delete payload.layerChain;
    if (signoff.signature) {
      if (!verifyPayload(payload, signoff.signature)) errors.push('signoff signature is invalid');
    }
    if (opts.trustedSigners) {
      let trusted;
      try { trusted = loadTrustedSigners(opts.trustedSigners); } catch (err) { errors.push('cannot read trusted signers: ' + err.message); }
      if (trusted && signoff.signature) {
        const entry = trusted.get(signoff.signature.keyFingerprint);
        if (!entry) errors.push('signoff key is not in the trusted signer list');
        // ★ 既有修复（S2-6）：清单条目 name 为空 ⇒ 任意 by 都能通过 ⇒ 必须拒绝。
        else if (!(typeof entry.name === 'string' && entry.name.trim())) errors.push('trusted signer entry has no name; refusing an unnamed signer');
        else if (entry.name !== signoff.by) errors.push('signoff.by does not match the trusted signer name');
      }
    } else if (signoff.signature && !opts.allowUntrusted) {
      warnings.push('signoff signature is cryptographically valid but no --trusted-signers was supplied');
    }
  }

  // ★ 既有修复（S1-1 / D-D）：签名信任 fail-closed。
  //   ① 未签名 bundle 默认拒绝（S1-6）；② --require-signature 必须带 --trusted-signers；
  //   ③ --allow-untrusted 是唯一显式逃逸口，且必留 warning（不静默放行）。
  const signed = !!delivery.bundleSignature || !!(signoff && signoff.signature);
  if (!signed) {
    if (opts.allowUntrusted) warnings.push('unsigned bundle accepted via --allow-untrusted');
    else errors.push('bundle is unsigned (no signoff or bundle signature); pass --allow-untrusted to accept explicitly');
  } else if (opts.allowUntrusted && !opts.trustedSigners) {
    // ★ 既有修复（二次复核 P3）：已签名但跳过信任校验时也必须留痕（文档承诺「会以告警标注」）。
    warnings.push('signature accepted without trust verification via --allow-untrusted');
  }
  if (opts.requireSignature) {
    if (!signed) errors.push('signature is required but neither signoff nor bundle is signed');
    if (!opts.trustedSigners) {
      if (opts.allowUntrusted) warnings.push('signature required; trust verification skipped via --allow-untrusted');
      else errors.push('--require-signature requires --trusted-signers (or --allow-untrusted to skip trust verification)');
    }
  }

  if (delivery.bundleSignature) {
    if (!verifyPayload({ bundleHash: delivery.bundleHash }, delivery.bundleSignature)) errors.push('bundle signature is invalid');
    if (opts.trustedSigners) {
      try {
        const trusted = loadTrustedSigners(opts.trustedSigners);
        const entry = trusted.get(delivery.bundleSignature.keyFingerprint);
        if (!entry) errors.push('bundle signing key is not in the trusted signer list');
        // ★ 既有修复（二次复核 P3）：bundle 签名也必须要求清单条目有 name ——
        //   否则「指纹命中但 name 为空」会绕过 S2-6 的空名拒绝。
        else if (!(typeof entry.name === 'string' && entry.name.trim())) errors.push('trusted signer entry has no name; refusing an unnamed bundle signer');
      } catch (_) { /* already reported above */ }
    }
  }

  const code = errors.length ? 2 : 0;
  return { code, errors, warnings, bundle: delivery, path: latest.path };
}

module.exports = {
  EVIDENCE_VERSION, PREVIEW_CHARS, MAX_FILES, MAX_BYTES,
  hashOf, sha256, sha256File, verifyContentHash,
  evidenceDir, latestPath, archivePath, writeLatest, readLatest,
  runCaptured, captureExecution, captureArtifacts, gitInfo, dirtyGate, verifyLayerChain,
  fingerprint, signPayload, verifyPayload, generateKey,
  createSignoff, buildBundle, signBundle, verifyBundle, loadTrustedSigners,
  archiveFiles, pruneKind, pruneEvidence, protectedArchives, layerTipOf, DEFAULT_RETENTION,
};
