# v4.6.92 发布核对

实际基线：v4.6.91。

MetaOnticVideo v4.6.92

新增
- 视频需求集中确认、导演模式推荐及生成前质量检查。

优化
- 完善制作进度恢复，避免重复提交。改善 Windows FFmpeg 检测、安装验证及路径配置。

验证
- 本地构建及测试通过。
- Windows/macOS成品安装及升级为CI上传前置条件。
- 桌面GUI与付费调用未由发布脚本自动验证。
- 核对 GitHub 正式版成品，确认 npm 接收；Gitee 镜像由 GitHub Actions 异步完成。

指南核对：本地 Markdown 已核对需求收集、导演模式、生成前检查、原任务恢复和 Windows FFmpeg 目录配置及安装验证。PDF 和配图未改。
