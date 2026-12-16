# Examples

Four records are runnable; three produce a final record, one exits 4:

| File | State | What it shows |
|:--|:--|:--|
| `task-known.json` | known | A task with a template and a verification command |
| `task-uncertain.json` | uncertain | Two competing readings; human confirmation required |
| `task-missing.json` | missing | The goal is clear but a contract is absent |
| `task-out-of-scope.json` | unknown | The correct outcome is exit 4 and no record |

Run one from the package directory:

```sh
node bin/preflight.js --delegate examples/task-known.json
```

The `verification.command` fields use `bin/preflight.js` relative to the package directory. When
this bundle is installed elsewhere, replace that prefix with the absolute skill directory. The
`approvedBy` values in the uncertain/missing examples are placeholders; replace them with real
names before using the records as evidence.

The out-of-scope record is expected to fail:

```sh
node bin/preflight.js --delegate examples/task-out-of-scope.json   # exit 4
```
