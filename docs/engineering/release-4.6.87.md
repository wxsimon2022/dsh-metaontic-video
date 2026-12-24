# v4.6.87 发布核对

实际基线：v4.6.86。

MetaOnticVideo v4.6.87

优化
- 改善错误诊断信息与校验提示，图片、清晰度、项目计划和续拍问题定位更准确，并兼容更多脚本代码块格式。
- 最低支持版本提升至4.6.87，旧版需升级后继续创作。

验证
- 本地类型检查、构建及全量测试通过。
- Windows 与 macOS 使用同一成品通过 CI 安装及升级检查，不等同于实际桌面验证。 [GitHub Actions](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/51594887117)
- 桌面 GUI 与付费调用未由发布脚本自动验证。
- GitHub 正式版成品已核对，npm 官方源已接收并公开版本元数据，updatePolicy 为 revision 11、minimum_version 4.6.87。成品 SHA-256：`923d2ac07291ac6cc26e7ab68324293b9efbc4b25a6951ee16b9dd2600d60591`。
- 插件市场索引已推送并回读确认 4.6.87、来源 npm。 [索引提交](https://github.com/wxsimon2022/dsh-metaontic-video/commit/01dfcb6ddd855ccd095ac2151b94b1e58213dcb7)
- Gitee 镜像任务已成功，正式版附件与说明核对通过。 [同步任务](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/51596118324)
- 中国 npm 镜像已同步至 4.6.87；`latest` 的 updatePolicy 为 revision 11、minimum_version 4.6.87。官方源与镜像包的 `dsh.bundle`、SHA-512 完整性及 `latest` 清单核对通过。 [同步校验](../../scripts/sync-npm-mirror.mjs)

指南核对：核对插件更新与最低版本策略说明，明确强制更新不提供暂缓、旧版需升级后继续创作，并补充纯文本代码块脚本格式；本地 Markdown 已同步，PDF 与配图保留原文件，不纳入仓库或发布包。
