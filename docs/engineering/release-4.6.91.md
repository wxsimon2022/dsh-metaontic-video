# v4.6.91 发布核对

实际基线：v4.6.90。

MetaOnticVideo v4.6.91

优化
- 减少密钥和风格参数误判，完善脚本审核与渠道鉴权提示。改善 Windows 文件占用时的分段交付和合并恢复，支持确认后用 Chocolatey 安装 FFmpeg。

验证
- 本地构建、测试和 Harness 11 个工具的 Schema 检查通过。[Actions 51930908820](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/51930908820) 的 Windows 和 macOS 安装、升级检查均通过。未实测双平台桌面交互和付费调用。
- 正式标签 v4.6.91 指向 d39d02e。发布过程中合入的 #36 不在此包内。上传别名时本地返回 404，随后确认 GitHub 正式版已公开，版本包和别名包回下载 SHA-256 均为 d03a9459de93bbf59dfc2ea1351260fd7474b76b925150a4da1c5f1ca4578a14，与本地一致。
- npm 已接收，未重复提交。官方源和中国镜像的 latest 均为 4.6.91，下载包 SHA-512 与本地一致。镜像任务 6b2f91d139a840a267fb0773。
- 主分支有新提交，快进后单独完成索引刷新。提交 928ae4a 已推送，GitHub master 回读一致，dsh-metaontic-video 首项为 4.6.91，来源为 npm。
- 已调度 [Gitee 同步任务 51932525678](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/51932525678)。首次因 DNS 解析失败，按原标签重跑后分支和标签已同步，附件验收以流水线为准。

指南核对：本地 Markdown 已核对工作台名称、分开配置密钥、风格选择、脚本审核、鉴权后原任务查询、Windows 文件占用、FFmpeg 安装与恢复合并。PDF 和配图未改。
