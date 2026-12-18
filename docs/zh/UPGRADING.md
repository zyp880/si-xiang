# 升级

## 升级之前

1. 备份你的记录目录（每个用过的 `--root` 下的 `.task-preflight/`）。记录是纯
   JSON，历史是只追加的 JSONL；拷一份就是完整备份。
2. 记下你当前的版本（见 `package.json` 或 `CHANGELOG.md`）。
3. 读新版 [CHANGELOG](../../CHANGELOG.md) 里的「破坏性变更」与「迁移」说明。

## 替换包

升级就是替换包目录。记录在 `--root` 下、不在包里，因此不会丢。

POSIX shell：

~~~sh
rm -rf .dsh/skills/si-xiang && mkdir -p .dsh/skills/si-xiang && \
  cp -R ./si-xiang-new/. .dsh/skills/si-xiang/
~~~

Windows PowerShell：

~~~powershell
$src = '.\si-xiang-new'
$dst = '.dsh\skills\si-xiang'
if (Test-Path $dst) { Remove-Item -Recurse -Force $dst }
New-Item -ItemType Directory -Force (Split-Path $dst) | Out-Null
Copy-Item -Recurse -Force $src $dst
~~~

在 POSIX 上保留末尾的 `/.`，这样隐藏的 `.wflow/` 运行时才会被复制。

## 迁移记录

每条记录都显式标注了它自己的 schema 版本。`--migrate` 把 1.1/1.2 的记录迁到 1.3 schema：

~~~sh
node <skill-dir>/bin/preflight.js --migrate <taskId>
~~~

迁移后跑一遍 `--check --task <taskId>`。如果一条记录是比你 CLI 更新的版本写的，
CLI 会拒绝它（退出码 2）而不是猜；这时应该升级 CLI。

## 验证升级

~~~sh
node <skill-dir>/bin/preflight.js --check --task <taskId>
~~~

退出码 0 表示记录 schema、内容哈希、卡片链接与状态都仍然通过校验。
退出码 2 表示记录无效、被篡改或来自不兼容的版本 —— 用第 1 步的备份恢复。

## 回滚

见 [ROLLBACK.md](ROLLBACK.md)。只有记录没被新版本迁移过，回滚才安全；迁移过就
用备份恢复。
