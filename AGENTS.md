# si-xiang repository rules for agents

This file tells an AI coding agent how to work in this repository. It does not replace
[CONTRIBUTING.md](CONTRIBUTING.md) or [SECURITY.md](SECURITY.md).

## Ground rules

- The runtime makes no network calls and collects no telemetry. Do not add either.
- Records are written only under `--root` (default: the current directory), in
  `.task-preflight/` and `.wflow/data/four-symbol/`. The package directory is read-only;
  never write runtime artifacts into the package.
- Never commit private keys, customer data, personal data, or evidence containing them.
- Keep the CLI contract stable: entrypoint `bin/preflight.js`, bin aliases `decision-proof`,
  `task-preflight`, `si-xiang`, and exit codes 0 (success), 1 (usage error), 2 (invalid or
  unavailable record), 3 (write failed), 4 (human confirmation required).
- Keep `vocab.json` as the single source for public terms and labels. User-facing output must
  not contain internal identifiers.
- Public docs exist in English and, where present, in `docs/zh/`. Keep both in step.
- Update `docs/` and `CHANGELOG.md` when behavior, schemas, or exit codes change.
- Do not add a third-party dependency without recording its license text in
  `THIRD-PARTY-NOTICES` and updating `NOTICE`.

## Verification obligations

Run these before closing a change and report the actual results (never report a check you did
not run):

| Changed | Run before closing |
| --- | --- |
| Anything | `npm test` (runs `node scripts/test.js`) |
| CLI, record schema, evidence formats | `npm test` plus the relevant section in `docs/EVIDENCE.md` |
| `README*`, `docs/`, `SECURITY.md`, `CODE_OF_CONDUCT.md` | Read the diff for internal identifiers and broken links |
| Package contents or the `.wflow/` runtime | Rebuild the package from source, then rerun `npm test` and the clean-environment probe |
| License or repository metadata | Check `LICENSE`, `NOTICE`, `PATENTS`, `TRADEMARKS`, `THIRD-PARTY-NOTICES` against `docs/RELEASE-GATE.md` |

The release gate in [docs/RELEASE-GATE.md](docs/RELEASE-GATE.md) must be fully signed off before
any public release. A green build is not a release.
