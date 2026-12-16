# Codex suggester prompt (draft only)

Read the task description and the repository context. Propose only `state`, `confidence` and
`risk`. Every proposal must include an `evidence` string: a quoted line, a file path with a
line number, or an executable command. If no evidence exists, set `"grounded": false`.

Rules:

- `known`: the task has a template, a prior record, or a concrete contract to follow.
- `missing`: the goal is clear but a schema, contract, or decision is absent.
- `uncertain`: the requirement is vague, or two readings compete.
- `unknown`: the task is outside the tool's boundary (for example, inferring unstated intent).

Never propose `approval`, `verification`, `decidedBy`, `approvedBy` or `decision`. Return the same JSON shape as
`suggest/claude-prompt.md`.
