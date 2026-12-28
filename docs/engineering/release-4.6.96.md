# v4.6.96 发布核对

基线为 v4.6.95。

MetaOnticVideo v4.6.96

优化
- 视频创作无需再选模式，按内容自动安排分镜，支持按需分阶段审核。视频生成和续拍的总时长上限统一为 180 秒。

## 验证范围

- 核对版本、锁文件、发布说明和正式标签进位，安装文档继续使用固定 npm 包名。
- 网页创建的 Release 缺少附件时，仅追加双平台验收的版本包。已有附件不覆盖。
- 全量构建测试、Windows 和 macOS 安装升级、npm 官方源与市场索引结果以本次 [发布流水线](https://github.com/wxsimon2022/dsh-metaontic-video/actions/workflows/publish.yml?query=branch%3Av4.6.96) 为准。未在本地安装或进行付费生成。

## 2026-12-28 发布验收

**已完成**。原标签 `v4.6.96` 保持在 `96f34b7`，沿用 [GitHub Release](https://github.com/wxsimon2022/dsh-metaontic-video/releases/tag/v4.6.96) 的原附件，没有重新打包。

- [原运行 #198](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/52203181943) 完成构建、Windows 和 macOS 安装升级检查及 Release。npm 将相对路径解释为 Git 仓库，上传失败。master 已改用绝对路径。
- 发布前使用 Node 22.24.0、npm 11.21.3 验证。6 项发布测试、官方源预检与原包 dry-run 通过。成品 `metaontic-video-4.6.96.tgz` 的 SHA-256 为 `4f0a5a95a8d6e67a824d68208f8bf7c0af1e9916f155c196d0372c1f2d0e23a0`。
- [补发运行 #199](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/52230106885) 在单独授权的 `recovery/npm-4.6.96` 分支校验原标签和附件后，通过 OIDC 上传。npm 可信发布者状态为 Valid。审核期间版本显示 Validating，未重复上传。finalize 已核实公开包 SHA-512 与原包相同，官方 latest 为 `4.6.96`。
- [市场提交 22dcaa9](https://github.com/wxsimon2022/dsh-metaontic-video/commit/22dcaa9f54d61ecaa760cb4830ad03ceed1892a9) 已回读。master 的首项版本与 latest 均为 `4.6.96`，来源为 `npm`。已撤销临时分支规则并确认允许分支数恢复为 0，保留原正式标签规则。
- 本次分两次运行验收。新版工作流从全新正式标签触发到市场更新的完整单次运行，留待下一次授权发版核对。日常发布遵循[标签发布指南](npm-tag-publish.md)，不沿用临时分支授权。
