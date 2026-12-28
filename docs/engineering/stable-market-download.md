# 插件市场安装来源

正式发布与故障恢复统一按[正式标签发布指南](npm-tag-publish.md)执行。市场通过包名和版本定位成品，由宿主选择 registry。

- 在 Harness 添加插件时输入 `dsh-metaontic-video`。已发布版本的安装与更新使用固定版本的 npm 包，更新检测遵循[版本更新检测规范](version-update-standard.md)。
- `finalize` 确认官方源公开版本、SHA-512 和 latest 后，由 `market` 更新 [市场索引](../../market/index.json)。首项版本和 `dist-tags.latest` 必须等于本次版本，来源为 `npm`。不要在索引中写入镜像地址或固定附件 URL。
- GitHub Release 保留带版本号的原始安装包，用于校验与备用下载。国内镜像同步进度独立记录。市场提交失败时，仅恢复市场任务，禁止重复上传 npm。

## 历史附件核对记录

已给 v4.0.7 补齐固定附件，SHA-256：`f5b0b1266039c48f466e8ed5db16ae1ddf18193faf32e2009f7e1114b2049131`。
