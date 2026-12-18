# 决策凭证链（Decision Proof Chain）

> 旧称任务预检（Task Preflight）。命令行入口为 `decision-proof`（兼容别名 `task-preflight`、`si-xiang`，同一入口）；包名 `si-xiang` 不变。

> **在 agent 动手之前，把"决定了什么、知道什么、缺什么、最坏情况、谁批准"写下来。**
> 记录是一份小 JSON，CI、评审和审计可以重新检查。

英文版：[README.md](README.md)。

外部评估报告不在本包内（它是评估件，非产品承诺）。

这是免费内核：记录 schema、命令行入口、Claude / Codex / DSH 适配。身份、SSO、多租户服务、
策略包和审计导出属于单独的企业件。

- 版本：v1.4.0（见 [package.json](package.json) 与 [CHANGELOG.md](CHANGELOG.md)）。
- 许可证：Functional Source License, Version 1.1, MIT Future License（`FSL-1.1-MIT`）—— Fair Source。源码公开；允许内部使用、非商业教育与非商业研究、专业服务；不允许竞争性使用。每个版本在首次公开发布日期满两周年后转为 MIT 许可（该日期记在 [NOTICE](NOTICE)）。
- 边界：辅助决策记录，**不是**法律或合规意见。
- 不联网；记录只写到你指定的目录。
- v1.4 增加 P1 层：脏树采集 fail-closed、四层证据链与链尖、审批密钥绑定（--trusted-approvers）、
  策略只收紧、证据保留与 --migrate 显式化，以及设计伙伴试用套件（stage-b：READY / BLOCKED_EXTERNAL / NOT_READY）。
- v1.3 加固证据链：--exec 执行前验记录、--approve 拒绝篡改/自批、history 链校验、时序与
  reviewBy 到期判红、签名 fail-closed（未签名 bundle 默认拒绝）。
- v1.2 新增：执行 / 产物 / 签收证据、Ed25519 签名、delivery bundle。
- v1.1 增加：decision 字段、假设/备选/约束、decidedBy/approvedBy、内容哈希与追加式历史、
  真正可用的公开 --check、中文输出。

## 60 秒演示

~~~sh
# 1. 把技能装到 harness 会发现的位置
#    DSH 项目级： <项目>/.dsh/skills/si-xiang
#    DSH 用户级： ~/.dsh/skills/si-xiang
#    Claude Code： .claude/skills/si-xiang
#    Unix 上保留结尾的 /.：运行时就藏在 .wflow 目录里。

# 2. 在当前目录写一条示例记录
node <技能目录>/bin/preflight.js --init

# 3. 生成决策记录并打印卡片
node <技能目录>/bin/preflight.js --delegate task-preflight.example.json

# 4. 读回来（英文或中文标签）
node <技能目录>/bin/preflight.js --show example-known
node <技能目录>/bin/preflight.js --show example-known --lang zh

# 5. 检查记录（schema + 哈希 + 卡片 + 状态）
node <技能目录>/bin/preflight.js --check --task example-known
~~~

POSIX 安装（Linux / macOS / Windows 的 Git Bash）：

~~~sh
mkdir -p .dsh/skills/si-xiang && cp -R ./si-xiang/. .dsh/skills/si-xiang/
~~~

Windows PowerShell 安装：

~~~powershell
$src = '.\si-xiang'
$dst = '.dsh\skills\si-xiang'
if (Test-Path $dst) { Remove-Item -Recurse -Force $dst }
New-Item -ItemType Directory -Force (Split-Path $dst) | Out-Null
Copy-Item -Recurse -Force $src $dst
~~~

如果发布到 npm，同一个入口可以用 npx si-xiang。发布包包含隐藏的 `.wflow/` 运行时目录：内容是打包时生成的构建产物，并列在 package.json 的 "files" 里。不要手工修改 `.wflow/` 下的文件；构建说明见 [NOTICE](NOTICE)。

## 支持的平台

| 平台 | 状态 | 说明 |
|:--|:--|:--|
| Windows 10+（PowerShell 或 cmd，Node 20+） | 本机已实测 | 完整测试（`npm test`）在 Windows 上跑；运行时由 `Copy-Item -Recurse` 复制 |
| Linux | 本机未验证 | CI 工作流定义了 `ubuntu-latest` 作业；尚无实测 |
| macOS | 本机未验证 | CI 工作流定义了 `macos-latest` 作业；尚无实测 |
| 鸿蒙及其他平台 | 未实测，不做承诺 | 这些平台没有任何验证 |

"未验证"就是字面意思：没验证的平台不算支持。包内没有平台专属分支（`process.platform` 只作为
元数据记录到执行证据里；文件路径用 `path.join` / `path.resolve` 拼）。CI 工作流
（`.github/workflows/ci.yml`）声明了 ubuntu / macos / windows 矩阵；因为还没发布，它尚未跑过。

## 决策卡

~~~text
结论：用现有 CSV 接口加导出按钮；不新建导出服务。
要做什么：在事件日志上加一个导出按钮
现在什么情况：目标清楚，但还缺材料——先补齐再动手；把握一般；需要 1 个人批准（还没批准，先别动手）；影响中等（会碰一整个模块）
为什么这么定：docs/api.md#export@abc1234；还有 1 个问题没定：缺的导出契约
做完是什么样：用现有 CSV 接口加导出按钮；不新建导出服务。（交付文件：.task-preflight/issue-123.json）
怎么算做完：运行 npm test -- export，退出码为 0 就算通过
什么情况必须停：如果拿不到导出契约，不要猜字段名；停止。
谁定的：alice · 2026-12-12
什么时候再复核：2026-12-19（到期没复核，这条结论就要重新确认）
~~~

每一行都在回答一个人话问题：决定了什么、要做什么、现在什么情况（状态、把握、审批、影响
都用整句写出来）、为什么这么定、做完是什么样、怎么算做完、什么情况必须停、谁定的、
什么时候再复核。机器记录里仍然是短键（`known` / `missing` / `uncertain` / `unknown`、
`none` / `notify` / `single` / `dual`）；内部标识不会出现在卡片里。

卡片默认英文，加 **--lang zh** 输出中文。

## 记录里的关键字段

| 字段 | 作用 |
|:--|:--|
| taskId / task | 任务标识和一句话任务 |
| decision | **决定了什么**（不是"要做什么"） |
| state / confidence / risk | 知识状态、置信度、风险 |
| approval | 审批档位 none / notify / single / dual |
| decidedBy / decidedAt | 谁确认了这个判断、何时 |
| approvedBy / approvedAt | 谁批准、何时（single/dual 没有它时记录为 pending） |
| verification | 验收命令 + 产物路径 |
| worstCase | 停止/回滚条件 |
| assumptions / alternatives / constraints | 依据、备选、约束 |
| evidence | 字符串或 {ref, commit?, quote?} |
| unknowns / reviewBy | 未知项、复查日期 |
| gates | rawSource / expertTool / externalJudge；默认不冒充"判过" |

规则：

- state=unknown 必须有 outOfScopeReason，退出码 4，不写记录。
- state=uncertain 或 missing 必须有 needsHumanConfirmation: true 和 decidedBy。
- verification.command / artifact 必须非空；worstCase 必须是具体的停止条件。
- decision 强烈建议写；没有它，卡片只能显示任务。
- approval: single/dual 没有 approvedBy 时，记录是 **pending**（退出码 4），直到
  --approve 记录批准人。卡片会显示"待批准"，不会假装已批。
- gates 可选；公开适配层把 expertTool / externalJudge 默认成 no，不冒充外部判断；
  unknown 留给内部运行时。

## 检查、批准、驳回

~~~sh
node bin/preflight.js --check --task issue-123
node bin/preflight.js --check --task issue-123 --run
node bin/preflight.js --check --window example-batch --json
node bin/preflight.js --approve issue-123 --by bob --evidence pr-42
node bin/preflight.js --reject issue-123 --by bob --reason "contract changed"
~~~

--check 校验记录 schema、内容哈希、卡片链接、状态、审批/确认证据；--run 会额外执行
verification.command，只对可信记录使用。这个检查不依赖内部"窗号"机制，所以普通 taskId 也能用。

记录原子写入 .task-preflight/<taskId>.json；每次写入追加一行到
.task-preflight/history/<taskId>.jsonl（revision、contentHash、previousHash）。如果已有记录的
哈希对不上，工具拒绝覆盖。

## 对账：说好的 vs 实际发生的

`--reconcile <taskId>` 把「当初说好的」和「实际发生的」摆在一起对一遍：

~~~sh
node bin/preflight.js --reconcile issue-123
node bin/preflight.js --reconcile issue-123 --lang zh
node bin/preflight.js --reconcile issue-123 --json
~~~

输出分两半：声明面（验收命令、交付文件、谁需要批准）和实测面（执行证据、交付文件此刻的
sha256、审批记录、签收与交付）。结论只有三种：

- `aligned`（退出码 0）—— 命令确实按声明的命令跑过且退出码为 0，交付文件在且内容字节与
  采集时的哈希一致，该有的批准都记了。
- `drifted`（退出码 2）—— 有对不上的地方：命令失败或与声明的不一致、交付文件被改过或不在、
  缺批准，或记录被驳回。
- `unmeasured`（退出码 2）—— 还有项没采集证据。没测的不能算通过；先采集（`--exec`、
  `--artifacts`）再对一次账。

这个命令不写盘，也不改记录 schema。找不到记录、或记录的 contentHash 对不上，按 fail-closed
退出 2。

## 证据 bundle（v1.2）

决策记录是第一层。三个可选 sidecar 补执行、产物、签收证据，delivery.json 把它们串起来：

~~~sh
node bin/preflight.js --exec issue-123 --model deepseek-v3 --trace-id tr-abc
node bin/preflight.js --artifacts issue-123 --add dist
node bin/preflight.js --generate-key keys/reviewer.pem
node bin/preflight.js --signoff issue-123 --by alice --role reviewer --key keys/reviewer.pem
node bin/preflight.js --bundle issue-123
node bin/preflight.js --check --bundle issue-123 --require-signature --trusted-signers trusted.json
~~~

- execution.json 记录命令、退出码、stdout/stderr hash、环境，以及可选的 model/prompt/trace
  元数据（由 harness 自报）。
- artifacts.json 记录 git HEAD/dirty、CI 变量、每个产物的 sha256。
- signoff.json 绑定 decision/execution/artifact 三个 hash；加 --key 时用 Ed25519 签名。
- delivery.json 链接四份文件并带 bundleHash；--check --bundle 会重算所有 hash、验签、验 append-only
  history 链、审批完整性、reviewBy 到期与时序（决策 ≤ 批准 ≤ 执行 ≤ 签收）。
- 安全默认（v1.3）：未签名 bundle 默认拒绝；--require-signature 还必须带非空 name 的
  --trusted-signers；--allow-untrusted 是唯一显式逃逸口（会告警）。
- 参考适配器：lib/adapters/otel.js 只提供 trace/eval 形状的参考实现（reference-only）——
  不是 OpenTelemetry 集成，不 import OTel 包，不向网络导出，不写记录。

schema 和可信等级见 [docs/zh/EVIDENCE.md](docs/zh/EVIDENCE.md)。

## 草稿与人工确认

模型可以建议 state、confidence、risk，但 state / approval / verification 这三个审计关键字段
必须由人确认后才写入：

~~~sh
node bin/preflight.js --draft suggested.json --out draft.json
node bin/preflight.js --confirm draft.json --set state=uncertain \
  --set approval=single --set verification="npm test -- export" --by alice
node bin/preflight.js --delegate draft.json
~~~

未确认的草稿会被拒绝。导出草稿把 suggested 和 confirmed 分开，审计能看出区别。确认人
（--by，默认取操作系统用户名）会写成 decidedBy；single/dual 审批时也会写成 approvedBy，
除非草稿里指定了别的批准人。

## 诚实边界

- 记录证明流程被走过；不证明人是谁。
- 记录不是法律结论，只是评审辅助。
- state / approval 是人的判断；工具只检查"写了、格式对"，不检查"判断对"。
- 内容哈希能发现静默改动，但不是签名；签名证明私钥持有者签过，不证明法律身份。
- 执行证据记录命令做了什么，不记录模型为什么这么选；trace/eval 是 harness 的责任。
- 产物 hash 证明采集时的完整性，不证明构建来源。
- --check --run 会执行记录里的命令，请像对待 PR 里的脚本一样对待它。

## 中文文档

- [README.zh.md](README.zh.md) — 本文件
- [SKILL.zh.md](SKILL.zh.md) — 中文技能说明
- [docs/zh/QUICKSTART.md](docs/zh/QUICKSTART.md)
- [docs/zh/INSTALL.md](docs/zh/INSTALL.md)
- [docs/zh/UPGRADING.md](docs/zh/UPGRADING.md)
- [docs/zh/ROLLBACK.md](docs/zh/ROLLBACK.md)
- [docs/zh/UNINSTALL.md](docs/zh/UNINSTALL.md)
- [docs/zh/TROUBLESHOOTING.md](docs/zh/TROUBLESHOOTING.md)
- [docs/zh/SUPPLY-CHAIN.md](docs/zh/SUPPLY-CHAIN.md)
- [docs/zh/BOUNDARY.md](docs/zh/BOUNDARY.md)
- [docs/zh/EVIDENCE.md](docs/zh/EVIDENCE.md)
- [docs/THREAT-MODEL.md](docs/THREAT-MODEL.md) — 威胁模型
- [docs/zh/THREAT-MODEL.md](docs/zh/THREAT-MODEL.md) — 威胁模型（中文）
- [docs/zh/SECURITY.md](docs/zh/SECURITY.md)
- [docs/zh/RELEASE-GATE.md](docs/zh/RELEASE-GATE.md)

## 项目文件

- [CONTRIBUTING.md](CONTRIBUTING.md) — 开发环境、改动规则、改动证据
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) — 社区准则与报告方式
- [SECURITY.md](SECURITY.md) — 漏洞报告与安全边界
- [CHANGELOG.md](CHANGELOG.md) — 版本记录
- [NOTICE](NOTICE) · [PATENTS](PATENTS) · [TRADEMARKS](TRADEMARKS) · [THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES)
- [docs/INSTALL.md](docs/INSTALL.md) · [docs/UPGRADING.md](docs/UPGRADING.md) · [docs/ROLLBACK.md](docs/ROLLBACK.md) · [docs/UNINSTALL.md](docs/UNINSTALL.md) · [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) · [docs/SUPPLY-CHAIN.md](docs/SUPPLY-CHAIN.md)（英文）
