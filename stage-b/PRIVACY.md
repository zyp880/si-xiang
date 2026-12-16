# Privacy and data handling (trial kit)

## What the tool stores

- The decision record (`task`, `decision`, `worstCase`, evidence pointers).
- Execution output **sha256 + a truncated preview** (2,000 characters by default).
- Full logs only when `--keep-logs` is passed explicitly.
- Artifact paths and sha256, not artifact contents.
- Prompt: only its path and sha256 (`--prompt-file`), never the text.

## What the partner must avoid

- Do not put secrets or personal data in the task text, the decision, or the signoff
  comment.
- Do not pass `--keep-logs` for runs whose output contains credentials.
- Choose `dataBoundary: no-pii` only if that is actually true for the returned evidence.

## What the verifier does

The verifier reads the returned directory on the local machine and writes one
`trial-result.json`. It does not upload anything, does not call a network service, and
does not follow external links.

## Retention

Evidence archives are pruned to a small, configured number per kind. Recovered trial
directories are kept by the partner programme until the review is closed.
