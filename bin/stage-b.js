#!/usr/bin/env node
'use strict';
// bin/stage-b.js — design-partner access gate.
//
// Subcommands: readiness | issue-pack | verify-trial | report
// Exit codes: 0 ok/READY · 1 usage · 2 failed/NOT_READY · 3 write failure · 4 BLOCKED_EXTERNAL

const fs = require('fs');
const path = require('path');
const SB = require('../lib/stage-b.js');
const pkg = require('../package.json');

const HELP = [
  'stage-b — design-partner access gate',
  '',
  'Usage:',
  '  stage-b readiness [--report <json>] [--partners <dir>] [--trials <dir>] [--max-age-days <n>] [--release-frozen|--no-release-frozen] [--json]',
  '  stage-b issue-pack --out <dir> [--json]',
  '  stage-b verify-trial <dir> [--trusted-signers <json>] [--require-signature] [--allow-untrusted] [--allow-expired] [--allow-dirty] [--dry-run] [--json]',
  '  stage-b report [--out <json>] [--product <dir>] [--json]',
  '  stage-b --version',
  '',
  'Exit codes: 0 READY/ok · 1 usage · 2 NOT_READY/failed · 3 write failure · 4 BLOCKED_EXTERNAL',
  '',
  'BLOCKED_EXTERNAL means: engineering checks pass, but no signed design partner and/or',
  'no verified real trial exists yet. It does not mean stage B has started.',
  '',
].join('\n');

const HELP_ZH = [
  'stage-b — 设计伙伴接入门',
  '',
  '用法：',
  '  stage-b readiness [--report <json>] [--partners <目录>] [--trials <目录>] [--max-age-days <n>] [--release-frozen|--no-release-frozen] [--json]',
  '  stage-b issue-pack --out <目录> [--json]',
  '  stage-b verify-trial <目录> [--trusted-signers <json>] [--require-signature] [--allow-untrusted] [--allow-expired] [--allow-dirty] [--dry-run] [--json]',
  '  stage-b report [--out <json>] [--product <目录>] [--json]',
  '  stage-b --version',
  '',
  '退出码：0 就绪/成功 · 1 用法错误 · 2 未就绪/失败 · 3 写失败 · 4 外部事实未发生',
  '',
  '4 = 工程检查通过，但还没有已签设计伙伴或已核验的真实试用；它不代表阶段 B 已启动。',
  '',
].join('\n');

function parse(argv) {
  const o = { json: false, lang: 'en', releaseFrozen: true };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v == null || v.startsWith('--')) throw new Error('missing value for ' + a);
      return v;
    };
    if (a === '--help' || a === '-h') o.help = true;
    else if (a === '--version' || a === '-v') o.version = true;
    else if (a === '--json') o.json = true;
    else if (a === '--lang') o.lang = next();
    else if (a === '--report') o.report = next();
    else if (a === '--partners') o.partners = next();
    else if (a === '--trials') o.trials = next();
    else if (a === '--max-age-days') o.maxAgeDays = Number(next());
    else if (a === '--release-frozen') o.releaseFrozen = true;
    else if (a === '--no-release-frozen') o.releaseFrozen = false;
    else if (a === '--out') o.out = next();
    else if (a === '--product') o.product = next();
    else if (a === '--trusted-signers') o.trustedSigners = next();
    else if (a === '--require-signature') o.requireSignature = true;
    else if (a === '--allow-untrusted') o.allowUntrusted = true;
    else if (a === '--allow-expired') o.allowExpired = true;
    else if (a === '--allow-dirty') o.allowDirty = true;
    else if (a === '--dry-run') o.dryRun = true;
    else if (a.startsWith('--')) throw new Error('unknown option: ' + a);
    else positional.push(a);
  }
  o.command = positional[0] || null;
  o.args = positional.slice(1);
  return o;
}

function fail(code, message) {
  process.stderr.write(String(message).replace(/\n?$/, '\n'));
  process.exit(code);
}

function main() {
  let o;
  try { o = parse(process.argv.slice(2)); } catch (e) { fail(1, 'usage error: ' + e.message + '\n\n' + HELP); }
  if (o.help) { process.stdout.write(o.lang === 'zh' ? HELP_ZH : HELP); return process.exit(0); }
  if (o.version) { process.stdout.write('stage-b ' + pkg.version + '\n'); return process.exit(0); }
  if (!o.command) fail(1, 'usage error: no command given\n\n' + HELP);

  if (o.command === 'readiness') {
    const r = SB.readiness({
      reportPath: o.report ? path.resolve(o.report) : undefined,
      partnersDir: o.partners ? path.resolve(o.partners) : undefined,
      trialsDir: o.trials ? path.resolve(o.trials) : undefined,
      maxAgeDays: Number.isInteger(o.maxAgeDays) ? o.maxAgeDays : undefined,
      releaseFrozen: o.releaseFrozen,
      trustedSigners: o.trustedSigners,
    });
    if (o.json) { process.stdout.write(JSON.stringify(r, null, 2) + '\n'); return process.exit(r.code); }
    console.log(r.status + (r.status === 'BLOCKED_EXTERNAL' ? ' — engineering ready, external facts missing' : ''));
    for (const c of r.checks) {
      console.log((c.ok ? '  ok   ' : '  --   ') + c.id + ' [' + c.type + '] ' + c.name + (c.detail ? ' — ' + c.detail : ''));
    }
    if (r.missing.length) console.log('missing: ' + r.missing.join(', '));
    if (r.releaseFrozen) console.log('note: release remains frozen');
    return process.exit(r.code);
  }

  if (o.command === 'issue-pack') {
    if (!o.out) fail(1, 'usage error: issue-pack requires --out <dir>');
    const r = SB.issuePack(path.resolve(o.out));
    if (o.json) { process.stdout.write(JSON.stringify(r, null, 2) + '\n'); return process.exit(r.code); }
    if (r.code !== 0) fail(r.code, r.message);
    console.log(r.message);
    for (const f of r.files) console.log('  - ' + f);
    return process.exit(0);
  }

  if (o.command === 'verify-trial') {
    if (!o.args.length) fail(1, 'usage error: verify-trial <dir>');
    const r = SB.verifyTrial(path.resolve(o.args[0]), {
      trustedSigners: o.trustedSigners,
      requireSignature: o.requireSignature,
      allowUntrusted: o.allowUntrusted,
      allowExpired: o.allowExpired,
      allowDirty: o.allowDirty,
      dryRun: o.dryRun,
    });
    if (o.json) { process.stdout.write(JSON.stringify(r, null, 2) + '\n'); return process.exit(r.code); }
    console.log(r.code === 0 ? 'TRIAL VERIFIED' : 'TRIAL FAILED');
    for (const e of r.errors) console.log('  - ' + e);
    for (const w of r.warnings) console.log('  ! ' + w);
    return process.exit(r.code);
  }

  if (o.command === 'report') {
    const r = SB.writeEngineReport({ outPath: o.out ? path.resolve(o.out) : undefined, productDir: o.product ? path.resolve(o.product) : undefined });
    if (o.json) { process.stdout.write(JSON.stringify(r, null, 2) + '\n'); return process.exit(r.code); }
    console.log('engine report: ' + r.outPath);
    console.log('  product tests: ' + (r.report.productTests.ok ? 'pass' : 'fail') + ' (' + r.report.productTests.pass + '/' + r.report.productTests.total + ')');
    console.log('  package drift: ' + (r.report.openPackCheck.ok ? 'pass' : 'fail') + ' (exit ' + r.report.openPackCheck.exitCode + ')');
    return process.exit(r.code);
  }

  fail(1, 'usage error: unknown command "' + o.command + '"\n\n' + HELP);
}

main();
