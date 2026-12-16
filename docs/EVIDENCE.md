# Evidence: execution, artifacts, signoff and bundle

Chinese: [zh/EVIDENCE.md](zh/EVIDENCE.md).

The decision record answers "what did we decide and who approved it". The evidence layer answers
three separate questions:

| Layer | Question | File |
|:--|:--|:--|
| execution | What command ran, with what exit code, output and environment? | evidence/<taskId>/execution.json |
| artifacts | What was delivered, from which commit, with which hashes? | evidence/<taskId>/artifacts.json |
| signoff | Who signed which decision, execution and artifact hash? | evidence/<taskId>/signoff.json |
| bundle | Are the four files the same version? | evidence/<taskId>/delivery.json |

Each file has its own contentHash. delivery.json links the four layers and has a bundleHash. The
decision record stays narrow; the evidence layer is optional and composable.

## 1. Execution evidence

~~~sh
node bin/preflight.js --exec issue-123
node bin/preflight.js --exec issue-123 --keep-logs \
  --model deepseek-v3 --prompt-file prompts/issue-123.md \
  --trace-id tr-abc --eval-id eval-42
~~~

The command is the record's verification.command. The execution record contains:

- command, cwd, startedAt, endedAt, durationMs, exitCode, signal, timedOut
- stdout/stderr sha256, byte count, and a 2000-character preview
- environment: node, platform, arch, OS release, cwd, known CI variables
- model name, prompt path + sha256, traceId, evalId (all self-reported by the caller)
- logs: null by default; with --keep-logs, full stdout/stderr files are written next to the record

Default logs are not stored; only hashes and a preview. Use --keep-logs when the output is safe to
keep. The model/prompt fields are only as trustworthy as the harness that passes them: the CLI
cannot observe which model produced a patch. If the harness does not pass them, they stay null.

Before anything runs, `--exec` verifies the decision record:

- `contentHash` must match the stored record (a record edited outside the tool is refused);
- status must be `recorded` or `approved` (`pending_approval` → exit 4, `rejected` → exit 2);
- `single`/`dual` approval must have enough distinct approvers (`approvals[]`);
- `decidedAt`/`approvedAt` must not be in the future ("decide first, then execute").

Exit code is 0 when the command exits 0; 2 when it fails or the record is untrustworthy (the
execution record is only written for a genuine run); 4 when the decision is pending approval.

## 2. Artifact evidence

~~~sh
node bin/preflight.js --artifacts issue-123
node bin/preflight.js --artifacts issue-123 --add dist --add reports/export.xml
~~~

The artifact record contains:

- files: path, size, sha256 (directories are walked recursively; .git, .task-preflight,
  node_modules and .wflow are skipped)
- git: HEAD commit, branch, dirty flag, porcelain status hash (or available:false)
- ci: known CI variables (GITHUB_RUN_ID, GITLAB_CI, BUILD_BUILDID, ...)
- filesHash and contentHash

Limits: 5000 files / 200 MB per capture. Artifacts outside the project root are refused.

Local hashes prove integrity at capture time. They do not prove the artifact was built from that
commit by that CI job. That provenance proof belongs to CI attestation (SLSA/in-toto/cosign).

## 3. Signoff evidence

~~~sh
node bin/preflight.js --generate-key keys/reviewer.pem
node bin/preflight.js --signoff issue-123 --by alice --role reviewer \
  --comment "approved for release" --key keys/reviewer.pem --evidence pr-42
~~~

The signoff record binds:

- decisionHash: the decision record contentHash
- executionHash: the execution record contentHash
- artifactManifestHash: the artifacts record contentHash
- by, role, at, comment, evidenceRefs

With --key, the record is signed with Ed25519 over the canonical signoff payload (without the
signature and contentHash). The signature embeds the public key and a sha256 key fingerprint.
Without --key the record is written unsigned; bundle verification rejects unsigned bundles by
default (see §4).

Key management is local: the private key stays outside the repository; only the public key,
fingerprint and signature are stored. --generate-key writes a PKCS#8 PEM private key and a
.pub public key, and refuses to overwrite without --force.

### Trusted signers

~~~json
{
  "sha256:abc...": { "name": "alice", "role": "reviewer" },
  "sha256:def...": { "name": "bob", "role": "release-manager" }
}
~~~

~~~sh
node bin/preflight.js --check --bundle issue-123 --require-signature --trusted-signers trusted.json
~~~

`--require-signature` is fail-closed: it requires both a signature **and** `--trusted-signers`.
Without the list it exits 2 (not a warning). With the list, the key fingerprint must be present,
the entry must have a non-empty `name`, and `signoff.by` must match that name. The only escape is
the explicit `--allow-untrusted`, which records a warning in the verification result.

A valid signature without any allowlist is reported as cryptographically valid but untrusted
(warning only, unless `--require-signature` is set). This is a local allowlist, not an identity
provider.

## 4. Bundle

~~~sh
node bin/preflight.js --bundle issue-123
node bin/preflight.js --check --bundle issue-123
node bin/preflight.js --sign-bundle issue-123 --key keys/reviewer.pem
node bin/preflight.js --verify-bundle issue-123 --require-signature --trusted-signers trusted.json
~~~

delivery.json:

~~~json
{
  "bundleVersion": "1.0",
  "taskId": "issue-123",
  "decision":  { "path": ".task-preflight/issue-123.json", "contentHash": "sha256:..." },
  "execution": { "path": ".task-preflight/evidence/issue-123/execution.json", "contentHash": "sha256:..." },
  "artifacts": { "path": ".task-preflight/evidence/issue-123/artifacts.json", "contentHash": "sha256:..." },
  "signoff":   { "path": ".task-preflight/evidence/issue-123/signoff.json", "contentHash": "sha256:..." },
  "chainTip": "sha256:...",
  "git": { "available": true, "commit": "...", "dirty": false, "statusSha256": "sha256:..." },
  "bundleHash": "sha256:...",
  "bundleSignature": { "scheme": "ed25519", "keyFingerprint": "sha256:...", "publicKey": "...", "value": "...", "signedAt": "..." }
}
~~~

--check --bundle verifies:

- bundleHash over the four links
- each link's contentHash and each file's own contentHash
- the decision record via the public check (schema, record hash, card, status, approval)
- execution exit code 0 unless --allow-failed
- every artifact file still exists and its sha256 matches
- signoff payload hashes match decision/execution/artifacts
- signoff signature and optional bundle signature
- trusted signer allowlist when supplied (unnamed entries are refused)
- the decision record's append-only `history` chain (broken/middle-deleted/truncated ⇒ error)
- `reviewBy` expiry (unless `--allow-expired`, which is marked in the checks)
- timing: `decidedAt ≤ approvedAt ≤ execution.startedAt ≤ signoff.at`
- unsigned bundles are **rejected by default**; `--allow-untrusted` accepts them explicitly
- `--require-signature` without `--trusted-signers` is an error (unless `--allow-untrusted`)
- the four-layer `layerChain` (decision → execution → artifacts → signoff) and its `chainTip`
- every layer signature that is present (written with `--chain-key`)
- dirty evidence is rejected unless `--allow-dirty` is passed explicitly

## 4.1 Layer chain, retention and migration

- Each of execution/artifacts/signoff carries `layerChain`:
  `{sequence, kind, previous, layerTip, signature?}`. `layerTip` is a hash over
  `{kind, contentHash, previous, sequence}`.
- `createSignoff` refuses to sign when the chain is broken (e.g. artifacts were captured before
  execution, or an execution layer was replaced after artifacts were captured).
- Archives are pruned to the policy retention per kind (default 20 per kind, `policy.json`
  `retention`); archives referenced by a `delivery*.json` are protected. `--prune <taskId>
  [--keep N] [--dry-run]` is the explicit command.
- `--migrate <taskId>` moves a 1.1/1.2 record to 1.3 (adds optional `source`/`policyRef`), writes
  `*.bak-<from>` first and appends one history line.
- `policy.json` (`--policy <file>`) may tighten the approval truth table and set retention; unknown
  keys and any relaxation are rejected.

## 4.2 Design-partner trials

`stage-b verify-trial <dir>` re-verifies a returned bundle, checks the trial plan schema, rejects
fixture-looking task ids, checks the planned window and signer time, and writes `trial-result.json`.
`stage-b readiness` re-runs the verifier on every trial directory — a hand-written result file
without a re-verifiable bundle does not count — and reports READY (0), BLOCKED_EXTERNAL (4) or
NOT_READY (2). The external half (a partner, a verified real trial) can only be produced by an
actual partner; the gate can verify self-consistency, not that the task was real.

## 4.3 Reconcile

`--reconcile <taskId>` compares the record's declaration (verification command, artifact path,
required approvals) with what was actually captured (execution.json, artifacts.json re-hashed
now, approvals, signoff.json, delivery.json). It is read-only and never edits the record. Verdicts:
`aligned` (exit 0), `drifted` (exit 2), `unmeasured` (exit 2 — evidence not captured yet is never
a pass). A missing record or a tampered contentHash fails closed with exit 2.

## 5. Trust levels

| Level | What you have | What it proves |
|:--|:--|:--|
| recorded | local JSON + contentHash | files were written and not edited since |
| verified | re-hashed artifacts, re-run command, signature check | integrity and key possession at check time |
| attested | CI identity, IdP, TSA, transparency log | who/what built and signed, in an external trust anchor |

si-xiang implements recorded and verified. Attested requires external systems; adapters can call
cosign, in-toto, an OIDC provider or a TSA, but those are not bundled. The bundled
`lib/adapters/otel.js` is **reference-only**: it shapes trace/eval metadata for a harness, imports
no OpenTelemetry package, exports nothing over the network and writes no record.

## 6. Privacy

- Default execution logs are hashes + a 2000-character preview; full logs require --keep-logs.
- Prompt files are hashed, never copied into the evidence directory.
- Private keys are never written into the repository; only public keys and signatures are stored.
- Evidence can contain customer data in previews; treat the evidence directory like any other
  artifact and apply your normal secret/PII rules.

## 7. Limits

- A hash detects edits; it is not a signature.
- The local history chain detects truncation and broken links inside one workspace; it is not an
  external transparency log (a whole-file replacement can be re-hashed). Anchor the chain tip in
  git/CI or a TSA if you need to resist that.
- A signature proves a private-key holder signed; it is not an identity proof.
- Execution evidence records what a command did, not why a model chose it. Trace/eval integration
  is a harness responsibility.
- Artifact hashes do not prove build provenance; CI attestation is a separate layer.
- The public check does not deeply validate the internal card schema; it links and hashes it.
