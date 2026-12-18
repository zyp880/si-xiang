# Upgrading

## Before you upgrade

1. Back up your records directory (`.task-preflight/` under each `--root` you
   use). Records are plain JSON and history is append-only JSONL; a copy is a
   complete backup.
2. Note the version you are on (see `package.json` or `CHANGELOG.md`).
3. Read the "Breaking changes" and "Migration" notes for the new version in the
   [CHANGELOG](../CHANGELOG.md).

## Replace the package

Upgrading is replacing the package directory. Records live under `--root`, not
inside the package, so they survive.

POSIX shells:

~~~sh
rm -rf .dsh/skills/si-xiang && mkdir -p .dsh/skills/si-xiang && \
  cp -R ./si-xiang-new/. .dsh/skills/si-xiang/
~~~

Windows PowerShell:

~~~powershell
$src = '.\si-xiang-new'
$dst = '.dsh\skills\si-xiang'
if (Test-Path $dst) { Remove-Item -Recurse -Force $dst }
New-Item -ItemType Directory -Force (Split-Path $dst) | Out-Null
Copy-Item -Recurse -Force $src $dst
~~~

Keep the trailing `/.` on POSIX so the hidden `.wflow/` runtime is copied.

## Migrating records

Record schema versions are explicit in each record. `--migrate` moves 1.1/1.2
records to the 1.3 schema:

~~~sh
node <skill-dir>/bin/preflight.js --migrate <taskId>
~~~

Run `--check --task <taskId>` after migrating. If a record was written by a
newer version than your CLI knows, the CLI refuses it (exit 2) rather than
guessing; upgrade the CLI instead.

## Verify the upgrade

~~~sh
node <skill-dir>/bin/preflight.js --check --task <taskId>
~~~

Exit 0 means the record schema, content hash, card link and status still verify.
Exit 2 means the record is invalid, tampered with, or from an incompatible
version — restore from the backup you made in step 1.

## Rollback

See [ROLLBACK.md](ROLLBACK.md). Rollback is only safe if records were not
migrated by the newer version; restore from backup if they were.
