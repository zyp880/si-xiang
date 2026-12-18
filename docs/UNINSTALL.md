# Uninstall

Uninstalling removes two separate things: the package directory and the records
you created with it. Do them in that order so you can still check records
between steps.

## 1. Remove the package directory

POSIX shells:

~~~sh
rm -rf .dsh/skills/si-xiang
~~~

Windows PowerShell:

~~~powershell
Remove-Item -Recurse -Force '.dsh\skills\si-xiang'
~~~

If you installed at user scope, remove the corresponding
`~/.dsh/skills/si-xiang` or `~/.claude/skills/si-xiang` directory.

If you installed through npm (only after an npm release), run
`npm uninstall -g si-xiang`.

## 2. Decide what to do with records

The CLI never writes into the package, so records are still under each
`--root` you used:

| Path | What it is |
|:--|:--|
| `.task-preflight/<taskId>.json` | Decision records |
| `.task-preflight/history/` | Append-only per-task history |
| `.task-preflight/evidence/` | Execution, artifact, signoff and delivery files |
| `.wflow/data/four-symbol/` | Runtime state for the decision-card renderer |

These are the evidence you may need for audit. Keep them, archive them, or
delete them deliberately:

~~~sh
rm -rf .task-preflight .wflow/data/four-symbol
~~~

If `.wflow/` contains nothing else in your project, remove the empty
directories as well:

~~~sh
rmdir .wflow/data/four-symbol .wflow/data .wflow 2>/dev/null || true
~~~

Deletion is permanent: no network copy exists and the tool keeps no backup.
Make sure no audit or review still depends on the records before deleting them.

## Check nothing is left

~~~sh
ls -la .task-preflight .wflow 2>/dev/null || echo "removed"
~~~

Keys you generated with `--generate-key` are stored wherever you put them
(for example `keys/reviewer.pem`); remove them yourself if they are no longer
needed.
