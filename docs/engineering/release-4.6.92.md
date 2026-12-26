# v4.6.92 发布核对

实际基线：v4.6.91。

MetaOnticVideo v4.6.92

新增
- 视频需求集中确认、导演模式推荐及生成前质量检查。

优化
- 完善制作进度恢复，避免重复提交。改善 Windows FFmpeg 检测、安装验证及路径配置。

验证
- 基线检查 1358 项测试全部通过。正式构建与测试通过。未实测桌面交互、Windows 本机安装 FFmpeg 或真实付费生成。
- [Actions 51936285895](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/51936285895) 首次因 macOS 运行器容量不足取消，重试后 Windows 和 macOS 同一成品安装与升级检查通过。
- 标签 v4.6.92 对应 2a0f469。GitHub 正式版及附件已核对，SHA-256 为 a040629b4140dd99d64cafec0e5511199cbd054bfcdfb27e8ebd341052318712。README 使用稳定的 latest 备用链接。
- npm 已接收，官方源及中国镜像 latest 均为 4.6.92，实际下载包 SHA-512 与原包一致。镜像任务 6b2fa066b4b2a58cda6a7f97。
- 市场索引提交 353b834ef214a4fccf5fe7e3695458decb7109cb 已推送并回读，GitHub master 上 dsh-metaontic-video 首项为 4.6.92，来源 npm。
- [Gitee 同步任务 51938789770](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/51938789770) 首次附件请求失败，按原标签重试后分支、标签和附件核验通过。

指南核对：本地 Markdown 已核对需求收集、导演模式、生成前检查、原任务恢复和 Windows FFmpeg 目录配置及安装验证。PDF 和配图未改。
