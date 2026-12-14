# v4.6.66 发布核对

实际基线：v4.6.65。

MetaOnticVideo v4.6.66

优化
- 补齐 npm 包主入口，指向实际构建产物 dist/index.js；Web 客户端入口指向 dist/client.js，改善宿主按包入口加载时的兼容性。

验证
- 本地构建及测试通过。
- Windows/macOS成品安装及升级为CI上传前置条件。
- 桌面GUI与付费调用未由发布脚本自动验证。
- 核对 GitHub 正式版成品，确认 npm 接收；Gitee 镜像由 GitHub Actions 异步完成。

指南核对：核对包清单入口：主入口 dist/index.js，Web 客户端子路径 dist/client.js；两个构建产物均进入 npm 包。使用说明书不涉及包入口配置，内容无需调整。
