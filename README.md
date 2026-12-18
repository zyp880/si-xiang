# Decision Proof Chain / 决策凭证链

> Formerly published as Task Preflight. The CLI is available as `decision-proof` (aliases:
> `task-preflight`, `si-xiang` — same entrypoint); package name `si-xiang` is unchanged.

> **Before an agent acts, write down what was decided, what it knows, what it is missing, how risky
> the change is, and who approved it.**
> The record is a small JSON file that a CI job, a reviewer, or an auditor can re-check.

Chinese: [README.zh.md](README.zh.md) · 中文说明见 [README.zh.md](README.zh.md)。

This is the free core: the record schema, the command-line entry, and the Claude / Codex / DSH
adapters. Identity, SSO, multi-tenant servers, policy packs and audit export are separate
enterprise pieces.

- Version: v1.4.0 (see [package.json](package.json) and [CHANGELOG.md](CHANGELOG.md)).
- License: Functional Source License, Version 1.1, MIT Future License
  (`FSL-1.1-MIT`) — Fair Source. Source is public; internal use, non-commercial
  education and research, and professional services are permitted; competing
  uses are not. Each version converts to the MIT license on the second
  anniversary of its first public availability date (recorded in [NOTICE](NOTICE)).
- Boundary: an assistive decision record, **not** a legal or compliance opinion.
- No network calls. Records are written under the directory you choose.
- v1.4 adds the P1 layer: dirty-tree capture is fail-closed, the four evidence layers form a
  verifiable chain with a chain tip, approvals can be key-bound (`--trusted-approvers`), policy can
  tighten approvals, evidence retention and `--migrate` are explicit, and a design-partner trial
  kit (`stage-b`) reports READY / BLOCKED_EXTERNAL / NOT_READY.
- v1.3 hardens the evidence chain: --exec verifies the record before running, --approve refuses
  tampered records/self-approval, the history chain is verified, timing and reviewBy are enforced,
  and signatures are fail-closed (unsigned bundles rejected).
- v1.2 adds: execution / artifact / signoff evidence, Ed25519 signing, and a delivery bundle.
- v1.1 added: a decision field, assumptions/alternatives/constraints, decidedBy/approvedBy,
  content hash and append-only history, a real public --check, and Chinese output.

## The 60-second demo

~~~sh
# 1. install the skill where your harness discovers it
#    DSH (project):  <project>/.dsh/skills/si-xiang
#    DSH (user):     ~/.dsh/skills/si-xiang
#    Claude Code:    .claude/skills/si-xiang
#    Keep the trailing /. on Unix: the runtime lives in the hidden .wflow directory.

# 2. write an example record in the current directory
node <skill-dir>/bin/preflight.js --init

# 3. produce the decision record and print the card
node <skill-dir>/bin/preflight.js --delegate task-preflight.example.json

# 4. read it back (English or Chinese labels)
node <skill-dir>/bin/preflight.js --show example-known
node <skill-dir>/bin/preflight.js --show example-known --lang zh

# 5. check the record (schema + hash + card + status)
node <skill-dir>/bin/preflight.js --check --task example-known
~~~

On POSIX shells (Linux, macOS, Git Bash on Windows), copy the bundle with:

~~~sh
mkdir -p .dsh/skills/si-xiang && cp -R ./si-xiang/. .dsh/skills/si-xiang/
~~~

On Windows PowerShell, copy the bundle with:

~~~powershell
$src = '.\si-xiang'
$dst = '.dsh\skills\si-xiang'
if (Test-Path $dst) { Remove-Item -Recurse -Force $dst }
New-Item -ItemType Directory -Force (Split-Path $dst) | Out-Null
Copy-Item -Recurse -Force $src $dst
~~~

If you publish the package, the same entry is available as npx si-xiang. The package includes the
hidden `.wflow/` runtime directory: its contents are build artifacts generated at packaging time
and listed in package.json "files". Do not hand-edit files under `.wflow/`; see the build notes
in [NOTICE](NOTICE).

## Supported platforms

| Platform | Status | Notes |
|:--|:--|:--|
| Windows 10+ (PowerShell or cmd, Node 20+) | Tested locally | the full test suite (`npm test`) is run on Windows; `Copy-Item -Recurse` copies the runtime |
| Linux | Not verified locally | the CI workflow defines an `ubuntu-latest` job; no run yet |
| macOS | Not verified locally | the CI workflow defines a `macos-latest` job; no run yet |
| HarmonyOS and other platforms | Not tested, no promise | nothing is validated there |

"Not verified" means exactly that — an unverified platform is not a supported one. The package has no
platform-specific branches (`process.platform` is only recorded as metadata; file paths are built
with `path.join` / `path.resolve`). The CI workflow (`.github/workflows/ci.yml`) declares an
ubuntu / macos / windows matrix; it has not been run yet because nothing has been published.

## The decision card

~~~text
Decision: Use the existing CSV endpoint and add the button; do not build a new export service.
What this is: Add an export button to the incident log
Where it stands: the goal is clear but some material is missing — get it before starting; confidence medium; 1 person must approve (waiting for approval — do not start yet); impact is medium (one whole module)
Why we say so: docs/api.md#export@abc1234; 1 open question left: the missing export contract
Done looks like: Use the existing CSV endpoint and add the button; do not build a new export service. (deliverable: .task-preflight/issue-123.json)
How to verify: run npm test -- export — exit code 0 means it passes
When to stop: If the missing contract is not supplied, do not guess the field names; stop.
Decided by: alice · 2026-12-12
Review by: 2026-12-19 (check again when it expires)
~~~

Each line answers a plain question: what was decided, what this is, where it stands (state ·
confidence · approval · impact, spelled out as sentences), why we say so, what done looks like,
how to verify it, when to stop, who decided, and when to review again. The machine record still
uses the short keys (`known` / `missing` / `uncertain` / `unknown`, `none` / `notify` / `single` /
`dual`); internal identifiers never appear in the card.

The card is English by default. Use **--lang zh** for Chinese labels:

~~~text
结论：用现有 CSV 接口加导出按钮；不新建导出服务。
要做什么：在事件日志上加一个导出按钮
现在什么情况：目标清楚，但还缺材料——先补齐再动手；把握一般；需要 1 个人批准（还没批准，先别动手）；影响中等（会碰一整个模块）
为什么这么定：docs/api.md#export@abc1234；还有 1 个问题没定：缺的导出契约
做完是什么样：用现有 CSV 接口加导出按钮；不新建导出服务。（交付文件：.task-preflight/issue-123.json）
怎么算做完：运行 npm test -- export，退出码为 0 就算通过
什么情况必须停：如果拿不到导出契约，不要猜字段名；停止。
谁定的：alice · 2026-12-12
什么时候再复核：2026-12-19（到期没复核，这条结论就要重新确认）
~~~

## What is in the box

| Path | What it is |
|:--|:--|
| bin/preflight.js | The entry: init, delegate, show, render, check, exec, artifacts, signoff, bundle, approve, reject, draft, confirm |
| lib/external.js | The public adapter: validation, record, hash, history, check, card rendering |
| lib/evidence.js | Execution, artifact, signoff, bundle and Ed25519 signing |
| lib/reconcile.js | Reconcile what the record declared against what was actually measured |
| lib/adapters/otel.js | Reference-only trace/eval adapter shapes; **not** an OpenTelemetry integration (imports no OTel package, exports nothing over the network, writes no record) |
| .wflow/ | Decision-card runtime and schema: build artifacts generated by the packager, listed in package.json "files"; do not hand-edit |
| vocab.json | The single mapping source for public terms (including Chinese labels) |
| examples/ | Four example records (known / uncertain / missing / out-of-scope) |
| docs/QUICKSTART.md | Install and the 60-second demo |
| docs/INSTALL.md | Install options, verification, where records go |
| docs/UPGRADING.md | Back up, replace the package, `--migrate`, verify |
| docs/ROLLBACK.md | Rolling back the package and what rollback does not undo |
| docs/UNINSTALL.md | Removing the package and the records |
| docs/TROUBLESHOOTING.md | Exit codes and common failures |
| docs/SUPPLY-CHAIN.md | Dependencies, integrity, signing limits |
| docs/BOUNDARY.md | What the record can and cannot prove |
| docs/SECURITY.md | Local-first data handling; how to report a vulnerability |
| docs/EVIDENCE.md | Execution, artifact, signoff and bundle reference |
| docs/THREAT-MODEL.md | Threat model: assets, threats, controls and residual risk |
| stage-b/ | Design-partner trial protocol, plan schema and recovery verifier |
| docs/RELEASE-GATE.md | The release checks |
| docs/zh/ | Chinese counterparts of the docs above (quickstart, install, upgrading, rollback, uninstall, troubleshooting, supply chain, boundary, evidence, security, threat model, release gate) |
| directory/ | Directory submission drafts (status: not submitted) |
| suggest/ | Prompt templates for a suggester; key fields stay human-filled |
| test/ | node:test suite (no dependencies) |
| CONTRIBUTING.md / CODE_OF_CONDUCT.md / SECURITY.md | How to contribute, community rules, security reporting |
| CHANGELOG.md | Release history |
| NOTICE / PATENTS / TRADEMARKS / THIRD-PARTY-NOTICES | License and legal notices |
| .github/ | CI workflow, pull-request template, dependabot config |

## The record

~~~json
{
  "taskId": "issue-123",
  "task": "Add an export button to the incident log",
  "decision": "Use the existing CSV endpoint and add the button; do not build a new export service.",
  "state": "missing",
  "confidence": "medium",
  "risk": "medium",
  "approval": "single",
  "needsHumanConfirmation": true,
  "verification": { "command": "npm test -- export", "artifact": ".task-preflight/issue-123.json" },
  "worstCase": "If the missing contract is not supplied, do not guess the field names; stop.",
  "assumptions": ["The export button belongs on the incident-log list page."],
  "alternatives": [
    { "option": "Build a new export service", "rejectedBecause": "The delivery window is too short." }
  ],
  "constraints": ["The incident-log team owns the export contract."],
  "evidence": [
    { "ref": "docs/api.md#export", "commit": "abc1234", "quote": "GET /export?format=csv" }
  ],
  "unknowns": ["The incident-log export contract is not supplied"],
  "gates": { "rawSource": "yes", "expertTool": "no", "externalJudge": "no" },
  "decidedBy": "alice",
  "decidedAt": "2026-12-12T14:00:00+08:00",
  "approvedBy": "bob",
  "approvedAt": "2026-12-12T14:10:00+08:00",
  "reviewBy": "2026-12-19"
}
~~~

Field rules:

- state=unknown requires outOfScopeReason and exits 4. No record is written.
- state=uncertain or state=missing requires needsHumanConfirmation: true and decidedBy.
- verification.command and verification.artifact must be non-empty for every in-scope record.
- worstCase must be a concrete stop/rollback condition, not "be careful".
- decision is strongly recommended. Without it the card can only show the task.
- evidence accepts strings or {ref, commit?, quote?}.
- gates is optional; the adapter defaults expertTool/externalJudge to no rather than claiming a
  judgment that did not happen. unknown is reserved for the internal runtime.
- approval: single | dual without approvedBy creates a pending record (exit 4) until --approve
  records the approver. The card shows "pending", not a fake approval.

## Check, approve, reject

~~~sh
node bin/preflight.js --check --task issue-123
node bin/preflight.js --check --task issue-123 --run
node bin/preflight.js --check --window example-batch --json
node bin/preflight.js --approve issue-123 --by bob --evidence pr-42
node bin/preflight.js --reject issue-123 --by bob --reason "contract changed"
~~~

--check verifies the record schema, the content hash, the card link, the status, and the
approval/confirmation evidence. --run additionally executes verification.command; only use it on
records you trust. The check is independent of the internal "window" gate, so a normal taskId works.

The record is written atomically under .task-preflight/<taskId>.json. Every write appends a line to
.task-preflight/history/<taskId>.jsonl with the revision, content hash and previous hash. If an
existing record's hash no longer matches, the tool refuses to overwrite it.

## Reconcile: what was declared vs. what actually happened

`--reconcile <taskId>` puts the declared side and the measured side next to each other:

~~~sh
node bin/preflight.js --reconcile issue-123
node bin/preflight.js --reconcile issue-123 --lang zh
node bin/preflight.js --reconcile issue-123 --json
~~~

The output has two halves: the declared side (verification command, deliverable, who must
approve) and the measured side (execution evidence, the deliverable's sha256 measured now,
approval records, signoff and delivery). The verdict is one of three:

- `aligned` (exit 0) — the command ran with the declared command and exit code 0, the deliverable
  is present and its bytes still match the captured hash, and every required approval is recorded.
- `drifted` (exit 2) — something disagrees: the command failed or differs from the declared one,
  the deliverable changed or is missing, an approval is missing, or the record was rejected.
- `unmeasured` (exit 2) — no evidence was captured yet for one or more items. Missing evidence is
  never counted as a pass; capture it first (`--exec`, `--artifacts`) and reconcile again.

The command writes nothing and does not change the record schema. A missing record, or a record
whose contentHash no longer matches, fails closed with exit 2.

## Evidence bundle (v1.4)

The decision record is layer one. Three optional sidecars add execution, artifact and signoff
evidence, and delivery.json binds them:

~~~sh
node bin/preflight.js --exec issue-123 --model deepseek-v3 --trace-id tr-abc
node bin/preflight.js --artifacts issue-123 --add dist
node bin/preflight.js --generate-key keys/reviewer.pem
node bin/preflight.js --signoff issue-123 --by alice --role reviewer --key keys/reviewer.pem
node bin/preflight.js --bundle issue-123
node bin/preflight.js --check --bundle issue-123 --require-signature --trusted-signers trusted.json
~~~

- execution.json records the command, exit code, stdout/stderr hashes, environment, and optional
  model/prompt/trace metadata (self-reported by the harness).
- artifacts.json records git HEAD/dirty, CI variables, and sha256 for each artifact.
- signoff.json binds decision/execution/artifact hashes and is Ed25519-signed when --key is used.
- delivery.json links the four files and carries bundleHash; --check --bundle re-hashes everything,
  verifies the signature, the append-only history chain, approval completeness, reviewBy expiry and
  the timing order (decision ≤ approval ≤ execution ≤ signoff).
- Security defaults (v1.3): unsigned bundles are rejected; --require-signature also requires a
  non-empty --trusted-signers name; --allow-untrusted is the only explicit escape (warned).
- Chain (v1.4): execution → artifacts → signoff carry `layerChain`; signing refuses a broken chain;
  `--chain-tip` prints the tip; `--chain-key` signs each layer. Dirty-tree evidence is rejected
  unless explicitly accepted. Archives are pruned to policy retention; `--prune` is the explicit
  command. `--migrate` moves 1.1/1.2 records to 1.3.

See [docs/EVIDENCE.md](docs/EVIDENCE.md) for the schemas and the trust levels.

## Suggested fields are drafts only

A model may propose state, confidence and risk, but the audit-critical fields (state, approval,
verification) are only written by a human confirmation step:

~~~sh
node bin/preflight.js --draft suggested.json --out draft.json
node bin/preflight.js --confirm draft.json --set state=uncertain \
  --set approval=single --set verification="npm test -- export" --by alice
node bin/preflight.js --delegate draft.json
~~~

An unconfirmed draft is rejected. The exported draft keeps suggested and confirmed in separate
blocks so an auditor can tell them apart. The confirming user (--by, default: the OS user) is
recorded as decidedBy; for single/dual approval it is also recorded as approvedBy unless the draft
names a different approver.

## Honest limits

- A record proves that a process was followed; it does not prove that the person is who they claim to be.
- A record is not a legal conclusion. It is an aid for review.
- state and approval are human judgments. The tool checks that they are present and well formed; it
  does not check that they are correct.
- The content hash detects silent edits; it is not a signature. A signature proves a private-key
  holder signed; it does not prove legal identity.
- Execution evidence records what a command did, not why a model chose it; traces/evals are a
  harness responsibility.
- Artifact hashes prove integrity at capture time, not build provenance.
- --check --run executes the command in the record. Treat it like running any script from a PR.

## Project files

- [CONTRIBUTING.md](CONTRIBUTING.md) — development setup, change rules, change evidence
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) — community standard and reporting
- [SECURITY.md](SECURITY.md) — reporting a vulnerability and security boundaries
- [CHANGELOG.md](CHANGELOG.md) — release history
- [NOTICE](NOTICE) · [PATENTS](PATENTS) · [TRADEMARKS](TRADEMARKS) · [THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES)
- [docs/SUPPLY-CHAIN.md](docs/SUPPLY-CHAIN.md) — dependencies, integrity, signing limits

## Chinese documentation

- [README.zh.md](README.zh.md) — 中文说明
- [SKILL.zh.md](SKILL.zh.md) — 中文技能说明
- [docs/zh/QUICKSTART.md](docs/zh/QUICKSTART.md)
- [docs/zh/INSTALL.md](docs/zh/INSTALL.md)
- [docs/zh/UPGRADING.md](docs/zh/UPGRADING.md)
- [docs/zh/ROLLBACK.md](docs/zh/ROLLBACK.md)
- [docs/zh/UNINSTALL.md](docs/zh/UNINSTALL.md)
- [docs/zh/TROUBLESHOOTING.md](docs/zh/TROUBLESHOOTING.md)
- [docs/zh/SUPPLY-CHAIN.md](docs/zh/SUPPLY-CHAIN.md)
- [docs/zh/BOUNDARY.md](docs/zh/BOUNDARY.md)
- [docs/zh/EVIDENCE.md](docs/zh/EVIDENCE.md)
- [docs/zh/SECURITY.md](docs/zh/SECURITY.md)
- [docs/zh/THREAT-MODEL.md](docs/zh/THREAT-MODEL.md)
- [docs/zh/RELEASE-GATE.md](docs/zh/RELEASE-GATE.md)
