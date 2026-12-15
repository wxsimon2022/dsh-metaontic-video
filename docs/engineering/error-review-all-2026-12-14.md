# 全版本匿名上报复查

数据截至 2026-12-15 02:20:01 UTC。服务端保留 130 个版本、17,663 条事件。失败 170 条、超时 0 条、未知状态 575 条，另有 5 条带错误码的非失败事件。一次操作可能有多条事件。最早保留记录为 2026-11-08 03:04:11 UTC。

## 最新版本复查

v4.6.66 有 4 条失败与 1 条安全拦截。两条 provider_auth 为视频提交时 HTTP 403，属于接入渠道拒绝。两条作图 TOOL_INPUT_INVALID 缺少字段摘要，现已增强后续上报，增加作图操作和白名单参数名，参数值、图片及提示内容不采集。REVIEW_REQUEST_UNCERTAIN 是审核提交结果不明后的防重复拦截，现增加固定 action 和 phase 标签，继续保留查询原请求的安全流程。

v4.6.65 有 19 条失败。主要是 10 条 SCRIPT_CAPTURE_MISSING，说明分镜调用没有附带当前会话的完整脚本。此流程要求先在当前对话呈现脚本，再保存或捕获，不能用旧稿绕过。另有渠道 403、缺少审核参数、缺少 API 密钥、宿主操作错误等。HOST_OPERATION_ERROR 仍无宿主子错误可供定位。

现有 v4.6.66 报错属于渠道拒绝、参数不足或有意的安全拦截，未找到足以支持绕过校验的证据。本轮改进的是后续事件的诊断摘要，不会回填历史记录。

## 逐版本统计

失败、超时、未知、带码非失败事件分别计数。无上报版本标为无样本。

|版本|事件|失败|超时|未知|带码非失败|错误摘要|
|---|---:|---:|---:|---:|---:|---|
|4.6.66|75|4|0|0|1|REVIEW_REQUEST_UNCERTAIN × 1；provider_auth × 2；TOOL_INPUT_INVALID × 2|
|4.6.65|222|19|0|0|0|HOST_OPERATION_ERROR × 2；INVALID_ACTION × 1；provider_auth × 1；provider_auth × 1；TOOL_INPUT_INVALID × 1；REVIEW_SPEC_REQUIRED × 1；SCRIPT_CAPTURE_MISSING × 10；TOOL_INPUT_INVALID × 1；CONFIG_MISSING × 1|
|4.6.64|478|22|0|1|0|DIALOGUE_COVERAGE_GAP × 1；DIALOGUE_TEXT_MISMATCH × 1；FILM_PROJECT_NOT_FOUND × 1；INVALID_ACTION × 1；STORY_QUALITY_NOT_EVALUATED × 2；provider_auth × 6；provider_failed × 2；TOOL_INPUT_INVALID × 1；TOOL_INPUT_INVALID × 1；TOOL_INPUT_INVALID × 2；CONFIG_MISSING × 2；FFMPEG_INSTALL_FAILED × 1；INTERNAL_ERROR × 1|
|4.6.63|84|9|0|0|0|SHOT_LOCATION_MISMATCH × 1；STORY_QUALITY_NOT_EVALUATED × 7；UNKNOWN_OR_DUPLICATE_ENTITY × 1|
|4.6.62|287|18|0|6|1|INVALID_PROJECT_ID × 1；SCHEMA_REQUIRED_TEXT × 2；STORY_QUALITY_NOT_EVALUATED × 5；TIMEOUT × 2；provider_failed × 1；无错误码 × 2；submission_unknown × 1；INVALID_PROJECT_ACTION × 1；REVIEW_SPEC_REQUIRED × 1；STORYBOARD_PLAN_INVALID × 1；FFMPEG_INSTALL_FAILED × 1；FFMPEG_INSTALL_FAILED × 1|
|4.6.61|8|0|0|0|0|无报错|
|4.6.60|458|45|0|4|3|REVIEW_REQUEST_UNCERTAIN × 3；ARTIFACT_VALIDATION_FAILED × 1；ARTIFACT_VALIDATION_FAILED × 1；ARTIFACT_VALIDATION_FAILED × 1；ARTIFACT_VALIDATION_FAILED × 2；CONFIG_MISSING × 3；EXPECTED_REVISION_REQUIRED × 1；FILM_PROJECT_NOT_FOUND × 1；FINAL_REVIEW_REQUIRED × 3；INVALID_PROJECT_ID × 1；INVALID_REVIEW_ISSUE × 1；REQUIRED_ARTIFACT_ARRAYS × 1；REVIEW_CONTEXT_BUDGET_EXCEEDED × 1；REVIEW_OUTPUT_TRUNCATED × 1；SCHEMA_REQUIRED_TEXT × 4；SCRIPT_OUTPUT_TRUNCATED × 1；STORY_QUALITY_NOT_EVALUATED × 2；TOOL_INPUT_INVALID × 1；UNKNOWN_ENTITY × 1；provider_auth × 2；provider_auth × 2；TOOL_INPUT_INVALID × 5；provider_auth × 1；provider_bad_response × 7；FFMPEG_INSTALL_FAILED × 1|
|4.6.59|656|2|0|0|0|provider_auth × 2|
|4.6.58|94|0|0|0|0|无报错|
|4.6.57|无样本|无样本|无样本|无样本|无样本|无样本|
|4.6.56|117|6|0|2|0|ARTIFACT_VALIDATION_FAILED × 1；INVALID_PROJECT_ID × 1；UNKNOWN_PROFILE_DIMENSION × 3；INTERNAL_ERROR × 1|
|4.6.55|2|0|0|0|0|无报错|
|4.6.54|1|0|0|0|0|无报错|
|4.6.53|1433|27|0|135|0|ARTIFACT_VALIDATION_FAILED × 2；ARTIFACT_VALIDATION_FAILED × 1；SPEECH_BUDGET_REVIEW_REQUIRED × 1；UNKNOWN_OR_DUPLICATE_ENTITY × 1；provider_auth × 6；provider_failed × 3；TOOL_INPUT_INVALID × 1；provider_auth × 6；INTERNAL_ERROR × 1；REVIEW_SPEC_REQUIRED × 1；TOOL_INPUT_INVALID × 1；CREATIVE_PROFILE_CONFLICT × 1；INTERNAL_ERROR × 1；FFMPEG_INSTALL_FAILED × 1|
|4.6.52|5|0|0|0|0|无报错|
|4.6.51|142|0|0|22|0|无报错|
|4.6.50|无样本|无样本|无样本|无样本|无样本|无样本|
|4.6.49|18|0|0|1|0|无报错|
|4.6.48|6|0|0|1|0|无报错|
|4.6.47|455|7|0|47|0|ARTIFACT_VALIDATION_FAILED × 2；INVALID_ARTIFACT_JSON × 1；TOOL_INPUT_INVALID × 1；UNKNOWN_PROFILE_DIMENSION × 1；UNKNOWN_PROJECT_SPEC_FIELD × 1；content_rejected × 1|
|4.6.46|无样本|无样本|无样本|无样本|无样本|无样本|
|4.6.45|103|0|0|25|0|无报错|
|4.6.44|407|0|0|77|0|无报错|
|4.6.43|12|0|0|2|0|无报错|
|4.6.42|1|0|0|0|0|无报错|
|4.6.41|560|0|0|71|0|无报错|
|4.6.40|70|0|0|11|0|无报错|
|4.6.39|93|0|0|12|0|无报错|
|4.6.38|无样本|无样本|无样本|无样本|无样本|无样本|
|4.6.37|4|0|0|1|0|无报错|
|4.6.36|564|0|0|31|0|无报错|
|4.6.35|71|0|0|12|0|无报错|
|4.6.34|52|0|0|3|0|无报错|
|4.6.33|73|0|0|20|0|无报错|
|4.6.32|152|0|0|17|0|无报错|
|4.6.31|54|0|0|8|0|无报错|
|4.6.30|211|0|0|10|0|无报错|
|4.6.29|172|0|0|4|0|无报错|
|4.6.28|148|0|0|3|0|无报错|
|4.6.27|11|0|0|0|0|无报错|
|4.6.26|367|1|0|3|0|PLUGIN_UPDATE_REQUIRED × 1|
|4.6.25|4|0|0|0|0|无报错|
|4.6.24|120|0|0|0|0|无报错|
|4.6.23|108|1|0|3|0|provider_failed × 1|
|4.6.22|13|0|0|0|0|无报错|
|4.6.21|2|0|0|0|0|无报错|
|4.6.20|36|0|0|0|0|无报错|
|4.6.19|8|0|0|0|0|无报错|
|4.6.18|51|2|0|1|0|INTERNAL_ERROR × 1；PLUGIN_UPDATE_REQUIRED × 1|
|4.6.17|7|0|0|0|0|无报错|
|4.6.16|40|0|0|0|0|无报错|
|4.6.15|34|0|0|0|0|无报错|
|4.6.14|62|0|0|0|0|无报错|
|4.6.13|4|0|0|0|0|无报错|
|4.6.12|19|0|0|0|0|无报错|
|4.6.11|94|0|0|0|0|无报错|
|4.6.10|212|0|0|2|0|无报错|
|4.6.9|74|0|0|0|0|无报错|
|4.6.8|1|0|0|0|0|无报错|
|4.6.7|35|0|0|0|0|无报错|
|4.6.6|无样本|无样本|无样本|无样本|无样本|无样本|
|4.6.5|991|0|0|3|0|无报错|
|4.6.4|11|0|0|0|0|无报错|
|4.6.3|335|0|0|2|0|无报错|
|4.6.2|1315|2|0|18|0|other × 1；content_rejected × 1|
|4.6.1|8|0|0|0|0|无报错|
|4.5.0|无样本|无样本|无样本|无样本|无样本|无样本|
|4.4.7|231|0|0|1|0|无报错|
|4.4.6|83|0|0|0|0|无报错|
|4.4.5|270|2|0|1|0|content_rejected × 2|
|4.4.4|78|0|0|0|0|无报错|
|4.4.3|302|0|0|1|0|无报错|
|4.4.2|1621|0|0|10|0|无报错|
|4.4.1|765|1|0|3|0|content_rejected × 1|
|4.4.0|52|0|0|0|0|无报错|
|4.3.2|31|0|0|0|0|无报错|
|4.3.1|37|0|0|0|0|无报错|
|4.3.0|303|0|0|1|0|无报错|
|4.2.7|196|0|0|0|0|无报错|
|4.2.6|52|0|0|0|0|无报错|
|4.2.5|449|0|0|0|0|无报错|
|4.2.4|58|0|0|0|0|无报错|
|4.2.3|291|2|0|0|0|content_rejected × 2|
|4.2.2|264|0|0|0|0|无报错|
|4.2.1|20|0|0|0|0|无报错|
|4.2.0|81|0|0|0|0|无报错|
|4.1.3|228|0|0|0|0|无报错|
|4.1.2|23|0|0|0|0|无报错|
|4.1.1|3|0|0|0|0|无报错|
|4.1.0|74|0|0|0|0|无报错|
|4.0.11|10|0|0|0|0|无报错|
|4.0.10|38|0|0|0|0|无报错|
|4.0.9|13|0|0|0|0|无报错|
|4.0.8|7|0|0|0|0|无报错|
|4.0.7|54|0|0|0|0|无报错|
|4.0.6|38|0|0|0|0|无报错|
|4.0.5|128|0|0|0|0|无报错|
|4.0.4|24|0|0|0|0|无报错|
|4.0.3|7|0|0|0|0|无报错|
|4.0.2|12|0|0|0|0|无报错|
|4.0.1|4|0|0|0|0|无报错|
|3.32.0|2|0|0|0|0|无报错|
|3.31.0|1|0|0|0|0|无报错|
|3.30.1|50|0|0|0|0|无报错|
|3.30.0|5|0|0|0|0|无报错|
|3.29.2|77|0|0|0|0|无报错|
|3.29.1|53|0|0|0|0|无报错|
|3.29.0|11|0|0|0|0|无报错|
|3.27.0|2|0|0|0|0|无报错|
|3.26.0|17|0|0|0|0|无报错|
|3.24.2|36|0|0|0|0|无报错|
|3.24.1|37|0|0|0|0|无报错|
|3.24.0|1|0|0|0|0|无报错|
|3.22.9-test.2|9|0|0|0|0|无报错|
|3.20.2|85|0|0|0|0|无报错|
|3.20.1-test.30|3|0|0|0|0|无报错|
|3.20.1-test.26|1|0|0|0|0|无报错|
|3.20.1-test.25|4|0|0|0|0|无报错|
|3.20.1-test.23|6|0|0|0|0|无报错|
|3.20.1-test.22|7|0|0|0|0|无报错|
|3.20.1-test.21|1|0|0|0|0|无报错|
|3.20.1-test.19|1|0|0|0|0|无报错|
|3.20.1-test.18|1|0|0|0|0|无报错|
|3.20.1-test.17|6|0|0|0|0|无报错|
|3.20.1-test.15|18|0|0|0|0|无报错|
|3.20.1-test.14|17|0|0|0|0|无报错|
|3.20.1-test.13|4|0|0|0|0|无报错|
|3.20.1-test.11|17|0|0|0|0|无报错|
|3.20.1-test.9|19|0|0|0|0|无报错|
|3.20.1-test.8|6|0|0|0|0|无报错|
|3.20.1-test.7|5|0|0|0|0|无报错|
|3.20.1-test.6|2|0|0|0|0|无报错|
|3.20.1-test.5|8|0|0|0|0|无报错|
|3.20.1-test.4|3|0|0|0|0|无报错|
|3.20.1-test.2|16|0|0|0|0|无报错|
|3.20.1|无样本|无样本|无样本|无样本|无样本|无样本|
|1.0.0|35|0|0|0|0|无报错|
