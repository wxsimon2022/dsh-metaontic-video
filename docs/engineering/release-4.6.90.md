# v4.6.90 发布核对

实际基线：v4.6.89。

MetaOnticVideo v4.6.90

新增
- 分镜审片台、八套导演模板、角色造型管理、发音词典与作品中心，支持版本对比、画面抽检和画布备份恢复。

优化
- 镜头连续性、补拍建议、费用核对与草稿保护。

验证
- 本地 Node 22 构建和全量测试通过。发版前 1343 项回归通过，正式构建的 11 个工具输出 Schema 通过本机 Harness 校验。
- [双平台检查](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/51888632589)中 Windows 首次通过，macOS 首次排队后取消，沿用原标签和同一成品续跑后通过。两端均完成新装和升级自动检查。未做真实桌面或付费生成实测。
- GitHub 正式版说明和成品已核对。标签提交 `982101bc01894732a566c3c449d743756017d4f7`，SHA-256 为 `711b8fc55c61e3ca545c52eafa7cf9122518b16754068cbd6a130033fa270d61`。
- npm 官方源已接收并公开 dsh-metaontic-video@4.6.90。中国镜像同步任务 `6b2f3fca1585061d4bb58c63` 成功。两端完整清单的 latest 均为 4.6.90，发布时间、integrity、下载包与本地成品 SHA-512 核对通过。
- [市场索引提交](https://github.com/wxsimon2022/dsh-metaontic-video/commit/1f50f9691dcb2672e55cea700dc3a3d3941ba8e3)已推送并回读，首项为 4.6.90，来源为 npm。
- [Gitee 同步任务](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/51893981874)成功。

指南核对：本地 Markdown 已同步导演模板、角色造型和声音、发音词典、作品中心、审片与本机模型、备份恢复、补拍草稿保护及费用核对。PDF 与配图未改动。
