# v4.6.73 发布核对

实际基线：v4.6.72。

MetaOnticVideo v4.6.73

优化
- 分镜支持更多脚本标题格式，减少短稿漏识别和片名丢失。
- macOS 安装 FFmpeg 前会检查常用目录，避免重复安装。

验证
- 本地构建及测试通过。
- Windows/macOS成品安装及升级为CI上传前置条件。
- 桌面GUI与付费调用未由发布脚本自动验证。
- 核对 GitHub 正式版成品，确认 npm 接收；Gitee 镜像由 GitHub Actions 异步完成。

指南核对：本地指南已同步脚本片名格式和 Windows、macOS 检测到 FFmpeg 后的配置步骤。默认配置不变，PDF 和配图保留。路径探测为模拟测试，未在双平台实机安装 FFmpeg。
