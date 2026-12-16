'use strict';
// lib/external.js — the public adapter for the decision-card runtime.
//
// The runtime keeps the internal field names (s, d, A0-A3). This adapter is the only
// place that maps them to the public vocabulary (state, confidence, approval), so
// internal names never reach a human-readable output. vocab.json is the single source.
//
// v1.1 adds the decision-evidence fields the v1.0 record was missing:
//   decision, assumptions, alternatives, constraints, decidedBy/decidedAt,
//   approvedBy/approvedAt, status, revision, contentHash, previousHash.
// It also makes --check a real public check (record + card + hash + status), independent
// of the internal window machinery, and records every write in an append-only history.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const Sign = require('./signing.js');
const L = require('./lock.js');

const PKG_ROOT = path.resolve(__dirname, '..');
const VOCAB = JSON.parse(fs.readFileSync(path.join(PKG_ROOT, 'vocab.json'), 'utf8'));

const STATES = Object.keys(VOCAB.stateToInternal);
const CONFIDENCE = VOCAB.confidence;
const RISKS = Object.keys(VOCAB.riskToBlastRadius);
const APPROVALS = Object.keys(VOCAB.approvalToInternal);
const NEEDS_CONFIRMATION = new Set(['uncertain', 'missing', 'unknown']);
const STATUSES = ['recorded', 'pending_approval', 'approved', 'rejected'];
const CARD_DIR_REL = path.join('.wflow', 'data', 'four-symbol');
const RECORD_DIR_REL = path.join('.task-preflight');

const TASK_ID_RE = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,64}$/;
const RESERVED_NAME_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const WINDOW_RE = /^[A-Za-z0-9._-]{1,32}$/;
const HASH_RE = /^sha256:[0-9a-f]{64}$/;
// ★ 既有修复（SP-P0-03/05）：记录结构升到 1.2，新增 approvals[]（多人批准账）。
//   1.1 记录仍可读（历史兼容），新写记录一律 1.2；双人批准以 approvals 为权威面。
// ★ 本版（SP-P1-01）：1.3 新增可选 source / policyRef。新记录直接写 1.3；读侧接受 1.1/1.2/1.3，
//   `--migrate` 把旧记录迁到 1.3。版本发布与生产写方必须同一版，否则「最新版」只有迁移路径能产生。
const RECORD_VERSION = '1.3';
const RECORD_VERSIONS = ['1.1', '1.2', '1.3'];

const isNonEmptyString = (v) => typeof v === 'string' && v.trim().length > 0;
const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function safeTaskId(id) {
  return typeof id === 'string' && TASK_ID_RE.test(id) && !RESERVED_NAME_RE.test(id);
}
function assertSafeTaskId(id) {
  if (!safeTaskId(id)) throw new Error('invalid taskId: ' + JSON.stringify(id));
}
function currentUser() {
  try {
    return process.env.USERNAME || process.env.USER || os.userInfo().username || 'unknown';
  } catch (_) {
    return 'unknown';
  }
}
function isDate(v) {
  return isNonEmptyString(v) && v.length >= 10 && !Number.isNaN(Date.parse(v));
}

/** 今天（本地口径，YYYY-MM-DD）—— reviewBy 到期按自然日比。 */
function localToday(nowMs) {
  const d = new Date(typeof nowMs === 'number' ? nowMs : Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 批准密钥指纹：把「同一个人两把钥匙」与「两个人一把钥匙」都变成可见事实。 */
function approvalKeyFingerprint(keyPath) {
  const key = crypto.createPrivateKey(fs.readFileSync(path.resolve(keyPath)));
  const pub = crypto.createPublicKey(key);
  return 'sha256:' + crypto.createHash('sha256').update(pub.export({ type: 'spki', format: 'der' })).digest('hex');
}

const APPROVAL_TO_TIER = { none: 'A0', notify: 'A1', single: 'A2', dual: 'A3' };

/** 记录要求的**不同批准人**数：single=1 · dual=2 · none/notify=0；policy 只能收紧。 */
function requiredApprovals(record, policy) {
  if (!record) return 0;
  let n = record.approval === 'dual' ? 2 : record.approval === 'single' ? 1 : 0;
  if (policy && APPROVAL_TO_TIER[record.approval] && policy.tiers) {
    const t = policy.tiers[APPROVAL_TO_TIER[record.approval]];
    if (t && Number.isInteger(t.approvals)) n = Math.max(n, t.approvals);
  }
  return n;
}

/** approvals[] 里不同的批准人 ID。 */
function distinctApprovers(record) {
  const list = record && Array.isArray(record.approvals) ? record.approvals : [];
  return new Set(list.map((a) => a && a.by).filter(isNonEmptyString)).size;
}

/**
 * 验 history 链（S1-2：旧实现只写不验，删尾/截断无法发现）。
 * 返回错误数组；空数组 = 链与当前记录一致。
 * 【口径】行 i 的 previousHash 必须等于行 i-1 的 contentHash；revision 连续；末行 == 当前记录。
 */
function verifyHistoryChain(root, record, opts) {
  const o = opts || {};
  const errors = [];
  const hp = historyPath(root, record.taskId);
  if (!fs.existsSync(hp)) {
    errors.push('history is missing: append-only chain cannot be verified');
    return errors;
  }
  let lines;
  try {
    lines = fs.readFileSync(hp, 'utf8').split(/\r?\n/).filter((l) => l.trim().length > 0);
  } catch (e) {
    errors.push('history is unreadable: ' + e.message);
    return errors;
  }
  if (!lines.length) { errors.push('history is empty'); return errors; }
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    let row;
    try { row = JSON.parse(lines[i]); } catch (e) {
      errors.push('history line ' + (i + 1) + ' is not valid JSON');
      return errors;
    }
    if (!row || row.taskId !== record.taskId) { errors.push('history line ' + (i + 1) + ' taskId does not match'); return errors; }
    rows.push(row);
  }
  if (rows[0].revision !== 1) errors.push('history first revision is ' + rows[0].revision + ', expected 1');
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].previousHash !== rows[i - 1].contentHash) {
      errors.push('history chain is broken at line ' + (i + 1) + ' (previousHash does not match the prior contentHash)');
      break;
    }
    if (rows[i].revision !== rows[i - 1].revision + 1) {
      errors.push('history revision is not contiguous at line ' + (i + 1));
      break;
    }
  }
  const last = rows[rows.length - 1];
  if (last.contentHash !== record.contentHash) {
    errors.push('history tail does not match the current record (tail was deleted or the record was rewritten)');
  }
  if (last.revision !== record.revision) {
    errors.push('history tail revision ' + last.revision + ' does not match the record revision ' + record.revision);
  }
  return errors;
}

/** Resolve the packaged runtime (package layout first, repo layout second). */
function resolveRuntime() {
  const candidates = [
    path.join(PKG_ROOT, '.wflow', 'lib', 'four-symbol-run.js'),
    path.resolve(PKG_ROOT, '..', '..', '.wflow', 'lib', 'four-symbol-run.js'),
  ];
  for (const p of candidates) if (fs.existsSync(p)) return p;
  return null;
}

function decodeTextBuffer(buf, label) {
  if (buf.length >= 2 && buf[0] === 0xFF && buf[1] === 0xFE) {
    throw new Error(label + ' is UTF-16LE (BOM FF FE); save it as UTF-8');
  }
  if (buf.length >= 2 && buf[0] === 0xFE && buf[1] === 0xFF) {
    throw new Error(label + ' is UTF-16BE (BOM FE FF); save it as UTF-8');
  }
  let s = buf.toString('utf8');
  if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
  return s;
}

function readJson(p) {
  return JSON.parse(decodeTextBuffer(fs.readFileSync(p), p));
}

function stableStringify(value) {
  const canonical = (v) => {
    if (Array.isArray(v)) return v.map(canonical);
    if (v && typeof v === 'object') {
      const out = {};
      for (const k of Object.keys(v).sort()) out[k] = canonical(v[k]);
      return out;
    }
    return v;
  };
  return JSON.stringify(canonical(value));
}

function hashRecord(record) {
  const copy = Object.assign({}, record);
  delete copy.contentHash;
  return 'sha256:' + crypto.createHash('sha256').update(stableStringify(copy), 'utf8').digest('hex');
}

function verifyRecordHash(record) {
  return !!record && HASH_RE.test(String(record.contentHash || '')) && hashRecord(record) === record.contentHash;
}

/** Normalize evidence entries. Strings become {ref}; objects keep ref/commit/quote. */
function normalizeEvidence(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value) {
    if (isNonEmptyString(item)) out.push({ ref: item.trim() });
    else if (isPlainObject(item) && isNonEmptyString(item.ref)) {
      const e = { ref: item.ref.trim() };
      if (isNonEmptyString(item.commit)) e.commit = item.commit.trim();
      if (isNonEmptyString(item.quote)) e.quote = item.quote.trim();
      out.push(e);
    }
  }
  return out;
}

function evidenceRefText(e) {
  return e.commit ? e.ref + '@' + e.commit : e.ref;
}

function normalizeGates(rec) {
  const g = isPlainObject(rec.gates) ? rec.gates : {};
  const evidence = Array.isArray(rec.evidence) && rec.evidence.length > 0;
  return {
    rawSource: g.rawSource === 'yes' || g.rawSource === 'no' ? g.rawSource : evidence ? 'yes' : 'no',
    expertTool: g.expertTool === 'yes' || g.expertTool === 'no' ? g.expertTool : 'no',
    externalJudge: g.externalJudge === 'yes' || g.externalJudge === 'no' ? g.externalJudge : 'no',
  };
}

// ── public validation ────────────────────────────────────────────────────────

const RECORD_KEYS = new Set([
  'taskId', 'task', 'decision', 'state', 'confidence', 'risk', 'approval',
  'needsHumanConfirmation', 'verification', 'worstCase', 'evidence',
  'assumptions', 'alternatives', 'constraints', 'unknowns',
  'window', 'supersedes', 'related', 'reviewBy', 'outOfScopeReason',
  'reversible', 'exposure', 'withinBoundary', 'gates', 'notifiedTo',
  'decidedBy', 'decidedAt', 'approvedBy', 'approvedAt', 'approvalEvidence',
]);

function validateStringArray(value, label, errors) {
  if (value == null) return;
  if (!Array.isArray(value)) { errors.push(label + ' must be an array of strings'); return; }
  for (const item of value) if (!isNonEmptyString(item)) errors.push(label + ' items must be non-empty strings');
}

function validateEvidence(value, errors) {
  if (value == null) return;
  if (!Array.isArray(value)) { errors.push('evidence must be an array'); return; }
  for (const item of value) {
    if (isNonEmptyString(item)) continue;
    if (!isPlainObject(item)) { errors.push('evidence items must be strings or {ref, commit?, quote?}'); continue; }
    for (const k of Object.keys(item)) {
      if (!['ref', 'commit', 'quote'].includes(k)) errors.push('unknown evidence field: ' + k);
    }
    if (!isNonEmptyString(item.ref)) errors.push('evidence.ref must be a non-empty string');
    if (item.commit != null && !isNonEmptyString(item.commit)) errors.push('evidence.commit must be a non-empty string when present');
    if (item.quote != null && !isNonEmptyString(item.quote)) errors.push('evidence.quote must be a non-empty string when present');
  }
}

function validateAlternatives(value, errors) {
  if (value == null) return;
  if (!Array.isArray(value)) { errors.push('alternatives must be an array'); return; }
  for (const item of value) {
    if (isNonEmptyString(item)) continue;
    if (!isPlainObject(item)) { errors.push('alternatives items must be strings or {option, rejectedBecause}'); continue; }
    for (const k of Object.keys(item)) {
      if (!['option', 'rejectedBecause'].includes(k)) errors.push('unknown alternative field: ' + k);
    }
    if (!isNonEmptyString(item.option)) errors.push('alternative.option must be a non-empty string');
    if (!isNonEmptyString(item.rejectedBecause)) errors.push('alternative.rejectedBecause must be a non-empty string');
  }
}

function validateGates(value, errors) {
  if (value == null) return;
  if (!isPlainObject(value)) { errors.push('gates must be an object'); return; }
  for (const k of Object.keys(value)) {
    if (!['rawSource', 'expertTool', 'externalJudge'].includes(k)) errors.push('unknown gates field: ' + k);
  }
  for (const k of ['rawSource', 'expertTool', 'externalJudge']) {
    const v = value[k];
    if (v != null && v !== 'yes' && v !== 'no') {
      errors.push('gates.' + k + ' must be "yes" or "no" in the public adapter; "unknown" requires the internal runtime');
    }
  }
}

/** Validate a public input record. Returns a list of human-readable errors (empty = valid). */
function validateExternal(rec) {
  const e = [];
  if (!isPlainObject(rec)) return ['record must be a JSON object'];
  for (const k of Object.keys(rec)) if (!RECORD_KEYS.has(k)) e.push('unknown field: ' + k);

  if (!safeTaskId(rec.taskId)) e.push('taskId must match ^[A-Za-z0-9._-]{1,64}$ and must not be a Windows reserved name');
  if (!isNonEmptyString(rec.task)) e.push('task must be a non-empty sentence');
  if (rec.decision != null && !isNonEmptyString(rec.decision)) e.push('decision must be a non-empty sentence when present');
  if (!STATES.includes(rec.state)) e.push('state must be one of: ' + STATES.join(' / '));
  if (!CONFIDENCE.includes(rec.confidence)) e.push('confidence must be one of: ' + CONFIDENCE.join(' / '));
  if (!RISKS.includes(rec.risk)) e.push('risk must be one of: ' + RISKS.join(' / '));

  if (rec.state === 'unknown') {
    if (!isNonEmptyString(rec.outOfScopeReason)) e.push('state=unknown requires outOfScopeReason');
  } else {
    if (!isPlainObject(rec.verification) || !isNonEmptyString(rec.verification.command) || !isNonEmptyString(rec.verification.artifact)) {
      e.push('verification.command and verification.artifact must be non-empty strings');
    }
    if (!isNonEmptyString(rec.worstCase) || rec.worstCase.trim().length < 8) e.push('worstCase must be at least 8 characters');
  }
  if (isPlainObject(rec.verification)) {
    for (const k of Object.keys(rec.verification)) {
      if (k !== 'command' && k !== 'artifact') e.push('unknown verification field: ' + k);
    }
  }

  validateEvidence(rec.evidence, e);
  validateStringArray(rec.assumptions, 'assumptions', e);
  validateStringArray(rec.constraints, 'constraints', e);
  validateStringArray(rec.unknowns, 'unknowns', e);
  validateAlternatives(rec.alternatives, e);
  validateGates(rec.gates, e);

  if (rec.window != null && !WINDOW_RE.test(String(rec.window))) e.push('window must match ^[A-Za-z0-9._-]{1,32}$');
  if (rec.supersedes != null && !safeTaskId(rec.supersedes)) e.push('supersedes must be a valid taskId');
  if (rec.related != null) {
    if (!Array.isArray(rec.related)) e.push('related must be an array of taskIds');
    else for (const id of rec.related) if (!safeTaskId(id)) e.push('related must contain valid taskIds');
  }
  if (rec.reviewBy != null && rec.reviewBy !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(String(rec.reviewBy))) {
    e.push('reviewBy must be a public date (YYYY-MM-DD) or null');
  }
  if (rec.reversible != null && !['yes', 'no', 'unknown'].includes(rec.reversible)) e.push('reversible must be yes / no / unknown');
  if (rec.exposure != null && !['internal', 'public', 'unknown'].includes(rec.exposure)) e.push('exposure must be internal / public / unknown');
  if (rec.withinBoundary != null && typeof rec.withinBoundary !== 'boolean') e.push('withinBoundary must be a boolean');
  if (rec.notifiedTo != null && !isNonEmptyString(rec.notifiedTo)) e.push('notifiedTo must be a non-empty string when present');

  if (rec.state !== 'unknown' && rec.needsHumanConfirmation === true && !NEEDS_CONFIRMATION.has(rec.state)) {
    e.push('needsHumanConfirmation=true is only valid for uncertain / missing / unknown');
  }
  if ((rec.state === 'uncertain' || rec.state === 'missing') && rec.needsHumanConfirmation !== true) {
    e.push('state=' + rec.state + ' requires needsHumanConfirmation=true');
  }
  if (rec.state === 'uncertain' || rec.state === 'missing') {
    if (!isNonEmptyString(rec.decidedBy)) e.push('state=' + rec.state + ' requires decidedBy (who confirmed the classification)');
  }
  if (rec.decidedBy != null && !isNonEmptyString(rec.decidedBy)) e.push('decidedBy must be a non-empty string when present');
  if (rec.decidedAt != null && !isDate(rec.decidedAt)) e.push('decidedAt must be an ISO date-time when present');
  if (rec.approvedBy != null && !isNonEmptyString(rec.approvedBy)) e.push('approvedBy must be a non-empty string when present');
  if (rec.approvedAt != null && !isDate(rec.approvedAt)) e.push('approvedAt must be an ISO date-time when present');
  if (rec.approvalEvidence != null && !isNonEmptyString(rec.approvalEvidence)) e.push('approvalEvidence must be a non-empty string when present');

  if (rec.approval != null && !APPROVALS.includes(rec.approval)) e.push('approval must be one of: ' + APPROVALS.join(' / '));
  return e;
}

// ── internal mapping ────────────────────────────────────────────────────────

function toInternal(rec, nowIso) {
  const s = VOCAB.stateToInternal[rec.state];
  const blastRadius = VOCAB.riskToBlastRadius[rec.risk];
  const evidence = normalizeEvidence(rec.evidence);
  const unknowns = Array.isArray(rec.unknowns) ? rec.unknowns.filter(isNonEmptyString) : [];
  const assumptions = Array.isArray(rec.assumptions) ? rec.assumptions.filter(isNonEmptyString) : [];
  const alternatives = Array.isArray(rec.alternatives) ? rec.alternatives : [];
  if (!unknowns.length && (rec.state === 'uncertain' || rec.state === 'missing')) {
    unknowns.push('Not supplied by the record');
  }
  const gates = normalizeGates(rec);
  const withinBoundary = rec.withinBoundary != null ? !!rec.withinBoundary : rec.state !== 'unknown';
  const outcome = (isNonEmptyString(rec.decision) ? rec.decision : rec.task) + ' — ' + rec.verification.artifact;
  const rejectedAlternatives = alternatives.map((a) => {
    if (isNonEmptyString(a)) return a;
    return a.option + ' — ' + a.rejectedBecause;
  });
  return {
    task: {
      taskId: rec.taskId,
      task: rec.task,
      budget: { wallMs: 600000, agents: 1 },
      blastRadius,
      verification: { command: rec.verification.command, artifact: rec.verification.artifact },
      killCondition: rec.worstCase,
      humanJudged: [],
    },
    info: { s, goalAction: false, gates, crossDomain: null, withinBoundary },
    contract: {
      author: { kind: 'agent', id: 'preflight-cli' },
      createdAt: nowIso,
      basis: {
        anchors: evidence.map(evidenceRefText),
        assumptions,
        unknowns,
        rejectedAlternatives,
        confidence: rec.confidence,
      },
      reversible: rec.reversible || 'yes',
      exposure: rec.exposure || 'internal',
      withinBoundary,
      expected: {
        outcome,
        successCriteria: [rec.verification.command + ' exits 0'],
        acceptanceMap: [{ criterion: rec.verification.command + ' exits 0', check: rec.verification.command }],
        nonGoals: [],
        deliverables: [rec.verification.artifact],
      },
      plan: {
        strategy: 'reuse',
        planRef: null,
        steps: [rec.task],
        tools: [{ name: 'node', purpose: 'run the declared verification command', risk: 'low' }],
        dependsOn: [],
        rollback: rec.worstCase,
        replanTriggers: ['verification_failed'],
      },
      notifiedTo: isNonEmptyString(rec.notifiedTo) ? rec.notifiedTo : 'task owner',
    },
  };
}

// ── runtime call ────────────────────────────────────────────────────────────

function parseJsonBlock(text) {
  const s = String(text || '');
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(s.slice(start, end + 1)); } catch (_) { return null; }
}

/**
 * Run the packaged runtime. Output is captured through a temporary file descriptor rather
 * than a pipe: the DSH Windows sandbox denies pipe creation for child processes (EPERM),
 * and a file-descriptor capture works in both confined and normal shells.
 */
function callRuntime(args, cwd, timeout) {
  const rt = resolveRuntime();
  if (!rt) return { status: 2, stdout: '', stderr: 'runtime not found: install the package with .wflow/ included' };
  const capDir = fs.mkdtempSync(path.join(os.tmpdir(), 'task-preflight-cap-'));
  const cap = path.join(capDir, 'out.txt');
  let fd = null;
  try {
    fd = fs.openSync(cap, 'w');
    const r = spawnSync(process.execPath, [rt, ...args], {
      cwd,
      stdio: ['ignore', fd, fd],
      timeout: timeout || 120000,
      windowsHide: true,
    });
    fs.closeSync(fd);
    fd = null;
    const text = fs.existsSync(cap) ? fs.readFileSync(cap, 'utf8') : '';
    if (r.error) {
      return { status: 2, stdout: text, stderr: 'runtime spawn failed: ' + r.error.message, error: r.error.code || 'ERROR' };
    }
    return { status: r.status, stdout: text, stderr: text };
  } finally {
    if (fd != null) { try { fs.closeSync(fd); } catch (_) { /* best effort */ } }
    try { fs.rmSync(capDir, { recursive: true, force: true }); } catch (_) { /* best effort */ }
  }
}

/**
 * In-process delegate runtime: same semantics as the packaged runtime CLI
 * (`--delegate <payload> --profile 2.0 --json --root <root>`) without a child process.
 * Returns `{ status, stdout, stderr }` — the shape callRuntime returned — so callers keep
 * their branches unchanged. The runtime modules are the same build artifacts the CLI runs.
 */
function runDelegateInProcess(payload, root, opts) {
  const rt = resolveRuntime();
  if (!rt) return { status: 2, stdout: '', stderr: 'runtime not found: install the package with .wflow/ included' };
  const dir = path.dirname(rt);
  let C, T, schema;
  try {
    C = require(path.join(dir, 'four-symbol-card.js'));
    T = require(path.join(dir, 'task-scale.js'));
  } catch (e) {
    return { status: 2, stdout: '', stderr: '[four-symbol] runtime modules unavailable: ' + e.message };
  }
  try {
    schema = C.loadSchema({ rootDir: path.resolve(dir, '..', '..') });
  } catch (e) {
    return { status: 2, stdout: '', stderr: '[four-symbol] schema 不可读 ⇒ 受判面不可达（未跑判定）: ' + e.message };
  }
  const rootDir = path.resolve(root);
  let r;
  try {
    r = T.delegate(payload.task, payload.info, { schema, profile: '2.0', contract: payload.contract, rootDir });
  } catch (e) {
    return { status: 2, stdout: '', stderr: '[four-symbol] 判定未通过：' + e.message };
  }
  if (r.status !== 'OK' && r.status !== 'NEEDS_APPROVAL') {
    const detail = r.errors ? r.errors.join('; ') : r.reason;
    return { status: 2, stdout: '', stderr: '[four-symbol] 判定未通过（' + r.status + '）：' + detail };
  }
  const stdout = JSON.stringify(r.spec, null, 2);
  if (opts && opts.dryRun) return { status: r.status === 'NEEDS_APPROVAL' ? 4 : 0, stdout, stderr: '' };
  let w;
  try { w = C.writeCard({ rootDir, card: r.spec, schema }); } catch (e) { w = { ok: false, error: e.message }; }
  if (!w.ok) return { status: 3, stdout: '', stderr: '[four-symbol] 落盘失败：' + (w.error || (w.errors || []).join('; ')) };
  return { status: r.status === 'NEEDS_APPROVAL' ? 4 : 0, stdout, stderr: '' };
}

// ── records, hashes, history ────────────────────────────────────────────────

function recordPath(root, taskId) {
  assertSafeTaskId(taskId);
  return path.join(root, RECORD_DIR_REL, taskId + '.json');
}
function cardPath(root, taskId) {
  assertSafeTaskId(taskId);
  return path.join(root, CARD_DIR_REL, taskId + '.json');
}
function historyPath(root, taskId) {
  assertSafeTaskId(taskId);
  return path.join(root, RECORD_DIR_REL, 'history', taskId + '.jsonl');
}

function writeJsonAtomic(p, obj) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = p + '.tmp-' + process.pid + '-' + Date.now();
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', 'utf8');
  try {
    fs.renameSync(tmp, p);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch (_) { /* best effort */ }
    throw err;
  }
}

function writeJson(p, obj) {
  writeJsonAtomic(p, obj);
}

function appendHistory(root, record, event) {
  const hp = historyPath(root, record.taskId);
  fs.mkdirSync(path.dirname(hp), { recursive: true });
  const line = {
    at: new Date().toISOString(),
    taskId: record.taskId,
    revision: record.revision,
    status: record.status,
    event: event || record.status,
    contentHash: record.contentHash,
    previousHash: record.previousHash || null,
  };
  fs.appendFileSync(hp, JSON.stringify(line) + '\n', 'utf8');
}

function buildRecord(rec, card, opts, prev) {
  const status = opts && opts.status ? opts.status : 'recorded';
  const tier = (card && card.approval && card.approval.tier) || 'A0';
  const derivedApproval = VOCAB.approval[tier] || 'none';
  const declaredApproval = rec.approval || derivedApproval;
  const evidence = normalizeEvidence(rec.evidence);
  const gates = normalizeGates(rec);
  const now = new Date().toISOString();
  const record = {
    recordVersion: RECORD_VERSION,
    approvals: [],
    taskId: rec.taskId,
    task: rec.task,
    decision: isNonEmptyString(rec.decision) ? rec.decision : null,
    state: rec.state,
    confidence: rec.confidence,
    risk: rec.risk,
    approval: declaredApproval,
    derivedApproval,
    status,
    needs_human_confirmation: rec.state === 'uncertain' || rec.state === 'missing',
    verification: rec.verification,
    worstCase: rec.worstCase,
    assumptions: Array.isArray(rec.assumptions) ? rec.assumptions : [],
    alternatives: Array.isArray(rec.alternatives) ? rec.alternatives : [],
    constraints: Array.isArray(rec.constraints) ? rec.constraints : [],
    evidence,
    unknowns: Array.isArray(rec.unknowns) ? rec.unknowns : [],
    window: rec.window || null,
    supersedes: rec.supersedes || null,
    related: Array.isArray(rec.related) ? rec.related : [],
    decidedBy: rec.decidedBy || null,
    decidedAt: rec.decidedAt || (rec.decidedBy ? now : null),
    approvedBy: rec.approvedBy || null,
    approvedAt: rec.approvedBy ? (rec.approvedAt || now) : null,
    approvalEvidence: rec.approvalEvidence || null,
    rejectedBy: null,
    rejectedAt: null,
    rejectReason: null,
    notifiedTo: isNonEmptyString(rec.notifiedTo) ? rec.notifiedTo : null,
    reversible: rec.reversible || 'yes',
    exposure: rec.exposure || 'internal',
    withinBoundary: rec.withinBoundary != null ? !!rec.withinBoundary : rec.state !== 'unknown',
    gates,
    reviewBy: rec.reviewBy || null,
    cardPath: path.join(CARD_DIR_REL, rec.taskId + '.json').split(path.sep).join('/'),
    generatedAt: now,
    updatedAt: now,
    revision: prev ? (prev.revision || 0) + 1 : 1,
    previousHash: prev && prev.contentHash ? prev.contentHash : null,
    source: (opts && opts.source) || (prev && prev.source) || 'si-xiang',
    policyRef: (opts && opts.policyRef !== undefined) ? opts.policyRef : (prev ? prev.policyRef || null : null),
  };
  record.contentHash = hashRecord(record);
  return record;
}

function writeRecord(root, rec, card, opts) {
  // ★ 本版（S2-3 / SP-P1-07）：单写者锁 —— 拿不到锁必须失败（fail-closed），不静默等待。
  const lock = L.acquireLock(root, { waitMs: opts && opts.lockWaitMs });
  if (!lock.ok) throw new Error(lock.reason);
  try { return writeRecordLocked(root, rec, card, opts); } finally { lock.release(); }
}

function writeRecordLocked(root, rec, card, opts) {
  const p = recordPath(root, rec.taskId);
  let prev = null;
  if (fs.existsSync(p)) {
    prev = readRecord(root, rec.taskId);
    if (prev && prev.contentHash && !verifyRecordHash(prev)) {
      throw new Error('existing record is tampered or corrupt; refusing to overwrite: ' + p);
    }
  }
  const record = buildRecord(rec, card, opts || {}, prev);
  writeJsonAtomic(p, record);
  appendHistory(root, record, (opts && opts.event) || record.status);
  return record;
}

function readRecord(root, taskId) {
  const p = recordPath(root, taskId);
  if (!fs.existsSync(p)) return null;
  return readJson(p);
}

function readCard(root, taskId) {
  const p = cardPath(root, taskId);
  if (!fs.existsSync(p)) return null;
  return readJson(p);
}

function listRecords(root) {
  const dir = path.join(root, RECORD_DIR_REL);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.json') && safeTaskId(f.slice(0, -5)))
    .map((f) => f.slice(0, -5))
    .sort();
}

// ── delegate ────────────────────────────────────────────────────────────────

/** Restore the card to its pre-delegate bytes (or delete it if it did not exist). */
function restoreCard(p, before) {
  try {
    if (before == null) { if (fs.existsSync(p)) fs.unlinkSync(p); }
    else fs.writeFileSync(p, before);
  } catch (_) { /* best effort */ }
}

function delegate(rec, root, opts = {}) {
  const errors = validateExternal(rec);
  if (errors.length) return { code: 2, message: 'invalid record: ' + errors.join('; ') };
  if (rec.state === 'unknown') {
    return { code: 4, message: 'out of scope: ' + rec.outOfScopeReason + '\nNo decision record was written.' };
  }

  // ★ 本版（S2-2）：事务化 —— runtime 先写卡、writeRecord 后写记录；后者失败时必须把卡
  //   还原到调用前的字节（或删除），否则留下孤儿卡被后续 --check 读成 record not found。
  const cardFile = cardPath(root, rec.taskId);
  const cardBefore = fs.existsSync(cardFile) ? fs.readFileSync(cardFile) : null;

  try {
    fs.mkdirSync(root, { recursive: true });
    const payload = toInternal(rec, new Date().toISOString());
    const r = runDelegateInProcess(payload, root, { dryRun: opts.dryRun });
    const parsed = parseJsonBlock(r.stdout);

    // ★ 既有修复（全量线实跑 A4k）：声明审批弱于派生档必须在**任何分支之前**判 ——
    //   旧实现放在 status===0 之后，于是运行时因派生档要求审批（exit 4）时先返回「pending」，
    //   把一条应当被拒（exit 2）的弱声明读成了「待批准」。
    if (parsed && rec.approval && parsed.approval && parsed.approval.tier) {
      const order = { A0: 0, A1: 1, A2: 2, A3: 3 };
      const declared = VOCAB.approvalToInternal[rec.approval];
      const derived = parsed.approval.tier || 'A0';
      if (order[declared] < order[derived]) {
        // 弱声明 = 拒绝：runtime 已把卡写下（非 dryRun），回滚到调用前字节，不留孤儿卡。
        if (!opts.dryRun) restoreCard(cardFile, cardBefore);
        return {
          code: 2,
          message: 'declared approval "' + rec.approval + '" is weaker than the machine-derived tier ' + derived + '; declare the derived tier or omit approval',
        };
      }
    }

    if (r.status === 4) {
      if (parsed && rec.state !== 'unknown') {
        let record = null;
        if (!opts.dryRun) {
          try {
            record = writeRecord(root, rec, parsed, { status: 'pending_approval', lockWaitMs: opts.lockWaitMs, policyRef: opts.policyRef });
          } catch (err) {
            restoreCard(cardFile, cardBefore);
            return { code: 3, card: parsed, message: 'write failed: ' + err.message };
          }
        }
        return {
          code: 4,
          card: parsed,
          record,
          message: 'approval required; the record is pending. Run --approve ' + rec.taskId + ' --by <name> [--evidence <ref>].',
        };
      }
      return { code: 4, card: parsed, message: 'human approval is required before execution (no record was written).' };
    }

    if (r.status !== 0) {
      const detail = (parsed && parsed.error) || (r.stderr || r.stdout || '').trim().split(/\r?\n/)[0] || 'runtime rejected the record';
      if (!opts.dryRun) restoreCard(cardFile, cardBefore);
      return { code: 2, message: 'the runtime rejected the record: ' + detail };
    }
    if (!parsed || parsed.ok === false || parsed.schemaVersion == null) {
      const detail = (parsed && parsed.error) || (r.stderr || r.stdout || '').trim().split(/\r?\n/)[0] || 'runtime rejected the record';
      if (!opts.dryRun) restoreCard(cardFile, cardBefore);
      return { code: 2, message: 'the runtime rejected the record: ' + detail };
    }

    const declaredApproval = rec.approval || null;

    // policy 只能收紧审批要求（SP-P1-05）。
    const policyNeeds = opts.policy ? requiredApprovals(rec, opts.policy) : 0;
    const needsApproval = ((rec.approval === 'single' || rec.approval === 'dual') && !isNonEmptyString(rec.approvedBy)) || (policyNeeds > 0 && !isNonEmptyString(rec.approvedBy));
    const status = needsApproval ? 'pending_approval' : 'recorded';
    let record = null;
    if (!opts.dryRun) {
      try {
        record = writeRecord(root, rec, parsed, { status, declaredApproval, lockWaitMs: opts.lockWaitMs, policyRef: opts.policyRef });
      } catch (err) {
        restoreCard(cardFile, cardBefore);
        return { code: 3, card: parsed, message: 'write failed: ' + err.message };
      }
    }
    return {
      code: needsApproval ? 4 : 0,
      card: parsed,
      record,
      message: needsApproval
        ? 'approval evidence is missing; the record is pending. Run --approve ' + rec.taskId + ' --by <name>.'
        : undefined,
    };
  } finally {
    /* in-process delegate: no temp files to clean up */
  }
}

// ── public check / approval lifecycle ──────────────────────────────────────

const STORED_KEYS = new Set([
  'recordVersion', 'taskId', 'task', 'decision', 'state', 'confidence', 'risk', 'approval',
  'derivedApproval', 'status', 'needs_human_confirmation', 'verification', 'worstCase',
  'assumptions', 'alternatives', 'constraints', 'evidence', 'unknowns', 'window',
  'supersedes', 'related', 'decidedBy', 'decidedAt', 'approvedBy', 'approvedAt',
  'approvalEvidence', 'rejectedBy', 'rejectedAt', 'rejectReason', 'notifiedTo',
  'reversible', 'exposure', 'withinBoundary', 'gates', 'reviewBy', 'cardPath',
  'generatedAt', 'updatedAt', 'revision', 'previousHash', 'contentHash', 'approvals',
  'source', 'policyRef',
]);

function validateStoredRecord(record) {
  const e = [];
  if (!isPlainObject(record)) return ['record must be an object'];
  for (const k of Object.keys(record)) if (!STORED_KEYS.has(k)) e.push('unknown stored field: ' + k);
  if (!RECORD_VERSIONS.includes(record.recordVersion)) e.push('recordVersion must be 1.1, 1.2 or 1.3; regenerate the record');
  if (record.recordVersion !== '1.1') {
    if (!Array.isArray(record.approvals)) e.push('recordVersion 1.2 requires an approvals array');
    else {
      for (const a of record.approvals) {
        if (!isPlainObject(a)) { e.push('approvals items must be objects'); continue; }
        for (const k of Object.keys(a)) if (!['by', 'at', 'evidence', 'keyFingerprint', 'recordHash', 'sequence', 'signature'].includes(k)) e.push('unknown approval field: ' + k);
        if (!isNonEmptyString(a.by)) e.push('approval.by must be a non-empty string');
        if (!isDate(a.at)) e.push('approval.at must be an ISO date-time');
        if (a.evidence != null && !isNonEmptyString(a.evidence)) e.push('approval.evidence must be a non-empty string when present');
        if (a.keyFingerprint != null && !HASH_RE.test(String(a.keyFingerprint))) e.push('approval.keyFingerprint must be sha256:<64 hex> when present');
        if (a.recordHash != null && !HASH_RE.test(String(a.recordHash))) e.push('approval.recordHash must be sha256:<64 hex> when present');
        if (a.sequence != null && (!Number.isInteger(a.sequence) || a.sequence < 0)) e.push('approval.sequence must be a non-negative integer');
        if (a.signature != null && (!isPlainObject(a.signature) || a.signature.scheme !== 'ed25519')) e.push('approval.signature must be an ed25519 signature object');
      }
    }
  }
  if (!safeTaskId(record.taskId)) e.push('invalid taskId');
  if (!isNonEmptyString(record.task)) e.push('task must be a non-empty string');
  if (!STATES.includes(record.state)) e.push('invalid state');
  if (record.state === 'unknown') e.push('an out-of-scope record must not be stored');
  if (!CONFIDENCE.includes(record.confidence)) e.push('invalid confidence');
  if (!RISKS.includes(record.risk)) e.push('invalid risk');
  if (!APPROVALS.includes(record.approval)) e.push('invalid approval');
  if (!APPROVALS.includes(record.derivedApproval)) e.push('invalid derivedApproval');
  if (!STATUSES.includes(record.status)) e.push('invalid status');
  if (!isPlainObject(record.verification) || !isNonEmptyString(record.verification.command) || !isNonEmptyString(record.verification.artifact)) {
    e.push('verification.command and verification.artifact must be non-empty strings');
  }
  if (!isNonEmptyString(record.worstCase)) e.push('worstCase must be a non-empty string');
  if (!isNonEmptyString(record.cardPath)) e.push('cardPath must be a non-empty string');
  if (!HASH_RE.test(String(record.contentHash || ''))) e.push('contentHash must be sha256:<64 hex>');
  if (!Number.isInteger(record.revision) || record.revision < 1) e.push('revision must be a positive integer');
  if (record.previousHash != null && !HASH_RE.test(String(record.previousHash))) e.push('previousHash must be sha256:<64 hex> or null');
  if (record.needs_human_confirmation != null && typeof record.needs_human_confirmation !== 'boolean') e.push('needs_human_confirmation must be a boolean');
  if (record.decidedBy != null && !isNonEmptyString(record.decidedBy)) e.push('decidedBy must be a non-empty string');
  if (record.approvedBy != null && !isNonEmptyString(record.approvedBy)) e.push('approvedBy must be a non-empty string');
  // ★ 既有修复（极限 D2）：时间字段不可解析时不得静默跳过时序断言（未测 ≠ 通过）。
  if (record.decidedAt != null && !isDate(record.decidedAt)) e.push('decidedAt must be an ISO date-time or null');
  if (record.approvedAt != null && !isDate(record.approvedAt)) e.push('approvedAt must be an ISO date-time or null');
  if (record.rejectedAt != null && !isDate(record.rejectedAt)) e.push('rejectedAt must be an ISO date-time or null');
  if (record.reviewBy != null && record.reviewBy !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(String(record.reviewBy))) e.push('reviewBy must be YYYY-MM-DD or null');
  if (record.evidence != null && !Array.isArray(record.evidence)) e.push('evidence must be an array');
  if (record.assumptions != null && !Array.isArray(record.assumptions)) e.push('assumptions must be an array');
  if (record.constraints != null && !Array.isArray(record.constraints)) e.push('constraints must be an array');
  if (record.alternatives != null && !Array.isArray(record.alternatives)) e.push('alternatives must be an array');
  return e;
}

function runVerification(record, root) {
  const command = record.verification && record.verification.command;
  if (!isNonEmptyString(command)) return { ok: false, error: 'verification.command is missing' };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'si-xiang-verify-'));
  const out = path.join(tmp, 'stdout');
  const err = path.join(tmp, 'stderr');
  const outFd = fs.openSync(out, 'w');
  const errFd = fs.openSync(err, 'w');
  let r;
  try {
    // ★ 本版（S2-5）：与 runCaptured 同一执行形态 —— 命令原样交给 shell，不被 Node 二次转义。
    r = spawnSync(command, {
      cwd: root,
      shell: true,
      stdio: ['ignore', outFd, errFd],
      timeout: 120000,
      windowsHide: true,
    });
  } finally {
    try { fs.closeSync(outFd); } catch (_) { /* best effort */ }
    try { fs.closeSync(errFd); } catch (_) { /* best effort */ }
  }
  const stderr = fs.existsSync(err) ? fs.readFileSync(err, 'utf8') : '';
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* best effort */ }
  if (r.error) return { ok: false, error: 'verification spawn failed: ' + r.error.message };
  if (r.status !== 0) {
    const detail = stderr.trim().split(/\r?\n/)[0];
    return { ok: false, error: 'verification command exited ' + r.status + (detail ? ': ' + detail : '') };
  }
  return { ok: true };
}

/**
 * Public check: record exists, hash matches, card exists and belongs to the task, status is
 * executable, approval evidence is present, and (optionally) the verification command passes.
 * This deliberately does not use the internal window gate.
 */
/** Load a fingerprint → {name, role} allowlist (same shape as --trusted-signers). */
function loadSignerList(file) {
  const data = readJson(path.resolve(file));
  const map = new Map();
  if (Array.isArray(data)) {
    for (const e of data) if (e && typeof e.fingerprint === 'string') map.set(e.fingerprint, { name: e.name || null, role: e.role || null });
  } else if (data && typeof data === 'object') {
    for (const [fp, v] of Object.entries(data)) map.set(fp, { name: v && v.name ? v.name : null, role: v && v.role ? v.role : null });
  }
  return map;
}

function checkRecords(root, opts = {}) {
  const results = [];
  let ids = [];
  try {
    if (opts.taskId) {
      assertSafeTaskId(opts.taskId);
      ids = [opts.taskId];
    } else {
      ids = listRecords(root);
      if (opts.window) {
        ids = ids.filter((id) => {
          if (id === opts.window || id.startsWith(opts.window + '-')) return true;
          try {
            const rec = readRecord(root, id);
            return !!rec && String(rec.window || '') === String(opts.window);
          } catch (_) {
            return false;
          }
        });
      }
    }
  } catch (err) {
    return { code: 2, checked: 0, results: [], message: 'check failed: ' + err.message };
  }

  if (!ids.length) {
    return {
      code: 2,
      checked: 0,
      results: [],
      message: opts.window ? 'check failed: no decision record for window ' + opts.window : 'check failed: no decision record found',
    };
  }

  for (const id of ids) {
    const item = { taskId: id, code: 0, status: null, errors: [], checks: [] };
    let record = null;
    try {
      record = readRecord(root, id);
    } catch (err) {
      item.errors.push('cannot read record: ' + err.message);
    }
    if (!record) {
      item.errors.push('record not found');
    } else {
      item.status = record.status;
      const schemaErrors = validateStoredRecord(record);
      item.errors.push(...schemaErrors);
      if (schemaErrors.length === 0) item.checks.push('schema');
      if (verifyRecordHash(record)) item.checks.push('contentHash');
      else item.errors.push('contentHash mismatch (record was edited outside the tool)');

      // ★ 既有修复（S1-2）：history 链必须**真的验** —— 旧实现只写不验，删尾/截断无法发现。
      const historyErrors = verifyHistoryChain(root, record);
      item.errors.push(...historyErrors);
      if (historyErrors.length === 0) item.checks.push('history');

      let card = null;
      try {
        const abs = path.resolve(root, record.cardPath);
        const rel = path.relative(root, abs);
        if (rel.startsWith('..') || path.isAbsolute(rel)) {
          item.errors.push('cardPath escapes the project root');
        } else if (!fs.existsSync(abs)) {
          item.errors.push('card not found: ' + record.cardPath);
        } else {
          card = readJson(abs);
          if (String(card.taskId) !== String(record.taskId)) item.errors.push('card.taskId does not match record.taskId');
          else item.checks.push('card');
        }
      } catch (err) {
        item.errors.push('cannot read card: ' + err.message);
      }

      if (record.status === 'pending_approval') {
        item.code = Math.max(item.code, 4);
        item.errors.push('approval is pending');
      } else if (record.status === 'rejected') {
        item.code = 2;
        item.errors.push('record was rejected' + (record.rejectReason ? ': ' + record.rejectReason : ''));
      }
      // ★ 既有修复（S1-5）：自批与双人批准在**读侧**也要判，不能只靠写侧拦。
      if (isNonEmptyString(record.approvedBy) && isNonEmptyString(record.decidedBy) && record.approvedBy === record.decidedBy) {
        item.code = 2;
        item.errors.push('self-approval: approvedBy equals decidedBy');
      }
      if (record.recordVersion !== '1.1') {
        const need = requiredApprovals(record, opts.policy);
        if (need > 0) {
          const list = Array.isArray(record.approvals) ? record.approvals : [];
          const byIds = list.map((a) => a && a.by).filter(isNonEmptyString);
          if (new Set(byIds).size !== byIds.length) {
            item.code = 2;
            item.errors.push('duplicate approver id in approvals');
          }
          const fps = list.map((a) => a && a.keyFingerprint).filter(isNonEmptyString);
          if (new Set(fps).size !== fps.length) {
            item.code = 2;
            item.errors.push('the same approval key was used by more than one approver');
          }
          const got = new Set(byIds).size;
          if (record.status === 'approved' && got < need) {
            item.code = 2;
            item.errors.push('approval evidence is incomplete (' + got + '/' + need + ' distinct approvers)');
          } else if (record.status === 'recorded' && got < need) {
            item.code = Math.max(item.code, 4);
            item.errors.push('approval evidence is missing (' + got + '/' + need + ' distinct approvers)');
          } else if (record.status === 'pending_approval' && got >= need) {
            item.code = 2;
            item.errors.push('status says pending but enough distinct approvers were recorded');
          }
        } else if (record.status !== 'pending_approval' && (record.approval === 'single' || record.approval === 'dual') && !isNonEmptyString(record.approvedBy)) {
          item.code = Math.max(item.code, 4);
          item.errors.push('approval evidence is missing (approvedBy)');
        }
      } else if (record.status !== 'pending_approval' && (record.approval === 'single' || record.approval === 'dual') && !isNonEmptyString(record.approvedBy)) {
        item.code = Math.max(item.code, 4);
        item.errors.push('approval evidence is missing (approvedBy)');
      }
      // ★ 本版（SP-P1-03）：审批签名与信任清单。
      //   ★ 二次验证 P2-2：1.1 记录没有 approvals 面 —— 要求信任清单时必须显式拒绝迁移，
      //   而不是「没有 approvals ⇒ 不验 ⇒ 通过」。
      const approvalList = Array.isArray(record.approvals) ? record.approvals : [];
      if (opts.trustedApprovers && record.recordVersion === '1.1') {
        item.code = 2;
        item.errors.push('trusted-approvers requires a 1.2+ record with signed approvals; migrate the record first');
      }
      if (approvalList.length) {
        let trustedApprovers = null;
        if (opts.trustedApprovers) {
          try { trustedApprovers = loadSignerList(opts.trustedApprovers); }
          catch (err) { item.code = 2; item.errors.push('cannot read trusted approvers: ' + err.message); }
        }
        let historyHashes = null;
        for (const a of approvalList) {
          const approval = a || {};
          if (approval.signature) {
            const payload = { taskId: record.taskId, recordHash: approval.recordHash, by: approval.by, at: approval.at, sequence: approval.sequence };
            if (!Sign.verifyPayload(payload, approval.signature)) {
              item.code = 2;
              item.errors.push('approval signature is invalid (' + (approval.by || 'unknown') + ')');
            } else {
              if (approval.signature.keyFingerprint !== approval.keyFingerprint) {
                item.code = 2;
                item.errors.push('approval keyFingerprint does not match the signature');
              }
              if (historyHashes === null) {
                historyHashes = new Set();
                try {
                  const hp = historyPath(root, record.taskId);
                  for (const line of fs.readFileSync(hp, 'utf8').split(/\r?\n/)) {
                    if (!line.trim()) continue;
                    try { const row = JSON.parse(line); if (row && row.contentHash) historyHashes.add(row.contentHash); } catch (_) { /* skip */ }
                  }
                } catch (_) { /* history is checked separately */ }
              }
              if (approval.recordHash && !historyHashes.has(approval.recordHash)) {
                item.code = 2;
                item.errors.push('approval records a hash that never existed in the history chain');
              }
            }
          } else if (trustedApprovers) {
            item.code = 2;
            item.errors.push('trusted-approvers requires a signature on every approval (' + (approval.by || 'unknown') + ')');
          }
          if (trustedApprovers) {
            const fp = approval.keyFingerprint || (approval.signature && approval.signature.keyFingerprint);
            const entry = fp ? trustedApprovers.get(fp) : null;
            if (!entry) item.code = 2, item.errors.push('approval key is not in the trusted approver list');
            else if (!(typeof entry.name === 'string' && entry.name.trim())) item.code = 2, item.errors.push('trusted approver entry has no name');
            else if (entry.name !== approval.by) item.code = 2, item.errors.push('approval.by does not match the trusted approver name');
          }
        }
      }
      // policy 的 notify 档只有「是否已告知」这一个可机判面：缺 notifiedTo 时在 checks 里可见。
      if (opts.policy) {
        try {
          const P2 = require('./policy.js');
          const tier = APPROVAL_TO_TIER[record.approval] || 'A0';
          if (P2.tierNotify(opts.policy, tier) && !isNonEmptyString(record.notifiedTo)) item.checks.push('notify-required(not recorded)');
        } catch (_) { /* policy is optional */ }
      }
      if (record.needs_human_confirmation === true && !isNonEmptyString(record.decidedBy)) {
        item.code = Math.max(item.code, 4);
        item.errors.push('human confirmation is missing (decidedBy)');
      }
      // ★ 既有修复（S1-3）：批准不能早于决策（"先判后批"）。
      if (isDate(record.decidedAt) && isDate(record.approvedAt) && Date.parse(record.approvedAt) < Date.parse(record.decidedAt)) {
        item.code = 2;
        item.errors.push('approval predates the decision (approvedAt < decidedAt)');
      }
      // ★ 既有修复（S1-4）：reviewBy 到期必须判红；--allow-expired 才放行并留痕。
      if (isNonEmptyString(record.reviewBy) && /^\d{4}-\d{2}-\d{2}$/.test(record.reviewBy)) {
        if (record.reviewBy < localToday()) {
          if (opts.allowExpired) item.checks.push('reviewBy-expired(allowed)');
          else { item.code = 2; item.errors.push('reviewBy has expired: ' + record.reviewBy); }
        } else item.checks.push('reviewBy');
      }

      // ★ 二次验证 P1-3：--run 必须在**没有任何错误**时才执行 —— 旧实现只在 item.code===0
      //   时判，而硬错误是在循环末尾才归并进 code，于是「哈希失配的记录」的命令照样被执行。
      if (opts.run && item.code === 0 && item.errors.length === 0 && card) {
        const r = runVerification(record, root);
        if (r.ok) item.checks.push('verification');
        else { item.code = 2; item.errors.push(r.error); }
      }
    }
    // ★ 既有修复（二次复核 P2）：待批准（4）只能由「仅缺人工动作」造成；
    //   只要同时存在完整性/证据类硬错误（哈希失配、链断、schema、自批…），必须读作失败（2），
    //   否则「被篡改的 pending 记录」会被显示成「PENDING/待批准」而不是 FAIL。
    if (item.errors.length > 0) {
      const SOFT = /^approval is pending$|^approval evidence is missing \(|^human confirmation is missing \(decidedBy\)$/;
      const hard = item.errors.some((e) => !SOFT.test(e));
      item.code = hard ? 2 : (item.code === 4 ? 4 : 2);
    } else item.code = item.code || 0;
    results.push(item);
  }

  const code = results.some((r) => r.code === 2) ? 2 : results.some((r) => r.code === 4) ? 4 : 0;
  const pending = results.filter((r) => r.code === 4).length;
  const failed = results.filter((r) => r.code === 2).length;
  const passed = results.filter((r) => r.code === 0).length;
  const message = code === 0
    ? 'check passed: ' + passed + ' record(s)'
    : code === 4
      ? 'check pending: ' + pending + ' record(s) need approval; ' + passed + ' passed'
      : 'check failed: ' + failed + ' record(s) failed; ' + passed + ' passed';
  return { code, checked: results.length, results, message };
}

function approveRecord(root, taskId, opts = {}) {
  const lock = L.acquireLock(root, { waitMs: opts.lockWaitMs });
  if (!lock.ok) return { code: lock.code, message: lock.reason };
  try { return approveRecordLocked(root, taskId, opts); } finally { lock.release(); }
}

function approveRecordLocked(root, taskId, opts) {
  const by = opts.by;
  if (!isNonEmptyString(by)) return { code: 1, message: '--approve requires --by <name>' };
  let record;
  try { record = readRecord(root, taskId); } catch (err) { return { code: 2, message: 'cannot read record: ' + err.message }; }
  if (!record) return { code: 2, message: 'no record for "' + taskId + '"' };
  // ★ 既有修复（S0-2）：批准前必须校验旧哈希 —— 否则「改记录 → 维护者批准」会把篡改洗成已批准基线。
  if (!verifyRecordHash(record)) {
    return { code: 2, message: 'record contentHash mismatch (record was edited outside the tool); refusing to approve' };
  }
  if (record.status === 'rejected') return { code: 2, message: 'record was rejected and cannot be approved' };
  // ★ 既有修复（S1-5）：自批与重复批准人必须拒绝。
  if (isNonEmptyString(record.decidedBy) && record.decidedBy === by) {
    return { code: 2, message: 'self-approval is not allowed: approver equals decidedBy (' + by + ')' };
  }
  const approvals = Array.isArray(record.approvals) ? record.approvals.slice() : [];
  if (approvals.some((a) => a && a.by === by)) {
    return { code: 2, message: 'duplicate approver: ' + by + ' already approved this record' };
  }
  let keyFingerprint = null;
  if (isNonEmptyString(opts.keyPath)) {
    try { keyFingerprint = approvalKeyFingerprint(opts.keyPath); }
    catch (err) { return { code: 2, message: 'cannot read approval key: ' + err.message }; }
    if (approvals.some((a) => a && a.keyFingerprint === keyFingerprint)) {
      return { code: 2, message: 'this approval key was already used by another approver' };
    }
  }
  const at = new Date().toISOString();
  // ★ 本版（SP-P1-03）：审批签名绑定「批准前的记录哈希 + by + at + 序号」。
  //   之后即使记录再修订，签名仍指向被批准的那一版；验签方按 recordHash 核对历史。
  const sequence = approvals.length;
  let signature = null;
  if (isNonEmptyString(opts.keyPath)) {
    try { signature = Sign.signPayload({ taskId, recordHash: record.contentHash, by, at, sequence }, opts.keyPath); }
    catch (err) { return { code: 2, message: 'cannot sign the approval: ' + err.message }; }
  }
  approvals.push({
    by,
    at,
    evidence: isNonEmptyString(opts.evidence) ? opts.evidence : null,
    keyFingerprint,
    recordHash: record.contentHash,
    sequence,
    signature,
  });
  const need = requiredApprovals(record, opts.policy);
  const got = new Set(approvals.map((a) => a.by).filter(isNonEmptyString)).size;
  const complete = need === 0 || got >= need;
  const next = Object.assign({}, record);
  delete next.contentHash;
  next.approvals = approvals;
  next.status = complete ? 'approved' : 'pending_approval';
  next.approvedBy = complete ? by : null;
  next.approvedAt = complete ? at : null;
  next.approvalEvidence = isNonEmptyString(opts.evidence) ? opts.evidence : next.approvalEvidence || null;
  next.updatedAt = at;
  next.revision = (record.revision || 0) + 1;
  next.previousHash = record.contentHash || null;
  next.contentHash = hashRecord(next);
  try {
    writeJsonAtomic(recordPath(root, taskId), next);
    appendHistory(root, next, complete ? 'approved' : 'approval_recorded');
  } catch (err) {
    return { code: 3, message: 'write failed: ' + err.message };
  }
  return {
    code: 0,
    record: next,
    pending: !complete,
    message: complete
      ? 'approved: ' + taskId + ' by ' + by + (need > 1 ? ' (' + got + '/' + need + ' approvers)' : '')
      : 'approval recorded: ' + taskId + ' by ' + by + ' (' + got + '/' + need + ' approvers; still pending)',
  };
}

function rejectRecord(root, taskId, opts = {}) {
  const lock = L.acquireLock(root, { waitMs: opts.lockWaitMs });
  if (!lock.ok) return { code: lock.code, message: lock.reason };
  try { return rejectRecordLocked(root, taskId, opts); } finally { lock.release(); }
}

function rejectRecordLocked(root, taskId, opts) {
  const by = opts.by;
  const reason = opts.reason;
  if (!isNonEmptyString(by)) return { code: 1, message: '--reject requires --by <name>' };
  if (!isNonEmptyString(reason)) return { code: 1, message: '--reject requires --reason <text>' };
  let record;
  try { record = readRecord(root, taskId); } catch (err) { return { code: 2, message: 'cannot read record: ' + err.message }; }
  if (!record) return { code: 2, message: 'no record for "' + taskId + '"' };
  // ★ 既有修复（S0-2）：拒绝同样不得把篡改记录「重写」成一条干净的 rejected。
  if (!verifyRecordHash(record)) {
    return { code: 2, message: 'record contentHash mismatch (record was edited outside the tool); refusing to reject' };
  }
  const next = Object.assign({}, record);
  delete next.contentHash;
  next.status = 'rejected';
  next.rejectedBy = by;
  next.rejectedAt = new Date().toISOString();
  next.rejectReason = reason;
  next.updatedAt = next.rejectedAt;
  next.revision = (record.revision || 0) + 1;
  next.previousHash = record.contentHash || null;
  next.contentHash = hashRecord(next);
  try {
    writeJsonAtomic(recordPath(root, taskId), next);
    appendHistory(root, next, 'rejected');
  } catch (err) {
    return { code: 3, message: 'write failed: ' + err.message };
  }
  return { code: 0, record: next, message: 'rejected: ' + taskId + ' by ' + by };
}

// ── card rendering ─────────────────────────────────────────────────────────

const LABELS = {
  en: {
    decision: 'Decision', task: 'What this is', where: 'Where it stands', why: 'Why we say so',
    expected: 'Done looks like', verify: 'How to verify', worst: 'When to stop',
    decidedBy: 'Decided by', review: 'Review by',
    notStated: '(not stated yet)', noEvidence: '(no evidence attached)', none: 'no review date set',
    pending: 'waiting for approval — do not start yet', rejected: 'rejected — do not do this',
    derived: 'machine also requires:', approvedBy: 'approved by', reviewNote: ' (check again when it expires)',
  },
  zh: {
    decision: '结论', task: '要做什么', where: '现在什么情况', why: '为什么这么定',
    expected: '做完是什么样', verify: '怎么算做完', worst: '什么情况必须停',
    decidedBy: '谁定的', review: '什么时候再复核',
    notStated: '（还没写）', noEvidence: '（没附依据）', none: '没有设定复核日期',
    pending: '还没批准，先别动手', rejected: '已被驳回，不能做',
    derived: '按规则还要', approvedBy: '已由', reviewNote: '（到期没复核，这条结论就要重新确认）',
  },
};

// Plain-language sentences for the card: each field answers a human question instead of
// printing an internal code. Keys come from vocab.json (single source for the mapping).
const PLAIN = {
  en: {
    state: {
      known: 'there is a known way to do this — follow it',
      missing: 'the goal is clear but some material is missing — get it before starting',
      uncertain: 'the request is still unclear — test it in a small step first',
      unknown: 'out of scope — do not force it; ask someone to decide',
    },
    confidence: { high: 'confidence high', medium: 'confidence medium', low: 'confidence low' },
    approval: { none: 'nobody else needs to approve', notify: 'just let the people involved know first', single: '1 person must approve', dual: '2 people must approve' },
    risk: { low: 'impact is small (one file or one small change)', medium: 'impact is medium (one whole module)', high: 'impact is large (several modules or outside)' },
    openQ: (n) => (n ? '; ' + n + ' open question' + (n > 1 ? 's' : '') + ' left' : '; no open questions'),
  },
  zh: {
    state: {
      known: '有现成做法，照着做就行',
      missing: '目标清楚，但还缺材料——先补齐再动手',
      uncertain: '需求还没说清——先做个小验证把它弄清楚再动手',
      unknown: '超出能力范围——不能硬做，先找人定',
    },
    confidence: { high: '把握大', medium: '把握一般', low: '把握小' },
    approval: { none: '不需要别人批准', notify: '做之前先知会一下相关人员', single: '需要 1 个人批准', dual: '需要 2 个人批准' },
    risk: { low: '影响小（只碰一个文件或一个小改动）', medium: '影响中等（会碰一整个模块）', high: '影响大（会碰多个模块或对外面）' },
    openQ: (n) => (n ? '；还有 ' + n + ' 个问题没定' : '；没有遗留问题'),
  },
};

/**
 * Render the decision card in plain public language.
 * @param {object} card internal card
 * @param {object|null} record public decision record (decision/decidedBy/approval status)
 * @param {{lang?: 'en'|'zh'}} [opts]
 */
function renderCard(card, record, opts = {}) {
  const lang = opts.lang === 'zh' ? 'zh' : 'en';
  const L = LABELS[lang];
  const P = PLAIN[lang];
  const sep = lang === 'zh' ? '：' : ': ';
  const joiner = lang === 'zh' ? '；' : '; ';
  const stateKey = card && card.s ? VOCAB.state[card.s] : 'unknown';
  const confidenceKey = (card && card.basis && card.basis.confidence) || 'unknown';
  const confidenceText = (P.confidence || {})[confidenceKey] || confidenceKey;
  const tier = (card && card.approval && card.approval.tier) || 'A0';
  const baseApproval = (VOCAB.approval[tier]) || 'none';
  const approvalOrder = { none: 0, notify: 1, single: 2, dual: 3 };
  const declared = record && record.approval;
  let approvalText = (P.approval || {})[declared || baseApproval] || (declared || baseApproval);
  // Show the derived requirement only when the machine requires more than the declaration.
  if (declared && declared !== baseApproval && (approvalOrder[baseApproval] || 0) > (approvalOrder[declared] || 0)) {
    const extra = P.approval[baseApproval] || baseApproval;
    approvalText += lang === 'zh' ? '（' + L.derived + '：' + extra + '）' : ' (' + L.derived + ' ' + extra + ')';
  }
  if (record) {
    if (record.status === 'pending_approval') approvalText += lang === 'zh' ? '（' + L.pending + '）' : ' (' + L.pending + ')';
    else if (record.status === 'rejected') approvalText += lang === 'zh' ? '（' + L.rejected + '）' : ' (' + L.rejected + ')';
    else if (record.approvedBy) approvalText += lang === 'zh' ? '（' + L.approvedBy + ' ' + record.approvedBy + ' 批准）' : ' (' + L.approvedBy + ' ' + record.approvedBy + ')';
  }
  const riskKey = (record && record.risk) || null;
  const riskText = riskKey && P.risk[riskKey] ? P.risk[riskKey] : null;

  const anchors = (card && card.basis && card.basis.anchors) || [];
  const unknowns = (card && card.basis && card.basis.unknowns) || [];
  let why = anchors.length ? String(anchors[0]) : L.noEvidence;
  if (anchors.length > 1) why += lang === 'zh' ? ' 等 ' + anchors.length + ' 处依据' : ' (+' + (anchors.length - 1) + ' more)';
  why += P.openQ(unknowns.length);
  if (unknowns.length) why += sep + unknowns[0] + (unknowns.length > 1 ? (lang === 'zh' ? ' 等' : ' etc.') : '');

  const artifact = (record && record.verification && record.verification.artifact)
    || (card && card.expected && Array.isArray(card.expected.deliverables) && card.expected.deliverables[0]) || '';
  let expected = (card && card.expected && card.expected.outcome) || L.notStated;
  if (artifact && expected.endsWith(' — ' + artifact)) expected = expected.slice(0, expected.length - (' — ' + artifact).length);
  const expectedLine = expected + (artifact ? (lang === 'zh' ? '（交付文件：' + artifact + '）' : ' (deliverable: ' + artifact + ')') : '');
  const verify = (card && card.verification && card.verification.command) || L.notStated;
  const verifyLine = verify === L.notStated
    ? L.notStated
    : (lang === 'zh' ? '运行 ' + verify + '，退出码为 0 就算通过' : 'run ' + verify + ' — exit code 0 means it passes');
  const worst = (card && card.killCondition) || L.notStated;
  const review = (record && record.reviewBy) || (card && card.reviewBy) || null;

  const lines = [];
  if (record && record.decision) lines.push(L.decision + sep + record.decision);
  lines.push(L.task + sep + ((card && card.task) || L.notStated));
  const whereParts = [stateKey ? P.state[stateKey] || stateKey : stateKey, confidenceText, approvalText];
  if (riskText) whereParts.push(riskText);
  lines.push(L.where + sep + whereParts.filter(Boolean).join(joiner));
  lines.push(L.why + sep + why);
  lines.push(L.expected + sep + expectedLine);
  lines.push(L.verify + sep + verifyLine);
  lines.push(L.worst + sep + worst);
  if (record && record.decidedBy) {
    const date = record.decidedAt ? ' · ' + String(record.decidedAt).slice(0, 10) : '';
    lines.push(L.decidedBy + sep + record.decidedBy + date);
  }
  lines.push(L.review + sep + (review ? String(review) + L.reviewNote : L.none));
  return lines.join('\n') + '\n';
}

// ── drafts ──────────────────────────────────────────────────────────────────

function buildDraft(input) {
  const src = input && input.suggested ? input.suggested : {};
  const suggested = {};
  for (const key of ['state', 'confidence', 'risk']) {
    const v = src[key];
    if (!v || typeof v !== 'object') continue;
    suggested[key] = {
      value: v.value,
      evidence: isNonEmptyString(v.evidence) ? v.evidence : '',
      grounded: v.grounded === true && isNonEmptyString(v.evidence),
    };
  }
  return {
    taskId: input.taskId,
    task: input.task,
    decision: input.decision || null,
    assumptions: input.assumptions || [],
    alternatives: input.alternatives || [],
    constraints: input.constraints || [],
    evidence: input.evidence || [],
    unknowns: input.unknowns || [],
    worstCase: input.worstCase || null,
    reviewBy: input.reviewBy || null,
    window: input.window || null,
    supersedes: input.supersedes || null,
    related: input.related || [],
    suggested,
    confirmed: {},
    needs_human_confirmation: true,
  };
}

const CONFIRM_KEYS = new Set(['state', 'approval', 'verification', 'confidence', 'risk', 'decision', 'decidedBy', 'approvedBy', 'reviewBy', 'window']);

function confirmDraft(draft, sets, by) {
  const errors = [];
  const confirmed = Object.assign({}, draft.confirmed || {});
  for (const kv of sets) {
    const i = kv.indexOf('=');
    if (i < 0) { errors.push('--set must be key=value: ' + kv); continue; }
    const k = kv.slice(0, i).trim();
    const v = kv.slice(i + 1).trim();
    if (!CONFIRM_KEYS.has(k)) { errors.push('unsupported key: ' + k); continue; }
    if (!isNonEmptyString(v)) { errors.push('empty value for ' + k); continue; }
    if (k === 'state' && !STATES.includes(v)) errors.push('invalid state: ' + v);
    if (k === 'approval' && !APPROVALS.includes(v)) errors.push('invalid approval: ' + v);
    if (k === 'confidence' && !CONFIDENCE.includes(v)) errors.push('invalid confidence: ' + v);
    if (k === 'risk' && !RISKS.includes(v)) errors.push('invalid risk: ' + v);
    if (k === 'reviewBy' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) errors.push('reviewBy must be YYYY-MM-DD');
    if (k === 'window' && !WINDOW_RE.test(v)) errors.push('invalid window');
    confirmed[k] = v;
  }
  if (errors.length) return { ok: false, errors };
  confirmed.by = isNonEmptyString(by) ? by : currentUser();
  confirmed.at = new Date().toISOString();
  return { ok: true, draft: Object.assign({}, draft, { confirmed, needs_human_confirmation: false }) };
}

function draftToRecord(draft) {
  const c = draft.confirmed || {};
  const missing = ['state', 'approval', 'verification'].filter((k) => !isNonEmptyString(c[k]));
  if (missing.length) return { error: 'needs_human_confirmation: confirm ' + missing.join(' / ') + ' before running' };
  const s = draft.suggested || {};
  const approval = c.approval;
  const approvedBy = c.approvedBy || ((approval === 'single' || approval === 'dual') ? c.by : undefined);
  return {
    taskId: draft.taskId,
    task: draft.task,
    decision: c.decision || draft.decision || undefined,
    state: c.state,
    confidence: c.confidence || (s.confidence && s.confidence.value) || 'low',
    risk: c.risk || (s.risk && s.risk.value) || 'medium',
    approval,
    approvedBy,
    approvedAt: approvedBy ? c.at : undefined,
    decidedBy: c.decidedBy || c.by,
    decidedAt: c.at,
    verification: { command: c.verification, artifact: '.task-preflight/' + draft.taskId + '.json' },
    worstCase: draft.worstCase || 'If the record cannot be verified, stop and ask the task owner.',
    assumptions: draft.assumptions || [],
    alternatives: draft.alternatives || [],
    constraints: draft.constraints || [],
    evidence: draft.evidence || [],
    unknowns: draft.unknowns || (c.state === 'uncertain' || c.state === 'missing' ? ['Not supplied by the draft'] : []),
    window: c.window || draft.window || undefined,
    supersedes: draft.supersedes || undefined,
    related: draft.related || [],
    reviewBy: draft.reviewBy || c.reviewBy || null,
    needsHumanConfirmation: c.state === 'uncertain' || c.state === 'missing',
    outOfScopeReason: draft.outOfScopeReason,
  };
}

module.exports = {
  PKG_ROOT, VOCAB, STATES, CONFIDENCE, RISKS, APPROVALS, STATUSES,
  resolveRuntime, callRuntime, runDelegateInProcess, parseJsonBlock,
  validateExternal, toInternal, delegate,
  renderCard, readCard, readJson, writeJson, writeJsonAtomic, appendHistory,
  buildDraft, confirmDraft, draftToRecord,
  recordPath, cardPath, historyPath, writeRecord, readRecord, listRecords,
  checkRecords, approveRecord, rejectRecord, runVerification,
  hashRecord, verifyRecordHash, stableStringify, safeTaskId, currentUser,
  normalizeEvidence, normalizeGates, validateStoredRecord,
  RECORD_VERSION, RECORD_VERSIONS, verifyHistoryChain, requiredApprovals,
  distinctApprovers, approvalKeyFingerprint, localToday,
};
