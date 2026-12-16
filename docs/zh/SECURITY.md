# 安全与数据处理

- **本地优先**：命令只写 --root 指定的目录（默认当前目录）、操作系统临时目录里的临时文件，
  以及运行时的捕获文件。不联网。
- **最小字段**：记录保存任务句、决策、决策字段、验收命令和你提供的证据引用。不要把密钥、
  客户数据或完整 prompt 写进 task、decision、evidence。
- **脱敏**：必须引用敏感内容时，写工单号或路径，不要写内容。commit 哈希或引文通常就够了。
- **历史**：每次写入追加一行到 .task-preflight/history/<taskId>.jsonl，包含 revision、时间、
  状态、contentHash、previousHash，不重复记录正文。--check 会**验链**（中段删行、删尾、记录被
  重写都判错；历史文件缺失也是错，不当作"没有可查的证据"）。要删除某个任务时，连同历史目录一起删。
- **完整性**：记录带 canonical JSON 的 contentHash。--check 发现哈希不匹配就失败；覆盖、批准、
  驳回、执行被篡改的记录都会被拒绝。这能发现静默改动，不证明身份。
- **审批**：--approve 拒绝自批（approver = decidedBy）与重复批准人；dual 记录需要两名不同批准人
  （可选两把不同密钥）。--check 会复验这些，以及 approvedAt ≥ decidedAt 与 reviewBy 到期。
- **执行**：--exec 拒绝被篡改的记录、pending/rejected 记录、缺少批准、以及决策/批准时间在未来的
  记录；这些检查通过之后才真正运行命令。
- **签名**：未签名 bundle 默认拒绝；--require-signature 还必须带 --trusted-signers；信任清单里
  没有 name 的条目拒绝。--allow-untrusted 是唯一显式逃逸口，且会以告警标注。
- **删除**：删除 .task-preflight/<taskId>.json、.task-preflight/history/<taskId>.jsonl、
  .task-preflight/evidence/<taskId>/ 和 .wflow/data/four-symbol/<taskId>.json。工具不在别处保留第二份。
- **证据目录**：.task-preflight/evidence/<taskId>/ 里有执行预览（stdout/stderr 前 2000 字符）、
  产物路径和 hash、签收记录、delivery.json。预览可能含客户数据；全文日志只在 --keep-logs 时写入，
  按敏感产物处理。
- **私钥**：--generate-key 写 PKCS#8 PEM 私钥到仓库外（Unix 上 mode 600）和 .pub 公钥。签收记录
  只存公钥、指纹和签名。不要把私钥提交进仓库。
- **签名与信任**：合法 Ed25519 签名证明私钥持有，不证明法律身份。--trusted-signers 是本地指纹
  清单；IdP/SSO 是另一层。--trusted-approvers 要求每条审批都有签名且指纹对应同一姓名。
- **脏工作树**：--exec / --artifacts 默认拒绝脏树（证据必须描述可复现的树）；--allow-dirty 是显式
  标记的逃逸口，验包默认拒绝脏证据（除非验包也显式 --allow-dirty）。
- **证据链**：execution → artifacts → signoff 线性成链；断链拒绝签收，验包逐层校验链尖与逐层签名。
- **单写者**：记录/证据写入取按项目隔离的锁（原子 mkdir + 陈旧接管）；第二个写者 fail-closed。
- **阶段 B**：`stage-b readiness` 退出码 4 = 工程面就绪、外部事实（已签设计伙伴/已核验真实试用）未发生；
  不代表已开始分发。
- **--check --run 会执行命令**：它用 shell 运行记录里的 verification.command。只对可信记录使用，
  就像对待 PR 里的脚本一样。
- **无遥测**：不收集使用数据。

安全问题请私下报告维护者；不要在公开 issue 里贴可复现的攻击代码。
