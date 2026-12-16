'use strict';
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const p = path.join(root, 'manifest.json');
const m = JSON.parse(fs.readFileSync(p, 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

m.schemaVersion = '1.3';
m.version = pkg.version;
m.displayName = 'Decision Proof Chain';
m.displayNameZh = '决策凭证链';
m.description = 'Decision Proof Chain (决策凭证链) — decision, execution, artifact and signoff evidence with an Ed25519-signed delivery bundle.';
m.descriptionZh = '决策凭证链 —— 决策、执行、产物、签收证据，以及 Ed25519 签名的 delivery bundle。';

m.entrypoint = {
  command: 'node bin/preflight.js',
  bin: 'bin/preflight.js',
  subcommands: ['--init', '--delegate', '--show', '--render', '--exec', '--artifacts', '--signoff', '--bundle', '--sign-bundle', '--check', '--verify-bundle', '--generate-key', '--task', '--window', '--run', '--approve', '--reject', '--draft', '--confirm', '--version', '--help', '--lang'],
  exitCodes: { '0': 'success', '1': 'usage error', '2': 'invalid or unavailable record / check failed', '3': 'write failed', '4': 'human confirmation or approval required' },
  note: 'Records are written under --root (default: the current directory). --check is a public record/card/hash/status check; the internal window gate is a separate enterprise feature.',
};

m.components = m.components.filter((c) => c.path !== 'scripts/test.js');

const add = (rel, role, kind) => {
  if (!m.components.some((c) => c.path === rel)) m.components.push({ path: rel, role, kind });
};
add('SKILL.zh.md', 'skill-doc', 'md');
add('README.zh.md', 'support', 'md');
add('docs/zh/QUICKSTART.md', 'support', 'md');
add('docs/zh/BOUNDARY.md', 'support', 'md');
add('docs/zh/SECURITY.md', 'support', 'md');
add('docs/zh/RELEASE-GATE.md', 'support', 'md');
add('test/preflight.test.js', 'support', 'js');
add('lib/evidence.js', 'support', 'js');
add('docs/EVIDENCE.md', 'support', 'md');
add('docs/zh/EVIDENCE.md', 'support', 'md');
add('test/evidence.test.js', 'support', 'js');
add('scripts/seal-manifest.js', 'support', 'js');
add('scripts/patch-manifest.js', 'support', 'js');

m.harness = {
  claude: { discovery: '.claude/skills/si-xiang/SKILL.md (frontmatter name: si-xiang)', status: 'native' },
  codex: { adapter: 'SKILL.md / SKILL.zh.md (paste the trigger and entry paragraphs into AGENTS.md)', status: 'adapter' },
  deepseek: { discovery: '.dsh/skills/si-xiang/SKILL.md (frontmatter name: si-xiang)', adapter: 'bin/preflight.js', status: 'native skill + CLI' },
};

m.invariants = {
  noSecondLedger: 'Records are written only under --root/.task-preflight/ and --root/.wflow/data/four-symbol/; the package directory is read-only.',
  honestBoundary: 'Checks that a record exists and is well formed; it does not check that state/approval are semantically correct.',
  decisionEvidence: 'The public record carries decision, assumptions, alternatives, constraints, decidedBy, approvedBy, status, revision, contentHash and previousHash.',
  appendOnlyHistory: 'Every write appends a line to .task-preflight/history/<taskId>.jsonl; a tampered existing record is not overwritten.',
  publicCheck: '--check validates record schema, content hash, card link, status and approval/confirmation evidence; it does not use the internal window gate.',
  evidenceLayers: 'execution, artifacts, signoff and delivery are separate files with their own contentHash; delivery.json links them and carries bundleHash.',
  signatures: 'signoff and bundle signatures are Ed25519 over canonical JSON; trusted-signers is a local fingerprint allowlist, not an identity provider.',
};

m.maintenance = 'Runtime files under .wflow are build artifacts copied from the repository. Public files (bin, lib, docs, examples, tests) are edited directly. Run node scripts/seal-manifest.js after editing, then npm test.';

fs.writeFileSync(p, JSON.stringify(m, null, 2) + '\n', 'utf8');
console.log('patched manifest; components:', m.components.length);
