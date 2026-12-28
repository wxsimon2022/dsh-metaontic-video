# v4.6.98 发布核对

- 基线 v4.6.97，标签 v4.6.98 指向 30418d12e8f58e4af93d9b5605d5999d64e86bd7。
- 优化视频提交核实与分段编号、剧本接口和模型报错、项目编号及参数提示。CHANGELOG、包内说明、标签和 Release 一致。
- 本地 Node 22.24.0 构建通过，1413 项测试全部通过，仓库检查、预检和打包清单通过。README 在线入口无需调整。本地 Markdown 已同步核对，PDF 未修改，指南和比价资料未打包。
- [Actions](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/52261043901) 六项一次通过。项目编号归一后使用实际项目目录保存剧本，两平台共用逻辑。Windows 和 macOS 同包自动安装升级通过，未做桌面交互或真实付费调用。
- [GitHub Release](https://github.com/wxsimon2022/dsh-metaontic-video/releases/tag/v4.6.98) 首次回读网络中断，重试成功。metaontic-video-4.6.98.tgz 与 metaontic-video.tgz 的 SHA-256 均为 2d93e184999ba4ba5ed04ee9f963eb60135f7f7994d97969c825ed7bbf5e0667。
- [npm 4.6.98](https://www.npmjs.com/package/dsh-metaontic-video/v/4.6.98) 官方 SHA-512 与附件一致，latest 和中国镜像均为 4.6.98。
- master 市场提交 c9c856ee275c699bf18cf58702ac11c48b28081a，首项及 dist-tags.latest 均为 4.6.98，source.type 为 npm。验收通过。
