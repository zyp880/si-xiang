# 回滚

## 什么时候回滚

- 升级后的 CLI 检查不了已有记录（退出码 2）。
- 新版本改变了你的自动化依赖的退出码或 `--json` 结构。
- 为了可复现的审计，你需要旧版本的行为。

## 怎么回滚包

升级前保留上一版包的副本（见 [UPGRADING.md](UPGRADING.md)）。回滚就是把那份副本放回去：

POSIX shell：

~~~sh
rm -rf .dsh/skills/si-xiang && mkdir -p .dsh/skills/si-xiang && \
  cp -R ./si-xiang-previous/. .dsh/skills/si-xiang/
~~~

Windows PowerShell：

~~~powershell
$src = '.\si-xiang-previous'
$dst = '.dsh\skills\si-xiang'
if (Test-Path $dst) { Remove-Item -Recurse -Force $dst }
New-Item -ItemType Directory -Force (Split-Path $dst) | Out-Null
Copy-Item -Recurse -Force $src $dst
~~~

包本身是无状态的，里面没有数据库或缓存需要撤销。

## 回滚不会撤销什么

- **已迁移的记录。** 如果 `--migrate` 把记录改写成了更新的 schema，旧 CLI 可能会拒绝
  它们。用升级前做的备份恢复 `.task-preflight/`。不要手工改记录：它的 `contentHash`
  与历史链会校验失败。
- **已写下的证据。** `.task-preflight/evidence/` 下的执行、产物、签核与交付文件保持
  原样。`--check --bundle` 按你当前运行的 CLI 版本的规则校验它们；旧 CLI 可能不认识
  新版 bundle 的字段。
- **历史。** `.task-preflight/history/<taskId>.jsonl` 是只追加的；回滚不会截断它。
  如果你需要升级前的记录状态，请用备份，而不是历史文件。

## 验证回滚

~~~sh
node <skill-dir>/bin/preflight.js --check --task <taskId>
~~~

退出码 0 表示记录在恢复后的版本下通过校验。
