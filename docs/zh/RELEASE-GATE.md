# 发布门禁

所有检查通过后才能发布。当前状态：**v1.4.1 已发布**（首次公开可用日：2026-12-19，见 NOTICE；v1.4.0 首次公开可用日：2026-12-18）。

首发渠道：本源码仓库 / 技能包目录（`skills-pack/si-xiang`）。npm publish 不是首发渠道；如后续使用 npm，同一套门禁照用，且第 10 项须在打包后的 tarball 上重跑。

| # | 检查 | 谁 | 状态 |
|:--:|:--|:--|:--|
| 1 | 许可证存在且正确 —— `FSL-1.1-MIT`（Functional Source License v1.1，MIT Future License）；LICENSE、NOTICE、package.json 与 directory 草稿一致 | 工程 | 就绪 |
| 2 | 包名可用且与入口一致 | 工程 | 就绪（发布时再确认） |
| 3 | 没有阻塞 issue | 工程 | 就绪 |
| 4 | 对外措辞与仓库词汇一致 | 工程 | 就绪 |
| 5 | 源码可追溯到构建 | 工程 | 就绪（manifest sourceHashes） |
| 6 | 人读面不出现内部术语 | 工程 | 就绪（机器扫描） |
| 7 | 具名的人签核发布 | **人** | 已签核 —— qingfengxiyu（2026-12-19） |
| 8 | 免费/付费边界已说明 | 工程 + 人 | 就绪 |
| 9 | 测试通过（npm test → scripts/test.js） | 工程 | 就绪 |
| 10 | npm tarball 包含 .wflow，且解包后 CLI 可运行 | 工程 | 就绪（打包清单含 `.wflow`；解包 CLI 冒烟 exit 0） |
| 11 | 执行 / 产物 / 签收 / bundle 测试通过 | 工程 | 就绪 |
| 12 | Ed25519 生成/签名/验签往返通过 | 工程 | 就绪 |
| 13 | 包里没有私钥或完整执行日志 | 工程 | 就绪（扫描 tarball） |
| 14 | 包里没有内部账本（任务跟踪、时间账本）、缺陷库、评分规则或治理工具 | 工程 | 就绪（扫描 tarball） |
| 15 | 法律元数据完整且无未解占位：NOTICE 载明产品、规范仓库、许可证、许可证标识、版权持有者、版权年份，以及每个已发布版本的 `First public availability date for v<版本>: <YYYY-MM-DD>` 一行；PATENTS、TRADEMARKS、THIRD-PARTY-NOTICES 在位；PATENTS 与 TRADEMARKS 带 "Legal review required" 声明 | **工程 + 人** | 就绪（v1.4.1 日期：2026-12-19；v1.4.0 日期：2026-12-18） |
| 16 | 社区与仓库文件在位：CODE_OF_CONDUCT.md（带机读字段 `Report contact:` —— 受监控的保密邮箱，与 `Responders:` —— 至少两个名字、逗号分隔；公开发布前填写）、CONTRIBUTING.md（贡献者权利、入站条款、许可声明）、SECURITY.md（私密漏洞报告渠道）、AGENTS.md、CHANGELOG.md、.gitattributes、.gitignore、.github/workflows/ci.yml（action 按 commit SHA 钉死）、.github/PULL_REQUEST_TEMPLATE.md、.github/dependabot.yml | 工程 | 就绪（行为准则联系人与响应人名单已填） |
| 17 | 公开文档完整：docs/ 下有 INSTALL、UPGRADING、ROLLBACK、UNINSTALL、TROUBLESHOOTING、SUPPLY-CHAIN、QUICKSTART、BOUNDARY、EVIDENCE、SECURITY、THREAT-MODEL、RELEASE-GATE；docs/zh/ 有对应中文版；README 中英文均列出；所有链接可解析 | 工程 | 就绪 |
| 18 | 脱耦经机器验证：DECOUPLING.json 报告 `decoupled: true` 且打包文件的文本面/注释面/耦合面命中为空；打包文件不引用打包工程或项目目录路径 | 工程 | 就绪（构建期扫描） |
| 19 | 机检发布门禁 `open-release-gate` 在打包目录上通过（机检第 1、13–18 项） | 工程 | 就绪 |

v1.4.1 的全部检查已签核（签核人：qingfengxiyu，2026-12-19）。绿色构建不等于发布。

发布门禁是阻断性门禁：任一项不通过即驳回；唯一例外是发布负责人书面裁决并登记在项目登记册中。

决策记录是流程辅助，不是法律或合规意见。不要把它当这些来宣传。
