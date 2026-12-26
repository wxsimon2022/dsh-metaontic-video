# <img src="https://ai.mybfs.cn/promo/readme-title-zh.svg" width="840" height="44" alt="dsh-metaontic-video · DeepSeek Harness AI视频与图片创作插件" />

[English](./README.en.md)

[![DSH Insights health](https://dsh-insights.com/badge/wxsimon2022/dsh-metaontic-video.svg)](https://dsh-insights.com/p/wxsimon2022/dsh-metaontic-video/?utm_source=badge&utm_medium=readme&utm_campaign=wxsimon2022/dsh-metaontic-video)

MetaOnticVideo 是 DeepSeek Harness（DSH）的 AI 视频与图片创作插件，帮助个人创作者和小团队把想法或参考素材变成可用视频与图片。视频可审核脚本、分镜与预算，再分段生成、续拍并合并；图片可文生图、基于原图修改，并先看预览再决定是否生成高清版。

## 能做什么

- **视频创作**：从创意、脚本和分镜走到文生视频、图生视频、分段续拍与本机合并。支持按题材设计镜头、核对分镜与执行词、本地抽帧回看构图和切换，按实测时间定位问题段。补拍单段并审片确认后，可在本机合成新版，保留原片。对话卡片展示脚本检查建议、当前生成段和参考进度。遇到中断时，可让助手查询原任务或继续下载与合并。普通对话不会自动创建画布。画布可按时间轴审片、对比版本和单镜补拍，作品中心可回看视频。
- **流程画布**　从文字或角色编排镜头，可先出分镜图再调整顺序、时长和描述，也可一次添加完整流程。分镜转视频会复用已有图片，多个镜头自动连接合并节点。添加草稿不会提交生成任务。
- **图片创作**：按描述生成图片或基于一张原图修改，支持 7 种比例；先出约 1K 预览，确认后可另付费生成约 2K 高清。

脚本、图片和视频分别使用插件设置中配置的文本、图片和视频模型；普通对话仍使用 Harness 会话模型。文本脚本调用按渠道实际用量计费，不单独弹审批；视频生成仍须审核并确认费用。

图片与视频按接入渠道用量计费，生成前需确认费用。

## 在线安装

在 Harness「插件 → 添加插件」中直接输入包名 `dsh-metaontic-video`（[npm 官方包](https://www.npmjs.com/package/dsh-metaontic-video)）。中国大陆网络由 DSH 自动优先选择中国镜像源；Windows 与 macOS 使用同一个安装包。

GitHub 备用：

```text
https://github.com/wxsimon2022/dsh-metaontic-video/releases/latest/download/metaontic-video.tgz
```

## 开始使用

1. 打开插件设置，选择 **MetaOntic AI**，填写 API密钥并保存。
2. 在会话中按任务选择 **视频创作助手** 或 **图片创作助手**，描述需求或添加参考图。
3. 按助手引导确认需求与费用：视频先审核完整方案，图片先生成预览。

例如：“制作一条30秒竖屏720P的视频，表现清晨湖面的宁静。”

## 相关链接

[官网与使用说明](https://ai.mybfs.cn) · [AI 可读产品摘要](https://ai.mybfs.cn/llms.txt) · [问题反馈](https://github.com/wxsimon2022/dsh-metaontic-video/issues) · [更新记录](./CHANGELOG.md) · [开发文档](./docs/engineering/development.md) · [源码许可：禁止修改、禁止出售源码](./LICENSE)
