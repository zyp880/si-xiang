# Quickstart

Chinese: [../docs/zh/QUICKSTART.md](zh/QUICKSTART.md).

## 1. Install

DSH project level, POSIX shells (Linux, macOS, Git Bash on Windows):

~~~sh
mkdir -p .dsh/skills/si-xiang && cp -R ./si-xiang/. .dsh/skills/si-xiang/
~~~

DSH project level, Windows PowerShell:

~~~powershell
$src = '.\si-xiang'
$dst = '.dsh\skills\si-xiang'
if (Test-Path $dst) { Remove-Item -Recurse -Force $dst }
New-Item -ItemType Directory -Force (Split-Path $dst) | Out-Null
Copy-Item -Recurse -Force $src $dst
~~~

DSH user level: copy to ~/.dsh/skills/si-xiang. Claude Code: copy to .claude/skills/si-xiang.

The trailing /. on Unix matters: the runtime lives in a hidden directory (.wflow), and
cp -r ./si-xiang/* would skip it. On Windows, Copy-Item -Recurse keeps it.

Supported platforms (what has actually been tested): see the table in README.md. Windows is
tested locally; Linux and macOS are not verified locally; HarmonyOS is not tested and not promised.

## 2. Write an example record

~~~sh
node <skill-dir>/bin/preflight.js --init
~~~

This writes task-preflight.example.json in the current directory. Edit it for your task, or copy
one of the records under examples/.

## 3. Produce the decision record

~~~sh
node <skill-dir>/bin/preflight.js --delegate task-preflight.example.json
~~~

The command:

1. validates the record (including decision, assumptions, alternatives, evidence, gates);
2. runs the packaged decision card;
3. writes the card under .wflow/data/four-symbol/<taskId>.json in the directory given by --root
   (default: the current directory);
4. writes the public record under .task-preflight/<taskId>.json;
5. appends a line to .task-preflight/history/<taskId>.jsonl;
6. prints the decision card.

If writing the record fails, the card is rolled back to its previous bytes (or removed) so no
orphan card is left behind.

## 4. Read it back

~~~sh
node <skill-dir>/bin/preflight.js --show example-known
node <skill-dir>/bin/preflight.js --show example-known --lang zh
~~~

## 5. Check it

~~~sh
node <skill-dir>/bin/preflight.js --check --task example-known
node <skill-dir>/bin/preflight.js --check --task example-known --run
~~~

--check verifies the record schema, the content hash, the card link, the status, and the
approval/confirmation evidence. --run also executes verification.command; only use it on records
you trust. The check does not use the internal window gate, so a normal taskId works.

## 6. Approve a pending record

If approval is single/dual and no approvedBy is supplied, --delegate writes the record as
pending_approval and exits 4. Record the approver with:

~~~sh
node <skill-dir>/bin/preflight.js --approve example-uncertain --by bob --evidence pr-42
node <skill-dir>/bin/preflight.js --check --task example-uncertain
~~~

Use --reject to record a rejection with a reason. Both commands append to the history.

To bind an approval to the exact record revision and the approver's key:

~~~sh
node <skill-dir>/bin/preflight.js --approve example-uncertain --by bob --key keys/bob.pem
node <skill-dir>/bin/preflight.js --check --task example-uncertain --trusted-approvers approvers.json
~~~

With --trusted-approvers every approval must be signed and the key must map to the same name.
`--policy policy.json` can tighten the number of required approvals; it can never relax them.

## The decision card

~~~text
Decision: <one sentence: what was decided, including what was rejected>
What this is: <one sentence>
Where it stands: <plain state sentence>; confidence <high|medium|low>; <plain approval sentence>; <plain impact sentence>
Why we say so: <first evidence item>; <n> open question(s) left: <the first one>
Done looks like: <what "done" looks like> (deliverable: <file>)
How to verify: run <a command someone else can run> — exit code 0 means it passes
When to stop: <stop or rollback condition>
Decided by: <name> · <date>
Review by: <review date> (check again when it expires)
~~~

The Decision and Decided by lines are emitted when the record has them; older/simple records still
show the seven core lines. The Where it stands line spells out state, confidence, approval and
impact as sentences instead of codes.

## Missing materials

If you know what you want but a contract, schema, or decision is missing, use state: missing.
The record requires needsHumanConfirmation: true and decidedBy; the command still prints the card,
but the record is a request for the missing input, not a claim that the task is ready.

## CI

Run the declared verification command from the record. If it fails, the record is stale: write a new
one before retrying. A record is evidence about a moment, not a permanent approval.

~~~sh
node <skill-dir>/bin/preflight.js --check --task <taskId> --run
~~~

The exit code is 0 only when the record exists, its hash matches, its card is present, its status is
executable, and the verification command passes.

## Reconcile declared vs. measured

~~~sh
node <skill-dir>/bin/preflight.js --reconcile issue-123
node <skill-dir>/bin/preflight.js --reconcile issue-123 --lang zh
~~~

The output puts the declared side (verification command, deliverable, who must approve) next to
the measured side (execution evidence, the deliverable's sha256 now, approvals, signoff, delivery)
and prints one of three verdicts: `aligned` (exit 0), `drifted` (exit 2) or `unmeasured`
(exit 2). Evidence that was not captured is never counted as a pass: run `--exec` / `--artifacts`
first and reconcile again. The command writes nothing and does not change the record schema.

## Evidence bundle

After the decision is approved, capture execution, artifacts and signoff, then bind them:

~~~sh
node <skill-dir>/bin/preflight.js --exec issue-123 --model deepseek-v3 --trace-id tr-abc
node <skill-dir>/bin/preflight.js --artifacts issue-123 --add dist
node <skill-dir>/bin/preflight.js --generate-key keys/reviewer.pem
node <skill-dir>/bin/preflight.js --signoff issue-123 --by alice --role reviewer --key keys/reviewer.pem
node <skill-dir>/bin/preflight.js --bundle issue-123
node <skill-dir>/bin/preflight.js --check --bundle issue-123 --require-signature --trusted-signers trusted.json
~~~

- execution.json has the command, exit code, stdout/stderr hashes, environment and optional model /
  prompt / trace metadata. Full logs require --keep-logs.
- artifacts.json has git HEAD/dirty, CI variables and a sha256 per artifact. --add accepts files or
  directories.
- signoff.json binds the decision, execution and artifact hashes. --key signs it with Ed25519.
- delivery.json links the four files and carries the chain tip. --check --bundle re-hashes
  everything, verifies artifacts, the history chain, the four-layer evidence chain, approval
  completeness, reviewBy expiry and the timing order.
- `--chain-tip <taskId>` prints the signoff layer tip; write it to an external ledger or a commit
  trailer if you want an anchor outside this machine.
- `--chain-key <pem>` signs each evidence layer as it is written; verification checks every layer
  signature it finds.
- Working tree: `--exec` and `--artifacts` refuse a dirty tree by default. Commit first, or pass
  `--allow-dirty` (explicitly marked; verification rejects dirty evidence unless it is also passed
  `--allow-dirty`).
- Retention: archives are pruned to the policy retention (default 20 per kind). `--prune <taskId>
  --dry-run` shows what would be removed; delivery-referenced archives are protected.
- Schema: `--migrate <taskId>` moves a 1.1/1.2 record to 1.3 and writes a `.bak-<from>` first.
- Security defaults: unsigned bundles are rejected; --require-signature requires a non-empty
  --trusted-signers entry name; --allow-untrusted is the explicit (warned) escape.

See [EVIDENCE.md](EVIDENCE.md) for the schema and the trust-level table.

## Design-partner trials (stage B)

~~~sh
node <skill-dir>/bin/stage-b.js issue-pack --out ./trial-pack
node <skill-dir>/bin/stage-b.js verify-trial ./trials/partner-001/my-task
node <skill-dir>/bin/stage-b.js report
node <skill-dir>/bin/stage-b.js readiness
~~~

`readiness` exits 0 (READY), 4 (BLOCKED_EXTERNAL: engineering checks pass but no signed partner
and/or no verified real trial), or 2 (NOT_READY). Exit 4 does not mean stage B has started.
