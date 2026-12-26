# v4.6.89 发布核对

实际基线：v4.6.88。

MetaOnticVideo v4.6.89

优化
- 统一画布生成预检与对白时长估算，避免角色引用失效和多窗口画布覆盖，提升画布操作流畅度。

验证
- 本地 Node 22 编译、构建及全量测试通过。发布前 1324 项回归通过，本机 Harness 校验器确认 11 个工具输出 Schema 有效。
- [Windows 与 macOS 检查](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/51882231653)使用同一份成品完成新装及升级。未实测桌面 GUI 或付费生成。
- GitHub 上传作业首次返回 release not found。下载公开版本附件与固定链接附件复核，两者 SHA-256 与本地成品一致。仅重跑失败作业后流水线成功，已回读正式版说明。
- 标签提交 `7930652ec5bfd593617998fa7f25d856228ce4bb`，成品 SHA-256 为 `9fc5311e5f3de69d5b6b32db0ad4eebfd9135ce9a2666fe036972feaa6290c8d`。
- npm 官方源已接收 dsh-metaontic-video@4.6.89，提交记录为 submitted。官方成品已公开，下载包与本地 SHA-512 一致。
- 中国镜像任务 `6b2f2381a0d7e64e621d104b` 成功。两端完整清单的 latest 均为 4.6.89，发布时间、integrity 和镜像安装包 SHA-512 已核对。
- [市场索引提交](https://github.com/wxsimon2022/dsh-metaontic-video/commit/f58b20371b3288de2128f28de379cee38e68c5b5)已推送并回读，首项为 4.6.89，来源为 npm。
- 已成功完成 [Gitee 同步任务](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/51882421872)。

指南核对：已同步本地 Markdown，核对普通对话和画布入口、预检、对白超时处理、角色引用及跨窗口保存冲突恢复。PDF 与配图未改动。
