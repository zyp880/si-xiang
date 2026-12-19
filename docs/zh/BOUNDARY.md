# 边界

这一页说明记录能证明什么、不能证明什么。任何对外说法都应同时给出这一页。

## 能证明什么

- 记录在工作开始前就存在，且包含流程要求的字段。
- 记录绑定到一个 taskId 和一个时间戳。
- 声明了验收命令。
- 记录在写入后没有被静默改动（contentHash + 追加式历史）。
- 审批是 single/dual 时，记录里有批准人名字，而不只是一个档位。

## 不能证明什么

### 自报风险

记录可以由做这件事的同一个 agent 填写。工具无法识别。缓解：

1. state、approval、verification 三个审计关键字段需要人工确认；建议器只能填 suggested 块。
2. 证据可见：没有证据的记录在评审时标为"未落地"。
3. 审计者可以重跑验收命令；命令不再通过，记录就过期了。
4. 内容哈希能发现事后改动，但写记录的人仍然可以撒谎。

### 身份不是密码学证明

approvedBy 是 single 只表示"流程记录了一个批准人名字"，不证明这个人是唯一真人。一个人用两个
id 也能满足。在接入身份提供方之前，审批只是流程约束，不是证明。

内容哈希不是签名。它能发现意外或静默改动，但不能证明是谁写的。签名属于身份层。

### 不是法律或合规意见

记录是评审辅助，不替代法律意见、合规审查或合同。不要把它当成这些。

### 判断的正确性

state、confidence、approval 是人的判断。工具只检查"写了、格式对"，不检查"判断对"。

### 决策质量

记录能显示考虑过备选（alternatives）、列过假设（assumptions），但不能证明清单完整，也不能
证明否掉备选的理由成立。决策记录是镜子，不是法官。

### 执行证据

决策记录只链接验收命令和产物路径。可选的证据层保存命令、退出码、stdout/stderr hash、环境，
以及可选的 model/prompt/trace 元数据。model/prompt 由 harness 自报；CLI 无法观察是哪个模型
生成了补丁。产物来源（哪个 commit/CI 构建的）仍然需要 CI attestation。

## 超出边界

任务超出工具边界时，正确输出是 state: unknown + outOfScopeReason，退出码 4，不写记录。
这是边界的成功，不是工具的失败。

## 检查语义

公开 --check 校验：

- 记录存在且 schema 合法；
- 内容哈希匹配（没有静默改动）；
- cardPath 指向的卡片存在，且 taskId 一致；
- 状态不是 pending_approval 或 rejected；
- single/dual 审批有 approvedBy；
- 需要人工确认的记录有 decidedBy；
- 可选：verification.command 退出 0（--run）。

它不校验 state、confidence、risk、approval 在语义上是否正确，也不替代企业运行时的内部窗口门禁。

## 证据层

- execution.json 证明某条命令在某个时间以这个退出码和这些输出 hash 跑过；不证明模型为什么
  选这条命令。
- artifacts.json 证明列出的文件仍然匹配 sha256；不证明它们是由记录的 commit 和 CI job 构建的。
- signoff.json 绑定 decision/execution/artifact 三个 hash；签名后证明私钥持有者签过这份 payload，
  不证明签名人的法律身份。
- delivery.json 证明四份文件就是被链接、被签名的那一版；它本身不增加信任锚。
