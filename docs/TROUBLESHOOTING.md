# Troubleshooting

## Exit codes

| Exit | Meaning | Typical cause |
|:--:|:--|:--|
| 0 | Success; record valid; check passed | — |
| 1 | Usage error | Unknown flag, missing argument, missing input file |
| 2 | Invalid or unavailable record; check failed; bundled evidence failed verification | Missing record, hash mismatch, schema violation, unsigned bundle rejected, dirty-tree evidence rejected, `.wflow/` runtime missing |
| 3 | Write failed | Permission denied, path not writable, existing record with a mismatched hash refuses overwrite |
| 4 | Human confirmation required | `state=unknown`, pending approval (single/dual without `approvedBy`), confirm/approve step required |

## The CLI cannot find the runtime (exit 2)

The package's hidden `.wflow/` directory was not copied. On Unix, `cp -R
si-xiang/*` skips dot-directories; use `cp -R ./si-xiang/. <dest>/`. On Windows,
avoid wildcard globs; use `Copy-Item -Recurse -Force`. See
[INSTALL.md](INSTALL.md).

## "This record is already approved / pending" (exit 4)

A record with `approval: single` or `dual` and no `approvedBy` is pending. It is
not a failure; record the approval:

~~~sh
node bin/preflight.js --approve <taskId> --by <name> --evidence <ref>
~~~

If the record was tampered with (content hash mismatch), `--approve` refuses it
(exit 2). Restore the record from history or re-create it; do not hand-edit.

## My bundle is rejected as unsigned (exit 2)

Signing is fail-closed by default: unsigned bundles are rejected. Either sign
the signoff with `--key` and verify with `--require-signature
--trusted-signers <file>`, or use the explicit escape `--allow-untrusted`
(which prints a warning and should be used only for local drafts).

~~~sh
node bin/preflight.js --generate-key keys/reviewer.pem
node bin/preflight.js --signoff <taskId> --by <name> --key keys/reviewer.pem
node bin/preflight.js --bundle <taskId>
node bin/preflight.js --check --bundle <taskId> --require-signature --trusted-signers trusted.json
~~~

## Dirty working tree evidence is rejected

Dirty-tree capture is fail-closed. Commit or clean the tree, or accept the dirty
state explicitly with `--allow-dirty`; the evidence is then marked and
`--check` reports it. See [EVIDENCE.md](EVIDENCE.md).

## `--check --run` ran something unexpected

`--check --run` executes the `verification.command` stored in the record. Treat
it like running a script from a pull request: only run it on records you trust.

## Timeouts, reviewBy expiry, or timing order failures

`--check --bundle` enforces `decision ≤ approval ≤ execution ≤ signoff` and
`reviewBy` expiry. If a record expired, re-review it and create a new dated
record; do not edit dates in place, because the content hash will fail.

## Node.js version

The CLI requires Node.js >= 18. On older Node it fails at startup; upgrade
Node.js.

## Records were written into the wrong directory

Records go under `--root` (default: the current directory). Pass `--root <dir>`
explicitly, or run the command from the project directory you intend.

## Reporting a bug or vulnerability

- Bugs and usage questions: open a public issue on the canonical repository once
  it is published. Do not paste secrets, private keys or personal data.
- Security problems: follow [SECURITY.md](../SECURITY.md) — use GitHub's
  private vulnerability reporting, not a public issue.
