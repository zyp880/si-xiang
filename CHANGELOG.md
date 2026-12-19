# Changelog

All notable public changes to si-xiang are documented in this file.

## v1.4.1 (public release 2026-12-19)

Sanitized repackaging release (first public availability date: 2026-12-19; see NOTICE).
No functional changes. The hidden `.wflow/` runtime copies shipped in the package
no longer contain comments or internal identifiers: comments are removed, string
literals are rewritten to public wording, and the runtime schema drops internal
annotation keys. The packaging audit file (`DECOUPLING.json`) records a calendar
date and uses a neutral key name. This release replaces the v1.4.0 package
artifacts; v1.4.0 keeps its own first public availability date.

## v1.4.0 (public release 2026-12-18)

First public release (first public availability date: 2026-12-18; see NOTICE).
The P1 layer is included: dirty-tree capture is fail-closed, the four evidence
layers form a verifiable chain with a chain tip, approvals can be key-bound
(`--trusted-approvers`), policy can tighten approvals, evidence retention and
`--migrate` are explicit, and a design-partner trial kit (`stage-b`) reports
READY / BLOCKED_EXTERNAL / NOT_READY.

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
