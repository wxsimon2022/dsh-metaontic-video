# v4.6.88 发布核对

实际基线：v4.6.87。

MetaOnticVideo v4.6.88

新增
- 创作工作台、流程画布、模板与角色库，支持智能分镜、批量生成、成片抽检和分段补拍。

优化
- 镜头设计、对白发音、角色妆造一致性、图片高清转换、局部复审、任务恢复与进度展示。

验证
- 本地 Node 22 类型检查、构建、全量测试通过。发版前 1317 项回归通过，使用本机 Harness 校验了 11 个工具输出 Schema。
- [双平台检查](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/51879895000)通过，Windows、macOS 使用同一份成品验证新装和升级。未实测桌面 GUI 或付费调用。
- GitHub 正式版说明和成品核对通过。标签提交 `f5056809cd0d5f12b3242d65749a32ffe6628f97`，成品 SHA-256 为 `57090c912b93f5fc1c356a3608ae5b8d79f0b0db8848497c73df3c58fa165bcb`。
- npm 官方源已接收 dsh-metaontic-video@4.6.88，提交记录为 submitted。官方清单已公开，下载包与本机成品 SHA-512 一致。
- 中国镜像同步任务 `6b2f1e77b08c5260945a36cf` 成功。官方与镜像完整清单的 latest 均为 4.6.88，发布时间、integrity 和镜像下载包 SHA-512 校验通过。最低支持版本保持 4.6.87。
- [市场索引提交](https://github.com/wxsimon2022/dsh-metaontic-video/commit/951337513eb6f0b064e181a450491ca1ccc33efa)已推送并回读，首项为 4.6.88，来源为 npm。
- 已成功完成 [Gitee 同步任务](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/51880147679)。
- 服务端宣传页源码已更新，通过 SEO 与 23 项 FAQ 一致性检查，未部署到生产环境。

指南核对：已核对本地 Markdown 的工作台入口、画布模板、角色参考、生成确认、增量执行、任务恢复、续拍导出、局部复审、图片高清和成片补拍操作。PDF 与配图保留原件。
