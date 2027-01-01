# v4.7.6 发布核对

- 基线 v4.7.5，正式标签 v4.7.6 指向 0b07604f225f99a9f88685e6eb7ad4efae73cf1e。
- 优化密钥、剧本、项目编号和制作规格识别，参考图校验、FFmpeg 安装提示和错误上报。包内说明、CHANGELOG、标签和正式版正文一致。本地 Markdown 指南已同步输入示例与排查步骤，README 中英文在线安装继续使用包名。PDF 未修改，指南、配图和比价资料未打包。
- Node 22 构建、1483 项测试、仓库检查、打包预演和 npm 官方源预检通过。未实测双平台真实桌面或付费生成。
- [Actions](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/53060702665) 首次成功，同一成品通过 Windows、macOS 安装升级自动检查。
- [GitHub Release](https://github.com/wxsimon2022/dsh-metaontic-video/releases/tag/v4.7.6) 回下载 metaontic-video-4.7.6.tgz 的 SHA-256 为 16a994b41cab3c8ccf02c88fa0cef033a2689017c385987615425e4a40815e3a，通用链接附件逐字节一致。
- [npm 4.7.6](https://www.npmjs.com/package/dsh-metaontic-video/v/4.7.6) 公开 SHA-512 与附件相同，官方源与中国镜像 latest 均为 4.7.6。
- 回读 master 市场提交 42c2fcd3b1e29beb5e13da455b1a331e00271571，dsh-metaontic-video 首项版本及 dist-tags.latest 为 4.7.6，source.type 为 npm。验收通过。后续完整设备 ID 显示需求未进入该标签。
