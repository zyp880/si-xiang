# Security and data handling

- **Local first**: the command writes only under the directory given by --root (default: the
  current directory), a temporary file under the OS temp directory, and the runtime's capture file.
  It makes no network calls.
- **Minimal fields**: the record stores a task sentence, the decision, the decision fields, the
  verification command and the evidence references you provide. Do not paste secrets, customer data,
  or full prompts into task, decision, or evidence.
- **Redaction**: if a record must contain a sensitive reference, store a ticket id or a path, not
  the content. A commit hash or a quote is usually enough.
- **History**: every write appends a line to .task-preflight/history/<taskId>.jsonl. The history
  contains the revision, timestamp, status, contentHash and previousHash. It does not duplicate the
  record body. --check verifies the chain (a deleted middle line, a truncated tail, or a rewritten
  record is an error; a missing history file is an error, not "no evidence"). Delete the history
  directory together with the record if you need to remove a task.
- **Integrity**: the record carries a contentHash over its canonical JSON. --check fails if the hash
  no longer matches; writing over, approving, rejecting or executing a tampered record is refused.
  This detects silent edits, not identity.
- **Approval**: --approve refuses self-approval (approver = decidedBy) and duplicate approver ids;
  a `dual` record needs two distinct approvers (optionally two distinct keys). --check re-verifies
  all of that, plus `approvedAt >= decidedAt` and `reviewBy` expiry.
- **Execution**: --exec refuses a tampered record, a pending/rejected record, missing approval, or
  a decision/approval timestamp in the future. The command runs only after those checks pass.
- **Signatures**: an unsigned bundle is rejected by default; `--require-signature` also requires
  `--trusted-signers`; unnamed allowlist entries are refused. `--allow-untrusted` is the only
  explicit escape and is reported as a warning.
- **Deletion**: remove .task-preflight/<taskId>.json, .task-preflight/history/<taskId>.jsonl,
  .task-preflight/evidence/<taskId>/, and .wflow/data/four-symbol/<taskId>.json. The tool does not
  keep a second copy elsewhere.
- **Evidence directory**: .task-preflight/evidence/<taskId>/ contains execution previews (first
  2000 characters of stdout/stderr), artifact paths and hashes, signoff records and delivery.json.
  Previews can contain customer data. Full logs are written only with --keep-logs; treat them as
  sensitive artifacts.
- **Private keys**: --generate-key writes a PKCS#8 PEM private key outside the repository (mode 600
  on Unix) and a .pub public key. Only the public key, fingerprint and signature are stored in the
  signoff record. Never commit the private key.
- **Signatures and trust**: a valid Ed25519 signature proves possession of the private key, not legal
  identity. --trusted-signers is a local fingerprint allowlist; an IdP/SSO integration is a separate
  layer. `--trusted-approvers` requires every approval to be signed and mapped to the same name.
- **Working tree**: --exec and --artifacts refuse a dirty tree by default (evidence must describe a
  reproducible tree). `--allow-dirty` is explicit and marked; verification rejects dirty evidence
  unless `--allow-dirty` is passed to it as well.
- **Layer chain**: execution → artifacts → signoff form a linear chain; signing refuses a broken
  chain, and verification checks every layer tip and every layer signature that is present.
- **Single writer**: record/evidence writes take a per-project lock (atomic mkdir + stale takeover).
  A second writer fails closed instead of interleaving.
- **Stage B**: `stage-b readiness` exit 4 means the engineering half is ready and the external
  facts (signed partner, verified real trial) are missing. It does not mean distribution started.
- **--check --run executes commands**: it runs verification.command from the record with the shell.
  Only run it on records you trust, exactly as you would treat a script in a pull request.
- **No telemetry**: no usage data is collected.

Report a security issue privately to the maintainers; do not open a public issue with a working
exploit.
