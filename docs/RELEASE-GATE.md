# Release gate

A package may be published only after all checks pass. The current status is **v1.4.1 released** (first public availability date: 2026-12-19, recorded in NOTICE; v1.4.0 was released 2026-12-18).

Launch channel: this source repository / the skill-pack directory (`skills-pack/si-xiang`). npm publish is not the launch channel; if npm is used later, this same gate applies and check 10 must be re-run on the packed tarball.

| # | Check | Who | Status |
|:--:|:--|:--|:--|
| 1 | License is present and correct — `FSL-1.1-MIT` (Functional Source License, v1.1, MIT Future License); LICENSE, NOTICE, package.json and the directory drafts agree | engineering | ready |
| 2 | Package name is available and matches the entry | engineering | ready (verify at publish time) |
| 3 | No blocking issue is open | engineering | ready |
| 4 | Public wording is consistent with this repository's vocabulary | engineering | ready |
| 5 | Sources are traceable to the build | engineering | ready (manifest sourceHashes) |
| 6 | No internal term appears in a human-readable surface | engineering | ready (machine scan) |
| 7 | A named person signs off the release | **human** | signed — qingfengxiyu (2026-12-19) |
| 8 | The free/paid boundary is stated | engineering + human | ready |
| 9 | The test suite passes (npm test → scripts/test.js) | engineering | ready |
| 10 | The npm tarball includes .wflow and the CLI runs from the unpacked tarball | engineering | ready (packed `files` includes `.wflow`; unpacked CLI smoke exit 0) |
| 11 | Execution, artifact, signoff and bundle tests pass | engineering | ready |
| 12 | Ed25519 generate/sign/verify round trip passes | engineering | ready |
| 13 | No private key or full execution log is packaged | engineering | ready (scan the tarball) |
| 14 | No private ledger (issue tracker, time log), defect database, scoring rules or governance tooling is packaged | engineering | ready (scan the tarball) |
| 15 | Legal metadata is complete and has no unresolved placeholder: NOTICE carries product, canonical repository, license, license identifier, copyright holder, copyright year, and one `First public availability date for v<version>: <YYYY-MM-DD>` line per released version; PATENTS, TRADEMARKS and THIRD-PARTY-NOTICES are present; PATENTS and TRADEMARKS carry a "Legal review required" statement | **engineering + human** | ready (v1.4.1 date: 2026-12-19; v1.4.0 date: 2026-12-18) |
| 16 | Community and repository files are present: CODE_OF_CONDUCT.md (with machine-readable `Report contact:` — a monitored confidential email — and `Responders:` — at least two names, comma-separated; filled before public release), CONTRIBUTING.md (contributor rights, inbound terms, license statement), SECURITY.md (private vulnerability reporting route), AGENTS.md, CHANGELOG.md, .gitattributes, .gitignore, .github/workflows/ci.yml (actions pinned by commit SHA), .github/PULL_REQUEST_TEMPLATE.md, .github/dependabot.yml | engineering | ready (conduct contact and responder names filled) |
| 17 | Public documentation is complete: INSTALL, UPGRADING, ROLLBACK, UNINSTALL, TROUBLESHOOTING, SUPPLY-CHAIN, QUICKSTART, BOUNDARY, EVIDENCE, SECURITY, THREAT-MODEL, RELEASE-GATE in `docs/`, with Chinese counterparts where `docs/zh/` exists; README lists them in English and Chinese; every link resolves | engineering | ready |
| 18 | Decoupling is machine-verified: DECOUPLING.json reports `decoupled: true` with an empty surface/comment/coupling hit list over the packaged files; no packaged file references the packaging or project-layout paths | engineering | ready (build-time scan) |
| 19 | Machine release gate `open-release-gate` passes on the packaged directory (checks 1, 13–18 mechanically) | engineering | ready |

All checks are signed for v1.4.1 (sign-off: qingfengxiyu, 2026-12-19). A green build is not a release.

The release gate is a blocking gate: any failed check rejects the release; the only exception is a written ruling by the release owner recorded in the project register.

The decision record is a process aid, not a legal or compliance opinion. Do not market it as one.
