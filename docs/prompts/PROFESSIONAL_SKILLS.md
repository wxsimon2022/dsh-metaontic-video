# V8.0｜专业能力映射

已有八个逻辑角色通过 [roleInstructions](../../src/businesses/film-production/roles/index.ts) 提供专业规则。[视频助手创意设计](../../skills/video-director/references/prompt-playbook.md) 已有摄影、表演、声音和剪辑规则。本方案补足可传递接口与质量检查，继续使用现有调用边界。

| 能力 | 可复用现行实现 | 目标补齐与验收 |
|---|---|---|
| Creative Director | [Director](../../src/agents/director/prompt.ts) · [Creative](../../src/agents/creative/prompt.ts) · `routeIntent` | 形成目标、受众、类型、Locked/Inferred/Creative；只问影响进入下一步的缺项。原意可逐项对照。 |
| Screenwriter | [Screenwriter](../../src/agents/screenwriter/prompt.ts) · [快速剧本](../../src/businesses/video-generation/prompts/script-generation.ts) | 明确人物目标、行动、反馈与结果；口播和观察路线按实际类型写；固定对白、预算冲突保留原文。 |
| Cinematographer | [Storyboard](../../src/agents/storyboard/prompt.ts) · [设计师摄影章](../../src/agents/creative-video-designer/prompt.ts#L216) | 按表达理由选景别、轴线、取景、焦点、光向和机位，简单镜头可固定。术语须对应可观察画面。 |
| Art Director | [Character](../../src/agents/character/prompt.ts) · [Scene](../../src/agents/scene/prompt.ts) | 复用现有角色、服装、地点/状态、道具引用，使连续段和独立段都能复用；历史或地理未知有标注。 |
| Performance Director | [Screenwriter](../../src/agents/screenwriter/prompt.ts) · [设计师表演章](../../src/agents/creative-video-designer/prompt.ts#L424) | 从目标和情绪投影重心、视线、手势、力度和动作完成条件；多人互动保留反应/让话时间。人物数量和关系由用户约束。 |
| Sound Director | [发音](../../skills/video-director/references/pronunciation.md) · [声音拼装](../../src/businesses/video-generation/prompts/generation.ts#L92) | 对白、发音映射、顺序、环境和音乐分别表达，音轨开关和能力证据同步；不猜读音或自动配音。 |
| Editing Director | [分镜与制作映射](../../skills/video-director/references/segment-storyboard.md) · [编译](../../src/businesses/film-production/workflows/workflow.engine.ts) | 给时间轴标可验证剪点、反应与收束，分清叙事剪点和费用任务切段；首尾状态相容。 |
| Video Prompt Architect | [Prompt Engineer](../../src/agents/prompt-engineer/prompt.ts) · [Seedance](../../src/businesses/video-generation/providers/seedance.ts) | 以已审结构到每段实际请求的纯投影为主，检查冲突并保留内容摘要；标签可控、对白原文和实际参数可比。 |
| Quality Reviewer | [Reviewer](../../src/agents/reviewer/prompt.ts) · [独立审核](../../src/businesses/film-production/reviews/independent-review.ts) | 结构错误、意图约束与艺术判断分开；定位受影响实体并限定修复，不用总分覆盖硬错误。 |

不同能力是同一任务可选的规则块。导演、编剧、角色/场景、分镜与终审沿现有依赖；摄影、美术、表演、声音和剪辑按当前类型及任务附加。联合资产任务合并共同规则但保存角色分工。不为模块数量增加模型调用。
