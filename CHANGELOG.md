# Changelog

All notable public changes to si-xiang are documented in this file.

## Unreleased

- Switched the license from Apache-2.0 to the Functional Source License,
  Version 1.1, MIT Future License (FSL-1.1-MIT, SPDX identifier
  `FSL-1.1-MIT`). The license permits any non-Competing Use, including
  internal use, non-commercial education, non-commercial research, and
  professional services; it converts to the MIT license on the second
  anniversary of each version's first public availability date (recorded in
  `NOTICE`).
- Added the community and repository files required before public release:
  `CODE_OF_CONDUCT.md`, `CONTRIBUTING.md`, `SECURITY.md`, `PATENTS`,
  `TRADEMARKS`, `THIRD-PARTY-NOTICES`, `AGENTS.md`, `.gitattributes`,
  `.gitignore`, and GitHub workflow / pull-request / dependabot files.
- Moved the CI workflow from `ci/github-actions.yml` to `.github/workflows/ci.yml`
  so the hosting platform runs it, with actions pinned by commit SHA.
- Extended the English and Chinese documentation ([docs/](docs/)) with install,
  upgrading, rollback, uninstall, troubleshooting, supply-chain and threat-model
  pages.

## v1.4.0

- Added the P1 layer: dirty-tree capture is fail-closed, the four evidence
  layers form a verifiable chain with a chain tip, approvals can be key-bound
  (`--trusted-approvers`), policy can tighten approvals, evidence retention and
  `--migrate` are explicit, and a design-partner trial kit (`stage-b`) reports
  READY / BLOCKED_EXTERNAL / NOT_READY.

## v1.3.0

- Hardened the evidence chain: `--exec` verifies the record before running,
  `--approve` refuses tampered records and self-approval, the history chain is
  verified, timing and `reviewBy` are enforced, and signatures are fail-closed
  (unsigned bundles are rejected).

## v1.2.0

- Added execution, artifact and signoff evidence, Ed25519 signing, and a
  delivery bundle.

## v1.1.0

- Added a `decision` field, assumptions / alternatives / constraints,
  `decidedBy` / `approvedBy`, content hash and append-only history, a public
  `--check`, and Chinese output.
