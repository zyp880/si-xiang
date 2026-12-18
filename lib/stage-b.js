'use strict';
// lib/stage-b.js — stage B readiness, trial-pack issue and trial acceptance.
//
// Stage B (distribution to design partners) has two halves that must never be conflated:
//   1. Engineering readiness  — checkable here, now.
//   2. External facts         — a signed design partner and at least one real trial.
// Missing external facts are reported as BLOCKED_EXTERNAL (exit 4), not as a failure and
// not as "started". Nothing in this module can manufacture a partner or a trial.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const E = require('./external.js');
const Evi = require('./evidence.js');

const STAGE_B_VERSION = '1.0';
const PRODUCT_DIR = path.join(__dirname, '..');
const STAGE_B_DIR = path.join(PRODUCT_DIR, 'stage-b');
const REQUIRED_PACK_FILES = [
  'README.md', 'ONBOARDING.md', 'TRIAL-PROTOCOL.md', 'PRIVACY.md',
  'trial-plan.schema.json', 'trial-result.schema.json', 'trial-plan.template.json',
];
// Docs/templates live in stage-b/; schemas live in schema/ and are copied under their
// pack names so the pack is self-contained without duplicating the schema source.
const STAGE_B_DOC_FILES = ['README.md', 'ONBOARDING.md', 'TRIAL-PROTOCOL.md', 'PRIVACY.md', 'trial-plan.template.json'];
const STAGE_B_SCHEMA_FILES = [
  { name: 'trial-plan.schema.json', src: 'trial-plan-1.0.schema.json' },
  { name: 'trial-result.schema.json', src: 'trial-result-1.0.schema.json' },
];
const DATA_BOUNDARIES = ['no-pii', 'anonymized', 'other'];
// ★ 二次验证 P2-6：`test` / `test1` / `testing-real` 也必须被当成 fixture（先前只认带分隔符的）。
const NON_REAL_RE = /^(test|fixture|demo|example)/i;

function readJson(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return null; }
}
function isDateStr(v) { return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z')); }

function validatePlan(plan) {
  const errors = [];
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) return ['trial plan must be an object'];
  for (const k of Object.keys(plan)) {
    if (!['planVersion', 'partnerId', 'partnerName', 'contact', 'taskId', 'scenario', 'startBy', 'endBy', 'dataBoundary', 'successCriteria', 'signer'].includes(k)) errors.push('unknown trial plan field: ' + k);
  }
  if (plan.planVersion !== '1.0') errors.push('planVersion must be 1.0');
  for (const k of ['partnerId', 'partnerName', 'contact', 'taskId']) if (typeof plan[k] !== 'string' || !plan[k].trim()) errors.push(k + ' must be a non-empty string');
  if (typeof plan.scenario !== 'string' || plan.scenario.trim().length < 8) errors.push('scenario must be at least 8 characters');
  if (!isDateStr(plan.startBy)) errors.push('startBy must be YYYY-MM-DD');
  if (!isDateStr(plan.endBy)) errors.push('endBy must be YYYY-MM-DD');
  if (!DATA_BOUNDARIES.includes(plan.dataBoundary)) errors.push('dataBoundary must be one of ' + DATA_BOUNDARIES.join('/'));
  if (!Array.isArray(plan.successCriteria) || plan.successCriteria.length < 1) errors.push('successCriteria must be a non-empty array');
  if (!plan.signer || typeof plan.signer !== 'object') errors.push('signer must be an object');
  else {
    for (const k of ['name', 'role', 'signedAt']) if (typeof plan.signer[k] !== 'string' || !plan.signer[k].trim()) errors.push('signer.' + k + ' must be a non-empty string');
  }
  return errors;
}

function issuePack(outDir, opts = {}) {
  const src = opts.productDir || PRODUCT_DIR;
  const stageDir = path.join(src, 'stage-b');
  const schemaDir = path.join(src, 'schema');
  if (!fs.existsSync(stageDir)) return { code: 2, files: [], message: 'stage-b templates are missing: ' + stageDir };
  const out = path.resolve(outDir);
  fs.mkdirSync(out, { recursive: true });
  const files = [];
  for (const name of STAGE_B_DOC_FILES) {
    const from = path.join(stageDir, name);
    if (!fs.existsSync(from)) return { code: 2, files, message: 'required pack file is missing: ' + name };
    fs.copyFileSync(from, path.join(out, name));
    files.push(name);
  }
  for (const s of STAGE_B_SCHEMA_FILES) {
    const from = path.join(schemaDir, s.src);
    if (!fs.existsSync(from)) return { code: 2, files, message: 'required schema is missing: ' + s.src };
    fs.copyFileSync(from, path.join(out, s.name));
    files.push(s.name);
  }
  return { code: 0, files, out, message: 'trial pack written: ' + out + ' (' + files.length + ' files)' };
}

/**
 * Verify a trial bundle recovered from a design partner.
 * @returns {{code:number, result?:object, errors:string[], warnings:string[]}}
 */
function verifyTrial(trialRoot, opts = {}) {
  const root = path.resolve(trialRoot);
  const errors = [];
  const warnings = [];
  const planPath = path.join(root, 'trial-plan.json');
  const plan = readJson(planPath);
  if (!plan) errors.push('trial-plan.json is missing or unreadable');
  else errors.push(...validatePlan(plan).map((e) => 'plan: ' + e));
  if (errors.length) return { code: 2, errors, warnings };

  if (NON_REAL_RE.test(plan.taskId)) errors.push('trial plan taskId "' + plan.taskId + '" looks like a fixture, not a real trial');
  let record = null;
  try { record = E.readRecord(root, plan.taskId); } catch (err) { errors.push('cannot read the decision record: ' + err.message); }
  if (!record) errors.push('decision record for "' + plan.taskId + '" is missing');
  if (record && record.taskId !== plan.taskId) errors.push('decision record taskId does not match the plan');

  const bundle = Evi.verifyBundle(root, plan.taskId, {
    trustedSigners: opts.trustedSigners,
    requireSignature: !!opts.requireSignature,
    allowUntrusted: !!opts.allowUntrusted,
    allowExpired: !!opts.allowExpired,
    allowDirty: !!opts.allowDirty,
  });
  for (const e of bundle.errors) errors.push('bundle: ' + e);
  for (const w of bundle.warnings) warnings.push('bundle: ' + w);

  const execution = Evi.readLatest(root, plan.taskId, 'execution');
  const signoff = Evi.readLatest(root, plan.taskId, 'signoff');
  if (!execution) errors.push('execution evidence is missing');
  if (!signoff) errors.push('signoff evidence is missing');

  // Window: execution and signoff must both fall inside [startBy, endBy].
  let windowOk = true;
  if (execution && plan.startBy) {
    const started = String(execution.obj.startedAt || '').slice(0, 10);
    if (started && started < plan.startBy) { windowOk = false; errors.push('execution started before the planned start date'); }
  }
  if (signoff && plan.endBy) {
    const signedDay = String(signoff.obj.at || '').slice(0, 10);
    if (signedDay && signedDay > plan.endBy) { windowOk = false; errors.push('signoff is later than the planned end date'); }
  }

  // Signer time: the plan must be signed before the work starts (not after the fact).
  let signerOk = true;
  const signedAtMs = Date.parse((plan.signer && plan.signer.signedAt) || '');
  if (!Number.isFinite(signedAtMs)) { signerOk = false; errors.push('plan signer.signedAt is not parseable'); }
  else if (execution) {
    const startedMs = Date.parse(execution.obj.startedAt || '');
    if (Number.isFinite(startedMs) && signedAtMs > startedMs) { signerOk = false; errors.push('plan signer.signedAt is after execution.startedAt'); }
  }

  // Signature check independent of the bundle summary.
  let signatureOk = false;
  if (signoff && signoff.obj.signature) {
    const payload = Object.assign({}, signoff.obj);
    delete payload.signature;
    delete payload.contentHash;
    delete payload.layerChain;
    signatureOk = Evi.verifyPayload(payload, signoff.obj.signature);
    if (!signatureOk) errors.push('signoff signature is invalid');
  } else {
    errors.push('signoff is not signed');
  }

  const dirtyOk = !errors.some((e) => /dirty working tree/.test(e));
  // 用结构字段判链，不用错误文案正则（文案会变，字段是契约）。
  const chainOk = !!(signoff && signoff.obj.layerChain && bundle.bundle && bundle.bundle.chainTip === signoff.obj.layerChain.layerTip);

  const checks = [
    { id: 'plan', ok: true, detail: 'trial plan matches the schema' },
    { id: 'real-task', ok: !NON_REAL_RE.test(plan.taskId), detail: 'taskId is not a fixture name (task=' + plan.taskId + ')' },
    { id: 'record', ok: !!record, detail: 'decision record exists' },
    { id: 'bundle', ok: bundle.code === 0, detail: bundle.errors.join('; ') || 'bundle verifies' },
    { id: 'chain', ok: chainOk, detail: 'four-layer chain and chainTip' },
    { id: 'signature', ok: signatureOk, detail: 'signoff signature verifies' },
    { id: 'window', ok: windowOk, detail: 'execution/signoff inside the planned window' },
    { id: 'signer-time', ok: signerOk, detail: 'plan signed before execution' },
    { id: 'dirty', ok: dirtyOk, detail: 'evidence is not from a dirty tree' },
  ];
  const result = {
    resultVersion: '1.0',
    planHash: Evi.hashOf(plan),
    bundleRoot: '.',
    chainTip: bundle.bundle ? bundle.bundle.chainTip || null : null,
    verifiedAt: new Date().toISOString(),
    checks,
    notes: warnings.slice(),
  };
  const resultErrors = validateResult(result);
  if (resultErrors.length) errors.push('trial-result schema: ' + resultErrors.join('; '));
  if (!opts.dryRun && errors.length === 0) {
    try { fs.writeFileSync(path.join(root, 'trial-result.json'), JSON.stringify(result, null, 2) + '\n', 'utf8'); }
    catch (err) { errors.push('cannot write trial-result.json: ' + err.message); }
  }
  return { code: errors.length ? 2 : 0, result, errors, warnings };
}

/** Validate the generated trial result (mirrors schema/trial-result-1.0.schema.json). */
function validateResult(r) {
  const errors = [];
  if (!r || typeof r !== 'object') return ['result must be an object'];
  if (r.resultVersion !== '1.0') errors.push('resultVersion must be 1.0');
  if (!/^sha256:[0-9a-f]{64}$/.test(String(r.planHash || ''))) errors.push('planHash must be sha256:<64 hex>');
  if (!isDateStr(String(r.verifiedAt || '').slice(0, 10))) errors.push('verifiedAt must be a date-time');
  if (!Array.isArray(r.checks) || !r.checks.length) errors.push('checks must be a non-empty array');
  else for (const c of r.checks) {
    if (!c || typeof c.id !== 'string' || !c.id.trim()) errors.push('every check needs an id');
    else if (typeof c.ok !== 'boolean') errors.push('check ' + c.id + ' needs a boolean ok');
  }
  if (!Array.isArray(r.notes)) errors.push('notes must be an array');
  return errors;
}

/**
 * Count valid external facts. A trial only counts when its bundle **re-verifies now**
 * (a hand-written trial-result.json with no bundle does not count). A partner only counts
 * when it is registered and at least one verified trial plan names it.
 */
function externalFacts(opts) {
  const partnersDir = opts.partnersDir || path.join(STAGE_B_DIR, 'partners');
  const trialsDir = opts.trialsDir || path.join(STAGE_B_DIR, 'trials');
  const partners = [];
  if (fs.existsSync(partnersDir)) {
    for (const f of fs.readdirSync(partnersDir)) {
      if (!f.endsWith('.json')) continue;
      const p = readJson(path.join(partnersDir, f));
      if (p && typeof p.partnerId === 'string' && p.partnerId.trim() && typeof p.name === 'string' && p.name.trim() && p.consent === true && isDateStr(String(p.registeredAt || '').slice(0, 10))) partners.push(p);
    }
  }
  const trials = [];
  if (fs.existsSync(trialsDir)) {
    for (const d of fs.readdirSync(trialsDir)) {
      const dir = path.join(trialsDir, d);
      let st;
      try { st = fs.statSync(dir); } catch (_) { continue; }
      if (!st.isDirectory()) continue;
      // 传了信任清单就按清单验签；没传才显式接受自签（并在 trial 的 notes 里可见）。
      const verified = verifyTrial(dir, { dryRun: true, trustedSigners: opts.trustedSigners, allowUntrusted: !opts.trustedSigners });
      if (verified.code !== 0) continue;
      const plan = readJson(path.join(dir, 'trial-plan.json'));
      trials.push({ dir: d, plan, result: verified.result });
    }
  }
  const partnerIds = new Set(partners.map((p) => p.partnerId));
  const matchedPartners = partners.filter((p) => trials.some((t) => t.plan && t.plan.partnerId === p.partnerId));
  return { partners, matchedPartners, trials, partnerIds: Array.from(partnerIds) };
}

/**
 * Stage B gate.
 * @returns {{code:0|2|4, status:'READY'|'NOT_READY'|'BLOCKED_EXTERNAL', checks:object[], missing:string[]}}
 */
function defaultReportPath() {
  // Build-time evidence, not a source file: keep it in the OS temp dir so it never lands in
  // the package source tree (a timestamped file would make every rebuild drift).
  return path.join(os.tmpdir(), 'si-xiang-stage-b-engine-report.json');
}

function readiness(opts = {}) {
  const productDir = opts.productDir || PRODUCT_DIR;
  const reportPath = opts.reportPath || defaultReportPath();
  const maxAgeDays = Number.isInteger(opts.maxAgeDays) ? opts.maxAgeDays : 7;
  const checks = [];
  const add = (id, name, ok, type, detail) => checks.push({ id, name, ok: !!ok, type, detail: detail || '' });

  const report = readJson(reportPath);
  const reportAgeOk = !!(report && report.verifiedAt && (Date.now() - Date.parse(report.verifiedAt)) <= maxAgeDays * 86400000);
  add('B1', 'product tests are green in the engine report', !!(report && report.productTests && report.productTests.ok === true), 'machine', (report ? 'local declaration, verifiedAt ' + report.verifiedAt : 'engine-report.json missing; run `stage-b report`'));
  add('B2', 'package drift check is green and the report is fresh', !!(report && report.openPackCheck && report.openPackCheck.ok === true && reportAgeOk), 'machine', reportAgeOk ? 'fresh' : 'report is missing or older than ' + maxAgeDays + ' days');

  const missingFiles = STAGE_B_DOC_FILES.filter((f) => !fs.existsSync(path.join(productDir, 'stage-b', f)))
    .concat(STAGE_B_SCHEMA_FILES.filter((s) => !fs.existsSync(path.join(productDir, 'schema', s.src))).map((s) => s.src));
  add('B4', 'trial protocol, schemas and templates are present', missingFiles.length === 0, 'machine', missingFiles.length ? 'missing: ' + missingFiles.join(', ') : 'complete');

  let pack = { code: 2 };
  try {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-b-pack-'));
    pack = issuePack(tmp, { productDir });
    fs.rmSync(tmp, { recursive: true, force: true });
  } catch (err) { pack = { code: 2, message: err.message }; }
  add('B3', 'a trial pack can be issued', pack.code === 0, 'machine', pack.message || '');

  let negative = { code: 0 };
  try {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-b-neg-'));
    negative = verifyTrial(tmp, { dryRun: true });
    fs.rmSync(tmp, { recursive: true, force: true });
  } catch (err) { negative = { code: 0 }; }
  add('B5', 'the recovery path rejects an empty/invalid trial', negative.code === 2, 'machine', 'negative control exit ' + negative.code);

  add('B6', 'release freeze is stated explicitly', true, 'machine', opts.releaseFrozen === false ? 'release is NOT frozen (recorded)' : 'release remains frozen');

  const facts = externalFacts(opts);
  add('B7', 'at least one design partner matches a verified trial', facts.matchedPartners.length >= 1, 'external', facts.matchedPartners.length + ' matched partner(s) of ' + facts.partners.length + ' registered');
  add('B8', 'at least one real trial bundle re-verifies', facts.trials.length >= 1, 'external', facts.trials.length + ' re-verified trial(s) — a hand-written result file does not count');

  const machineOk = checks.filter((c) => c.type === 'machine').every((c) => c.ok);
  const externalOk = checks.filter((c) => c.type === 'external').every((c) => c.ok);
  const missing = checks.filter((c) => !c.ok).map((c) => c.id);
  const status = !machineOk ? 'NOT_READY' : externalOk ? 'READY' : 'BLOCKED_EXTERNAL';
  const code = status === 'READY' ? 0 : status === 'BLOCKED_EXTERNAL' ? 4 : 2;
  return { code, status, checks, missing, reportPath, releaseFrozen: opts.releaseFrozen !== false };
}

/** Run product tests + the package drift check and write stage-b/engine-report.json. */
function writeEngineReport(opts = {}) {
  const productDir = opts.productDir || PRODUCT_DIR;
  const outPath = opts.outPath || defaultReportPath();
  const testDir = path.join(productDir, 'test');
  let productTests = { ok: false, total: 0, pass: 0, fail: 0, error: 'no test directory' };
  if (fs.existsSync(testDir)) {
    const files = fs.readdirSync(testDir).filter((f) => f.endsWith('.test.js')).sort().map((f) => path.join(testDir, f));
    const r = spawnSync(process.execPath, ['--test', '--test-isolation=none', ...files], { cwd: productDir, encoding: 'utf8', timeout: 600000 });
    const text = (r.stdout || '') + '\n' + (r.stderr || '');
    const num = (k) => {
      const m = text.match(new RegExp('^\\u2139 ' + k + ' (\\d+)$', 'm'));
      return m ? Number(m[1]) : 0;
    };
    productTests = { ok: r.status === 0, total: num('tests'), pass: num('pass'), fail: num('fail'), exitCode: r.status };
  }
  // Package check script is configured by the host environment (SI_XIANG_PACK_CHECK,
  // or opts.packCheckScript); the package itself does not assume any project layout.
  let openPackCheck = { ok: false, exitCode: null, error: 'package check script not configured' };
  const rawScript = opts.packCheckScript || process.env.SI_XIANG_PACK_CHECK || null;
  const packScript = rawScript ? path.resolve(productDir, rawScript) : null;
  if (packScript && fs.existsSync(packScript)) {
    const r = spawnSync(process.execPath, [packScript, '--check'], { cwd: path.dirname(packScript), encoding: 'utf8', timeout: 600000 });
    openPackCheck = { ok: r.status === 0, exitCode: r.status };
  }
  const report = { reportVersion: '1.0', verifiedAt: new Date().toISOString(), productDir: path.relative(process.cwd(), productDir) || '.', productTests, openPackCheck };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  return { code: productTests.ok && openPackCheck.ok ? 0 : 2, report, outPath };
}

module.exports = {
  STAGE_B_VERSION, STAGE_B_DIR, REQUIRED_PACK_FILES, STAGE_B_DOC_FILES, STAGE_B_SCHEMA_FILES,
  validatePlan, issuePack, verifyTrial, readiness, externalFacts, writeEngineReport, defaultReportPath,
};
