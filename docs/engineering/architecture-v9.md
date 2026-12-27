# V9 创作引擎整合记录

本记录以当前源码为准。目录树是职责边界建议，不等于已全部按目录迁移；此轮只移动职责明确错位的评估/反馈模块，并整理创作上下文构建，不重写视频工作流或持久化格式。

## 当前架构与真实入口

```mermaid
flowchart TD
  H[DeepSeek Harness] --> I[src/index.ts]
  I --> B[src/app/bootstrap.ts]
  B --> AR[src/agents/index.ts\n3 个宿主 AgentDefinition]
  B --> F[src/businesses/film-production\nfilm_project]
  B --> V[src/businesses/video-generation\nvideo_project / video_script / video_generate]
  F --> R[roles/index.ts\n8 个逻辑创作角色与显式意图路由]
  R --> C[roles/context.composer.ts\n阶段依赖、范围、上下文预算]
  R --> P[agents/core + prompts + profiles + examples]
  F --> W[workflows/workflow.engine.ts\nnextTask / compileProduction]
  V --> G[generation.service.ts\n工具注册、审批/费用/结果门禁]
  G --> X[workflow/segment-executor.ts]
  X --> M[providers/connection.ts → seedance.ts]
  M --> S[seedance-prompt.ts → submissions.ts / transport.ts]
  V --> Q[businesses/evaluation]
  I --> FB[businesses/feedback]
  Q --> FS[DSH 本地 state 存储]
  FB --> FS
  V --> UI[businesses/video-generation/client]
  AR --> AD[video-director / image-creator]
```

宿主入口和生命周期：`src/index.ts` 调用 `createPluginRuntime`，装配 `src/agents/index.ts` 的 Agent 清单及 `src/businesses/film-production/index.ts`、`src/businesses/video-generation/index.ts` 两个业务。`src/app/bootstrap.ts` 创建 Agent/tool registry、按当前宿主预设注入业务提示词，并负责卸载清理。浏览器入口是 `src/client.ts`，目前只装配视频业务客户端。

当前源码注册两个宿主 Agent：`video-director` 和 `image-creator`。`video-director` 关联 `video`、`film-director`、`image` 业务；创意设计并入视频助手，旧设计师会话只保留原有文字设计能力；`image-creator` 关联图片业务。宿主会话选择预设后，`app/bootstrap.ts` 只为当前 Agent 注入其业务提示词和 Agent 提示词，工具注册另由业务模块管理。

八个 `director/creative/screenwriter/character/scene/storyboard/prompt-engineer/reviewer` 是 `src/businesses/film-production/roles/index.ts` 使用的逻辑角色提示词，不是八个额外宿主 Agent，也不会逐角色额外发起模型请求。它们按 `routeIntent` 或 `nextTask` 的当前阶段提供角色指令，并由 `context.composer.ts` 组装阶段依赖、实体范围、修订和上下文预算。

## 实际创作调用链

### 普通短片

`src/businesses/video-generation/prompts/orchestration.ts` 规定新建 15–60 秒普通短片的路径：助手收集阻塞性缺项 → `video_project(action:prepare)` 固定主体类型、时长、画幅、清晰度和分段计划 → 人物才进入角色图选择；商品已有图片走 `provided_images`，无图且用户要求补图时走 `product` 与 `video_prepare_image(create_image)`，图片需单独费用确认并由用户确认外观；空镜走 `scenery` → `video_script` 调 `src/businesses/video-generation/providers/text.ts:writeScript` 生成一次 Markdown 剧本/分镜并检查行数、时长和锁定对白 → `video_project(action:storyboard)` 本地生成绑定示意图 → `video_project(action:review)` 审核完整方案 → `video_generate` 经过 `generation.service.ts` 的项目/分段审核及费用预检 → `workflow/segment-executor.ts:executeSegmentPlan` → `providers/seedance.ts:buildGenerationBody/runTask` → `seedance-prompt.ts:compileSeedancePrompt`、`providers/submissions.ts:guardedSubmit` 和 `providers/transport.ts:waitForCompletion` → 保存任务和成果、交付顺序/分段审核、必要时本地合并。

### 专业项目与恢复

`film_project` 在 `src/businesses/film-production/production.service.ts` 创建/恢复真实项目，`routeIntent` 显式选择逻辑角色，`workflow.engine.ts:nextTask` 依赖产物与审批推进；`artifacts/artifact.service.ts` 维护结构化产物及修订依赖；`approvals/approval.service.ts` 与 `presentation.guard.ts` 控制用户可见材料和实际批准。长片由 `chapters/chapter.service.ts` 分章。完成终审后 `compileProduction` 和 `workflows/compile.handler.ts:bindCompiledProject` 绑定提示词、模型、时长及参数；视频提交仍回到同一 `video_project` 审核、费用确认、生成、结果审核和恢复链。用户修改和续做沿原项目修订号、任务 ID 与审批状态，不以聊天文字替代持久化事实。

### 质量反馈与实验

评估实验存于 `businesses/evaluation`，作品反馈/候选经验存于 `businesses/feedback`；它们仍使用 `dshHome()/state/metaontic-video` 本地 JSON、原子写入和文件锁。实验工具只在 `METAONTIC_VIDEO_INTERNAL_EVALUATION=1` 时注册，且仅返回标准 `video_generate` 请求；不会自行提交任务。真实生成继续通过既有项目审核、费用确认、防重和恢复机制。

## 七/八目录边界与职责映射

提议的树实际列出八个主目录：`app/agents/businesses/platform/shared/ui/locale/types`。源码另外有 `assets/`，它只承载品牌/图片构建资源，不是新的业务层；保留它比为目录数字把静态文件塞入业务层更清楚。当前 `src/ui` 只有安装/更新等公共组件，视频工作台 UI 仍随 `businesses/video-generation/client`，暂不为追求树形一致而搬动。

| 逻辑职责 | 当前真实位置 | V9处理 |
|---|---|---|
| 宿主装配/注册 | `app/bootstrap.ts`, `app/registry`, `app/config` | 保持 |
| Agent 声明/提示词/技能/类型/风格/案例 | `agents/` | 保持；八个逻辑角色不升级为八次模型调用 |
| 创作编排与项目 | `businesses/film-production` | 保持兼容业务 ID、工具和本地项目数据；其 `roles/context.composer.ts` 统一上下文构建 |
| 视频生成与项目交付 UI | `businesses/video-generation` | 保持原能力与工作台 |
| 实验/质量记录 | `businesses/evaluation` | 从 `agents/evaluation` 归位，职责属业务状态/持久化 |
| 用户反馈/经验记录 | `businesses/feedback` | 从 `agents/evaluation` 归位，存储格式和目录不变 |
| 宿主、本地存储、遥测 | `platform/`, `shared/` | 保持 |
| 公共界面/语言/宿主类型 | `ui/`, `locale/`, `types/` | 保持 |
| 静态品牌素材 | `assets/` | 继续作为构建资源 |

## 问题清单与取舍

| ID | 证据与问题 | 风险/影响 | 处理 |
|---|---|---|---|
| V9-01 | 实验/反馈运行时模块位于 `src/agents/evaluation/{engine,feedback,tool,schema,prompt-variants}.ts`，但包含 JSON 持久化、锁、业务授权和任务记录。 | Agent 与业务边界混杂；调用方难定位事实来源。 | 已归位到 `src/businesses/evaluation/` 与 `src/businesses/feedback/`，新增简单公共入口；保留 DSH 数据目录、工具 ID 和结构，不迁移用户数据。 |
| V9-02 | `routeIntent` 与 `nextTask` 之前各自组装阶段输入、模型能力、版本及工作档案。 | 两个入口可能向角色提供不同上下文。 | 已增加 `buildStageContext`，统一依赖范围、修订、项目/profile/模型上下文和复杂度分类；两入口使用同一实现。 |
| V9-03 | 专业项目与普通短片存在两个表面上相似的创作流程。源码 `orchestration.ts` 和 `simple-short-workflow.md` 明确划分 15–60 秒普通路径与长片/明确分阶段专业路径。 | 强制合并会破坏旧项目恢复、审批语义或增加额外模型调用。 | 保留两条有业务依据的路径；共用视频生成、模型适配和用户确认边界。未做跨格式数据迁移。 |
| V9-04 | 八个逻辑角色容易被误读为额外的宿主 Agent。当前 `src/agents/index.ts` 注册三个宿主 Agent；`roles/index.ts` 只合成阶段提示词给现有助手。 | 错误地拆成多 Agent 会增加请求、成本和状态复杂度。 | 保留角色级提示词；不创建新宿主 Agent、不增加模型请求。 |
| V9-05 | `agents/core/creative-profile.ts` 与 `film-production/profiles/` 都含“profile”字样，但前者管理叙事/摄影/情绪等创作维度，后者管理作品类型、格式、用途和角色规则。 | 简单合并会混淆维度注册和项目契约并破坏历史 `project_spec`。 | 保持两种契约并在边界文档区分；暂无证据支持删除其中之一。 |
| V9-06 | 文本用量只在现有调用点记录，宿主会话模型实际请求次数、跨阶段 token 和完整 trace 并无统一可靠采集入口。 | 不能提供可信全链路成本/延迟对比。 | 不伪造指标、不增加有内容的请求日志；报告只列可从 provider `usage` 取得的真实用量，其他留待宿主遥测契约支持。 |
| V9-07 | 用户提出“七个主要目录”，但树列出八个；源码还有静态 `assets/`。 | 若强行凑数会导致无意义迁移。 | 将约束解释为不新增顶级业务层，保留 `assets` 资源职责；本轮新增目录均为 `businesses` 下的子模块。 |

风险等级：V9-01、V9-02 低；V9-03 至 V9-05 若做全量合并为高；V9-06 为观测能力限制。此轮不修改数据库/用户项目结构，不删除旧路径数据，不创建服务或新运行时依赖。

## 上下文与提示词执行

`buildStageContext(state, stage, role, entityIds, intent)` 只复制 `STAGE_DEPS` 声明的当前阶段及直接依赖，支持局部实体范围，并返回来源修订、工作档案和模型能力。`boundedTask` 对超过 80,000 字符的上下文返回范围/分章动作，不静默截断创作内容。`roleInstructions` 按已有角色、类型、风格和案例选择规则；本轮依复杂度调整案例字符预算，不改变规则优先级或模型调用数量。`promptMetrics` 明确将字符数除以二标作估算，不冒充供应商 Token。

确定性分类优先使用修订意图、时长、人物/场景/地点/素材数量及对白字符数，输出 `QUICK/STANDARD/PROFESSIONAL/REVISION/DIRECT` 与原因。它只指导上下文丰富度，不跳过 `nextTask` 阶段、用户审核或费用确认；普通短片与专业项目入口仍按原有显式产品路由。`DIRECT` 只在调用方明确标记完整提示词直达时返回，不从聊天正文猜测已批准。

## 实施范围、指标与未完成项

- 已完成：评估/反馈边界归位；统一专业项目阶段上下文；为当前上下文加入确定性创作深度标签；实验快照使用构建内容哈希；实验参数映射到真实 `video_generate` 字段并拒绝未映射参数；包文件清单移除本地使用手册/PDF/配图，避免它们进入 npm 包。
- 当前 Agent 数：3 个宿主 Agent、8 个逻辑阶段角色。角色路由/上下文计算均为本地程序逻辑，不按角色额外发起模型调用。
- A/B 实验快照记录完整最终提示词、模型参数、版本族与构建 SHA-256。旧 V8.7 `sourceCommit` 字段兼容读取并标为未验证，不伪装为实际构建 ID。
- 版本、实验运行次数、用户项目路径和视频任务存储格式未变；反馈与实验继续存原宿主数据位置。没有数据库迁移。
- 此轮未执行付费模型/视频调用；不声称真实视频质量提升。桌面 DSH 界面/HMR是否已加载需用运行时 build ID 实测。
- Agent 会话模型本身的请求计数和 Token 并非插件可观测；当前不能给出全链路请求次数、延迟或 token 的对比基线。包体积、启动耗时也尚未在相同环境复测。

## 分阶段计划与验收

1. **职责边界和公共契约**：完成评估/反馈归位并保持工具/数据兼容；验收为无旧源码运行时导入、TypeScript 和业务测试通过。
2. **上下文与提示词组合**：统一阶段数据入口；验收为局部任务仅携直接依赖、80,000 字符超限不静默裁剪、硬约束保持、提示词案例按模式限额。
3. **创作路由**：复用普通/专业显式业务路线；验收为15–60秒普通路径、专业恢复/长片分章、修改和完整提示词用例不新增模型调用并保持原门禁。
4. **模型和质量边界**：复用 Seedance 编译器、评分及真实用户反馈；验收为参数/能力冲突阻断、历史任务 ID 恢复、硬约束失败不能以总分通过。
5. **兼容与交付**：完整测试、构建、包清单、内容寻址本地安装；验收需核对构建哈希和本地托管包内容。此轮不更新插件版本或发布。

自动化测试不等于真实 DSH 桌面/HMR 验证；安装包磁盘校验不证明运行中模块已经切换。Windows 与 macOS 共用 Node 路径、JSON 存储、文件锁和构建逻辑，本轮没有 Windows 桌面实测。
