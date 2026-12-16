# 快速开始

英文版：[../QUICKSTART.md](../QUICKSTART.md)。

## 1. 安装

DSH 项目级，POSIX（Linux / macOS / Windows 的 Git Bash）：

~~~sh
mkdir -p .dsh/skills/si-xiang && cp -R ./si-xiang/. .dsh/skills/si-xiang/
~~~

DSH 项目级，Windows PowerShell：

~~~powershell
$src = '.\si-xiang'
$dst = '.dsh\skills\si-xiang'
if (Test-Path $dst) { Remove-Item -Recurse -Force $dst }
New-Item -ItemType Directory -Force (Split-Path $dst) | Out-Null
Copy-Item -Recurse -Force $src $dst
~~~

DSH 用户级：复制到 ~/.dsh/skills/si-xiang。Claude Code：复制到 .claude/skills/si-xiang。

Unix 上结尾的 /. 很重要：运行时装在隐藏目录 .wflow 里，cp -r ./si-xiang/* 会漏掉它。
Windows 的 Copy-Item -Recurse 会保留。

支持的平台（实际测过什么）：见 README.zh.md 的表格。Windows 本机已实测；Linux 与 macOS
本机未验证；鸿蒙未实测，不做承诺。

## 2. 写一条示例记录

~~~sh
node <技能目录>/bin/preflight.js --init
~~~

它会在当前目录写出 task-preflight.example.json。按你的任务修改，或复制 examples/ 下的记录。

## 3. 生成决策记录

~~~sh
node <技能目录>/bin/preflight.js --delegate task-preflight.example.json
~~~

命令会：

1. 校验记录（decision、assumptions、alternatives、evidence、gates 等）；
2. 运行包内的决策卡；
3. 把卡片写到 --root 下的 .wflow/data/four-symbol/<taskId>.json（默认当前目录）；
4. 把公开记录写到 .task-preflight/<taskId>.json；
5. 追加一行到 .task-preflight/history/<taskId>.jsonl；
6. 打印决策卡。

## 4. 读回来

~~~sh
node <技能目录>/bin/preflight.js --show example-known
node <技能目录>/bin/preflight.js --show example-known --lang zh
~~~

## 5. 检查

~~~sh
node <技能目录>/bin/preflight.js --check --task example-known
node <技能目录>/bin/preflight.js --check --task example-known --run
~~~

--check 校验记录 schema、内容哈希、卡片链接、状态、审批/确认证据。--run 会额外执行
verification.command；只对可信记录使用。检查不依赖内部窗号机制，普通 taskId 也能用。

## 6. 批准 pending 记录

approval 是 single/dual 且没有 approvedBy 时，--delegate 会把记录写成 pending_approval，
退出码 4。记录批准人：

~~~sh
node <技能目录>/bin/preflight.js --approve example-uncertain --by bob --evidence pr-42
node <技能目录>/bin/preflight.js --check --task example-uncertain
~~~

用 --reject 记录驳回理由。两个命令都会追加历史。

若要把审批绑定到「被批准的那一版记录 + 批准人的密钥」：

~~~sh
node <技能目录>/bin/preflight.js --approve example-uncertain --by bob --key keys/bob.pem
node <技能目录>/bin/preflight.js --check --task example-uncertain --trusted-approvers approvers.json
~~~

带 --trusted-approvers 时每条审批都必须有签名，且指纹对应的姓名必须与 --by 一致。
`--policy policy.json` 只能收紧所需批准人数，不能放松。

## 决策卡

~~~text
结论：<一句话：决定了什么，包括否掉了什么>
要做什么：<一句话>
现在什么情况：<状态整句>；<把握大/一般/小>；<审批整句>；<影响整句>
为什么这么定：<第一条依据>；<还有 n 个问题没定：第一个问题>
做完是什么样：<"做完"是什么样>（交付文件：<文件>）
怎么算做完：运行 <别人能跑的命令>，退出码为 0 就算通过
什么情况必须停：<停止或回滚条件>
谁定的：<人名> · <日期>
什么时候再复核：<复查日期>（到期没复核，这条结论就要重新确认）
~~~

结论和谁定的两行只在记录里有对应字段时出现；旧记录仍然显示 7 行核心卡。
「现在什么情况」把状态、把握、审批、影响写成整句，不再印代号。

## 缺材料

你知道要做什么，但缺契约、schema 或决定时，用 state: missing。记录要求
needsHumanConfirmation: true 和 decidedBy；命令仍会打印卡片，但这份记录是"请求缺失输入"，
不是"任务已就绪"。

## CI

运行记录里的验收命令。失败就说明记录过期了：重写一份再重试。记录是某一时刻的证据，不是永久批准。

~~~sh
node <技能目录>/bin/preflight.js --check --task <taskId> --run
~~~

只有记录存在、哈希匹配、卡片存在、状态可执行、验收命令通过时，退出码才是 0。

## 对账：说好的 vs 实际发生的

~~~sh
node <技能目录>/bin/preflight.js --reconcile issue-123
node <技能目录>/bin/preflight.js --reconcile issue-123 --lang zh
~~~

输出把声明面（验收命令、交付文件、谁需要批准）和实测面（执行证据、交付文件此刻的 sha256、
审批、签收、交付）摆在一起，给出三种结论之一：`aligned`（退出码 0）、`drifted`（退出码 2）、
`unmeasured`（退出码 2）。没采集到的证据不能算通过：先跑 `--exec` / `--artifacts` 再对一次账。
这个命令不写盘，也不改记录 schema。

## 证据 bundle

决策批准后，采集执行、产物、签收三层证据并组 bundle：

~~~sh
node <技能目录>/bin/preflight.js --exec issue-123 --model deepseek-v3 --trace-id tr-abc
node <技能目录>/bin/preflight.js --artifacts issue-123 --add dist
node <技能目录>/bin/preflight.js --generate-key keys/reviewer.pem
node <技能目录>/bin/preflight.js --signoff issue-123 --by alice --role reviewer --key keys/reviewer.pem
node <技能目录>/bin/preflight.js --bundle issue-123
node <技能目录>/bin/preflight.js --check --bundle issue-123 --require-signature --trusted-signers trusted.json
~~~

- execution.json：命令、退出码、stdout/stderr hash、环境、可选 model / prompt / trace 元数据；
  全文日志要 --keep-logs。
- artifacts.json：git HEAD/dirty、CI 变量、每个产物的 sha256；--add 可传文件或目录。
- signoff.json：绑定 decision / execution / artifact 三个 hash；--key 用 Ed25519 签名。
- delivery.json：链接四份文件并携带链尖；--check --bundle 重算所有 hash、校验产物、history 链、
  四层证据链、审批完整性、reviewBy 到期与时序；未签名 bundle 默认拒绝（exit 2），
  --require-signature 还必须带 --trusted-signers；--allow-untrusted 是唯一显式逃逸口（会告警）。
- `--chain-tip <taskId>` 打印签收层的链尖，可写入外部账或提交说明（trailer）。
- `--chain-key <pem>` 每层写入即签名；验包会逐层验签。
- 脏工作树：--exec / --artifacts 默认拒绝；先提交，或显式 --allow-dirty（会标记，验包默认拒绝脏证据）。
- 归档保留：按策略保留（默认每类 20 条）；`--prune <taskId> --dry-run` 先看会删什么，
  被 delivery 引用的归档不删。
- 迁移：`--migrate <taskId>` 把 1.1/1.2 记录迁到 1.3，先写 `.bak-<from>`。

schema 和可信等级见 [EVIDENCE.md](EVIDENCE.md)。

## 设计伙伴试用（阶段 B）

~~~sh
node <技能目录>/bin/stage-b.js issue-pack --out ./trial-pack
node <技能目录>/bin/stage-b.js verify-trial ./trials/partner-001/my-task
node <技能目录>/bin/stage-b.js report
node <技能目录>/bin/stage-b.js readiness
~~~

readiness 退出码：0 = 就绪；4 = 工程面就绪但还没有已签设计伙伴 / 已核验真实试用（外部事实未发生）；
2 = 工程面未就绪。4 不代表阶段 B 已启动。
