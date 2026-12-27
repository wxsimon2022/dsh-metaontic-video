# v4.6.93 发布核对

实际基线：v4.6.92。

MetaOnticVideo v4.6.93

新增
- 对话卡片展示分段进度和审片提示。支持成片质检、单段补拍，确认后在本机合成新版并保留原片。

优化
- 完善中断恢复指引，暂时隐藏流程画布入口，保留角色库。

验证
- 本地构建、全量测试及成品检查通过。未实测桌面界面、真实付费生成及补拍合成。
- [Actions 52067298644](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/52067298644) 已用同一成品通过 Windows 和 macOS 安装与升级检查。
- 标签 v4.6.93 对应 ef7cebf。GitHub 正式版和附件已核对，SHA-256 为 8b0e24ec8a8fff43b3fbf0112041c8adca6f9a0dfacd5ad8fb97c45b3d4fa9cf。中英文 README 使用稳定的 latest 备用链接。
- npm 已接收，官方源和中国镜像 latest 均为 4.6.93，实际下载包 SHA-512 与原包一致。镜像任务 6b30ad77a0d7e64e6221c3a2。
- 市场索引提交 226af51533eccdff7f7ae4a462549a07013aee04 已推送并回读，GitHub master 上 dsh-metaontic-video 首项为 4.6.93，来源 npm。
- [Gitee 同步任务 52067506145](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/52067506145) 已完成分支、标签同步和正式版附件核验。

指南核对：本地 Markdown 已核对对话进度、审片和恢复、成片质检、单段补拍、本机合成与保留原片，移除隐藏的画布操作步骤并保留角色库说明。PDF 和配图未改。
