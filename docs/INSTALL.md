# Install

si-xiang is a local command-line package with no runtime npm dependencies. It
requires Node.js >= 18 (`package.json` `engines`); the test suite is exercised on
Node.js 20.

## What you are installing

The package directory itself (the one that contains `bin/`, `lib/`, `vocab.json`
and the hidden `.wflow/` runtime directory). Do not copy `bin/` or `lib/` alone:
the CLI needs `.wflow/`.

## Option A: copy into a skill directory (recommended while unpublished)

The harness discovers skills in a directory you choose:

| Host | Project scope | User scope |
|:--|:--|:--|
| DSH | `<project>/.dsh/skills/si-xiang` | `~/.dsh/skills/si-xiang` |
| Claude Code | `<project>/.claude/skills/si-xiang` | `~/.claude/skills/si-xiang` |

POSIX shells (Linux, macOS, Git Bash on Windows):

~~~sh
mkdir -p .dsh/skills/si-xiang && cp -R ./si-xiang/. .dsh/skills/si-xiang/
~~~

Windows PowerShell:

~~~powershell
$src = '.\si-xiang'
$dst = '.dsh\skills\si-xiang'
if (Test-Path $dst) { Remove-Item -Recurse -Force $dst }
New-Item -ItemType Directory -Force (Split-Path $dst) | Out-Null
Copy-Item -Recurse -Force $src $dst
~~~

On Unix, keep the trailing `/.` on the copy source so hidden directories are
copied. On Windows, `Copy-Item -Recurse` copies hidden directories; do not use
wildcard globs (`si-xiang\*`) that skip dot-directories.

## Option B: npx (only after an npm release)

If (and only if) the package is later published to npm under the same release
gate, the same entry is available as:

~~~sh
npx si-xiang --init
~~~

The entrypoint aliases are `decision-proof`, `task-preflight` and `si-xiang`.

## Verify the install

Run from the directory where you want records written (records are written under
`--root`, default: the current directory):

~~~sh
node <skill-dir>/bin/preflight.js --init
node <skill-dir>/bin/preflight.js --delegate task-preflight.example.json
node <skill-dir>/bin/preflight.js --check --task example-known
~~~

A healthy install prints a decision card and `--check` exits 0. If the copy lost
the hidden `.wflow/` directory, the CLI fails with exit 2; recopy the package
with the commands above.

## Where records go

By default everything is written under the current directory:

- `.task-preflight/<taskId>.json` — the decision record
- `.task-preflight/history/<taskId>.jsonl` — append-only history
- `.task-preflight/evidence/` — execution, artifact, signoff and delivery files
- `.wflow/data/four-symbol/` — runtime state used by the decision-card renderer

The package directory is read-only; the CLI never writes into it. Add the
runtime directories to your project's `.gitignore` if you do not want them
committed (the package ships a `.gitignore` that lists them).

## Requirements

- Node.js >= 18 (Node.js 20 is what the CI matrix uses).
- No network access is used at install time or at runtime.
- Windows 10+, Linux and macOS: see "Supported platforms" in
  [README.md](../README.md). Only Windows is locally tested so far.
