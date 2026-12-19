# 决策凭证链（Decision Proof Chain）

> **一句话**：动手之前，把"决定了什么、知道什么、缺什么、最坏情况、谁批准、怎么验证"
> 写下来。记录是一份可被 CI、评审和审计复查的决策证据。

英文版：[SKILL.md](SKILL.md)。

## 什么时候用

- 任何会改代码、数据、钱、或客户可见面的任务。
- 任何"我们以为很明显"曾经导致过坏结果的任务。
- 评审者问"你做这个决定时知道什么"，而答案没有写下来的任务。
- 任务本身 **不确定** 或 **缺材料**：记录给 agent 一个合法的"停下来问"的状态，而不是硬猜。

## 什么时候不用

- 纯阅读、聊天、探索，不产生改动。
- 已经被父记录覆盖的子步骤。
- 事后没人会看这份记录的任务。记录只有存在"读者"时才是证据。

## 从技能目录运行

CLI 在这个技能包里。DSH 会把包路径作为 **resourceBase** 返回；用它，不要用项目根目录：

~~~sh
node <技能目录>/bin/preflight.js --help
node <技能目录>/bin/preflight.js --init
node <技能目录>/bin/preflight.js --delegate <记录.json>
node <技能目录>/bin/preflight.js --show <taskId>
node <技能目录>/bin/preflight.js --check --task <taskId>
node <技能目录>/bin/preflight.js --approve <taskId> --by <人名>
node <技能目录>/bin/preflight.js --reject <taskId> --by <人名> --reason "理由"
~~~

复制到别处时，必须保留整个包，包括隐藏的 .wflow 运行时目录。也可以通过 npm 安装；
tarball 包含 .wflow。

## 写什么

1. 分类：**known / missing / uncertain / unknown**。
2. 写 **decision**，不要只写 task。"加一个导出按钮"是任务；
   "用现有 CSV 接口加按钮，不新建导出服务"才是决策。
3. 填证据和验收命令。
4. 运行 --delegate：校验字段、生成内部决策卡、写记录、打印决策卡。
5. 如果记录是 **pending**，运行 --approve <taskId> --by <人名> [--evidence <证据指针>]；
   判断错了就 --reject。
6. 把验收命令写进记录；CI 可以跑 --check --task <taskId> --run。

## 记录示例

~~~json
{
  "taskId": "issue-123",
  "task": "在事件日志上加一个导出按钮",
  "decision": "用现有 CSV 接口加导出按钮；不新建导出服务。",
  "state": "missing",
  "confidence": "medium",
  "risk": "medium",
  "approval": "single",
  "needsHumanConfirmation": true,
  "verification": { "command": "npm test -- export", "artifact": ".task-preflight/issue-123.json" },
  "worstCase": "如果拿不到导出契约，不要猜字段名；停止。",
  "assumptions": ["导出按钮在事件日志列表页。"],
  "alternatives": [
    { "option": "新建导出服务", "rejectedBecause": "交付窗口太短。" }
  ],
  "constraints": ["导出契约归事件日志团队所有。"],
  "evidence": [
    { "ref": "docs/api.md#export", "commit": "abc1234", "quote": "GET /export?format=csv" }
  ],
  "unknowns": ["事件日志导出契约（字段名和分页）未提供"],
  "gates": { "rawSource": "yes", "expertTool": "no", "externalJudge": "no" },
  "decidedBy": "alice",
  "decidedAt": "2026-12-12T14:00:00+08:00",
  "approvedBy": "bob",
  "approvedAt": "2026-12-12T14:10:00+08:00",
  "reviewBy": "2026-12-19"
}
~~~

字段规则：

- state=unknown 必须有 outOfScopeReason，退出码 4，不写记录。
- state=uncertain 或 missing 必须有 needsHumanConfirmation: true 和 decidedBy。
- verification.command / artifact 必须非空；worstCase 必须是具体的停止条件。
- decision 强烈建议写；没有它，卡片只能显示任务。
- evidence 支持字符串或 {ref, commit?, quote?}；带 commit/quote 才能复查。
- gates 可选；公开适配层默认 expertTool / externalJudge = no，不冒充"判过"；
  unknown 留给内部运行时。
- approval: single/dual 没有 approvedBy 时是 **pending**（退出码 4），直到 --approve
  记录批准人。卡片不会假装已批。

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

默认英文；加 --lang zh 输出中文。

## 检查、批准、驳回

~~~sh
node <技能目录>/bin/preflight.js --check --task issue-123
node <技能目录>/bin/preflight.js --check --task issue-123 --run
node <技能目录>/bin/preflight.js --approve issue-123 --by bob --evidence pr-42
node <技能目录>/bin/preflight.js --reject issue-123 --by bob --reason "契约变了"
~~~

--check 校验 schema、内容哈希、卡片链接、状态、审批/确认证据；--run 会真的执行
verification.command，只对可信记录使用。检查不依赖内部"窗口"机制。

## 对账：说好的 vs 实际发生的

~~~sh
node <技能目录>/bin/preflight.js --reconcile issue-123
node <技能目录>/bin/preflight.js --reconcile issue-123 --lang zh
~~~

输出把声明面（验收命令、交付文件、谁需要批准）和实测面（执行证据、交付文件此刻的 sha256、
审批、签收、交付）摆在一起，给出三种结论之一：

- `aligned`（退出码 0）—— 命令对得上且退出码为 0，交付文件没变，批准都齐。
- `drifted`（退出码 2）—— 命令失败或不一致、交付文件被改过或不在、缺批准，或记录被驳回。
- `unmeasured`（退出码 2）—— 还没采集证据；没测的不能算通过。先采集（`--exec`、
  `--artifacts`）再对一次账。

这个命令不写盘，不改记录 schema；找不到记录或记录被篡改则按 fail-closed 退出 2。

## 证据 bundle（v1.2）

决策记录批准后，采集三层证据并组 bundle：

~~~sh
node <技能目录>/bin/preflight.js --exec issue-123 --model deepseek-v3 --trace-id tr-abc
node <技能目录>/bin/preflight.js --artifacts issue-123 --add dist
node <技能目录>/bin/preflight.js --generate-key keys/reviewer.pem
node <技能目录>/bin/preflight.js --signoff issue-123 --by alice --role reviewer --key keys/reviewer.pem --evidence pr-42
node <技能目录>/bin/preflight.js --bundle issue-123
node <技能目录>/bin/preflight.js --check --bundle issue-123 --require-signature --trusted-signers trusted.json
~~~

- execution.json：命令、退出码、stdout/stderr hash、环境、可选 model/prompt/trace 元数据；
  全文日志只在 --keep-logs 时保存。
- artifacts.json：git HEAD/dirty、CI 变量、每个文件的 sha256；--add 可加路径/目录。
- signoff.json：绑定 decision/execution/artifact 三个 hash；加 --key 用 Ed25519 签名。
- delivery.json：链接四份文件；--check --bundle 重算 hash 并验签。
- --trusted-signers 把指纹映射到姓名/角色；不传时合法签名只算"密码学有效、未受信"。
- 签名证明私钥持有者签过，不证明法律身份；产物 hash 不证明构建来源。

## 退出码

0 成功 · 1 用法错误 · 2 无效/不可用/检查失败 · 3 写盘失败 · 4 需要人工确认或批准。
签名类要求以 exit 2 fail-closed：未签名/未受信 bundle 拒绝，除非显式 --allow-untrusted。

## 边界

- 不判断任务值不值得做。
- 不验证 state / approval 在语义上是否正确；只检查它们"存在、格式对、在执行前被记录"。
- 不是法律或合规意见。记录证明流程被走过，不证明身份，也不证明判断正确。
- 内容哈希和追加式历史能发现静默改动，但不是签名。
- Ed25519 签名证明私钥持有者签过，不证明法律身份。
- 产物 hash 证明采集时的完整性，不证明构建来源。
