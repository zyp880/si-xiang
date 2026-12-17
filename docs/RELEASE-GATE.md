# Release gate

A package may be published only after all checks pass. The current status is **not submitted**.

Launch channel: this source repository / the skill-pack directory (`skills-pack/si-xiang`). npm publish is not the launch channel; if npm is used later, this same gate applies and check 10 must be re-run on the packed tarball.

| # | Check | Who | Status |
|:--:|:--|:--|:--|
| 1 | License is present and correct (Apache-2.0 for the free core) | engineering | ready |
| 2 | Package name is available and matches the entry | engineering | ready (verify at publish time) |
| 3 | No blocking issue is open | engineering | ready |
| 4 | Public wording is consistent with this repository's vocabulary | engineering | ready |
| 5 | Sources are traceable to the build | engineering | ready (manifest sourceHashes) |
| 6 | No internal term appears in a human-readable surface | engineering | ready (machine scan) |
| 7 | A named person signs off the release | **human** | **pending** |
| 8 | The free/paid boundary is stated | engineering + human | ready |
| 9 | The test suite passes (npm test → scripts/test.js) | engineering | ready |
| 10 | The npm tarball includes .wflow and the CLI runs from the unpacked tarball | engineering | ready (packed `files` includes `.wflow`; unpacked CLI smoke exit 0) |
| 11 | Execution, artifact, signoff and bundle tests pass | engineering | ready |
| 12 | Ed25519 generate/sign/verify round trip passes | engineering | ready |
| 13 | No private key or full execution log is packaged | engineering | ready (scan the tarball) |
| 14 | No private ledger (issue tracker, time log), defect database, scoring rules or governance tooling is packaged | engineering | ready (scan the tarball) |

Until checks 7 and 8 are signed, the package must not be published. A green build is not a release.

The decision record is a process aid, not a legal or compliance opinion. Do not market it as one.
