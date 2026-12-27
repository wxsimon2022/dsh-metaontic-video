# v4.6.95 发布核对

实际基线：v4.6.94。

MetaOnticVideo v4.6.95

新增
- 视频创作助手支持只写提示词和分镜，确认后可沿用方案制作。交付时检查磁盘空间、视频时长和音画偏差。

优化
- 统一分镜与生成段的对应关系，恢复时核对素材和原任务进度，避免重复生成。

验证
- 本地构建和全量测试通过。成品仅包含视频、图片两个助手的预设、图标及语言文件。未实测桌面交互、旧会话对话或真实付费生成。
- [Actions 52095546659](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/52095546659) 已用同一成品通过 Windows 和 macOS 安装与升级检查。
- 标签 v4.6.95 对应 082fa81。GitHub 正式版及附件已核对，SHA-256 为 22ec9ea67e7ee9ed545515be7fcd7c008c5a2ed9e2fbda4cc297479715f28d82。中英文 README 使用稳定的 latest 备用链接。
- npm 已接收，官方源及中国镜像 latest 均为 4.6.95，实际下载包 SHA-512 与原包一致。镜像任务 6b30eb7cb1c509948bc0831b。
- 市场索引提交 643cc28603b25582ebf1bdf284ac424bbd6ee482 已推送并回读，GitHub master 上 dsh-metaontic-video 首项为 4.6.95，来源 npm。
- [Gitee 同步任务 52096316476](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/52096316476) 已完成分支、标签同步和正式版附件核验。

指南核对：本地 Markdown 已核对两个助手入口、旧会话权限、文字设计转制作、规格与镜号归组、素材核对、任务恢复和交付检查。PDF 和配图未改。
