# V7.0｜Agent 能力与执行边界

## 当前实现

[agents/index.ts](../../src/agents/index.ts) 只有两项本插件会话预设。`video-director` 负责创意提示词、视频与专业制作，也可使用图片工具。`image-creator` 只提供图片业务。专业八个角色是 [roles/index.ts](../../src/businesses/film-production/roles/index.ts) 通过 `roleInstructions` 组合并下发的逻辑角色，任务提示不等于一次独立 API 请求。

| 能力 / 现有 ID | 使用的输入 → 输出 | 执行及校验 |
|---|---|---|
| 意图理解与总控 / director | 原始需求、当前修订、用户动作 → 明确 intent、范围和下一步 | 宿主会话模型解释语义，`routeIntent` 检查动作、实体、依赖及批准，`nextTask` 程序选择下一阶段。 |
| 创意 / creative | 原始需求、类型、限制 → 核心主题、logline、时间预算和可观察结构 | 宿主任务；`commitArtifact` 校验，交由 `approve`。 |
| 快速剧本 / video_script | 已准备的制作计划、idea、类型 → Markdown、模型标识、用量形状 | 插件文本模型 `writeScript`；脚本契约、分镜计划和截断检查。 |
| 专业剧本 / screenwriter | 已批准创意、时长、人物、对白限制 → 结构化场次、节拍、对白、章节 | 宿主任务；`validateArtifact`、章节连续性和人工剧本批准。 |
| 资产与分镜 / character、scene、storyboard | 已批准剧本、资产与场次 → 人物/地点状态、镜头和引用 | 通常宿主任务；资产汇总后提交，验证 ID、镜头和时长约束。 |
| 提示词 / prompt-engineer | 镜头、对白、选定模型能力证据 → 每镜 prompt | 宿主任务；逐镜引用和对白校验，编译可映射至生成分段。 |
| 终审 / reviewer | 当前依赖版本、上下文和证据 → 结构化审查报告与具体问题 | 新项目 `isolated_v1` 走插件文本模型，旧项目保留历史兼容。终审批次原始回复可持久恢复，程序复验报告与版本。 |

输入输出由 [contracts/fields.ts](../../src/businesses/film-production/contracts/fields.ts)、[artifact.service.ts](../../src/businesses/film-production/artifacts/artifact.service.ts) 和 [runtime-contract.ts](../../src/businesses/film-production/roles/runtime-contract.ts) 表达。文本适配器 [text.ts](../../src/businesses/video-generation/providers/text.ts) 默认总超时 120 秒，流式空闲 30 秒，同时接受外部撤销；宿主会话模型的内部预算和 token 由宿主管理。超预算、缺少批准、格式错误与失败均应保留当前修订供恢复。独立终审的缓存键含输入摘要、模型与指令，原始回包先保存才解析。

## 目标能力规范

在现有角色定义和任务契约旁声明 ID、职责、输入投影、输出 schema、系统规则来源/版本、模型选择、预算/超时、校验与失败处置。记录执行者类型 `host-conversation` 或 `plugin-text`，前者没有宿主证据时不推算模型调用。仅在需要语义理解、创意生成或艺术判断时调用模型。权限、依赖检查、版本失效、预算计算、工具选择之后的参数校验与恢复路径以程序决定。

已有通用、角色、Profile 和短视频规则继续保留语义；联合角色共享一份通用规则，按版本 ID 与实际指令摘要记录。JSON 解析先做无损本地修复（例如去除围栏），结构/创意缺失返回字段问题并保留原始证据。需新模型请求时按该能力的重试和计费策略处理，修复次数有限。按依赖串行处理剧本→分镜→提示词；在验证无写冲突、请求独立、用户与费用约束允许前，资产子任务和审核批次保持当前顺序。
