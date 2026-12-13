# v4.6.50 发布核对

实际基线：v4.6.49。

MetaOnticVideo v4.6.50

优化
- 完善 FFmpeg 在 Windows、macOS 与常见 Linux 环境的安装引导和安装路径识别。

验证
- 本地构建及测试通过。
- Windows/macOS成品安装及升级为CI上传前置条件。
- 桌面GUI与付费调用未由发布脚本自动验证。
- 核对 GitHub 正式版成品，确认 npm 接收；Gitee 镜像由 GitHub Actions 异步完成。

指南核对：已核对并更新本地使用说明书，补充 Windows x64/ARM64、Intel/Apple 芯片 Mac、常见 Linux 环境和自定义 FFmpeg 路径说明；PDF 与配图未改。
