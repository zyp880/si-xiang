# 卸载

卸载涉及两件彼此独立的事：包目录，以及你用它产生的记录。按这个顺序做，这样中途
你还能检查记录。

## 1. 删除包目录

POSIX shell：

~~~sh
rm -rf .dsh/skills/si-xiang
~~~

Windows PowerShell：

~~~powershell
Remove-Item -Recurse -Force '.dsh\skills\si-xiang'
~~~

如果你装在用户级，请删除对应的 `~/.dsh/skills/si-xiang` 或
`~/.claude/skills/si-xiang` 目录。

如果你是通过 npm 安装的（仅在 npm 发布之后），运行 `npm uninstall -g si-xiang`。

## 2. 决定怎么处理记录

CLI 从不往包里写，所以记录仍在每个你用过的 `--root` 下：

| 路径 | 是什么 |
|:--|:--|
| `.task-preflight/<taskId>.json` | 决策记录 |
| `.task-preflight/history/` | 按任务的只追加历史 |
| `.task-preflight/evidence/` | 执行、产物、签核与交付文件 |
| `.wflow/data/four-symbol/` | 决策卡渲染使用的运行期状态 |

这些是审计时可能需要的证据。保留它们、归档它们，或者有意识地删除它们：

~~~sh
rm -rf .task-preflight .wflow/data/four-symbol
~~~

如果 `.wflow/` 在你的项目里没有别的内容，把这些空目录也删掉：

~~~sh
rmdir .wflow/data/four-symbol .wflow/data .wflow 2>/dev/null || true
~~~

删除是永久的：不存在任何网络副本，本工具也不做备份。删除之前请确认没有审计或
评审还依赖这些记录。

## 检查没留下东西

~~~sh
ls -la .task-preflight .wflow 2>/dev/null || echo "removed"
~~~

你用 `--generate-key` 生成的密钥存在你放的地方（例如 `keys/reviewer.pem`）；
不再需要时请自行删除。
