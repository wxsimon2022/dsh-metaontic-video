# v4.7.3 发布核对

- 基线 v4.7.2，正式标签 v4.7.3 对应 f808543084c9f5d22f61ba3363004cc29e4c5ad2。
- 优化创作选项空格与连字符兼容性，支持更多镜头编号格式，减少多镜头合并行数误报。CHANGELOG、包内说明、标签与 Release 一致。
- Node 22 构建、仓库检查、1454 项测试、打包预演、官方源预检通过。审计中危 4 项、高危 2 项，排除开发依赖后为 0。README 在线入口有效，本地 Markdown 指南同步两项写法，PDF 未修改，未打包指南与比价资料。
- [Actions](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/52934215671) 首次运行通过。同一成品通过 Windows 和 macOS 安装与升级自动检查。未单独执行实际 Harness Schema 解析器、桌面交互或付费渠道验证。
- [GitHub Release](https://github.com/wxsimon2022/dsh-metaontic-video/releases/tag/v4.7.3) 回下载 metaontic-video-4.7.3.tgz 的 SHA-256 为 77d3fbbee8d090efea8411339ac9188a943b6a987f60cb9a82d8ce8401e57796，通用链接附件逐字节一致。
- [npm 4.7.3](https://www.npmjs.com/package/dsh-metaontic-video/v/4.7.3) 等待公开后复核 SHA-512 与附件一致，官方源与中国镜像 latest 均为 4.7.3。
- 回读 master 市场提交 ff4c4b804cc481bddd9552a3b88e35d639561378，dsh-metaontic-video 首项和 dist-tags.latest 均为 4.7.3，source.type 为 npm。验收通过。
