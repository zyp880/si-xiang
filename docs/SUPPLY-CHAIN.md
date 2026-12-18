# Supply chain

This page states what si-xiang does and does not guarantee about the software
you receive. It is not a compliance certification.

## What is in the package

- JavaScript source under `bin/`, `lib/`, `scripts/`, `stage-b/` and `test/`.
- The hidden `.wflow/` runtime directory: build artifacts generated at packaging
  time from the project source tree. Comments are stripped or rewritten;
  executable code is unchanged.
- `manifest.json`: the packaged file list with per-file digests and the
  `sourceHashes` records for generated files.
- `DECOUPLING.json`: the machine-readable statement that no internal tooling is
  referenced or bundled.

## Dependencies

- **Runtime:** none. The package uses only the Node.js standard library. There
  is no `dependencies` block, no `node_modules`, and no install-time postinstall
  script.
- **Test:** none (`node:test` only).
- **Network at runtime:** none. The CLI makes no network calls and collects no
  telemetry.
- **Third-party code:** none is bundled today. If any is ever added, its full
  license text must be recorded in `THIRD-PARTY-NOTICES` and `NOTICE` updated
  before release.

## Build reproducibility and integrity

- `manifest.json` records a sha256 digest for every packaged file; the packager
  compares the packaged files against the source tree (drift check) and fails
  on mismatch.
- `sourceHashes` records the source path and digest of each generated file.
- The clean-environment probe (`node test/clean-env-probe.js`) copies the
  package to a fresh directory and runs three positive probes (help, dry-run
  delegate, real delegate + check) plus one negative control (empty check exits
  2), proving the package is self-contained and fails honestly on an empty face.

**Honest limit:** checksums in `manifest.json` prove integrity *as packaged*.
They are not a detached signature and not a cryptographic attestation of who
built the package. Whoever can rewrite the package can rewrite the manifest.

## Signing and verification at runtime

- Bundles produced by the CLI (`--bundle`) are unsigned by default and are
  **rejected** by `--check --bundle` unless a signature exists.
- Signing uses Ed25519. With `--require-signature --trusted-signers <file>`, the
  verifier accepts only signers named in your trust list. The trust list must
  be distributed out of band.
- The content hash and chains detect silent edits; they are not identity
  proofs. A signature proves a private-key holder signed; it does not prove
  legal identity.
- Artifact hashes prove integrity at capture time, not build provenance.

## CI and dependency update automation

- `.github/workflows/ci.yml` runs the test suite on a clean runner and pins
  every GitHub Action by full commit SHA (with the release tag in a comment).
- `.github/dependabot.yml` proposes GitHub Actions updates weekly (limit 3);
  proposed bumps must keep the SHA pin.
- CI runs with `permissions: contents: read` and uploads nothing.

## Verifying a copy you received

~~~sh
node test/clean-env-probe.js
node scripts/verify-manifest.js
npm test
~~~

All three run offline. The probe verifies the package is self-contained (three
positive probes plus one negative control); `scripts/verify-manifest.js` checks
that the files in an installed package match its `manifest.json` (it is only
meaningful in a built package that ships `manifest.json`); the test suite
verifies the CLI contract. None of them proves the package came from the
canonical repository; compare the manifest digests with the release record
published alongside the release.

## Out of scope

- SLSA levels, in-toto attestations, sigstore/cosign signing and transparency
  logs are **not** implemented. Do not describe the package as compliant with
  them.
- Certificate transparency, OIDC identity or revocation for signoff keys.
