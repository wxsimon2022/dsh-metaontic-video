# V7.0｜创作工作流

现行视频创作与设计师链路见 [当前架构](CURRENT_ARCHITECTURE.md)。视频创作统一由 `video_project.prepare`、`video_script` 和脚本呈现合作；按需分阶段审核由 [nextTask 与 compileProduction](../../src/businesses/film-production/workflows/workflow.engine.ts) 及 [routeIntent](../../src/businesses/film-production/roles/index.ts) 处理。V7.0 候选设计复用两个入口，在程序内统一判定「下一许可动作」，用户仍通过既有宿主对话与审批交互。

```mermaid
flowchart TD
  I["用户创意、已有稿或修改意图"] --> R{"读取项目和已确认事实"}
  R -->|原任务或已有结果| Resume["继续查询或交付，零新提交"]
  R -->|只调制作参数| Params["重估实际规格，保留有效剧本"]
  R -->|只改对白或局部内容| Patch["按实体修订，标出受影响下游"]
  R -->|已有完整稿| Import["校验、保存并定位所缺审批"]
  R -->|需求不足| Ask["只补影响下一步的必需项"]
  R -->|新创意且需求足够| Draft["统一准备方案，按需分阶段审核"]
  Ask --> Draft
  Draft --> Script["保存并展示当前脚本"]
  Import --> Script
  Patch --> Script
  Script --> Review{"必要创意 / 剧本审批"}
  Review -->|改稿| Patch
  Review -->|拒绝或未答| Pause["保留草稿与进度"]
  Review -->|批准且材料齐全| Plan["生成或复用适配计划、分镜、提示词与预算"]
  Params --> Plan
  Plan --> Confirm{"实际制作审核与本次费用确认"}
  Confirm -->|未同意| Pause
  Confirm -->|同意| Run["查原任务 / 防重新提交"]
  Run --> Preview["交付本段、全片或恢复入口"]
  Preview -->|还有分段| Segment["预览后取得分段结果确认"]
  Segment --> Confirm
```

| 输入 | 路由与守卫 |
|---|---|
| 已有完整剧本 | 明确采用该稿后校验规格及结构。缺字段仅补必需项，沿已有稿，不回退到泛访谈。能够证明相同修订且批准有效时才复用批准。 |
| 修改对白 | 解析明确的对白/场次 ID，保留角色、地点和无关产物。重审受影响的脚本及下游段，旧视频继续绑定旧稿。 |
| 调清晰度、模型或其他制作参数 | 保留故事及有效创作批准，按能力和分段重算，变化影响的制作方案重审。实际内容/时长有冲突时单独确认改动范围。 |
| 恢复已提交或已生成 | 先用原任务证据查询、取件或补合并。原结果无法证明未创建时停在核对，下一付费段仍走审批。 |
| 明确拒绝、未答、审批服务不可用 | 保存草稿与已完成结果，停止推进相应付费操作。由用户明确选择继续路径。 |

类型能力复用 [专业 Profile](../../src/businesses/film-production/profiles/index.ts) 和 [四维注册](../../src/businesses/film-production/profiles/profile.registry.ts)。当前首页入口为 drama/product/documentary/presenter/scenery/free，实际专业 `work_type` 是 DRAMA/COMEDY/LIFESTYLE/DOCUMENTARY/COMMERCIAL/PROMOTIONAL，另有 genre/format/purpose/style_profile。两组标识保持各自含义，未验证一一映射。目标是增加一份输入适用性和行为配置投影，提供稳定 ID、标签、必需字段、可跳阶段、角色、规则版本、输出校验、适用能力。只有类型差异（如真实纪录的证据要求）进入策略，核心编排统一校验授权和修订。新增类型以扩展定义和预设为主，兼容旧 `work_type` 和自由 genre。

产品验收应检查审批次数与原因。现有创意批准、剧本批准、制作审核、费用确认与分段结果核对作用不同，减少的是同版本重复提问或补展示。合并任何独立授权需产品决策，阶段一保持原行为。
