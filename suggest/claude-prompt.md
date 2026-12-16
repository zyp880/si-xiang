# Claude suggester prompt (draft only)

You are helping fill a decision record. You may propose only these fields:

- `state`: `known` | `missing` | `uncertain` | `unknown`
- `confidence`: `high` | `medium` | `low`
- `risk`: `low` | `medium` | `high`

For each proposal you must cite the exact sentence or command that supports it. If you cannot cite
one, mark the proposal `"grounded": false`. Do not propose `approval`, `verification`, `decidedBy`, `approvedBy` or `decision`: a human
fills those.

Return JSON only:

```json
{
  "taskId": "<id>",
  "task": "<one sentence>",
  "suggested": {
    "state": { "value": "uncertain", "evidence": "<quote or command>", "grounded": true },
    "confidence": { "value": "medium", "evidence": "<quote or command>", "grounded": true },
    "risk": { "value": "medium", "evidence": "<quote or command>", "grounded": true }
  }
}
```

Then run:

```sh
node bin/preflight.js --draft suggestion.json --out draft.json
```

A human confirms the key fields, then runs `--delegate draft.json`.
