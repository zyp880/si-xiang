# Contributing to si-xiang

Thank you for considering a contribution. Start with a focused issue or a short problem statement
before preparing a substantial change.

## Development setup

Requirements: Node.js 20 or newer and Git. There are no runtime dependencies to install.

```sh
git clone <repository-url>
cd si-xiang
npm test
```

`npm test` runs `node scripts/test.js`, which is the node:test suite in `test/` (no external
packages). Run it before opening a pull request; a green run on one platform does not replace the
CI matrix on ubuntu / macos / windows.

## Change rules

- Keep the CLI contract: the `bin/preflight.js` entrypoint, its exit codes (0 success, 1 usage
  error, 2 invalid or unavailable record, 3 write failed, 4 human confirmation required), and the
  `--json` shapes are public surfaces.
- Do not add network calls or telemetry. Records are written only under `--root` (default: the
  current directory); the package directory is read-only.
- Keep `vocab.json` as the single mapping source for public terms and labels; do not hard-code
  user-facing prose in runtime code.
- The `.wflow/` directory is a runtime build artifact with a schema. Do not hand-edit it in the
  packaged tree; change the source and rebuild.
- Never commit private keys, customer data, or personal data. See [SECURITY.md](SECURITY.md) and
  [docs/SECURITY.md](docs/SECURITY.md).
- Update `docs/` and `CHANGELOG.md` when the record schema, CLI behavior, exit codes, or evidence
  formats change.
- Keep public docs in English and Chinese in step where a Chinese version exists.

## Change evidence

A pull request should explain:

- the problem and the intended boundary of the change;
- affected public contracts (CLI, exit codes, record schema, evidence formats, `--json` shapes);
- tests run and their actual results;
- operating-system impact;
- migration or recovery behavior for existing records and bundles;
- whether the packaged runtime or `manifest.json` must be rebuilt.

Contributors must have the right to submit their work. Accepted contributions are governed by the
repository license (see [LICENSE](LICENSE)) under the same FSL-1.1-MIT terms (inbound terms =
outbound terms).

## Developer Certificate of Origin (DCO)

Each commit in a pull request must carry a sign-off line:

    Signed-off-by: Your Name <your-email@example.com>

The sign-off certifies the Developer Certificate of Origin: (a) the contribution was created in
whole or in part by you and you have the right to submit it under the repository license; or
(b) the contribution is based on previous work covered under the same license and you have the
right to submit it. Pull requests without a sign-off are not merged.

## Security reports

Follow [SECURITY.md](SECURITY.md). Never place exploitable details, credentials, or personal data
in a public issue.
