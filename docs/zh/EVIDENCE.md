# 证据层：执行、产物、签收与 bundle

英文版：[../EVIDENCE.md](../EVIDENCE.md)。

决策记录回答“决定了什么、谁批准”。证据层回答另外三个问题：

| 层 | 问题 | 文件 |
|:--|:--|:--|
| 执行 | 跑了什么命令、退出码、输出、环境？ | evidence/<taskId>/execution.json |
| 产物 | 交付了什么、来自哪个 commit、hash 是什么？ | evidence/<taskId>/artifacts.json |
| 签收 | 谁签了哪份决策、执行和产物 hash？ | evidence/<taskId>/signoff.json |
| bundle | 这四份文件是不是同一版？ | evidence/<taskId>/delivery.json |

每份文件都有自己的 contentHash；delivery.json 把四层串起来，并带 bundleHash。决策记录保持窄；
证据层是可选的、可组合的。

## 1. 执行证据

~~~sh
node bin/preflight.js --exec issue-123
node bin/preflight.js --exec issue-123 --keep-logs \
  --model deepseek-v3 --prompt-file prompts/issue-123.md \
  --trace-id tr-abc --eval-id eval-42
~~~

命令来自记录的 verification.command。执行记录包含：

- command、cwd、startedAt、endedAt、durationMs、exitCode、signal、timedOut
- stdout/stderr 的 sha256、字节数、2000 字符预览
- environment：node、platform、arch、OS release、cwd、已知 CI 变量
- model 名称、prompt 路径 + sha256、traceId、evalId（都由调用方自报）
- logs：默认 null；加 --keep-logs 才把完整 stdout/stderr 写到记录旁边

默认不存全文，只存 hash 和预览；确认输出安全再加 --keep-logs。model/prompt 字段的可信度取决于
传入它的 harness：CLI 无法观察是哪个模型生成了补丁。harness 不传，就保持 null。

命令退出 0 时 --exec 退出 0；失败时退出 2，但执行记录仍然写下来（失败也是证据）。决策
pending 时退出 4。

## 2. 产物证据

~~~sh
node bin/preflight.js --artifacts issue-123
node bin/preflight.js --artifacts issue-123 --add dist --add reports/export.xml
~~~

产物记录包含：

- files：path、size、sha256（目录递归；跳过 .git、.task-preflight、node_modules、.wflow）
- git：HEAD commit、branch、dirty、porcelain 状态 hash（或 available:false）
- ci：已知 CI 变量（GITHUB_RUN_ID、GITLAB_CI、BUILD_BUILDID 等）
- filesHash、contentHash

限制：单次最多 5000 个文件 / 200 MB；项目根之外的产物拒绝。

本地 hash 证明“采集时内容没变”，不证明“这个产物是由那个 commit、那条 CI 构建出来的”。
后者属于 CI attestation（SLSA/in-toto/cosign）。

## 3. 签收证据

~~~sh
node bin/preflight.js --generate-key keys/reviewer.pem
node bin/preflight.js --signoff issue-123 --by alice --role reviewer \
  --comment "approved for release" --key keys/reviewer.pem --evidence pr-42
~~~

签收记录绑定：

- decisionHash：决策记录的 contentHash
- executionHash：执行记录的 contentHash
- artifactManifestHash：产物记录的 contentHash
- by、role、at、comment、evidenceRefs

加 --key 时，用 Ed25519 对 canonical 签收 payload（不含 signature/contentHash）签名。签名里带
公钥和 sha256 指纹。不加 --key 就写未签名记录；bundle 校验默认拒绝未签名 bundle（见 §4）。

私钥管理是本地的事：私钥不进仓库，只存公钥、指纹和签名。--generate-key 写 PKCS#8 PEM 私钥和
.pub 公钥；已存在时没有 --force 会拒绝覆盖。

### 信任清单

~~~json
{
  "sha256:abc...": { "name": "alice", "role": "reviewer" },
  "sha256:def...": { "name": "bob", "role": "release-manager" }
}
~~~

~~~sh
node bin/preflight.js --check --bundle issue-123 --require-signature --trusted-signers trusted.json
~~~

--require-signature 是 fail-closed：必须同时有签名**和** --trusted-signers；没有清单直接退出 2，
不再是 warning。传了清单后，指纹必须在里面，条目必须有非空 name，且签收人 by 必须与 name 一致。
唯一逃逸口是显式 --allow-untrusted，并会在校验结果里留告警。

不传 --trusted-signers 时，合法签名只报“密码学有效但未受信”（除非要求签名）。这是本地
allowlist，不是身份提供方。

## 3.1 四层证据链

execution / artifacts / signoff 各自带 `layerChain`：
`{sequence, kind, previous, layerTip, signature?}`；`layerTip` 对 `{kind, contentHash, previous, sequence}` 取哈希。
签收前会验链（先采产物后采执行、或执行层被整体替换 ⇒ 拒绝签收）。`--chain-tip <taskId>` 打印链尖，
可写入外部账；`--chain-key <pem>` 每层写入即签名，验包会逐层验签。

归档按策略保留（默认每类 20 条，被 delivery 引用的不删）；`--prune <taskId> [--keep N] [--dry-run]` 是显式清理命令。
`--migrate <taskId>` 把 1.1/1.2 记录迁到 1.3，先写 `.bak-<from>`。`--policy <文件>` 只能收紧审批与保留，未知键会被拒绝。

## 3.2 对账

`--reconcile <taskId>` 把记录的声明（验收命令、交付文件路径、所需批准）与实际采集到的证据
（execution.json、此刻重算的 artifacts.json 哈希、审批、signoff.json、delivery.json）逐项比对。
只读，不改记录。结论：`aligned`（退出码 0）、`drifted`（退出码 2）、`unmeasured`（退出码 2，没采集
证据不算通过）。找不到记录或 contentHash 被篡改按 fail-closed 退出 2。

## 4. Bundle

~~~sh
node bin/preflight.js --bundle issue-123
node bin/preflight.js --check --bundle issue-123
node bin/preflight.js --sign-bundle issue-123 --key keys/reviewer.pem
node bin/preflight.js --verify-bundle issue-123 --require-signature --trusted-signers trusted.json
~~~

delivery.json：

~~~json
{
  "bundleVersion": "1.0",
  "taskId": "issue-123",
  "decision":  { "path": ".task-preflight/issue-123.json", "contentHash": "sha256:..." },
  "execution": { "path": ".task-preflight/evidence/issue-123/execution.json", "contentHash": "sha256:..." },
  "artifacts": { "path": ".task-preflight/evidence/issue-123/artifacts.json", "contentHash": "sha256:..." },
  "signoff":   { "path": ".task-preflight/evidence/issue-123/signoff.json", "contentHash": "sha256:..." },
  "chainTip": "sha256:...",
  "git": { "available": true, "commit": "...", "dirty": false, "statusSha256": "sha256:..." },
  "bundleHash": "sha256:...",
  "bundleSignature": { "scheme": "ed25519", "keyFingerprint": "sha256:...", "publicKey": "...", "value": "...", "signedAt": "..." }
}
~~~

--check --bundle 校验：

- 四个链接的 bundleHash
- 每个链接的 contentHash 和文件自身 contentHash
- 决策记录（schema、记录 hash、卡片、状态、审批）
- 执行退出码为 0（除非 --allow-failed）
- 每个产物文件仍存在且 sha256 一致
- 签收里的 decision/execution/artifact hash 与三层一致
- 签收签名和可选 bundle 签名
- 传了 --trusted-signers 时的信任清单（没有 name 的条目拒绝）
- 决策记录的 append-only history 链（断链/中段删行/删尾 ⇒ 错）
- reviewBy 到期（除非 --allow-expired，且会在 checks 里标注）
- 时序：decidedAt ≤ approvedAt ≤ execution.startedAt ≤ signoff.at
- 未签名 bundle **默认拒绝**；--allow-untrusted 才显式放行
- --require-signature 不带 --trusted-signers 是错误（除非 --allow-untrusted）
- 四层 layerChain（decision → execution → artifacts → signoff）与 chainTip
- 每一层存在的逐层签名（--chain-key 写入）
- 脏工作树证据默认拒绝（除非显式 --allow-dirty）

## 5. 可信等级

| 等级 | 你拥有什么 | 能证明什么 |
|:--|:--|:--|
| 记录 | 本地 JSON + contentHash | 文件写入后没被改过 |
| 可复核 | 重算产物 hash、重跑命令、验签 | 检查时的完整性和私钥持有 |
| 外部证明 | CI 身份、IdP、TSA、透明日志 | 谁/什么系统构建并签名，有外部信任锚 |

si-xiang 实现“记录”和“可复核”。外部证明需要外部系统；适配器可以调用 cosign、in-toto、
OIDC 或 TSA，但不内置依赖。随包附带的 `lib/adapters/otel.js` 是 **reference-only**：
只给 harness 提供 trace/eval 元数据的参考形状，不 import OpenTelemetry 包、不向网络导出、不写记录。

## 6. 隐私

- 默认执行日志只存 hash + 2000 字符预览；全文要 --keep-logs。
- prompt 文件只存 hash，不复制进证据目录。
- 私钥不写进仓库；只存公钥和签名。
- 预览里可能含客户数据；把证据目录当普通产物，套用你的密钥/PII 规则。

## 6.1 阶段 B（设计伙伴试用）

`stage-b verify-trial <目录>` 会重验回收的 bundle、校验试用计划 schema、拒绝 fixture 形式的任务名、
检查计划时间窗与签署时间，并写 `trial-result.json`。`stage-b readiness` 会对每个试用目录**重跑**验证 ——
没有可重验 bundle 的手写结果文件不算 —— 给出 0（就绪）/ 4（工程面就绪、外部事实未发生）/ 2（工程面未就绪）。
外部那一半只能由真实设计伙伴与真实试用产生；门禁能验证自洽，不能证明任务真实。

## 7. 边界

- hash 能发现改动，不是签名。
- 签名证明私钥持有者签过，不是身份证明。
- 执行证据记录命令做了什么，不记录模型为什么这么选；trace/eval 是 harness 的责任。
- 产物 hash 不证明构建来源；CI attestation 是另一层。
- 公开检查不深度校验内部卡片 schema，只负责链接和 hash。
