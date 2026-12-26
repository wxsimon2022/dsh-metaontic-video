# v4.6.91 发布核对

实际基线：v4.6.90。

MetaOnticVideo v4.6.91

优化
- 减少密钥和风格参数误判，完善脚本审核与渠道鉴权提示。改善 Windows 文件占用时的分段交付和合并恢复，支持确认后用 Chocolatey 安装 FFmpeg。

验证
- 本地构建及测试通过。
- Windows/macOS成品安装及升级为CI上传前置条件。
- 桌面GUI与付费调用未由发布脚本自动验证。
- 核对 GitHub 正式版成品，确认 npm 接收；Gitee 镜像由 GitHub Actions 异步完成。

指南核对：本地 Markdown 已核对工作台名称、分开配置密钥、风格选择、脚本审核、鉴权后原任务查询、Windows 文件占用、FFmpeg 安装与恢复合并。PDF 和配图未改。
