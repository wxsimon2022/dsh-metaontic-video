# v4.6.60 发布核对

实际基线：v4.6.59。

MetaOnticVideo v4.6.60

新增
- 版本号旁可一键复制设备编号，新设备使用 dsh- 前缀，老设备编号不变。

优化
- 改进对白时长审核、分镜识别、项目参数与修订提示，减少 Windows 重复安装 FFmpeg。

验证
- 本地构建及测试通过。
- Windows/macOS成品安装及升级为CI上传前置条件。
- 桌面GUI与付费调用未由发布脚本自动验证。
- 核对 GitHub 正式版成品，确认 npm 接收；Gitee 镜像由 GitHub Actions 异步完成。

指南核对：本地指南已同步设备编号和复制、注册提示、Windows FFmpeg 检测、分镜、项目修订和对白审核。Windows 和 macOS 共用匿名身份与审核逻辑。Windows 路径模拟验证，macOS Chrome 预览验证深浅主题、窄屏和复制，未做双平台真实 Harness 桌面或付费调用验证。PDF 与配图未改。
