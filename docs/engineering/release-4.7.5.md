# v4.7.5 发布核对

- 基线 v4.7.4，正式标签 v4.7.5 对应 ac3ba67d869f419f7f8a4e44f7d19ddbb2996b3c。
- 新增工作区本地导演模板记忆与常用推荐，支持关闭和清空。CHANGELOG、包内说明、标签及正式版正文一致。本地指南已核对最近 20 次、至少使用两次、最多推荐两个和关闭即清空。README 安装入口沿用包名。PDF 未修改，未打包指南、配图和比价资料。
- Node 22 构建、1475 项测试、仓库检查、打包预演和 npm 官方源预检通过。未执行真实 Harness 桌面交互或付费调用。
- [Actions](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/52985313084) 前两次因 macOS 托管机器分配超时取消，仅重跑失败任务。第三次通过，复用原成品和 Windows 结果。Windows 与 macOS 安装升级自动检查均通过。
- [GitHub Release](https://github.com/wxsimon2022/dsh-metaontic-video/releases/tag/v4.7.5) 原附件 metaontic-video-4.7.5.tgz 回下载 SHA-256 为 58e96026f149bf40a3024e40a95f862562932d7fe10a7f696ee290aa50e57414，通用附件逐字节一致。
- [npm 4.7.5](https://www.npmjs.com/package/dsh-metaontic-video/v/4.7.5) 官方源 SHA-512 与原附件一致，官方源和中国镜像 latest 均为 4.7.5。
- 回读 master 市场提交 46151a8c5f9c8b992440f28e31b6c055d512463e，dsh-metaontic-video 首项与 dist-tags.latest 均为 4.7.5，source.type 为 npm。验收通过。后续报错排查的代码变更未进入该标签。
