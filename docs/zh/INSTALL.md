# 安装

si-xiang 是一个本地命令行包，运行时没有任何 npm 依赖。要求 Node.js >= 18
（见 `package.json` 的 `engines`）；测试套件在 Node.js 20 上验证。

## 你要安装什么

整个包目录本身（包含 `bin/`、`lib/`、`vocab.json` 以及隐藏的 `.wflow/` 运行时目录）。
不要只拷 `bin/` 或 `lib/`：CLI 需要 `.wflow/`。

## 方案 A：拷进技能目录（未发布期间推荐）

宿主在你指定的目录里发现技能：

| 宿主 | 项目级 | 用户级 |
|:--|:--|:--|
| DSH | `<project>/.dsh/skills/si-xiang` | `~/.dsh/skills/si-xiang` |
| Claude Code | `<project>/.claude/skills/si-xiang` | `~/.claude/skills/si-xiang` |

POSIX shell（Linux、macOS、Windows 上的 Git Bash）：

~~~sh
mkdir -p .dsh/skills/si-xiang && cp -R ./si-xiang/. .dsh/skills/si-xiang/
~~~

Windows PowerShell：

~~~powershell
$src = '.\si-xiang'
$dst = '.dsh\skills\si-xiang'
if (Test-Path $dst) { Remove-Item -Recurse -Force $dst }
New-Item -ItemType Directory -Force (Split-Path $dst) | Out-Null
Copy-Item -Recurse -Force $src $dst
~~~

在 Unix 上，拷贝源保留末尾的 `/.`，这样隐藏目录才会被复制。在 Windows 上
`Copy-Item -Recurse` 会复制隐藏目录；不要用通配符（`si-xiang\*`），那会跳过点目录。

## 方案 B：npx（仅在 npm 发布之后）

只有当包以后按同一发布门禁发布到 npm 时，同一入口才可通过 npx 使用：

~~~sh
npx si-xiang --init
~~~

入口别名有 `decision-proof`、`task-preflight`、`si-xiang`。

## 验证安装

在你希望写入记录的目录里运行（记录写在 `--root` 下，默认当前目录）：

~~~sh
node <skill-dir>/bin/preflight.js --init
node <skill-dir>/bin/preflight.js --delegate task-preflight.example.json
node <skill-dir>/bin/preflight.js --check --task example-known
~~~

安装健康时会打印一张决策卡，且 `--check` 退出码为 0。如果拷贝时丢了隐藏的
`.wflow/` 目录，CLI 会以退出码 2 失败；按上面的命令重新拷贝整个包。

## 记录写到哪里

默认都写在当前目录下：

- `.task-preflight/<taskId>.json` —— 决策记录
- `.task-preflight/history/<taskId>.jsonl` —— 只追加的历史
- `.task-preflight/evidence/` —— 执行、产物、签核与交付文件
- `.wflow/data/four-symbol/` —— 决策卡渲染使用的运行期状态

包目录是只读的：CLI 从不往包里写东西。如果不想把运行期目录提交进你的项目，
把它们加进你项目的 `.gitignore`（包里自带的 `.gitignore` 已列出它们）。

## 要求

- Node.js >= 18（CI 矩阵使用的版本是 Node.js 20）。
- 安装期与运行期都不访问网络。
- Windows 10+、Linux、macOS：见 [README.md](../../README.md) 的「支持的平台」。
  目前只在 Windows 上做过本地测试。
