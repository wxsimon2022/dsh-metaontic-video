# v4.7.4 发布核对

- 基线 v4.7.3，正式标签 v4.7.4 对应 d924aa6253d849bbc88bc0763052dfa0baf64a85。
- 工作台新增项目置顶、批量归档、作品版本对比与选用、分段费用查看。优化进度刷新、阶段查看、窄屏布局、任务防重和画布断点恢复。包内说明、CHANGELOG、标签和正式版正文一致。
- Node 22 构建、1474 项测试、仓库检查、打包预演和官方源预检通过。README 在线安装入口沿用包名，本地 Markdown 指南已同步工作台操作并核对防重恢复说明。未修改 PDF，指南和比价资料未入包。
- [Actions](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/52976194526) 首次运行通过。同一成品通过 Windows 和 macOS 安装与升级自动检查。隔离浏览器检查范围见工作台验证记录，未实测真实桌面交互和付费渠道。
- [GitHub Release](https://github.com/wxsimon2022/dsh-metaontic-video/releases/tag/v4.7.4) 回下载 metaontic-video-4.7.4.tgz 的 SHA-256 为 87380ceef8f7e9b914370d54869b5f90ec1658683b3ffef8aa787836d976b9f7，通用附件逐字节一致。
- [npm 4.7.4](https://www.npmjs.com/package/dsh-metaontic-video/v/4.7.4) 公开 SHA-512 与附件一致，官方源和中国镜像 latest 均为 4.7.4。
- 回读 master 市场提交 e8e302609752a904633dba410eba5c7919607ccf，dsh-metaontic-video 首项和 dist-tags.latest 均为 4.7.4，source.type 为 npm。验收通过。
