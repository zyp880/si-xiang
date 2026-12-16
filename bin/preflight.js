#!/usr/bin/env node
'use strict';
// Decision Proof Chain / 决策凭证链 — decision record, execution evidence, artifact evidence,
// signoff evidence and a signed delivery bundle.

const fs = require('fs');
const path = require('path');
const E = require('../lib/external.js');
const R = require('../lib/reconcile.js');
const Evi = require('../lib/evidence.js');
const P = require('../lib/policy.js');
const S = require('../lib/schema.js');
const SB = require('../lib/stage-b.js');
const pkg = require('../package.json');

const HELP = 'Decision Proof Chain / 决策凭证链 — decision + execution + artifacts + signoff\n' +
'\n' +
'Usage:\n' +
'  (the CLI is also available as task-preflight and si-xiang — same entrypoint)\n' +
'  decision-proof --init [--out <file>] [--lang en|zh]\n' +
'  decision-proof --delegate <record.json> [--root <dir>] [--dry-run] [--lang en|zh]\n' +
'  decision-proof --show <taskId> [--root <dir>] [--json] [--lang en|zh]\n' +
'  decision-proof --render <card.json> [--lang en|zh]\n' +
'  decision-proof --reconcile <taskId> [--root <dir>] [--json] [--lang en|zh]\n' +
'  decision-proof --exec <taskId> [--keep-logs] [--model <name>] [--prompt-file <path>] [--trace-id <id>] [--eval-id <id>]\n' +
'  decision-proof --artifacts <taskId> [--add <path>]...\n' +
'  decision-proof --signoff <taskId> --by <name> [--role <role>] [--comment <text>] [--key <pem>] [--evidence <ref>]...\n' +
'  decision-proof --bundle <taskId>\n' +
'  decision-proof --check --bundle <taskId> [--trusted-signers <json>] [--require-signature] [--allow-untrusted] [--allow-expired] [--allow-failed]\n' +
'  decision-proof --verify-bundle <taskId> [--trusted-signers <json>] [--require-signature] [--allow-untrusted] [--allow-expired] [--allow-failed]\n' +
'  decision-proof --sign-bundle <taskId> --key <pem>\n' +
'  decision-proof --generate-key <path> [--force]\n' +
'  decision-proof --check [--task <taskId>] [--window <id>] [--run] [--allow-expired] [--json]\n' +
'  decision-proof --approve <taskId> --by <name> [--evidence <ref>] [--key <pem>] [--root <dir>]\n' +
'  decision-proof --reject <taskId> --by <name> --reason <text> [--root <dir>]\n' +
'  decision-proof --draft <suggested.json> --out <draft.json>\n' +
'  decision-proof --confirm <draft.json> --set key=value [--by <name>] [--out <file>]\n' +
'  decision-proof --migrate <taskId> [--root <dir>]\n' +
'  decision-proof --prune <taskId> [--keep <n>] [--dry-run]\n' +
'  decision-proof --chain-tip <taskId> [--root <dir>]\n' +
'  decision-proof --stage-b <readiness|issue-pack|verify-trial|report> [options]\n' +
'  decision-proof --version\n' +
'  decision-proof --help [--lang en|zh]\n' +
'\n' +
'Options:\n' +
'  --root <dir>          store/read records under <dir> (default: current directory)\n' +
'  --dry-run             validate without writing the record\n' +
'  --lang <en|zh>        card/help language (default: en)\n' +
'  --json                machine-readable output\n' +
'  --run                 run verification.command during --check (executes the command)\n' +
'  --task <id>           check one task\n' +
'  --window <id>         check records for a window/batch label\n' +
'  --add <path>          artifact path to hash (repeatable)\n' +
'  --keep-logs           keep full stdout/stderr logs in the evidence directory\n' +
'  --model <name>        model name for execution evidence (self-reported)\n' +
'  --prompt-file <path>  prompt file; only its path and sha256 are stored\n' +
'  --trace-id <id>       trace id for execution evidence\n' +
'  --eval-id <id>        eval id for execution evidence\n' +
'  --timeout <ms>        command timeout (default: 120000)\n' +
'  --by <name>           who confirms / approves / rejects / signs off\n' +
'  --role <role>         signoff role\n' +
'  --comment <text>      signoff comment\n' +
'  --key <pem>           Ed25519 private key (PKCS#8 PEM) for signing\n' +
'  --generate-key <path> generate an Ed25519 key pair\n' +
'  --force               overwrite an existing key\n' +
'  --trusted-signers <json>  fingerprint -> name/role allowlist\n' +
'  --require-signature   require a signature AND a trusted-signers list (fail-closed by default)\n' +
'  --allow-untrusted     explicit escape: accept an unsigned bundle / skip trust verification (warned)\n' +
'  --allow-expired       do not fail a record whose reviewBy date has passed (marked in checks)\n' +
'  --allow-failed        allow bundling an execution with a non-zero exit code\n' +
'  --evidence <ref>      evidence pointer (repeatable for signoff)\n' +
'  --reason <text>       rejection reason\n' +
'  --allow-dirty         capture evidence from a dirty tree (explicit, warned; rejected by verify otherwise)\n' +
'  --policy <file>       policy JSON (may tighten approvals, never relax them)\n' +
'  --chain-key <pem>     sign each evidence layer as it is written\n' +
'  --trusted-approvers <json>  require and trust signed approvals\n' +
'  --lock-wait <ms>      wait up to <ms> for the single-writer lock (default: 0)\n' +
'  --keep <n>            archives to keep with --prune (default: policy retention)\n' +
'  --stage-b <cmd>       readiness | issue-pack | verify-trial | report\n' +
'  --report <json>       engine report path for --stage-b readiness\n' +
'  --partners <dir>      partner registration directory (default: stage-b/partners)\n' +
'  --trials <dir>        recovered trials directory (default: stage-b/trials)\n' +
'  --trial-dir <dir>     one recovered trial directory for --stage-b verify-trial\n' +
'  --product <dir>       product directory for --stage-b report\n' +
'  --max-age-days <n>    engine report freshness window (default: 7)\n' +
'  --release-frozen      state that release is still frozen (default)\n' +
'  --no-release-frozen   state that release is not frozen (recorded in readiness)\n' +
'\n' +
'Exit codes:\n' +
'  0 success · 1 usage error · 2 unavailable / invalid / check failed\n' +
'  3 write failed · 4 human confirmation or approval required\n' +
'  (signature requirements fail closed with exit 2: unsigned/untrusted bundles are rejected)\n' +
'\n' +
'Boundary: this is an assistive evidence tool, not a legal or compliance opinion.\n' +
'A hash detects edits; a signature proves a key holder signed; neither proves identity by itself.\n';

const HELP_ZH = '决策凭证链（Decision Proof Chain）— 决策 + 执行 + 产物 + 签收证据\n' +
'\n' +
'用法：\n' +
'  （命令行别名：task-preflight、si-xiang —— 同一入口）\n' +
'  decision-proof --init [--out <文件>] [--lang en|zh]\n' +
'  decision-proof --delegate <记录.json> [--root <目录>] [--dry-run] [--lang en|zh]\n' +
'  decision-proof --show <taskId> [--root <目录>] [--json] [--lang en|zh]\n' +
'  decision-proof --render <卡片.json> [--lang en|zh]\n' +
'  decision-proof --reconcile <taskId> [--root <目录>] [--json] [--lang en|zh]\n' +
'  decision-proof --exec <taskId> [--keep-logs] [--model <名称>] [--prompt-file <路径>] [--trace-id <id>] [--eval-id <id>]\n' +
'  decision-proof --artifacts <taskId> [--add <路径>]...\n' +
'  decision-proof --signoff <taskId> --by <人名> [--role <角色>] [--comment <说明>] [--key <pem>] [--evidence <指针>]...\n' +
'  decision-proof --bundle <taskId>\n' +
'  decision-proof --check --bundle <taskId> [--trusted-signers <json>] [--require-signature] [--allow-untrusted] [--allow-expired] [--allow-failed]\n' +
'  decision-proof --verify-bundle <taskId> [--trusted-signers <json>] [--require-signature] [--allow-untrusted] [--allow-expired] [--allow-failed]\n' +
'  decision-proof --sign-bundle <taskId> --key <pem>\n' +
'  decision-proof --generate-key <路径> [--force]\n' +
'  decision-proof --check [--task <taskId>] [--window <批次>] [--run] [--allow-expired] [--json]\n' +
'  decision-proof --approve <taskId> --by <人名> [--evidence <指针>] [--key <pem>] [--root <目录>]\n' +
'  decision-proof --reject <taskId> --by <人名> --reason <理由> [--root <目录>]\n' +
'  decision-proof --draft <建议.json> --out <草稿.json>\n' +
'  decision-proof --confirm <草稿.json> --set key=value [--by <人名>] [--out <文件>]\n' +
'  decision-proof --migrate <taskId> [--root <目录>]\n' +
'  decision-proof --prune <taskId> [--keep <n>] [--dry-run]\n' +
'  decision-proof --chain-tip <taskId> [--root <目录>]\n' +
'  decision-proof --stage-b <readiness|issue-pack|verify-trial|report> [选项]\n' +
'  decision-proof --version\n' +
'  decision-proof --help [--lang en|zh]\n' +
'\n' +
'选项：\n' +
'  --root <目录>          记录写到该目录（默认：当前目录）\n' +
'  --dry-run             只校验，不写记录\n' +
'  --lang <en|zh>        卡片/帮助语言（默认 en）\n' +
'  --json                输出机器可读 JSON\n' +
'  --run                 在 --check 时执行 verification.command（会真的运行命令）\n' +
'  --task <id>           只检查一条记录\n' +
'  --window <批次>       按 window/批次标签检查\n' +
'  --add <路径>          产物路径，可重复\n' +
'  --keep-logs           保留完整 stdout/stderr 日志\n' +
'  --model <名称>        执行证据里的模型名（自报）\n' +
'  --prompt-file <路径>  prompt 文件；只存路径和 sha256\n' +
'  --trace-id <id>       执行证据的 trace id\n' +
'  --eval-id <id>        执行证据的 eval id\n' +
'  --timeout <ms>        命令超时（默认 120000）\n' +
'  --by <人名>           确认 / 批准 / 驳回 / 签收的人\n' +
'  --role <角色>         签收角色\n' +
'  --comment <说明>      签收说明\n' +
'  --key <pem>           Ed25519 私钥（PKCS#8 PEM），用于签名\n' +
'  --generate-key <路径> 生成 Ed25519 密钥对\n' +
'  --force               覆盖已有密钥\n' +
'  --trusted-signers <json>  指纹 -> 姓名/角色的信任清单\n' +
'  --require-signature   要求签名**且**有信任清单（默认 fail-closed）\n' +
'  --allow-untrusted     显式逃逸：接受未签名 bundle / 跳过信任校验（会告警）\n' +
'  --allow-expired       复查日期已过也不判红（在 checks 里标注）\n' +
'  --allow-failed        允许 bundle 里包含非零退出的执行记录\n' +
'  --evidence <指针>     证据指针，签收时可重复\n' +
'  --reason <理由>       驳回理由\n' +
'  --allow-dirty         脏工作树也采集证据（显式、会告警；验包默认拒绝）\n' +
'  --policy <文件>       策略 JSON（只能收紧审批，不能放松）\n' +
'  --chain-key <pem>     每层证据写入即签名\n' +
'  --trusted-approvers <json>  要求并信任已签名的审批\n' +
'  --lock-wait <毫秒>    等待单写者锁的最长时间（默认 0）\n' +
'  --keep <n>            --prune 保留的归档数（默认取策略）\n' +
'  --stage-b <命令>      readiness | issue-pack | verify-trial | report\n' +
'  --report <json>       readiness 使用的工程报告\n' +
'  --partners <目录>     设计伙伴登记目录（默认 stage-b/partners）\n' +
'  --trials <目录>       已回收试用目录（默认 stage-b/trials）\n' +
'  --trial-dir <目录>    单个试用目录，供 verify-trial 使用\n' +
'  --product <目录>      report 使用的产品目录\n' +
'  --max-age-days <n>    工程报告新鲜度（默认 7 天）\n' +
'  --release-frozen      声明发布仍冻结（默认）\n' +
'  --no-release-frozen   声明发布未冻结（readiness 会记录）\n' +
'\n' +
'退出码：\n' +
'  0 成功 · 1 用法错误 · 2 不可用 / 记录无效 / 检查失败\n' +
'  3 写盘失败 · 4 需要人工确认或批准\n' +
'  （签名类要求以 exit 2 fail-closed：未签名/未受信 bundle 拒绝）\n' +
'\n' +
'边界：这是辅助证据工具，不是法律或合规意见。\n' +
'哈希能发现改动；签名证明私钥持有者签过；两者本身都不证明身份。\n';

function parse(argv) {
  const o = { sets: [], adds: [], evidenceRefs: [], root: process.cwd(), dryRun: false, lang: 'en' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v == null || v.startsWith('--')) throw new Error('missing value for ' + a);
      return v;
    };
    if (a === '--help' || a === '-h') o.help = true;
    else if (a === '--version' || a === '-v') o.version = true;
    else if (a === '--init') o.init = true;
    else if (a === '--delegate') o.delegate = next();
    else if (a === '--show') o.show = next();
    else if (a === '--render') o.render = next();
    else if (a === '--reconcile') o.reconcile = next();
    else if (a === '--check') o.check = true;
    else if (a === '--task') o.task = next();
    else if (a === '--window') o.window = next();
    else if (a === '--run') o.run = true;
    else if (a === '--json') o.json = true;
    else if (a === '--draft') o.draft = next();
    else if (a === '--confirm') o.confirm = next();
    else if (a === '--set') o.sets.push(next());
    else if (a === '--by') o.by = next();
    else if (a === '--evidence') { o.evidence = next(); o.evidenceRefs.push(o.evidence); }
    else if (a === '--reason') o.reason = next();
    else if (a === '--approve') o.approve = next();
    else if (a === '--reject') o.reject = next();
    else if (a === '--out') o.out = next();
    else if (a === '--root') o.root = path.resolve(next());
    else if (a === '--dry-run') o.dryRun = true;
    else if (a === '--lang') o.lang = next();
    else if (a === '--exec') o.exec = next();
    else if (a === '--artifacts') o.artifacts = next();
    else if (a === '--add') o.adds.push(next());
    else if (a === '--signoff') o.signoff = next();
    else if (a === '--role') o.role = next();
    else if (a === '--comment') o.comment = next();
    else if (a === '--key') o.key = next();
    else if (a === '--generate-key') o.generateKey = next();
    else if (a === '--force') o.force = true;
    else if (a === '--bundle') o.bundle = next();
    else if (a === '--sign-bundle') o.signBundle = next();
    else if (a === '--verify-bundle') o.verifyBundle = next();
    else if (a === '--trusted-signers') o.trustedSigners = next();
    else if (a === '--require-signature') o.requireSignature = true;
    else if (a === '--allow-untrusted') o.allowUntrusted = true;
    else if (a === '--allow-expired') o.allowExpired = true;
    else if (a === '--allow-failed') o.allowFailed = true;
    else if (a === '--keep-logs') o.keepLogs = true;
    else if (a === '--model') o.model = next();
    else if (a === '--prompt-file') o.promptFile = next();
    else if (a === '--trace-id') o.traceId = next();
    else if (a === '--eval-id') o.evalId = next();
    else if (a === '--timeout') {
      const v = Number(next());
      if (!Number.isFinite(v) || v <= 0) throw new Error('--timeout must be a positive number');
      o.timeout = v;
    }
    else if (a === '--allow-dirty') o.allowDirty = true;
    else if (a === '--policy') o.policy = next();
    else if (a === '--migrate') o.migrate = next();
    else if (a === '--prune') o.prune = next();
    else if (a === '--keep') o.keep = Number(next());
    else if (a === '--chain-key') o.chainKey = next();
    else if (a === '--chain-tip') o.chainTip = next();
    else if (a === '--trusted-approvers') o.trustedApprovers = next();
    else if (a === '--lock-wait') o.lockWait = Number(next());
    else if (a === '--stage-b') o.stageB = next();
    else if (a === '--report') o.report = next();
    else if (a === '--partners') o.partners = next();
    else if (a === '--trials') o.trials = next();
    else if (a === '--max-age-days') o.maxAgeDays = Number(next());
    else if (a === '--trial-dir') o.trialDir = next();
    else if (a === '--product') o.product = next();
    else if (a === '--release-frozen') o.releaseFrozen = true;
    else if (a === '--no-release-frozen') o.releaseFrozen = false;
    else throw new Error('unknown option: ' + a);
  }
  return o;
}

function fail(code, message) {
  process.stderr.write(String(message).replace(/\n?$/, '\n'));
  process.exit(code);
}

function readInput(p) {
  return E.readJson(path.resolve(p));
}

function printJson(value) {
  process.stdout.write(JSON.stringify(value, null, 2) + '\n');
}

function main() {
  let o;
  try { o = parse(process.argv.slice(2)); } catch (e) { fail(1, 'usage error: ' + e.message + '\n\n' + HELP); }
  if (o.lang !== 'en' && o.lang !== 'zh') fail(1, 'usage error: --lang must be en or zh');
  const lang = o.lang;

  if (o.help) { process.stdout.write(lang === 'zh' ? HELP_ZH : HELP); return process.exit(0); }
  if (o.version) { process.stdout.write('si-xiang ' + pkg.version + '\n'); return process.exit(0); }

  // ★ 本版（SP-P1-05）：策略先加载；不合法的策略文件 fail-closed（不静默回落默认）。
  let policy = null;
  let policyRef = null;
  if (o.policy) {
    const loaded = P.loadPolicy(o.policy);
    if (loaded.code !== 0) fail(2, 'policy error: ' + loaded.errors.join('; '));
    policy = loaded.policy;
    policyRef = loaded.hash;
  }
  const retention = policy ? policy.retention : undefined;
  const lockWaitMs = Number.isFinite(o.lockWait) && o.lockWait > 0 ? o.lockWait : 0;

  if (o.stageB) {
    const cmd = o.stageB;
    if (cmd === 'readiness') {
      const r = SB.readiness({
        reportPath: o.report ? path.resolve(o.report) : undefined,
        partnersDir: o.partners ? path.resolve(o.partners) : undefined,
        trialsDir: o.trials ? path.resolve(o.trials) : undefined,
        maxAgeDays: Number.isInteger(o.maxAgeDays) ? o.maxAgeDays : undefined,
        releaseFrozen: o.releaseFrozen !== false,
        trustedSigners: o.trustedSigners,
      });
      if (o.json) printJson(r);
      else {
        process.stdout.write(r.status + '\n');
        for (const c of r.checks) process.stdout.write((c.ok ? '  ok   ' : '  --   ') + c.id + ' [' + c.type + '] ' + c.name + (c.detail ? ' — ' + c.detail : '') + '\n');
        if (r.missing.length) process.stdout.write('missing: ' + r.missing.join(', ') + '\n');
      }
      return process.exit(r.code);
    }
    if (cmd === 'issue-pack') {
      if (!o.out) fail(1, 'usage error: --stage-b issue-pack requires --out <dir>');
      const r = SB.issuePack(path.resolve(o.out));
      if (o.json) printJson(r); else process.stdout.write(r.message + '\n');
      return process.exit(r.code);
    }
    if (cmd === 'verify-trial') {
      if (!o.trialDir) fail(1, 'usage error: --stage-b verify-trial requires --trial-dir <dir>');
      const r = SB.verifyTrial(path.resolve(o.trialDir), {
        trustedSigners: o.trustedSigners,
        requireSignature: o.requireSignature,
        allowUntrusted: o.allowUntrusted,
        allowExpired: o.allowExpired,
        allowDirty: o.allowDirty,
        dryRun: o.dryRun,
      });
      if (o.json) printJson(r);
      else {
        process.stdout.write((r.code === 0 ? 'TRIAL VERIFIED' : 'TRIAL FAILED') + '\n');
        for (const e of r.errors) process.stdout.write('  - ' + e + '\n');
        for (const w of r.warnings) process.stdout.write('  ! ' + w + '\n');
      }
      return process.exit(r.code);
    }
    if (cmd === 'report') {
      const r = SB.writeEngineReport({ outPath: o.out ? path.resolve(o.out) : undefined, productDir: o.product ? path.resolve(o.product) : undefined });
      if (o.json) printJson(r);
      else process.stdout.write('engine report: ' + r.outPath + '\n');
      return process.exit(r.code);
    }
    fail(1, 'usage error: unknown --stage-b command "' + cmd + '" (readiness|issue-pack|verify-trial|report)');
  }

  if (o.migrate) {
    let r;
    try { r = S.migrateRecord(o.root, o.migrate); }
    catch (e) { fail(3, 'migrate failed: ' + e.message); }
    if (o.json) printJson(r); else if (r.code === 0) process.stdout.write(r.message + '\n');
    return process.exit(r.code);
  }

  if (o.prune) {
    const r = Evi.pruneEvidence(o.root, o.prune, { keep: Number.isInteger(o.keep) && o.keep > 0 ? o.keep : retention, dryRun: o.dryRun, lockWaitMs });
    if (o.json) printJson(r);
    else {
      process.stdout.write((r.dryRun ? '(dry run) would remove: ' : 'removed: ') + (r.removed.join(', ') || 'nothing') + '\n');
      if (r.protected.length) process.stdout.write('protected: ' + r.protected.join(', ') + '\n');
    }
    return process.exit(r.code);
  }

  if (o.chainTip) {
    let so;
    try { so = Evi.readLatest(o.root, o.chainTip, 'signoff'); }
    catch (e) { fail(3, 'cannot read signoff: ' + e.message); }
    if (!so || !so.obj.layerChain) fail(2, 'no signoff layer chain for "' + o.chainTip + '"; run --signoff first');
    process.stdout.write(so.obj.layerChain.layerTip + '\n');
    return process.exit(0);
  }

  if (o.init) {
    const src = path.join(E.PKG_ROOT, 'examples', 'task-known.json');
    const dst = o.out ? path.resolve(o.out) : path.join(process.cwd(), 'task-preflight.example.json');
    if (fs.existsSync(dst)) { process.stdout.write('example already exists: ' + dst + '\n'); return process.exit(0); }
    try {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
      process.stdout.write('wrote ' + dst + '\nnext: decision-proof --delegate ' + dst + '\n');
      return process.exit(0);
    } catch (e) { fail(3, 'write failed: ' + e.message); }
  }

  if (o.delegate) {
    let rec;
    try { rec = readInput(o.delegate); } catch (e) { fail(2, 'cannot read record: ' + e.message); }
    if (rec && (rec.suggested || rec.confirmed) && !rec.state) {
      const mapped = E.draftToRecord(rec);
      if (mapped.error) fail(2, mapped.error);
      rec = mapped;
    }
    let r;
    try { r = E.delegate(rec, o.root, { dryRun: o.dryRun, timeout: o.timeout, policy, policyRef, lockWaitMs }); }
    catch (e) { fail(3, 'delegate failed: ' + e.message); }
    if (r.card) process.stdout.write(E.renderCard(r.card, r.record || rec, { lang }));
    if (r.code === 4) fail(4, r.message || 'human approval is required');
    if (r.code !== 0) fail(r.code, r.message || 'delegate failed');
    if (o.dryRun) process.stdout.write('(dry run — no record written)\n');
    else if (r.record) process.stdout.write('record: ' + E.recordPath(o.root, rec.taskId) + '\n');
    return process.exit(0);
  }

  if (o.show) {
    let card;
    try { card = E.readCard(o.root, o.show); } catch (e) { fail(2, 'cannot read card: ' + e.message); }
    if (!card) fail(2, 'no card for "' + o.show + '" under ' + path.join(o.root, '.wflow', 'data', 'four-symbol'));
    let rec = null;
    try { rec = E.readRecord(o.root, o.show); } catch (e) { process.stderr.write('warning: ' + e.message + '\n'); }
    if (rec && !E.verifyRecordHash(rec)) process.stderr.write('warning: record contentHash mismatch; the record was edited outside the tool\n');
    if (o.json) printJson({ record: rec, card });
    else process.stdout.write(E.renderCard(card, rec, { lang }));
    return process.exit(0);
  }

  if (o.render) {
    let card;
    try { card = readInput(o.render); } catch (e) { fail(2, 'cannot read card: ' + e.message); }
    process.stdout.write(E.renderCard(card, null, { lang }));
    return process.exit(0);
  }

  if (o.reconcile) {
    const r = R.reconcileRecord(o.root, o.reconcile);
    if (r.error) fail(2, r.error);
    if (o.json) printJson(r);
    else process.stdout.write(R.renderReconcile(r, { lang }));
    return process.exit(r.code);
  }

  if (o.generateKey) {
    const r = Evi.generateKey(o.generateKey, { force: o.force });
    if (r.code !== 0) fail(r.code, r.message);
    if (o.json) printJson(r);
    else process.stdout.write(r.message + '\n');
    return process.exit(0);
  }

  if (o.exec) {
    let r;
    try {
      r = Evi.captureExecution(o.root, o.exec, {
        keepLogs: o.keepLogs,
        model: o.model,
        promptFile: o.promptFile,
        traceId: o.traceId,
        evalId: o.evalId,
        timeout: o.timeout,
        allowDirty: o.allowDirty,
        chainKey: o.chainKey,
        policy,
        policyRef,
        retention,
        lockWaitMs,
      });
    } catch (e) { fail(3, 'write failed: ' + e.message); }
    if (o.json) printJson(r);
    else process.stdout.write(r.message + '\n');
    return process.exit(r.code);
  }

  if (o.artifacts) {
    let r;
    try { r = Evi.captureArtifacts(o.root, o.artifacts, { paths: o.adds, allowDirty: o.allowDirty, chainKey: o.chainKey, policyRef, retention, lockWaitMs }); }
    catch (e) { fail(3, 'write failed: ' + e.message); }
    if (o.json) printJson(r);
    else process.stdout.write(r.message + '\n');
    return process.exit(r.code);
  }

  if (o.signoff) {
    let r;
    try {
      r = Evi.createSignoff(o.root, o.signoff, {
        by: o.by,
        role: o.role,
        comment: o.comment,
        keyPath: o.key,
        chainKey: o.chainKey,
        evidenceRefs: o.evidenceRefs,
        policyRef,
        retention,
        lockWaitMs,
      });
    } catch (e) { fail(3, 'write failed: ' + e.message); }
    if (r.code !== 0) fail(r.code, r.message);
    if (o.json) printJson(r);
    else {
      process.stdout.write(r.message + '\n');
      if (!r.signed) process.stderr.write('warning: signoff is unsigned; pass --key <pem> to sign it\n');
    }
    return process.exit(0);
  }

  if (o.signBundle) {
    let r;
    try { r = Evi.signBundle(o.root, o.signBundle, o.key, { lockWaitMs }); }
    catch (e) { fail(3, 'write failed: ' + e.message); }
    if (r.code !== 0) fail(r.code, r.message);
    if (o.json) printJson(r);
    else process.stdout.write(r.message + '\n');
    return process.exit(0);
  }

  if (o.bundle && !o.check) {
    let r;
    try { r = Evi.buildBundle(o.root, o.bundle, { lockWaitMs }); }
    catch (e) { fail(3, 'write failed: ' + e.message); }
    if (r.code !== 0) fail(r.code, r.message);
    if (o.json) printJson(r);
    else process.stdout.write(r.message + '\n');
    return process.exit(0);
  }

  if (o.verifyBundle || (o.check && o.bundle)) {
    const taskId = o.verifyBundle || o.bundle;
    const r = Evi.verifyBundle(o.root, taskId, {
      trustedSigners: o.trustedSigners,
      requireSignature: o.requireSignature,
      allowUntrusted: o.allowUntrusted,
      allowExpired: o.allowExpired,
      allowFailed: o.allowFailed,
      allowDirty: o.allowDirty,
    });
    if (o.json) {
      printJson(r);
    } else {
      if (r.code === 0) process.stdout.write('BUNDLE PASS ' + taskId + '\n');
      else process.stdout.write('BUNDLE FAIL ' + taskId + '\n');
      for (const err of r.errors) process.stdout.write('  - ' + err + '\n');
      for (const w of r.warnings) process.stdout.write('  ! ' + w + '\n');
    }
    return process.exit(r.code);
  }

  if (o.check) {
    let r;
    try { r = E.checkRecords(o.root, { taskId: o.task, window: o.window, run: o.run, allowExpired: o.allowExpired, policy, trustedApprovers: o.trustedApprovers, lockWaitMs }); }
    catch (e) { fail(2, 'check failed: ' + e.message); }
    if (o.json) {
      printJson(r);
    } else if (lang === 'zh') {
      for (const item of r.results) {
        const mark = item.code === 0 ? '通过' : item.code === 4 ? '待批准' : '失败';
        process.stdout.write(mark + ' ' + item.taskId + (item.status ? ' [' + item.status + ']' : '') + '\n');
        for (const err of item.errors) process.stdout.write('  - ' + err + '\n');
        if (item.checks.length) process.stdout.write('  校验：' + item.checks.join('、') + '\n');
      }
      process.stdout.write(r.message + '\n');
    } else {
      for (const item of r.results) {
        const mark = item.code === 0 ? 'PASS' : item.code === 4 ? 'PENDING' : 'FAIL';
        process.stdout.write(mark + ' ' + item.taskId + (item.status ? ' [' + item.status + ']' : '') + '\n');
        for (const err of item.errors) process.stdout.write('  - ' + err + '\n');
        if (item.checks.length) process.stdout.write('  checks: ' + item.checks.join(', ') + '\n');
      }
      process.stdout.write(r.message + '\n');
    }
    return process.exit(r.code);
  }

  if (o.approve) {
    let r;
    try { r = E.approveRecord(o.root, o.approve, { by: o.by, evidence: o.evidence, keyPath: o.key, policy, lockWaitMs }); }
    catch (e) { fail(3, 'approve failed: ' + e.message); }
    if (r.code !== 0) fail(r.code, r.message);
    process.stdout.write(r.message + '\n');
    return process.exit(0);
  }

  if (o.reject) {
    let r;
    try { r = E.rejectRecord(o.root, o.reject, { by: o.by, reason: o.reason, lockWaitMs }); }
    catch (e) { fail(3, 'reject failed: ' + e.message); }
    if (r.code !== 0) fail(r.code, r.message);
    process.stdout.write(r.message + '\n');
    return process.exit(0);
  }

  if (o.draft) {
    let input;
    try { input = readInput(o.draft); } catch (e) { fail(2, 'cannot read suggester result: ' + e.message); }
    if (!input || !input.suggested) fail(2, 'suggester result must contain a "suggested" object');
    const out = o.out ? path.resolve(o.out) : path.resolve(o.draft).replace(/\.json$/i, '.draft.json');
    try { E.writeJson(out, E.buildDraft(input)); } catch (e) { fail(3, 'write failed: ' + e.message); }
    process.stdout.write('draft written: ' + out + '\nAll key fields still require human confirmation.\n');
    return process.exit(0);
  }

  if (o.confirm) {
    let draft;
    try { draft = readInput(o.confirm); } catch (e) { fail(2, 'cannot read draft: ' + e.message); }
    const r = E.confirmDraft(draft, o.sets, o.by);
    if (!r.ok) fail(1, 'usage error: ' + r.errors.join('; '));
    const out = o.out ? path.resolve(o.out) : path.resolve(o.confirm);
    try { E.writeJson(out, r.draft); } catch (e) { fail(3, 'write failed: ' + e.message); }
    process.stdout.write('confirmed fields written to ' + out + '\n');
    return process.exit(0);
  }

  fail(1, 'usage error: no action given\n\n' + HELP);
}

main();
