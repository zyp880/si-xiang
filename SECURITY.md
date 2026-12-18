# Security Policy

## Supported versions

Security fixes are evaluated for the latest released si-xiang version and the current default
branch. Older snapshots are not maintained as separate security lines unless a release notice
says otherwise.

## Reporting a vulnerability

Use GitHub private vulnerability reporting on the canonical repository
(https://github.com/zyp880/si-xiang → Security → Report a vulnerability). As a backup, you may
email 326624494@qq.com. The canonical repository URL is also recorded in [NOTICE](NOTICE). Do
not disclose an exploitable vulnerability, credential, private
endpoint, proprietary source, or personal data in a public issue. If private reporting is
temporarily unavailable, open a public issue containing only a request for a confidential contact;
do not include sensitive details.

A useful report includes:

- affected version, commit, operating system, and Node.js version;
- the affected boundary, such as record hash checking, approval checks, history chain, signing,
  evidence retention, file paths under `--root`, or CLI parsing;
- minimal reproduction steps and expected impact;
- whether the issue is public or actively exploited;
- evidence with secrets and personal data removed.

Maintainers will acknowledge the report, assess affected versions, coordinate remediation and
disclosure, and publish guidance when disclosure is safe.

## Security boundaries

- Local first: the command writes only under the directory given by `--root`, a temporary file
  under the OS temp directory, and the runtime's capture file. It makes no network calls and
  collects no telemetry.
- The record stores a task sentence, decision fields, verification command, and evidence
  references. Do not paste secrets, customer data, or full prompts into records.
- `contentHash` detects silent edits; it is not a signature. Ed25519 signatures prove possession
  of a private key, not legal identity.
- Unsigned bundles are rejected by default; `--allow-untrusted` is the only explicit escape and
  is warned. `--check --run` executes the command stored in a record: only run it on records you
  trust, as you would treat a script in a pull request.
- No third-party runtime dependencies are bundled; the runtime uses only the Node.js standard
  library. Dependency and vulnerability findings, if any are introduced, require reachability and
  impact review.
- Checksums establish artifact integrity at capture time, not build provenance or publisher
  identity.

See [docs/SECURITY.md](docs/SECURITY.md) for the full data-handling notes and
[docs/THREAT-MODEL.md](docs/THREAT-MODEL.md) for the threat model.
