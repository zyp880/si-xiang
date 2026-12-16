---
name: si-xiang
description: "Decision Proof Chain（决策凭证链，formerly Task Preflight）: before an agent acts, record the decision, knowledge state, risk, approval and verification; capture execution, artifact and signoff evidence with an Ed25519-signed delivery bundle."
whenToUse: "Use before code, data, money, or customer-visible changes; or when the task is uncertain or missing materials."
---

# Decision Proof Chain / 决策凭证链

> **One sentence**: before the work starts, write down what was decided, what the agent knows and
> does not know, how bad the worst case is, who approved it, and how someone else can check it.

Chinese version: [SKILL.zh.md](SKILL.zh.md). 中文说明见 [SKILL.zh.md](SKILL.zh.md)。

## When to use it

- Any task that changes code, data, money, or a customer-visible surface.
- Any task where "we thought it was obvious" has caused a bad outcome before.
- When a reviewer asks "what did you know when you decided this?" and the answer is not written down.
- When the task is **uncertain** or **missing materials**: the record gives the agent a legal way to
  stop and ask instead of guessing.

## When not to use it

- Pure reading, chatting, or exploring with no change.
- A sub-step already covered by a parent record.
- A task where nobody will ever read the record. The record is only evidence if it has a consumer.

## Run it from the skill directory

The CLI lives in this skill bundle. In DSH, the skill loader returns the bundle path as
**resourceBase**; use that path, not the project root:

~~~sh
node <skill-dir>/bin/preflight.js --help
node <skill-dir>/bin/preflight.js --init
node <skill-dir>/bin/preflight.js --delegate <record.json>
node <skill-dir>/bin/preflight.js --show <taskId>
node <skill-dir>/bin/preflight.js --check --task <taskId>
node <skill-dir>/bin/preflight.js --approve <taskId> --by <name>
node <skill-dir>/bin/preflight.js --reject <taskId> --by <name> --reason "why"
~~~

If you copy the bundle to another directory, keep the whole bundle, including the hidden
.wflow runtime directory. The package is also installable with npm; the tarball includes
.wflow.

## What to write

1. Classify the task: **known**, **missing materials**, **uncertain**, or **out of scope**.
2. Write the record with a **decision**, not only a task. "Add an export button" is a task;
   "use the existing CSV endpoint and add the button, do not build a new export service" is a decision.
3. Fill the evidence and the verification command.
4. Run --delegate. It validates the fields, runs the internal decision card, writes the record,
   and prints the decision card.
5. If the record is **pending approval**, run --approve <taskId> --by <name> [--evidence <ref>].
   If the decision is wrong, run --reject.
6. Put the verification command in the record. A CI job can run --check --task <taskId> --run.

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
  "verification": {
    "command": "npm test -- export",
    "artifact": ".task-preflight/issue-123.json"
  },
  "worstCase": "If the missing contract is not supplied, do not guess the field names; stop.",
  "assumptions": ["The export button belongs on the incident-log list page."],
  "alternatives": [
    { "option": "Build a new export service", "rejectedBecause": "The delivery window is too short." }
  ],
  "constraints": ["The incident-log team owns the export contract."],
  "evidence": [
    { "ref": "docs/api.md#export", "commit": "abc1234", "quote": "GET /export?format=csv" }
  ],
  "unknowns": ["The incident-log export contract (field names and pagination) is not supplied"],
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
- evidence accepts strings or {ref, commit?, quote?}. A commit/quote makes it re-checkable.
- gates is optional. The public adapter defaults expertTool and externalJudge to no
  (it does not claim a judgment that did not happen). unknown is reserved for the internal runtime.
- approval: single | dual without approvedBy creates a **pending** record (exit 4) until
  --approve records the approver. The record never claims an approval that is not named.

## Decision card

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

The card is rendered in English by default. Add --lang zh for Chinese sentences.

## Check, approve, reject

~~~sh
node <skill-dir>/bin/preflight.js --check --task issue-123
node <skill-dir>/bin/preflight.js --check --task issue-123 --run
node <skill-dir>/bin/preflight.js --approve issue-123 --by bob --evidence pr-42
node <skill-dir>/bin/preflight.js --reject issue-123 --by bob --reason "contract changed"
~~~

--check verifies the record schema, the content hash, the card link, the status, and the
approval/confirmation evidence. --run additionally executes verification.command; only use it
on records you trust. The check is independent of the internal "window" gate.

## Reconcile: what was declared vs. what actually happened

~~~sh
node <skill-dir>/bin/preflight.js --reconcile issue-123
node <skill-dir>/bin/preflight.js --reconcile issue-123 --lang zh
~~~

The output shows the declared side (verification command, deliverable, who must approve) next to
the measured side (execution evidence, the deliverable's sha256 now, approvals, signoff, delivery)
and prints one of three verdicts:

- `aligned` (exit 0) — command matched and exited 0, deliverable unchanged, approvals complete.
- `drifted` (exit 2) — a command failed or differed, the deliverable changed or is missing, an
  approval is missing, or the record was rejected.
- `unmeasured` (exit 2) — evidence not captured yet; not measured is never a pass. Capture it
  (`--exec`, `--artifacts`) and reconcile again.

The command writes nothing and does not change the record schema; a missing or tampered record
fails closed with exit 2.

## Evidence bundle (v1.2)

After the decision record is approved, capture the three evidence layers and build the bundle:

~~~sh
node <skill-dir>/bin/preflight.js --exec issue-123 --model deepseek-v3 --trace-id tr-abc
node <skill-dir>/bin/preflight.js --artifacts issue-123 --add dist
node <skill-dir>/bin/preflight.js --generate-key keys/reviewer.pem
node <skill-dir>/bin/preflight.js --signoff issue-123 --by alice --role reviewer \
  --key keys/reviewer.pem --evidence pr-42
node <skill-dir>/bin/preflight.js --bundle issue-123
node <skill-dir>/bin/preflight.js --check --bundle issue-123 --require-signature \
  --trusted-signers trusted.json
~~~

- execution.json: command, exit code, stdout/stderr hashes, environment, optional model/prompt/
  trace metadata. Full logs only with --keep-logs.
- artifacts.json: git HEAD/dirty, CI variables, sha256 for every file; --add paths/dirs.
- signoff.json: binds decision/execution/artifact hashes; Ed25519-signed with --key.
- delivery.json: links all four; --check --bundle re-hashes and verifies signatures.
- --trusted-signers maps key fingerprints to names/roles; without it a valid signature is
  cryptographically valid but untrusted.
- A signature proves a key holder signed, not legal identity; artifact hashes do not prove build
  provenance.

## Exit codes

0 success · 1 usage error · 2 invalid/unavailable/check failed · 3 write failed ·
4 human confirmation or approval required. Signature requirements fail closed with exit 2
(unsigned/untrusted bundles are rejected unless --allow-untrusted is given).

## Boundary

- Does not decide whether the task is worth doing.
- Does not verify that state or approval are semantically correct; it checks that they are
  present, well formed, and recorded before execution.
- Not a legal or compliance opinion. A record proves a process was followed; it does not prove
  that the person is who they claim to be, nor that the judgment is right.
- The content hash and append-only history make silent edits detectable; they are not a signature.
- Ed25519 signatures prove a private-key holder signed; they do not prove legal identity.
- Artifact hashes prove integrity at capture time; they do not prove build provenance.
