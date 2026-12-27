# V8.0 阶段一｜Prompt Inventory

基线为 `c63bc08` 加已有工作区改动，包版本 4.6.2，V8.0 是计划名。ID 为本次盘点索引，不是代码已实现的持久版本。P1 影响已确认约束或发送到供应商的内容，P2 影响创作选择、质量控制或一致性，P3 为低风险清理或按需材料。纯展示文字和状态提示只在它们参与模型交互时纳入。

## 当前调用链

```mermaid
flowchart TD
  H["Harness 会话模型与用户输入"] --> P["createPluginRuntime · systemPrompt.section"]
  P --> D["designer preset · 四段可读设计"]
  P --> V["video-director · buildPromptGuidance + film guidance"]
  V --> Q["快速 · video_project.prepare → video_script"]
  Q --> T["writeScript → scriptPrompt / Markdown"]
  V --> F["专业 · film_project next / route"]
  F --> R["roleInstructions / scopedInputs / submissionContract"]
  R --> A["submit / approve / independent_review / compile"]
  A --> E["video_project 审核与 preflightGate"]
  Q --> E
  E --> S["video_generate / video_extend → buildGenerationBody / buildRequestBody"]
  S --> M["Seedance content.text + 媒体角色 + 参数"]
```

专业角色多数由当前 Harness 会话模型在一个工具协议下执行。插件直接发文本模型请求的是 `video_script` 与独立终审；分章终审有全片后置审核。新设计由视频助手按需处理，旧设计师会话保持 `businesses: []`，与制作工具隔离。技能参考由宿主/助手按阶段使用，未发现插件自动将所有参考文件拼进每次请求。 [bootstrap.ts](../../src/app/bootstrap.ts) · [prompt-scope.ts](../../src/app/prompt-scope.ts) · [designer](../../src/agents/creative-video-designer/index.ts) · [video preset](../../src/agents/presets/video-director.ts) · [创意设计](../../skills/video-director/references/prompt-playbook.md)

## 可执行提示词与契约

| Prompt ID / 定义 | 调用入口、执行者与场景 | 输入/依赖 → 输出 | 已知问题 / 优先级 |
|---|---|---|---|
| H01 [orchestration](../../src/businesses/video-generation/prompts/orchestration.ts) | `buildPromptGuidance` → video-director 会话 | 用户意图、已有项目和角色 → 路由、确认和能力用法 | 与技能路由存在重复，P2 |
| H02 [guidance](../../src/businesses/video-generation/prompts/guidance.ts) | `systemPrompt.section` → video-director，创作/制作 | 配置、scope、规则与展示补齐 → 对话、工具及付费边界 | 制作 scope 大，冷会话回退制作，P2 |
| H03 [film guidance](../../src/businesses/film-production/prompts/guidance.ts) | `filmDirectorBusiness.prompt` 及 `buildPromptGuidance` | CREATIVE、FILM_WORKFLOW、INTENT、ORCHESTRATION、PRODUCTION_STRATEGY → 专业动作、创作及编译约束 | 流程说明分布多处，P2 |
| H04 [designer](../../src/agents/creative-video-designer/prompt.ts) | 旧会话兼容 → 宿主会话模型；含 mode boundary 与 19 章 | 用户需求、可选外部模型能力、默认值 → 标题、参数、可直接用的提示词、摄影摘要 | 全量常驻与画质目标口径，P2 |
| T01 [text](../../src/businesses/video-generation/providers/text.ts) | `video_script → writeScript → scriptPrompt`，插件文本模型 | idea、计划、画幅、作品类型及系统 Markdown 指令 → 剧本 Markdown、每生成段一行 | 4,000 字符边界，生成段与镜头粒度需显式隔离，P1 |
| T02 [script-generation](../../src/businesses/video-generation/prompts/script-generation.ts) | T01 的编剧基础指令 | 用户要求、因果、表演、声音与时长原则 → 可拍剧本 | 与 T01 参数化说明重复；冲突输出主要靠自然语言，P2 |
| C01 [roles](../../src/businesses/film-production/roles/index.ts) | `nextTask / routeIntent → roleInstructions`，宿主会话模型 | 角色文本、Profile、运行时契约、短片规则、当前修订 → 候选阶段产物 | 两角色资产任务会拼角色共同规则，P2 |
| C02 [runtime-contract](../../src/businesses/film-production/roles/runtime-contract.ts) | C01 各角色调用 | 工具数据映射、审批和输出展示 → 结构化 JSON 候选与读取行为 | 专业规则和字段说明可能重述，P2 |
| C03 [context.composer](../../src/businesses/film-production/roles/context.composer.ts) 与 [fields](../../src/businesses/film-production/contracts/fields.ts) | `scopedInputs / boundedTask / submissionContract` | 依赖版本、当前实体、字段与预算 → 作用域、预算阻断和契约 | 长输入与权限事实保持分开，需量化重复投影，P2 |
| C04 [short-video](../../src/businesses/film-production/prompts/short-video.ts) | C01 正时长且 ≤60 秒 | 公共原则及角色补充 → 短片单线与时间预算 | 阈值内仍需按 5/10/15 秒粒度验证，P2 |
| C05 [workflow.engine](../../src/businesses/film-production/workflows/workflow.engine.ts) 与 [chapter.service](../../src/businesses/film-production/chapters/chapter.service.ts) | `nextTask / chapterTask`，宿主会话模型 | 产物、审批、章节连续性 → 下一动作、分章候选或修复 | 按修订分章是现有能力，阶段规则应按范围加载，P2 |
| R01 [independent-review](../../src/businesses/film-production/reviews/independent-review.ts) | `film_project.independent_review → runIndependentReview → writeScript` | 审核系统规则、净化的版本/依赖快照 → JSON 终审报告和请求证据 | 需单独核实意图、表演、声音证据；保留 journal，P1 |
| R02 [global-review](../../src/businesses/film-production/reviews/global-review.ts) | 多批终审后全片独立文本请求 | 章节报告、全片因果/场次证据 → 全局检查、问题与最终状态 | 依赖章节证据；不能与章审核强制并行，P2 |
| V01 [workflow.engine](../../src/businesses/film-production/workflows/workflow.engine.ts) | `compileProduction`，确定性 | 已审核 shots、prompts、分段计划 → 每段局部毫秒区间、prompt | 毫秒文本与目标模型表达策略需协商，P1 |
| V02 [video-generate](../../src/businesses/video-generation/tools/video-generate.ts) 与 [generation](../../src/businesses/video-generation/prompts/generation.ts) | 分段前聚焦输入，直接或连续/独立镜头 | segmentPrompts、当前段、计划 → 单段执行正文 | 连续旧路径可复用同一个总 prompt；不证明每段都具有独立上下文，P1 |
| V03 [generation](../../src/businesses/video-generation/prompts/generation.ts) + [seedance](../../src/businesses/video-generation/providers/seedance.ts) | `buildGenerationPrompt → buildGenerationBody` | 用户正文、时长、模型名、声音开关和素材角色 → 上游 text 与请求字段 | 口播/静音依赖文本识别及参数；可出现表达冲突，P1 |
| V04 [generation](../../src/businesses/video-generation/prompts/generation.ts) + [config](../../src/businesses/video-generation/config.ts) | `buildExtensionPrompt → buildRequestBody`，正反向续拍 | 先后方向、原段状态、已审核过渡、SPEECH_EXECUTION → 上游续拍文本 | 过渡标记正则会误碰普通正文；接缝要求在多个块重复，P1 |
| V05 [video-prepare-image](../../src/businesses/video-generation/tools/video-prepare-image.ts) · [real-person](../../src/businesses/video-generation/workflow/real-person.ts) | 生成角色图或明确真人限制后转换，走图片适配 | 已选角色外形或受限原素材 → 文本/参考图请求，逐图结果和展示要求 | 属独立图片费用与审核，不能并入视频提示词自动步骤，P1 |
| F01 [schema](../../src/businesses/film-production/validation/schema.validator.ts) · [continuity](../../src/businesses/film-production/validation/continuity.validator.ts) · [timeline](../../src/businesses/film-production/validation/timeline.validator.ts) · [review.rules](../../src/businesses/film-production/reviews/review.rules.ts) | 结构化提交、编译及质量审查 | 契约、时间、实体、对白、报告 → 允许或有代码的阻断 | 跨阶段引用可检，用户原文与多模态真实表现仍需专门证据，P1 |
| F02 [script-capture](../../src/businesses/video-generation/workflow/script-capture.ts) · [storyboard-shots](../../src/businesses/video-generation/workflow/storyboard-shots.ts) | 快速剧本整形、分镜解析/审查 | Markdown、段数、时长 → 规范稿及真实制作表 | 当前形状检查不等于锁定意图和自然表演检查，P1 |
| U01 [panel](../../src/businesses/video-generation/client/panel.ts) · [asset-actions](../../src/businesses/video-generation/client/asset-actions.ts) | 模板引导和素材引用/重做草稿 → 宿主输入 | 用户选择、素材及原任务关系 → 起草语句 | 草稿是用户输入载体，不等于专业 type ID 或批准，P3 |

## 八个专业角色提示词

共同入口为 C01，由当前修订、任务和 Profile 选择，后续通过 C02/C03 校验字段。下表每项输出为候选，可读材料与内部数据同步但分层。

| ID / 文件 | 输入 → 产物与场景 | 风险与优先级 |
|---|---|---|
| A01 [director](../../src/agents/director/prompt.ts) | 需求、项目阶段、约束 → 意图、决定与任务范围 | 总则与宿主流程重述，P2 |
| A02 [creative](../../src/agents/creative/prompt.ts) | 原意、受众、类型 → 主题、结构、视觉证据 | 创作扩展范围需显式分级，P1 |
| A03 [screenwriter](../../src/agents/screenwriter/prompt.ts) | 已批准创意、人物、时长 → 场次、节拍、对白、连续性 | 预算提示对不同语言不够，P1 |
| A04 [character](../../src/agents/character/prompt.ts) | 命名人物和关系 → 身份、外观、服装及声音锚点 | 进入独立段时需证据确认锚点仍在，P2 |
| A05 [scene](../../src/agents/scene/prompt.ts) | 剧本地点、时间和场次 → 空间、时段、道具及状态 | 部分美术要求只在文字层，P2 |
| A06 [storyboard](../../src/agents/storyboard/prompt.ts) | 剧本、资产、时间预算 → 镜头、位置、运镜与声画 | 独立镜头与连续段依赖不同，P1 |
| A07 [prompt-engineer](../../src/agents/prompt-engineer/prompt.ts) | 已批镜头与引用 → 逐镜模型提示词 | 成文后再拼装，缺独立可摘要的最终模型投影，P1 |
| A08 [reviewer](../../src/agents/reviewer/prompt.ts) | 依赖版本及可读证据 → 维度分、定位问题与复审条件 | 文本证据不能证明成片质量，P1 |

## Profile 与按需技能

Profile 家族通过 [registry](../../src/businesses/film-production/profiles/profile.registry.ts)、[resolver](../../src/businesses/film-production/profiles/profile.resolver.ts) 和 [composer](../../src/businesses/film-production/profiles/profile.composer.ts) 进入 C01。旧业务类型还经 `writingProfileInstructions` 进入 T01。输入是已选维度及角色，输出角色规则、审查标准或冲突。遗留与新维度是同时存在的策略来源，优先级和类型映射列在 [差异审查](GENRE_PROFILES.md)，总体 P2。

技能 ID S00 为 [video-director SKILL](../../skills/video-director/SKILL.md)。输入为当前阶段、需求和素材，输出助手使用的方法与操作约束。S01–S10 逐条如下，技能路径由 S00 按需导向；P2 指需查重和统一，P3 指随流程保留。

| ID / 引用 | 当前资料用途与产出 | 优先级 |
|---|---|---|
| S01 [scriptwriting](../../skills/video-director/references/scriptwriting.md) | 用户目标/类型 → 导演与编剧方法、要求和角色协作 | P2 |
| S02 [script-craft](../../skills/video-director/references/script-craft.md) | 情节和时长 → 场景、动作、反应、台词与节奏 | P2 |
| S03 [pronunciation](../../skills/video-director/references/pronunciation.md) | 原话、语言、明确读音 → 原文及发音映射，避免猜专名 | P1 |
| S04 [segment-storyboard](../../skills/video-director/references/segment-storyboard.md) | 剧本与生成计划 → 镜头和分段的映射 | P1 |
| S05 [prompt-playbook](../../skills/video-director/references/prompt-playbook.md) | 镜头、主体锚点、声画 → 模型可执行自然语言 | P2 |
| S06 [style-library](../../skills/video-director/references/style-library.md) | 用户风格/素材 → 画面及声音风格候选 | P2 |
| S07 [professional-workflow](../../skills/video-director/references/professional-workflow.md) | 专业项目阶段与版本 → 成果契约和手工恢复方式 | P2 |
| S08 [execution-workflow](../../skills/video-director/references/execution-workflow.md) | 批准、费用、实际任务 → 执行和交付步骤 | P1 |
| S09 [project-template](../../skills/video-director/references/project-template.md) | 计划与版本 → 可读稿件结构 | P3 |
| S10 [ffmpeg](../../skills/video-director/references/ffmpeg.md) | 已有媒体 → 合成操作指导，供执行阶段 | P3 |

相邻入口如 [approval.presenter](../../src/businesses/film-production/approvals/approval.presenter.ts)、[工具执行审核](../../src/businesses/video-generation/workflow/approval.ts) 和 [结果渲染](../../src/businesses/video-generation/tools/results.ts) 属展示、审阅与修复提示，非独立创作模型入口。 [HyperFrames](../../src/businesses/video-generation/internal/hyperframes.ts) 是显式启用的内部工具，未纳入默认视频提示词链。

## Profile 条目索引

每条按已选维度注入，执行者为对应会话角色；快速旧类型额外供插件脚本模型。当前共享限制与优先级列在对应条目，实际主题和策略读定义。

| Prompt ID / 定义 | 调用、输入 → 输出 | 当前核对事项 / 优先级 |
|---|---|---|
| PF-L-comedy [情景喜剧](../../src/businesses/film-production/profiles/legacy/comedy.ts) | 快速 T01 与专业 C01；已选 work_type → 角色指令及类型成果字段/审查 | 快速/专业对照；P2 |
| PF-L-commercial [产品广告](../../src/businesses/film-production/profiles/legacy/commercial.ts) | 快速 T01 与专业 C01；已选 work_type → 角色指令及类型成果字段/审查 | 快速/专业对照；P2 |
| PF-L-documentary [纪录／知识片](../../src/businesses/film-production/profiles/legacy/documentary.ts) | 快速 T01 与专业 C01；已选 work_type → 角色指令及类型成果字段/审查 | 快速/专业对照；P2 |
| PF-L-drama [剧情短片](../../src/businesses/film-production/profiles/legacy/drama.ts) | 快速 T01 与专业 C01；已选 work_type → 角色指令及类型成果字段/审查 | 快速/专业对照；P2 |
| PF-L-lifestyle [生活Vlog／氛围片](../../src/businesses/film-production/profiles/legacy/lifestyle.ts) | 快速 T01 与专业 C01；已选 work_type → 角色指令及类型成果字段/审查 | 快速/专业对照；P2 |
| PF-L-promotional [品牌／地域宣传](../../src/businesses/film-production/profiles/legacy/promotional.ts) | 快速 T01 与专业 C01；已选 work_type → 角色指令及类型成果字段/审查 | 快速/专业对照；P2 |
| PF-G-animation [动画](../../src/businesses/film-production/profiles/genres/animation.ts) | 专业 C01；已选 genre → 内容类型角色规则与证据 | 与 format 叠加时检查冲突；P2 |
| PF-G-comedy [喜剧](../../src/businesses/film-production/profiles/genres/comedy.ts) | 专业 C01；已选 genre → 内容类型角色规则与证据 | 与 format 叠加时检查冲突；P2 |
| PF-G-documentary [纪录](../../src/businesses/film-production/profiles/genres/documentary.ts) | 专业 C01；已选 genre → 内容类型角色规则与证据 | 与 format 叠加时检查冲突；P2 |
| PF-G-drama [剧情](../../src/businesses/film-production/profiles/genres/drama.ts) | 专业 C01；已选 genre → 内容类型角色规则与证据 | 与 format 叠加时检查冲突；P2 |
| PF-G-romance [爱情](../../src/businesses/film-production/profiles/genres/romance.ts) | 专业 C01；已选 genre → 内容类型角色规则与证据 | 与 format 叠加时检查冲突；P2 |
| PF-G-thriller [悬疑惊悚](../../src/businesses/film-production/profiles/genres/thriller.ts) | 专业 C01；已选 genre → 内容类型角色规则与证据 | 与 format 叠加时检查冲突；P2 |
| PF-F-commercial [广告片](../../src/businesses/film-production/profiles/formats/commercial.ts) | 专业 C01；已选 format → 叙事形式规则与证据 | 与实际分段合同核对；P2 |
| PF-F-interview [访谈](../../src/businesses/film-production/profiles/formats/interview.ts) | 专业 C01；已选 format → 叙事形式规则与证据 | 与实际分段合同核对；P2 |
| PF-F-micro-drama [微短剧](../../src/businesses/film-production/profiles/formats/micro-drama.ts) | 专业 C01；已选 format → 叙事形式规则与证据 | 与实际分段合同核对；P2 |
| PF-F-music-video [音乐影像](../../src/businesses/film-production/profiles/formats/music-video.ts) | 专业 C01；已选 format → 叙事形式规则与证据 | 与实际分段合同核对；P2 |
| PF-F-series [连续作品](../../src/businesses/film-production/profiles/formats/series.ts) | 专业 C01；已选 format → 叙事形式规则与证据 | 与实际分段合同核对；P2 |
| PF-F-short-film [短片](../../src/businesses/film-production/profiles/formats/short-film.ts) | 专业 C01；已选 format → 叙事形式规则与证据 | 与实际分段合同核对；P2 |
| PF-F-skit [情景小品](../../src/businesses/film-production/profiles/formats/skit.ts) | 专业 C01；已选 format → 叙事形式规则与证据 | 与实际分段合同核对；P2 |
| PF-F-vlog [生活记录](../../src/businesses/film-production/profiles/formats/vlog.ts) | 专业 C01；已选 format → 叙事形式规则与证据 | 与实际分段合同核对；P2 |
| PF-P-education [科普教育](../../src/businesses/film-production/profiles/purposes/education.ts) | 专业 C01；已选 purpose → 表达目标规则与证据 | 保留用户事实与已批准目标；P2 |
| PF-P-entertainment [娱乐](../../src/businesses/film-production/profiles/purposes/entertainment.ts) | 专业 C01；已选 purpose → 表达目标规则与证据 | 保留用户事实与已批准目标；P2 |
| PF-P-promotion [宣传](../../src/businesses/film-production/profiles/purposes/promotion.ts) | 专业 C01；已选 purpose → 表达目标规则与证据 | 保留用户事实与已批准目标；P2 |
| PF-P-sales [销售转化](../../src/businesses/film-production/profiles/purposes/sales.ts) | 专业 C01；已选 purpose → 表达目标规则与证据 | 保留用户事实与已批准目标；P2 |
| PF-S-cinematic-realism [写实电影](../../src/businesses/film-production/profiles/styles/cinematic-realism.ts) | 专业 C01；已选 style_profile → 视听风格规则与证据 | 避免由风格推断创作类型；P2 |
| PF-S-minidv [千禧 MiniDV](../../src/businesses/film-production/profiles/styles/minidv.ts) | 专业 C01；已选 style_profile → 视听风格规则与证据 | 避免由风格推断创作类型；P2 |
| PF-S-rural-documentary [乡村观察](../../src/businesses/film-production/profiles/styles/rural-documentary.ts) | 专业 C01；已选 style_profile → 视听风格规则与证据 | 避免由风格推断创作类型；P2 |
| PF-S-stylized-animation [风格化动画](../../src/businesses/film-production/profiles/styles/stylized-animation.ts) | 专业 C01；已选 style_profile → 视听风格规则与证据 | 避免由风格推断创作类型；P2 |
