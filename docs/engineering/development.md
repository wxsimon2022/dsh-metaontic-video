# 开发与发布

以下命令均在仓库根目录执行。开发前阅读 [维护经验](./SKILL.md)、[版本更新检测规范](./version-update-standard.md)、[双平台兼容规范](./platform-compatibility.md) 和 [GEO 维护规范](./geo.md)。仅在用户明确要求发版时执行发布。

Windows 和 macOS 均使用 Node.js 22.x（最低 22.12.0）。使用 nvm 的 macOS 开发者在仓库根目录执行 `nvm use`，Windows 使用 nvm-windows 时执行 `nvm use 22.24.0`（需先安装对应版本）。

## 本地开发热加载

Harness 默认启用 HMR 配置重载，但不监听本地插件源码。对于链接源码目录的安装，可在对应 profile 的 `cordis.patch.yml` 中配置 `hmr` 条目，监听已构建的宿主入口：

```yaml
- id: hmr
  disabled: false
  config:
    base: /你的路径/metaontic-video
    root: [dist/index.js]
```

`base` 使用本机插件目录绝对路径，仅配置在本机 profile，不写入插件发布配置。已有 HMR 配置时合并调整，保留其他项目的监听需求。配置由运行中的宿主加载；之后修改 TypeScript 并执行 `npm run build`，宿主入口热替换，客户端通过宿主 Client HMR 更新。构建失败先修复，不通过重启解决语法错误。`package.json` 的依赖或加载入口变化可能仍需按宿主提示重新安装或重启；插件规则变化在现有对话的下一轮请求生效，旧确认窗口需重新发起。正在生成视频时先等任务返回，再构建或更新，避免热替换中断当前调用；已有任务按任务 ID 查询或续做，勿重复提交。

## 开发与验证

源码入口为 `src/index.ts`（宿主装配）和 `src/client.ts`（浏览器装配）。业务模块与 Agent 分离，扩展步骤见 [框架与业务架构](./structure-refactor.md)。

### 仓库内容边界

仓库保留源码、测试、构建与发布脚本、必要静态资源和工程文档。首次检出后执行 `npm ci`、`npm run build`，再运行测试或准备安装包。

`dist/index.js`、`dist/client.js`、`dist/locale/en.json`、`dist/locale/zh.json` 和 `dist/presets/*.js` 由构建生成，不提交 Git；正式成品仍包含这些文件。`locale/presets/` 和 `presets/icons/` 是静态资源，继续跟踪。

`.local/`、`metaontic-video/` 任务目录、日志、缓存、安装包、操作系统临时文件与本地凭据不入库。流程图以 Markdown、Mermaid 和 SVG 为维护源，导出的 PNG/PDF 仅留本地。旧版 Logo 草稿和生成提示仅留本地；当前品牌资源继续保留。取消跟踪不删除本地原文件，也不重写历史版本。

提交前执行 `npm run check:repo` 检查是否仍有被忽略但已跟踪的文件；发布仍须遵守单独的发版指令与验证流程。

```text
src/
├── index.ts / client.ts  # 稳定宿主入口，只组合模块
├── config.ts            # 公共字段与业务字段组成原命名空间
├── core/                # Agent/工具注册、生命周期、统计、设置、更新、通用工具
├── agents/              # Agent 的业务依赖、技能、图标、专题提示词
├── client/              # 公共浏览器装配、主题、更新、鉴权提示
├── businesses/video/    # 视频工具、审批、恢复、接口、媒体、业务设置与界面
└── locale/              # 插件元信息字典
```

`dist/index.js`、`dist/client.js` 和 `dist/locale/*.json` 是构建产物。宿主模块打包进 `dist/index.js`，浏览器模块打包进 `dist/client.js`，包导出与热加载入口统一指向该目录。Agent 在 Harness 中的静态预设入口仍由 `cordis.patch.yml`、`dist/presets/`、`locale/presets/` 声明；技能仍位于 `skills/`，公共框架不依赖视频业务模块。

```bash
npm install
npm run build
node --test tests/*.test.mjs
npm pack --dry-run
```

`npm run build` 包含类型检查、文案生成和两端打包。测试覆盖模型时长、图片角色、配置保存、进度显示，以及当前接入的模拟生成、查询、暂停续做和续拍链路；模拟测试不调用付费服务，不能替代真实生成或界面验收。

## 发布规范

[正式标签发版规范](./npm-tag-publish.md) 是本仓库唯一的正式发版流程。开发、预检和测试包分发不触发正式发布。

- **准备版本**。收到明确发版指令后，按[仓库约定](../../AGENTS.md)汇总上次正式版以来的变更，展示用户更新说明。核对[版本进位](./versioning.md)、锁文件、CHANGELOG、安装入口和本地指南，再完成[发布前检查](./npm-tag-publish.md#发版清单)。
- **推送标签**。版本提交合入 GitHub master 后，只推送一个与包版本匹配的 `vX.Y.Z` 新标签。[发布工作流](../../.github/workflows/publish.yml) 负责构建、双平台验证、GitHub Release、npm OIDC 发布和市场更新。
- **验收**。按[发布后复核](./npm-tag-publish.md#发布后复核)检查官方源和市场索引，按[记录模板](./npm-tag-publish.md#验收记录模板)归档。失败时按[对应阶段恢复](./npm-tag-publish.md#失败阶段恢复)，不要重新打标签。

### 安装与镜像

首选在 Harness 输入包名 `dsh-metaontic-video` 安装。需要核对附件时，从 [GitHub Releases](https://github.com/wxsimon2022/dsh-metaontic-video/releases) 获取同版本的 `metaontic-video-X.Y.Z.tgz`。Windows 与 macOS 使用同一份成品。Gitee 仅按需镜像，国内 npm 镜像同步进度单独记录。

### 客户端更新行为

插件版本卡片只保留“检查更新”和更新到最新正式版。左侧栏入口在发现新版本时只点一个红点，不改入口文字：展开侧栏时红点做成上标角标落在入口名字最后一个字的右上角（原来写「有更新」的位置，由名字那个 span 的伪元素画），收起侧栏时落在图标角上（`src/ui/updates/update-notice.ts` 的轻量 store，读写设置页同一份缓存；红点由自己的订阅重渲染，不需要重注册 `sidebar.panellist`，样式用 `ensureUpdateHintStyles` 注入一次，按 `button:has(.mov-rail-hint)` 定位）。版本检测只读取中国镜像 `registry.npmmirror.com` 的正式版清单，仅远端版本严格高于本机时显示更新入口，二次确认后安装固定版本成品包；镜像不可用时保留当前版本并提示重试，不回退其他渠道。不提供历史版本选择、同版本重装或降级，也不先卸载现有插件。

### 定期清理历史标签与发行版（维护者）

历史版本会不断累积标签、Release 和发行版附件，插件只对外提供最新正式版，因此可以定期回收旧版本。删除发行版必须同步删除同一仓库对应的远端 tag，并在完成后重新核对；不得只删 Release 留下孤立版本标签。两个仓库分别按保留范围处理，本地 tag 仅在两个仓库均不再保留对应版本时删除。清理脚本同时处理 GitHub 与 Gitee，先演练、后删除：

```text
npm run clean:releases
npm run clean:releases -- --apply
```

默认只打印清理计划，加 `--apply` 才真正删除；发行版与标签各保留最近 8 个，演练标签等不符合 `v*` 模式的标签默认忽略。常用参数：

- `--keep <n>`：保留最近 n 个正式版发行版，默认 8；小于 1 会被拒绝。
- `--keep-tags <n>`：保留最近 n 个标签，默认与 `--keep` 相同；两条保留线取并集，避免只推过标签没建发行版的版本被误删。
- `--max-age-days <n>`：只清理 n 天以前发布的版本，新版本本次不动，适合先小步试跑。
- `--patterns 'v*,ci-*'`：参与清理的标签模式，默认 `v*`；加 `ci-*` 可一并回收演练标签。
- `--keep-prerelease`：额外保留最新的预发布，默认连同其他预发布一起删除。
- `--prune-assets`：删除保留版本里不属于该版本的残留附件（例如旧命名或手动上传的文件），执行前会重新读取远端实际列表。
- `--host github|gitee|all`：只清理其中一个仓库，默认两个都清理。
- `--json`：以 JSON 输出计划，便于日志归档。

不管参数怎么配，最新正式版、当前 `package.json` 版本、以及 README、使用说明书、CHANGELOG、工程经验里 `.tgz` 下载地址引用过的版本都会保留，避免现成链接失效；演练会同时给出预计释放的附件体积，便于对照 Gitee 配额。

删除顺序是先附件、再 Release、最后标签，两个仓库与本地同名标签同步处理；单个仓库缺发行版时只删标签。待删标签默认取 GitHub 与 Gitee 标签接口的并集，不依赖本机 SSH；显式传 `--remote <名称>` 时再补充该 Git 远端标签，只在 Gitee 推过的标签同样进计划。GitHub 标签用 `gh api` 删除；Gitee 开放接口只有标签的读取与创建、没有删除端点，所以 Gitee 标签靠带 `GITEE_TOKEN` 的 HTTPS 推送删除引用（令牌只从环境变量读取，不进入命令行与日志）。脚本只删除计划内的对象，失败项会汇总后非零退出，可重复执行。

单独执行 Gitee 镜像任务时处理企业附件配额：`publish-gitee.mjs` 或固定最新包上传收到“企业附件配额已满”时，调用 `scripts/gitee-quota.mjs`，按同一套清理计划只保留 Gitee 最近 8 个正式版，先打印保留/删除清单，删除更早的 Gitee 发行版及对应 Gitee 标签，核对后重试同一份成品。该路径不删除 GitHub 发行版、不删除本地标签、不改变版本号；清理后仍不足时保留已完成的仓库状态并明确失败，等待人工扩容或进一步处理。

需要长期无人值守时可启用 `.github/workflows/clean-releases.yml`：它每周运行一次，默认只演练；在仓库变量里设置 `CLEANUP_APPLY=true`（或手动运行工作流并勾选 apply）才会按同一计划删除，`keep` 可在手动运行时指定。Gitee 的读取、删除以及标签的 HTTPS 推送删除都需要 Actions Secret `GITEE_TOKEN`，GitHub 侧使用工作流自带令牌。

## 请求日志

创建与查询视频任务会写入 `~/.dsh/logs/metaontic-video/YYYYMMDD/requests.jsonl`（目录日期使用本机时间；设置 `DSH_HOME` 时跟随该目录）。
每次请求都有独立 `requestId`，记录开始、完成或失败事件，以及接入方式、模型、时长、素材数量、HTTP状态、耗时、任务ID和上游请求ID（接口提供时）。
统计 `operation=create_task` 且 `event=request_started` 可核对插件尝试提交的次数；`query_task` 只表示查询，不能算新增生成。
开始后没有结束日志可能是进程退出；网络错误也不能证明上游未受理，先复查任务与上游记录。
日志不记录 API密钥、请求体、完整提示词、Base64或签名视频链接。日志按日保留，未自动清理。

## 独立浏览器样式预览

运行 `npm install` 后，执行 `npm run preview`，打开 <http://127.0.0.1:4174>。
直接复用 `src/client.ts` 的设置页与生成进度卡片，修改源码后浏览器自动刷新，无需安装插件或重新构建。

顶部可切换MetaOntic AI、火山直连、请求失败场景，以及明暗主题、宽窄屏和中英文；可模拟保存失败。进度卡片支持生成、延长、成功与失败状态。
配置快照方便核对交互，刷新后恢复模拟初始值。所有请求均由预览页拦截，不连接真实服务、不生成视频、不写入 Harness 配置；请使用模拟 API密钥。
主题变量模拟宿主环境，最终样式仍以 Harness 中实际呈现为准。
可用 `PREVIEW_PORT=4175 npm run preview` 更换端口。

普通更新提示：打开插件设置页时后台检查新版本，发现更新后在顶部提示，可选择“立即更新”或“稍后再说”。安装前仍需确认；稍后处理不影响继续使用，同一版本不再显示顶部提醒，底部版本卡片仍可更新。手动“检查更新”可重新显示提醒，更高版本出现时再次提示。更新检查不会自动安装或限制生成。

### 安装与运行依赖

插件宿主入口已打包所需Schema库及运行依赖，成品包无需额外安装运行时npm依赖。曾配置本地开发HMR时，须将加载目标恢复到当前已安装插件目录；安装新包不会自动删除用户自行配置的本地加载覆盖。第三方许可见[THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md)。

角色图选择在需求阶段由video_project记录到项目；同项目改提示词、时长或清晰度不重复问，新项目重新选择。空镜跳过，已有图片直接审核素材。视频提交前只核验既有选择和本版脚本审核；取消或未答不默认同意。

角色参考图风格建议依次为真人写实、二维动画、卡通、插画；文生角色图可显式设置characterType=realistic生成真人写实。默认沿用非真人类型，真人限制转换仍只用非真人风格；所有出图均需费用同意及结果审核，上游拒绝不自动重画。

开发与发布需遵守[Windows/macOS兼容规范](../../docs/engineering/platform-compatibility.md)。上传正式版前必须通过双平台成品安装检查；自动检查不替代桌面GUI实机验证。

更新前会核对实际安装来源。本地目录链接安装会停止直接在线替换；来源未知或元信息异常也停止，不清目录或配置。tgz成品与仓库安装继续支持在线更新。旧目录已空需先恢复完整内容，不能靠重复点击更新修复；此前已失效或被错误迁移的加载路径仍需单独核对。

### 测试包（发给他人试用，不进发布页）

要验证还没发布的改动时，用测试版版本号打一个包，脚本会自动构建、跑测试、打出 `.tgz`、上传到线上目录，再核对线上包与本地一致：

```text
npm run pack:test -- 3.13.9-test.1
```

版本号必须是 `X.Y.Z-后缀` 形式，核心版本号压在当前正式版之下；只改包内版本号，不提交、不打标签、不建 Release，因此不影响其他人的正式版，测试者之后仍会收到下一次正式版的更新提示。脚本结束后会把 `package.json`、锁文件和构建产物还原成正式版本。

上传完成后直接给出安装地址，形如 `https://ai.mybfs.cn/test/metaontic-video-3.13.9-test.1.tgz`，发给测试者粘进「插件 → 添加插件」即可；目录页 `https://ai.mybfs.cn/test/` 可看到历史测试包。加 `--no-upload` 只出本地包，用 `--out <目录>` 换输出目录；上传目标可用 `PACK_TEST_SERVER`、`PACK_TEST_DIR`、`PACK_TEST_URL` 覆盖。该目录由 moyubang 仓库的 `deploy/nginx/ai.mybfs.cn.conf` 提供，刻意放在代码部署目录之外，`deploy.sh` 的 `rsync --delete` 不会清掉已上传的测试包。测试者用正式版 `.tgz` 地址重装即可回到正式版。

## 源码与发布目录

业务实现、Agent提示词、预设入口和类型声明统一在`src/`维护：`src/businesses/`、`src/agents/`、`src/app/`、`src/platform/`、`src/shared/`、`src/ui/`、`src/types/`。预设源码在`src/agents/presets/`，由构建生成`dist/presets/*.js`；`dist/index.js`、`dist/client.js`与`dist/locale/*.json`也是安装产物，不能直接编辑。根目录包清单、Cordis配置、静态资源与技能保留发布路径；`scripts/`、`tests/`、`preview/`、`docs/`分别承载工程工具、测试、开发预览与文档，不混入业务源码。
