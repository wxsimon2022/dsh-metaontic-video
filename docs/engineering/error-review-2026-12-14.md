# 服务端匿名报错复查 · 2026-12-14

截至北京时间 12 月 14 日 12:14:40，按服务端保留的事件逐条计数，包含 failed、timeout 或带 error_code 的记录。共 18 个版本、36 个匿名安装标识、174 条事件。旧版列合并 17 个版本，当前版列为 4.6.58。一次操作可能产生多条事件。无错误码的 unknown 状态不计入。历史清理过的记录无法追溯。

| 报错 | 旧版 | 当前版 | 核查结果 |
|---|---:|---:|---|
| UNKNOWN_PROFILE_DIMENSION | 0 | 4 | 现行实现原先拒绝界面展示名称。已支持同一维度唯一、精确标签，拒绝跨维度猜测。历史输入未上报，不能确定四次都由标签触发。 |
| ARTIFACT_VALIDATION_FAILED | 12 | 4 | 两版各一次 PROMPT_SHOT_MISMATCH。已纠正把可推导字段列为必填的问题，明确冲突镜头和应沿用值。旧版两次声音模式冲突须保持拦截。其他 12 条缺少子原因，补充分镜时间、引用和对白校验分类。 |
| INVALID_PROJECT_ID | 2 | 1 | 兼容复制时的 UUID 大写和首尾空格。缺少编号仍禁止猜测、跨会话读取或新建替代项目。 |
| INVALID_REQUIREMENTS | 2 | 0 | 已修复缺标题或需求时误提示时长错误。 |
| INTERNAL_ERROR | 14 | 1 | 三次 prepare 均无具体异常。已复现未传主体类型时的错误归类，改为待确认。其余旧版视频生成 8、专业项目 3、作图 1 缺少原因，未证实已解决。 |
| TOOL_INPUT_INVALID | 16 | 1 | 旧版涉及专业项目、审核、分镜、准备和作图。准备缺少画幅或清晰度时可沿原项目补齐。缺少具体参数的记录仍无法还原。 |
| STORYBOARD_PLAN_INVALID | 5 | 0 | 3 次行数不符，2 次行数相同。已验证同为两行时分段秒数仍可不符，新增行数、表格结构、逐行时长和总时长分类，不放宽校验。 |
| REVIEW_REQUEST_UNCERTAIN | 14 | 0 | 审核结果不明时保留防重。已测同一请求不重放，原始调用是否成功仍需对应任务证据。 |
| REVIEW_SPEC_REQUIRED / REVIEW_SPEC_FIELDS_INVALID / COMPILED_PLAN_MISMATCH | 7 | 0 | 分别 4、2、1 次。审核必须有完整参数，禁止夹带项目编号或覆盖已编译计划。 |
| EXPECTED_REVISION_REQUIRED / JSON_CONTENT_REQUIRED / REQUIRED_ARTIFACT_ARRAYS | 6 | 0 | 分别 4、1、1 次。当前保留修订与完整材料校验，配置类型兼容单独提交 content，冲突输入拒绝。 |
| CREATIVE_PROFILE_CONFLICT / INVALID_CREATIVE_SELECTION | 6 | 0 | 分别 4、2 次。继续检查创意冲突和候选范围，缺少具体选择组合。 |
| INVALID_COLLECTION / ISSUE_REPAIR_ARTIFACT_REQUIRED / SHOT_SPLIT_REQUIRES_STORYBOARD_REVISION | 5 | 0 | 分别 2、2、1 次。仍需合法集合、实际修订材料和按生成段重新划分的镜头。 |
| SCRIPT_CAPTURE_MISSING / FILM_PROJECT_NOT_FOUND | 5 | 0 | 分别 3、2 次。当前检查正文或已确认的脚本路径及原会话项目，不自动覆盖或改绑。 |
| PLUGIN_UPDATE_REQUIRED | 9 | 0 | 最低版本限制仍生效，须由旧安装升级后再判断。 |
| CONFIG_MISSING | 11 | 1 | 当前记录明确缺少 metaonticApiKey。已验证三种接入方式的提示字段。旧版 textApiKey 曾为固定提示，无法反推真实配置。 |
| provider_auth / content_rejected / provider_failed | 27 | 0 | 分别 18、7、2 次。可见鉴权提交 403 和查询 401，账号权限及上游结果未实测，不自动重试或绕过审核。 |
| FFMPEG_INSTALL_FAILED / EPERM | 7 | 0 | 6 次安装失败缺少退出原因，另 1 次视频生成权限错误缺少具体操作。现有安装诊断区分网络、权限等原因，未在原设备复现。 |
| TIMEOUT / ABORTED | 3 | 0 | 2 次超时、1 次中断。保留取消和防重机制，不推断已扣费或未扣费。 |
| other / 无错误码 | 11 | 0 | 分别 5、6 次。缺少可定位的异常，不判定已修复。 |
| 合计 | 162 | 12 | 代码验证与线上消除分开记录。 |

## 验证与复查

- 本地构建、类型检查和 1,127 项自动测试通过。重点覆盖 film-profiles、film-submission、project-planning-contract、analytics、recent-video-diagnostics、agent-architecture-safety、audio-v85 和 update-policy。
- 本次修改共用 Windows、macOS 的参数与校验逻辑。当前版 12 条均来自 Windows。未在原设备进行桌面复现，未启动付费生成、真实审核或系统安装。
- 后续按新版本、工具、阶段、固定字段和原因码分组，配合同期调用量判断复发。没有新上报不能证明已消除。服务端不保存本次排查所需的原始工具参数，不向诊断中追加密钥、提示词、项目编号或脚本正文。
