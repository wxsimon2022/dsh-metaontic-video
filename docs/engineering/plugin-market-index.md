# DSH 插件市场索引（收录口径）

## 结论：官方目前没有市场

宿主内 `@deepseek-ai/dsh-plugin-market` 的说明和官方 Agent Note
`.agents/notes/implemented/feature/2026-10-02-plugin-market-index-format.zh.md`
都写明同一件事：

> 市场只能从用户已知的 spec 安装第三方组合包……**目前没有官方市场**，以后可能会增加官方市场，因此市场机制必须支持第三方发布的索引。

> 目前没有官方市场，因此 DSH 无法随附默认源；**索引源属于用户数据**。

宿主里也确实只有示例地址（`https://market.example/dsh/index.json`、`example.com/index.json`），
没有任何官方索引 URL；`plugin-market` 的 `indexes` 默认值是 `[]`，即用户不添加索引源之前，「插件 → 发现」页不会发出任何请求。

因此现在的「收录」只有两条口径：

1. **第三方索引源（今天就能做）**：自己发布一份格式 1 的索引 JSON，用户把它添加为索引源即可在「发现」页浏览和安装。
2. **官方收录（今天做不到）**：官方还没有市场可收录；等它出现后，通过官方渠道反馈，请求把我们的索引源纳入默认源或官方索引。

## 我们发布的索引

- 文件：`market/index.json`，随仓库主干发布。
- GitHub 主分支索引：`https://raw.githubusercontent.com/wxsimon2022/dsh-metaontic-video/master/market/index.json`。Gitee 镜像同步后可使用 `https://gitee.com/hackloop/dsh-metaontic-video/raw/master/market/index.json`。
- 包名为 `dsh-metaontic-video`。新正式版的安装来源必须是 `npm`，由宿主选择 registry。旧版本的 Git 来源只用于历史兼容。

### 用户怎么用

1. 打开 DSH 的「插件 → 发现」页，点索引源管理。
2. 粘贴上面的索引源地址（对话框会带信任提示，索引源属于用户数据，添加它是用户自己的决定）。
3. 列表出现 `MetaOnticVideo` 后点安装，走的是宿主已有的安装对话框，确认后可见版本、来源与索引 URL。

### 怎么刷新

以[正式标签发版规范](./npm-tag-publish.md)为准。推送标签后先等待 `finalize` 确认 npm 公开版本、SHA-512 和 latest，再由 `market` 生成并提交索引。验收时回读 GitHub master，检查首项版本、安装来源和 latest。

只在市场任务失败时单独恢复。若受分支保护限制，先取得完整标签，运行 `npm run market:index` 并审核差异，通过 PR 合入。目标版本缺失、来源回退为 Git 或 latest 不匹配时，停止提交并检查官方源。不要重复上传安装包。

## 格式要点（写进索引前必须满足）

- 根字段 `format` 必须是数字 `1`，`title` 必须含 `en`，`plugins` 必须是数组（顺序就是默认展示顺序）。
- `metadata.category`、`metadata.labels`、`metadata.sortKeys` 里的 id 必须在根级 `metadata` 声明过，否则整份索引被拒绝。
- `source.type` 只能是 `npm` 或 `git`；`git` 的 `url` 必须是规范 `https:` 仓库地址（至少两段路径、不以 `.tgz` 结尾），`commit` 必须是 40 位小写十六进制。
- 每个版本必须有有效 `engines.dsh`（SemVer 范围，`*` 表示不限）。本项目在 `package.json` 声明 `engines.dsh = ">=0.2.0"`。
- `icon` 要么是不超过 32 KiB 的 `data:` SVG/PNG/JPEG/WebP，要么解析后是 `https:` 或与索引同源。
- 列表页的全部内容都在索引里，客户端不会为每条目再拉 manifest；索引写错 = 整份索引被拒绝，不会静默丢弃条目。
- 「详细介绍」不在索引里：它按条目的安装来源读取，Git 来源取该提交下的 README（gitee.com 没有单文件 API，走宿主的部分克隆回退）。

## 中国大陆镜像源

npm 官方源负责发布，`registry.npmmirror.com` 独立同步。索引不固定 registry。用户端更新检测按[版本更新检测规范](./version-update-standard.md)执行，镜像尚未同步时保留当前版本。

## 校验方式

用宿主自带的校验器直接验，避免“看着像对”：

```bash
ASAR="/Applications/DeepSeek Harness.app/Contents/Resources/app.asar"
# 把 @deepseek-ai/dsh-plugin-market-index 与它的依赖 semver 从 asar 解出来，再
# parseMarketIndex(index, 'https://gitee.com/hackloop/dsh-metaontic-video/raw/master/market/index.json')
```

索引应通过 `parseMarketIndex` 校验。核对新正式版的安装目标为 `dsh-metaontic-video@X.Y.Z`，并按[市场安装来源](./stable-market-download.md)检查索引。

## 官方渠道投稿草稿（`show-your-plugins`）

官方仓库 `https://github.com/deepseek-ai/deepseek-harness` 公开、关闭 Issues、开放 Discussions，
分类里有 **show-your-plugins**，发布插件应当发在这里：

> 标题：MetaOnticVideo — DSH 视频创作组合包（含插件市场索引源）
>
> 正文：
> - 插件：`dsh-metaontic-video`，在 DSH 里显示为「MetaOnticVideo」。
> - 作用：说出想法 → 助手带你完善创意 → 写脚本确认 → 生成视频；通过分段续拍与本机合并做低成本长视频。
> - 安装：在线安装包与说明见 `https://ai.mybfs.cn`。
> - 索引源：`https://raw.githubusercontent.com/wxsimon2022/dsh-metaontic-video/master/market/index.json`。
> - 仓库：`https://github.com/wxsimon2022/dsh-metaontic-video`。
> - 如果官方后续提供默认市场或精选列表，希望把这个索引源/条目纳入；在此之前我们按第三方索引源分发。
