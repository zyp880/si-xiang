# 供应链

本页说明 si-xiang 对你收到的软件承诺什么、不承诺什么。它不是合规认证。

## 包里有什么

- `bin/`、`lib/`、`scripts/`、`stage-b/`、`test/` 下的 JavaScript 源码。
- 隐藏的 `.wflow/` 运行时目录：打包时从工程源树生成的构建产物。注释被剥离或改写；
  可执行代码不变。
- `manifest.json`：打包文件清单、逐文件摘要，以及生成文件的 `sourceHashes` 记录。
- `DECOUPLING.json`：机读声明 —— 没有引用或打包任何内部工具。

## 依赖

- **运行时：** 无。包只使用 Node.js 标准库。没有 `dependencies` 块、没有
  `node_modules`、没有安装期 postinstall 脚本。
- **测试：** 无（只用 `node:test`）。
- **运行期网络：** 无。CLI 不发网络请求、不采集遥测。
- **第三方代码：** 目前没有打包任何第三方代码。如果以后加入，必须先把其完整许可证
  文本记进 `THIRD-PARTY-NOTICES` 并更新 `NOTICE`，然后才能发布。

## 构建可复现性与完整性

- `manifest.json` 为每个打包文件记录一个 sha256 摘要；打包器把打包文件与源树比对
  （漂移检查），不一致即失败。
- `sourceHashes` 记录每个生成文件的源路径与摘要。
- 干净环境探针（`node test/clean-env-probe.js`）把包复制到全新目录，在那里运行 CLI
  的三条探针加一条负控制，验证包不引用回工程目录。

**诚实的边界：** `manifest.json` 里的校验和只证明「打包时的完整性」。它们不是分离
签名，也不是「谁构建了这个包」的密码学证明。能改写包的人同样能改写 manifest。

## 运行期的签名与校验

- CLI 生成的 bundle（`--bundle`）默认未签名，`--check --bundle` 在没有签名时会
  **拒绝**它们。
- 签名使用 Ed25519。配合 `--require-signature --trusted-signers <file>` 时，验证方
  只接受你信任清单里列名的签名者。信任清单必须带外分发。
- 内容哈希与链能发现静默修改；它们不是身份证明。签名证明某私钥持有者签了名，不证明
  其法律身份。
- 产物哈希证明采集时刻的完整性，不证明构建来源。

## CI 与依赖更新自动化

- `.github/workflows/ci.yml` 在干净 runner 上跑测试套件，并把每个 GitHub Action 钉死
  到完整 commit SHA（注释里写发布标签）。
- `.github/dependabot.yml` 每周提一次 GitHub Actions 更新（上限 3 个）；升级必须保持
  SHA 钉死。
- CI 以 `permissions: contents: read` 运行，不上传任何东西。

## 校验你收到的一份副本

~~~sh
node test/clean-env-probe.js
node scripts/verify-manifest.js
npm test
~~~

三者都离线运行。探针验证包自包含（三条正探针 + 一条负控制）；`verify-manifest.js`
在已安装的包里校验文件内容与 `manifest.json` 一致（该脚本只在带 manifest.json 的
构建包里有意义）；测试套件验证 CLI 契约。它们都不证明包来自规范仓库；请把 manifest
摘要与随发布一起公布的发布记录比对。

## 不在范围内

- SLSA 等级、in-toto 证明、sigstore/cosign 签名与透明日志都**没有**实现。不要声称
  本包符合它们。
- 签核密钥的证书透明度、OIDC 身份或吊销机制。
