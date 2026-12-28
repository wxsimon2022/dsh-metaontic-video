# V7.0 阶段一｜当前架构

审查基线为 `c63bc08` 加当时工作区中已有的资产库、验证及工程文档改动。构建包版本为 4.6.2。V7.0 是架构计划名称。源码清单以 [src/README.md](../../src/README.md)、[package.json](../../package.json) 和本轮 TypeScript AST 扫描为起点。已实现的行为以链接所指源码为准。

```mermaid
flowchart TD
  User["用户和 Harness 会话"]
  User --> Client["src/client.ts · ModuleLoader.load"]
  Client --> UI["createClientRuntime → createVideoClient"]
  UI --> DS["宿主 slots / uiWorkspace / conversation / settings"]
  DS --> Agent["宿主会话模型和已选 preset"]
  Agent --> Tools["宿主工具协议"]
  Host["src/index.ts · apply"] --> Boot["mountBundleAwareHost → createPluginRuntime"]
  Boot --> Registry["createAgentRegistry / createToolRegistry / systemPrompt"]
  Registry --> Tools
  Tools --> Film["filmDirectorBusiness → film_project"]
  Tools --> Video["applyVideoBusiness → video_project / video_script / video_generate / video_extend / video_status"]
  Film --> FilmData["专业项目、修订、审批、审核检查点"]
  Film -->|compile / plan digest| Video
  Video --> VideoData["制作项目、续做记录、提交凭据和媒体"]
  Film -->|独立终审| Text["writeScript → 文本模型"]
  Video --> Text
  Video --> Exec["executeSegmentPlan → runTask → guardedSubmit / waitForCompletion"]
  Exec --> Vendor["Seedance / Seedream 渠道"]
  Exec --> Delivery["runSegmentDelivery · 本地下载、FFmpeg、媒体呈现"]
  UI -->|同源 Connection| Reader["registerWorkbenchReader"]
  Reader --> FilmData
  Reader --> VideoData
  Boot --> Settings["配置、安装升级、统计及生命周期"]
```

## 入口、职责与实际依赖

| 范围 | 现行实现与依赖 |
|---|---|
| 安装与服务声明 | [cordis.patch.yml](../../cordis.patch.yml) 声明宿主装配。 [package.json](../../package.json) 导出宿主、浏览器、预设及语言资源，React 由浏览器宿主加载，业务构建依赖列在 devDependencies。 |
| 服务端 | [index.ts](../../src/index.ts) `apply` 通过 `mountBundleAwareHost` 启动 [bootstrap.ts](../../src/app/bootstrap.ts) `createPluginRuntime`。业务注册、可选服务注入、动态 systemPrompt、安装自愈和遥测由这里装配。清理函数按逆序执行。工作台读取与更新注册依赖宿主 Connection。 |
| 工具边界 | [agent.registry.ts](../../src/app/registry/agent.registry.ts) 解析会话预设身份。[tool.adapter.ts](../../src/platform/dsh/tool.adapter.ts) 注册工具、业务授权、版本策略、计时和使用统计。视频 pre-execute 另外处理人工确认及展示守卫。 |
| 浏览器 | [client.ts](../../src/client.ts) → `createClientRuntime` → [createVideoClient](../../src/businesses/video-generation/client.ts)，通过宿主服务注册侧栏、页面、设置、会话媒体和素材库。工作台 `listWorkbenchProjects` 读真实项目，兼容分支从历史工具输出提供预览。 [project-reader.ts](../../src/app/workbench/project-reader.ts) · [workbench-projection.ts](../../src/businesses/video-generation/client/workbench-projection.ts) |
| 配置 | [config-composer.ts](../../src/app/config/config-composer.ts) 组合公共设置和视频字段；页内保存走宿主设置适配、修订号与安全重试。[settings-actions.ts](../../src/businesses/video-generation/client/settings-actions.ts) · [state.ts](../../src/platform/settings/state.ts) · [video-config.ts](../../src/businesses/video-generation/tools/video-config.ts) |
| 专业创作 | [production.service.ts](../../src/businesses/film-production/production.service.ts) 注册 `film_project`，调度命令、持锁、审核、写快照与编译。[workflow.engine.ts](../../src/businesses/film-production/workflows/workflow.engine.ts) 返回下一许可动作并验证编译规则。依赖角色提示、Profile、版本与校验，也直接使用视频能力、估价计划和制作存储。 |
| 视频制作 | [generation.service.ts](../../src/businesses/video-generation/generation.service.ts) 装配项目审核、费用审批和执行包装。生成与续拍入口复用 `executeSegmentPlan`、供应商适配和交付函数，也直接验证专业编译绑定。 |
| 公共与平台 | `shared` 提供路径、序列化、文件锁和诊断；`platform` 管宿主、设置、安装与统计；业务专用 React 组件仍在视频模块。平台对共享层单向依赖，业务间双向引用、预设/装配反向引用详见 [审查](ARCHITECTURE_AUDIT.md)。 |

## 从创意到视频的完整调用链

1. 工作台 [panel.ts](../../src/businesses/video-generation/client/panel.ts) 的新建动作经 [client.ts](../../src/businesses/video-generation/client.ts) 调 `uiWorkspace.startSession`，指定 `video-director` 并交给宿主初始化输入。已有对话直接由宿主接收用户输入。宿主会话模型理解语义、挑选工具，动态提示由 `createPromptScope` 随成功工具结果变化。
2. **统一视频创作**不询问普通或专业模式。由 `projectTool` 的 `prepare` 创建或加载制作项目，确认所需时长、画幅、清晰度，按人物和已有参考图决定是否询问角色图。会话调用 `scriptTool.execute → writeScript`，工具校验脚本与真实分段计划，返回稿件；`video_estimate` 只读试算；脚本写入工作区或在 `storyboard` 通过 `captureScriptFile` 捕获可见正文，生成本地示意图并绑定摘要。[`video-project.ts`](../../src/businesses/video-generation/tools/video-project.ts) · [`video-script.ts`](../../src/businesses/video-generation/tools/video-script.ts) · [`video-estimate.ts`](../../src/businesses/video-generation/tools/video-estimate.ts)
3. **分阶段审核**仅在新项目明确要求分阶段批准或独立终审且 prepare 返回 route 时启用，已有项目沿用审批记录。新建时由 `film_project.create` 写入项目与策略，`routeIntent` 接收主控选择的明确意图，`nextTask` 依存储返回创意、剧本、资产、分镜、提示词或终审任务。创意和剧本在持久化后展示本版材料，`approve` 核实正文证据并询问用户；长片按策略分章。新项目独立终审调 `runIndependentReview → writeScript`，项目核对来源修订并提交报告。随后 `compileProduction → bindCompiledProject` 建立制作项目、分段计划及摘要。专业创作和编译阶段没有视频 POST，继续制作时进入同一制作审核链。 [roles/index.ts](../../src/businesses/film-production/roles/index.ts) · [independent-review.ts](../../src/businesses/film-production/reviews/independent-review.ts) · [compile.handler.ts](../../src/businesses/film-production/workflows/compile.handler.ts)
4. **公共制作审核**由 `video_project.review` 核对已展示脚本、绑定图、有效规格、费用说明和专业来源，持久化批准的指纹。宿主 pre-execute 调 `assertSegmentReviewed`、`assertProjectApproved`、`preflightGate`，按风险取得费用同意。执行包装 `withProjectApproval` 再核对制作事实；未确认的用户输入不能改变已有批准。 [project.ts](../../src/businesses/video-generation/workflow/project.ts) · [approval.ts](../../src/businesses/video-generation/workflow/approval.ts)
5. **执行与恢复**由 `videoTool` 或 `extendTool` 固定本次有效配置并构建计划，再交给 `executeSegmentPlan`。它复用原请求和任务 ID，`runTask` 经 `guardedSubmit` 抢占后 POST，取 ID 后写业务断点，`waitForCompletion` 用 GET 查询。真人受限只在特定分类下进入转换流程，转换费用、图片审核与一次视频重试分别有保护。已有任务用 `video_status` 或原 `resume` 查询，未知提交用 `media_submission` 核对。 [video-generate.ts](../../src/businesses/video-generation/tools/video-generate.ts) · [video-extend.ts](../../src/businesses/video-generation/tools/video-extend.ts) · [segment-executor.ts](../../src/businesses/video-generation/workflow/segment-executor.ts)
6. **结果与交付**由 `recordSegmentResult` 保存真实结果，`runSegmentDelivery` 检查已有文件、下载、按需合并，工具结果转为媒体预览。多段完成一段先返回，用户预览后由 `video_project.review_segment` 确认，续做才处理下一次付费。全部生成与本地交付分别判断，下载或合并失败走已有结果恢复。 [segment-run.ts](../../src/businesses/video-generation/workflow/segment-run.ts) · [result-state.ts](../../src/businesses/video-generation/workflow/result-state.ts)
7. **视频创作助手**直接处理文字设计请求。历史创意视频设计师会话仅加载原导演提示词，继续隔离生成和保存工具。 [creative-video-designer/index.ts](../../src/agents/creative-video-designer/index.ts)

## 构建和发布

`npm run build` 先执行两份 tsconfig 检查，再由 [build.mjs](../../scripts/build.mjs) 生成宿主、客户端、预设与物理语言文件；`prepack` 校验构建身份和摘要。[release.mjs](../../scripts/release.mjs) 校验序号和发布资料，支持本机 Gitee、流水线及多渠道模式。双平台成品校验复用同一 tgz；[GitHub 工作流](../../.github/workflows/publish.yml)、[Gitee 工作流](../../.workflow/MetaOnticVideo.yml) 与 [版本更新规范](../engineering/version-update-standard.md) 分别约束发布及运行端更新。阶段一只执行本地构建/测试。


## 文档导航

- [问题、优先级与基线](ARCHITECTURE_AUDIT.md) · [目标架构](TARGET_ARCHITECTURE.md) · [实施路线与验收](REFACTOR_ROADMAP.md)
- [创作流程](CREATIVE_WORKFLOW.md) · [Agent](AGENT_ARCHITECTURE.md) · [上下文](CONTEXT_MANAGEMENT.md)
- [数据模型](DATA_MODEL.md) · [状态机](STATE_MACHINE.md) · [兼容迁移](MIGRATION_PLAN.md)
- [模型适配](MODEL_ADAPTER.md) · [任务执行](TASK_EXECUTION.md)
