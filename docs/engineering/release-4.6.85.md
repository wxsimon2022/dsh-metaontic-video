# v4.6.85 发布核对

实际基线：v4.6.84。

MetaOnticVideo v4.6.85

优化
- 缺少密钥时提前提示，鉴权失败时引导排查，改进短脚本识别和 Windows 下 FFmpeg 安装报错提示。Node.js 运行环境要求调整为 22.12 至 22.x。

验证
- 本地构建及测试通过。
- Windows/macOS成品安装及升级为CI上传前置条件。
- 桌面GUI与付费调用未由发布脚本自动验证。
- 核对 GitHub 正式版成品，确认 npm 接收；Gitee 镜像由 GitHub Actions 异步完成。

指南核对：已同步本地指南的密钥配置、鉴权、短稿片名与 Windows 软件源排查步骤。Node.js 由宿主提供。PDF 与配图保留本地。
