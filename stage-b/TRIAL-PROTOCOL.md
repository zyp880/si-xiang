# Trial protocol

## Definition

A **trial** is one real task, run by a design partner with this tool, whose evidence
bundle is returned and verified. It is not a demo, not a benchmark, and not a dry run.

## What the partner does

```bash
cd <their-project>
task-preflight --init
task-preflight --delegate task-preflight.example.json
# ... run the real work ...
task-preflight --exec <taskId>
task-preflight --artifacts <taskId> --add <artifact-path>
task-preflight --signoff <taskId> --by <name> --key <their-key.pem>
task-preflight --bundle <taskId>
```

Then return the whole project directory (including `.task-preflight/`,
`.wflow/data/four-symbol/` and the task record) plus `trial-plan.json`.

## What the verifier checks

| # | Check | Failure |
|:--:|:--|:--|
| 1 | `plan` — `trial-plan.json` exists and matches the plan schema | exit 2 |
| 2 | `real-task` — `taskId` is not a fixture name (`test`, `test1`, `fixture-…`, `demo-…`) | exit 2 |
| 3 | `record` — the decision record exists | exit 2 |
| 4 | `bundle` — hashes and links are consistent | exit 2 |
| 5 | `chain` — the four-layer chain and `chainTip` are consistent | exit 2 |
| 6 | `signature` — the signoff signature verifies (trust list optional) | exit 2 |
| 7 | `window` — execution and signoff fall inside the planned window | exit 2 |
| 8 | `signer-time` — the plan was signed before the work started | exit 2 |
| 9 | `dirty` — evidence is not from a dirty tree (unless explicitly accepted) | exit 2 |

On success the verifier writes `trial-result.json` next to the plan. The readiness gate
re-runs the verifier on every trial directory: a hand-written `trial-result.json` without a
bundle that re-verifies does **not** count.

## Honest limits

- The signature proves key possession, not identity.
- The chain is a local linear chain, not a public transparency log.
- A verified trial says "this evidence is internally consistent and was produced by the
  key holder" — it does not say "the task was valuable".

## Exit codes

| Code | Meaning |
|:--:|:--|
| 0 | trial verified |
| 2 | trial failed verification (see `errors`) |
| 3 | write failure |
