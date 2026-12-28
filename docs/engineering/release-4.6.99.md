# v4.6.99 发布核对

- 基线 v4.6.98，标签 v4.6.99 指向 e7165c119167420dc32d5fe18e258bf993d9dd6a。分镜正文分块、旧稿保护、缺项与路径提示已核对。CHANGELOG、包内说明、标签及正式 Release 一致。
- Node 22.24.0 构建、1418 项测试、仓库检查、官方源预检及打包清单通过。README 在线安装入口仍有效。本地 Markdown 已同步，PDF 未修改，说明书、配图及比价资料未打包。
- [Actions](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/52313695201) 首次 macOS 排队取消，仅重跑未通过任务，保留原成品和 Windows 结果。两平台共用脚本保存逻辑，同包自动安装和升级通过。未做桌面交互或真实付费验证。
- [GitHub Release](https://github.com/wxsimon2022/dsh-metaontic-video/releases/tag/v4.6.99) 的 metaontic-video-4.6.99.tgz 与 metaontic-video.tgz 逐字节一致，SHA-256 均为 d4632a615e2fa86a01944c6221ee0d1ab1462fca1cab64e34fe09aad8466465e。
- [npm 4.6.99](https://www.npmjs.com/package/dsh-metaontic-video/v/4.6.99) 官方 SHA-512 与附件一致，官方 latest 和中国镜像均为 4.6.99。
- GitHub master 市场提交 91f81ae5b2bb772a67c57d2ae60887c53b576dcb。回读 dsh-metaontic-video 首项与 dist-tags.latest 均为 4.6.99，source.type 为 npm。
