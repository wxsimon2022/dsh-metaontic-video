# v4.6.94 发布核对

实际基线：v4.6.93。

MetaOnticVideo v4.6.94

优化
- 创作前检查密钥格式，脚本鉴权失败时指明配置项。分段生成更早提示缺少 FFmpeg，改进 Windows 安装排查。分镜检查集中提示时间线、对白覆盖问题并定位音频错误。

验证
- 本地构建和全量测试通过。未实测桌面界面、真实付费生成及 Windows 实机安装 FFmpeg。
- [Actions 52069162509](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/52069162509) 已用同一成品通过 Windows 和 macOS 安装与升级检查。
- 标签 v4.6.94 对应 8063bfa。GitHub 正式版及附件已核对，SHA-256 为 73d4eaacd830bed3c57e5288c458a10b151bcd2ed3e049b67aad4886997cb335。中英文 README 使用稳定的 latest 备用链接。
- npm 已接收，官方源及中国镜像 latest 均为 4.6.94，实际下载包 SHA-512 与原包一致。镜像任务 6b30b182a0d7e64e6221d00b。
- 市场索引提交 3dee366f738cc39882a3c3d4f6d70b96a480da9e 已推送并回读，GitHub master 上 dsh-metaontic-video 首项为 4.6.94，来源 npm。
- [Gitee 同步任务 52069414748](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/52069414748) 已完成分支、标签同步和正式版附件核验。

指南核对：本地 Markdown 已核对智能创作密钥预检、文本鉴权、分段交付和合并提示、Windows 安装排查及分镜时间线、对白、音频定位。PDF 和配图未改。
