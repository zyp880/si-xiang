<!--
The change-evidence checklist from CONTRIBUTING.md is inlined here so a reviewer
can check it on one screen. Fill in public-contract and recovery changes
honestly; if you are unsure, say so.
-->

## What changes and why

<!-- The problem and the intended boundary; do not just write "fix bug". -->

## Affected public contracts

- [ ] No public contract changes
- [ ] CLI entrypoint, bin aliases, flags, or exit codes
- [ ] Record schema or evidence formats
- [ ] `--json` output shapes
- [ ] Packaged runtime (`.wflow/`) or `manifest.json`

Compatibility impact: <!-- how old records, old bundles and old hosts behave -->

## Verification

<!-- Gates actually run and their real results, not plans. -->

- [ ] `npm test`
- [ ] Clean-environment probe (`node test/clean-env-probe.js`)
- [ ] Other:

## Operating system impact

<!-- Linux / macOS / Windows; state if path handling or shell behavior changed -->

## Migration and recovery

<!-- For record or evidence changes: how old data is read, how to recover -->

## Community and security

- [ ] No secrets, private keys, or personal data are included
- [ ] Public docs updated (English and Chinese where a Chinese version exists)
- [ ] `CHANGELOG.md` updated
