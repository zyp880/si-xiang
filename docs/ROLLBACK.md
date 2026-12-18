# Rollback

## When to roll back

- The upgraded CLI fails to check existing records (exit 2).
- A new version changes an exit code or `--json` shape your automation depends
  on.
- You need the previous behavior for a reproducible audit.

## How to roll back the package

Keep the previous package copy before upgrading (see [UPGRADING.md](UPGRADING.md)).
Rollback = put that copy back:

POSIX shells:

~~~sh
rm -rf .dsh/skills/si-xiang && mkdir -p .dsh/skills/si-xiang && \
  cp -R ./si-xiang-previous/. .dsh/skills/si-xiang/
~~~

Windows PowerShell:

~~~powershell
$src = '.\si-xiang-previous'
$dst = '.dsh\skills\si-xiang'
if (Test-Path $dst) { Remove-Item -Recurse -Force $dst }
New-Item -ItemType Directory -Force (Split-Path $dst) | Out-Null
Copy-Item -Recurse -Force $src $dst
~~~

The package is stateless; there is no database or cache inside it to undo.

## What rollback does not undo

- **Migrated records.** If `--migrate` rewrote records to a newer schema, an
  older CLI may refuse them. Restore `.task-preflight/` from the backup you took
  before upgrading. Never hand-edit a record: its `contentHash` and history
  chain will no longer verify.
- **Evidence already written.** Execution, artifact, signoff and delivery files
  under `.task-preflight/evidence/` stay as written. `--check --bundle` verifies
  them with the rules of the CLI version you run; an older CLI may not know a
  newer bundle field.
- **History.** `.task-preflight/history/<taskId>.jsonl` is append-only; rollback
  does not truncate it. If you need the record state from before an upgrade,
  use the backup, not the history file.

## Verify the rollback

~~~sh
node <skill-dir>/bin/preflight.js --check --task <taskId>
~~~

Exit 0 means the record verifies under the restored version.
