# 排障

## 退出码

| 退出码 | 含义 | 常见原因 |
|:--:|:--|:--|
| 0 | 成功；记录有效；检查通过 | — |
| 1 | 用法错误 | 未知参数、缺参数、输入文件不存在 |
| 2 | 记录无效或不可用；检查失败；打包证据校验失败 | 记录不存在、哈希不匹配、schema 违规、未签名 bundle 被拒、脏树证据被拒、`.wflow/` 运行时缺失 |
| 3 | 写入失败 | 权限不足、路径不可写、已有记录的哈希不匹配而拒绝覆盖 |
| 4 | 需要人工确认 | `state=unknown`、待审批（无 `approvedBy` 的 single/dual）、需要确认/审批步骤 |

## CLI 找不到运行时（退出码 2）

包里隐藏的 `.wflow/` 目录没被拷过去。在 Unix 上 `cp -R si-xiang/*` 会跳过点目录；
请用 `cp -R ./si-xiang/. <dest>/`。在 Windows 上避免通配符；用
`Copy-Item -Recurse -Force`。见 [INSTALL.md](INSTALL.md)。

## 「This record is already approved / pending」（退出码 4）

`approval: single` 或 `dual` 且没有 `approvedBy` 的记录处于待审批状态。这不是失败；
补记审批即可：

~~~sh
node bin/preflight.js --approve <taskId> --by <name> --evidence <ref>
~~~

如果记录被篡改过（内容哈希不匹配），`--approve` 会拒绝它（退出码 2）。从历史里恢复
记录或重新创建；不要手工改。

## 我的 bundle 被当作未签名拒绝（退出码 2）

签名默认失败即关闭：未签名的 bundle 一律拒绝。要么用 `--key` 给签核签名并用
`--require-signature --trusted-signers <file>` 校验，要么显式使用逃生口
`--allow-untrusted`（会打印警告，只应用于本地草稿）。

~~~sh
node bin/preflight.js --generate-key keys/reviewer.pem
node bin/preflight.js --signoff <taskId> --by <name> --key keys/reviewer.pem
node bin/preflight.js --bundle <taskId>
node bin/preflight.js --check --bundle <taskId> --require-signature --trusted-signers trusted.json
~~~

## 脏工作树证据被拒绝

脏树采集是失败即关闭。提交或清理工作树，或者用 `--allow-dirty` 显式接受脏状态；
证据会被标记，`--check` 会报告它。见 [EVIDENCE.md](EVIDENCE.md)。

## `--check --run` 跑了意料之外的东西

`--check --run` 会执行记录里保存的 `verification.command`。请像对待来自 pull request
的脚本那样对待它：只对可信的记录运行。

## 超时、reviewBy 过期或时序校验失败

`--check --bundle` 强制 `decision ≤ approval ≤ execution ≤ signoff` 以及 `reviewBy`
到期规则。如果记录过期了，请重新评审并新建一份带新日期的记录；不要原地改日期，
那会使内容哈希校验失败。

## Node.js 版本

CLI 要求 Node.js >= 18。更旧的 Node 会在启动时报错；请升级 Node.js。

## 记录写到了错误的目录

记录写在 `--root` 下（默认当前目录）。显式传 `--root <dir>`，或在你想写入的项目
目录下运行命令。

## 报告缺陷或安全问题

- 缺陷与用法问题：规范仓库发布后，在其上开公开 issue。不要粘贴密钥、私钥或个人信息。
- 安全问题：按 [SECURITY.md](../../SECURITY.md) 执行 —— 用 GitHub 的私有漏洞报告，
  不要开公开 issue。
