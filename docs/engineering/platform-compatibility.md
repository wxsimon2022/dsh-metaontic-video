# Windows 与 Mac 兼容开发规范

本规范适用于后续所有开发、修复、文档和发版。插件以Windows与macOS为共同目标，不能仅验证开发电脑后宣称双平台可用。

## 实现要求

- 文件路径用node:path组合，区分Windows盘符、反斜杠、空格、中文和macOS绝对路径；导入本地模块使用pathToFileURL，禁止把Windows路径直接当URL。
- 启动进程优先execFile/spawn参数数组，不用字符串拼接命令；按平台识别可执行文件及.cmd。PowerShell和bash示例分别标明，不把Unix命令直接给Windows用户。
- 不硬编码 /Users、/tmp、盘符或用户目录；使用系统目录API及现有配置。Windows文件占用、权限、原子替换失败应明确报错，不通过删除原文件或清空目录来恢复。
- FFmpeg/ffprobe按平台发现并检测路径；配置有空格或中文时正常调用。缺失只引导检查/获准后安装，不自行执行brew或winget。Windows 安装 FFmpeg 指定 --source winget，避免依赖 Microsoft Store 源。macOS 安装命令不变。检测时也检查 WinGet 指定 Gyan 包下的直接 bin 目录、macOS Homebrew 两种架构的 opt/ffmpeg/bin。两端按进程返回的完整日志分类，仅展示末尾 800 字符。
- 成品包含dist/index.js、dist/client.js、dist/locale/en.json、dist/locale/zh.json、预设、技能及用户指南；运行时不依赖开发机node_modules，不引入构建脚本运行依赖。

## 安装与在线更新

- Windows/macOS使用同一个.tgz成品，优先在线安装链接，不需要平台专用ZIP。历史ZIP仅作旧安装恢复资料。
- 本地成品安装后文件由安装器托管；不能依赖外部解压目录一直存在。在线更新保持配置和任务记录，失败不能先卸载或重置 API密钥。
- 原目录变空或locale缺失先核对当前解析路径及包内文件，再恢复整个旧目录。没有证据时不归因安装器删除，不谎称仅修改指南即修复宿主问题。
- 不放宽供应链策略，不要求全局Git重写或批准未知安装脚本。更新来源使用同版成品，不使用发布页URL作为包地址。
- 安装目录 `pnpm-lock.yaml` 里本插件缺少 `integrity` 的残留记录会让pnpm拒绝整次安装（`ERR_PNPM_MISSING_TARBALL_INTEGRITY`），Windows现场出现过、macOS正常路径写不出。自愈实现见 `src/platform/installation/update-lockfile.ts`：判定覆盖没人引用的旧记录与半条记录，扫描当前profile及其同级staging目录，每2秒复查，只删本插件记录并留备份；客户端命中该错误等一次清理再重试，不换镜像。改动这块要在两平台核对扫描范围、备份文件名与原子替换，Windows实机更新仍按第6条要求单独验证。

## 验证与发版门槛

1. 每项涉及平台的改动，在开发记录中说明两平台影响和验证方式。
2. 执行构建、现有相关测试及实际Harness Schema校验，先确认没有运行中的视频任务。
3. GitHub Actions在windows-latest、macos-latest分别用同一tgz、固定pnpm版本和strictDepBuilds安装。临时目录含中文及空格，验证真实旧成品升级到新成品、语言资源、技能、指南、配置/任务保留及移动原安装文件后仍可读取。目录链接迁移是单独风险路径，不用首次成品安装代替。
4. 自动检查只写临时 profile，不使用真实 API 密钥，不调用付费 API。按[正式标签发布指南](npm-tag-publish.md)执行，Windows 和 macOS 两项检查都通过后才可上传 Release。
5. 发布前核对 tgz 原字节和 SHA-256，不重新打包，两平台安装使用同一成品，不上传价格参考资料。
6. 涉及桌面安装、热加载、更新或文件占用时，还需按变更风险进行真实Harness界面验证。没有实机环境时在发布记录明确未覆盖范围；自动runner安装通过不等于桌面实机更新通过。
7. 用户指南、教程、宣传页涉及的平台操作保持一致；指南不写版本日志，工程验证写入对应release文档。

自动检查入口：scripts/check-package-install.mjs。CI发布检查：.github/workflows/publish.yml。

素材上传与锁文件自愈在两平台使用同目录临时文件，并在关闭写入句柄后发布。素材分页不依赖平台路径比较结果；锁文件被暂时占用时，在同一文件状态下最多尝试五次。macOS 自动检查覆盖中文和空格路径、上传中断后的清理，以及通过模拟 EPERM 验证不变文件的重试。此次运行未覆盖真实 Harness 浅深主题或 Windows 实机文件占用。

维护脚本（scripts/release.mjs、scripts/clean-releases.mjs、scripts/pack-test.mjs）只用于开发环境，不进插件成品包；它们通过参数数组调用 node、git、gh，不依赖 POSIX 专有命令，Windows 与 macOS 使用同一入口。clean-releases.mjs 默认只演练，删除不可逆，需人工确认计划（或由仓库变量显式开启的定期工作流）后执行。

### 角色库和画布原图

Windows 与 macOS 共用 dshHome() 下的 state/metaontic-video/canvas-images/originals 目录。以任务编号定位文件，使用 node:path、同目录临时文件和 publishFile 发布，Windows 遇文件占用沿用有限重试。读取本地原图无需渠道在线。缺图时只读取当前图片渠道同源 HTTPS 文件，必要时用相同接入查询原任务，禁止重提。保留原引用用于历史记录和防重。单张原图下载上限 32 MiB，内联改图沿用 8 MiB 限制。

macOS 已通过构建和 1487 项自动测试，覆盖本地预览、历史补存、角色引用、失效拦截和视频参考图顺序。实查 14 条已完成记录，补存并回读 1 张 PNG，其余 13 条未取回。未验证 Windows 实机、真实 Harness 窗口与付费生成。

聊天生图在 Windows 与 macOS 共用 HTTPS 取件与本地保存流程。单次读取限 90 秒，两次读取及原任务链接刷新合计限 150 秒。临时文件与目标在同一目录，Windows 文件占用沿用 publishFile 的有限重试，不删除已有图片。macOS 模拟覆盖超时恢复、失效链接刷新、取消和原任务防重，未实测 Windows 桌面与付费生成。

任务中心通过宿主已鉴权的工作台接口，按宿主会话编号读取本机 image-sessions 索引。聊天图片、角色和画布生成记录按任务编号去重，旧记录只在已有历史范围内展示。缺少原图且无终态证据的任务标为待恢复。手动取件只查原任务，保存到插件 state 目录下的 recovered/images 并更新原会话索引。两平台使用 node:path 和宿主 api/file 预览与下载，客户端不指定写入路径。

macOS 本地构建及 1495 项自动测试通过，覆盖 Windows 中文空格路径编码、会话隔离、终态失败、重复取件、版本去重及任务中心组件交互。只读核对本机 352 个会话目录，匹配 9 条聊天图片任务，其中 8 条有本地副本。未验证真实 Harness 窗口、浅深主题截图、Windows 桌面或付费生成。

### 本地参考图、分镜表与视频预览

Windows 和 macOS 使用宿主平台的绝对路径规则及已有图片校验和媒体探测工具。没有可用的 ffprobe 时省略尺寸。文字提示移除常见本地图片路径。分镜表合列、进度条 🐢 和单段预览共用客户端逻辑，不移动或删除视频文件。

macOS 本地验证包含中文空格路径、真实 JPEG 尺寸和单段历史会话元数据回放。Windows 路径只做自动化样例检查，未在 Windows 桌面运行。未在真实 Harness 窗口核对两平台的表情字体和浅深色显示，未发起付费制作。
