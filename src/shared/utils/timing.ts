/** 阶段计时只写固定字段，不记录输入、响应正文或错误消息。 */
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { appendRequestLog, requestLogContext } from './logging.js';

/** 业务层允许上报的小写稳定码：只接受显式白名单，绝不透传任意小写文本。 */
const BUSINESS_ERROR_CATEGORIES: Record<string, string> = {
  auth_failed: 'authentication',
  forbidden: 'authentication',
  download_failed: 'network',
  rate_limited: 'network',
  waiting_stopped: 'cancelled',
  resume_locked: 'conflict',
  submission_unknown: 'conflict',
  submission_in_progress: 'conflict',
  SUBMISSION_IN_PROGRESS: 'conflict',
  SUBMISSION_CONNECTION_MISMATCH: 'conflict',
  RESUME_CONNECTION_MISMATCH: 'conflict',
  RESUME_STATE_UNCONFIRMED: 'validation',
  RESUME_PLAN_INVALID: 'validation',
  LOCKED_DIALOGUE_MISMATCH: 'validation',
  INDEPENDENT_PLAN_CHANGE_REQUIRES_NEW_REVIEW: 'validation',
  ffmpeg_missing: 'missing_dependency',
  audio_probe_required: 'missing_dependency',
  FFMPEG_MISSING: 'missing_dependency',
  FFMPEG_INSTALL_FAILED: 'missing_dependency',
  IMAGE_HISTORY_INVALID: 'filesystem',
  IMAGE_TASK_ERROR: 'internal',
  ffmpeg_failed: 'filesystem',
  ffmpeg_timeout: 'filesystem',
  audio_duration_required: 'filesystem',
  audio_merge_failed: 'filesystem',
  image_conversion_incomplete: 'filesystem',
  segment_duration_unconfirmed: 'filesystem',
  asset_operation_failed: 'filesystem',
  request_too_large: 'validation',
  reference_review_required: 'validation',
  key_missing: 'validation',
  asset_too_large: 'validation',
  invalid_request: 'validation',
  workspace_required: 'validation',
  workspace_unavailable: 'validation',
  workspace_not_registered: 'validation',
  unsupported_media: 'validation',
  batch_too_large: 'validation',
  provider_poll_error: 'provider',
  api_rejected: 'provider',
  content_rejected: 'provider',
  real_person_rejected: 'provider',
  invalid_address: 'provider',
  invalid_response: 'provider',
  model_not_listed: 'provider',
  models_unsupported: 'provider',
  server_error: 'provider',
};

const STABLE_UPPER_ERROR = /^[A-Z][A-Z0-9_]{1,63}$/;
const STABLE_PROVIDER_ERROR = /^provider_[a-z_]+$/;

/** 上报字段只接受固定大写码、已知 provider 码和显式业务小写码。 */
export function isStableErrorCode(value: unknown): value is string {
  return typeof value === 'string'
    && (Object.hasOwn(BUSINESS_ERROR_CATEGORIES, value) || STABLE_UPPER_ERROR.test(value) || STABLE_PROVIDER_ERROR.test(value));
}

function errorCategoryOf(code: string) {
  const explicit = BUSINESS_ERROR_CATEGORIES[code];
  if (explicit) return explicit;
  return /ABORT/.test(code) ? 'cancelled'
    : /(?:^|_)auth(?:$|_)|forbidden/i.test(code) ? 'authentication'
      : /network|TIMEOUT|TIMEDOUT|CONN/.test(code) ? 'network'
        : /UNKNOWN_PROFILE_DIMENSION|INVALID|VALIDATION|CONFIG_MISSING|Syntax|MISSING|REQUIRED|CAPACITY|TOO_LARGE/.test(code) ? 'validation'
          : /CONFLICT|LOCKED|MISMATCH/i.test(code) ? 'conflict'
            : /provider_|MODEL_|PRICE/.test(code) ? 'provider'
              : /EACCES|EPERM|ENOSPC|ENOENT|^(?:FILM_PROJECT|VIDEO_PROJECT|COMPILED_SOURCE|REVIEW_SCRIPT|RESUME)_NOT_FOUND$/.test(code) ? 'filesystem'
                : 'internal';
}

/** 仅从固定错误码/类型归类，不记录 error.message 或请求内容。 */
export function diagnosticError(error) {
  const message = String(error?.message || '');
  const raw = typeof error?.code === 'string' ? error.code : message.split(':')[0];
  // 仅提取严格格式的错误码，不上传原始 message；允许业务层稳定码（如 TYPE_REVIEW_REQUIRED）。
  const known = isStableErrorCode(raw);
  const inferred = /model not found|unknown model|模型不存在/i.test(message) ? 'MODEL_NOT_FOUND'
    : /未配置|请.*填写.*(?:模型|密钥)|关闭模型共用/.test(message) ? 'CONFIG_MISSING'
      : /此项目有操作正在等待|项目.*(?:已锁定|被占用)/u.test(message) ? 'PROJECT_LOCKED'
      : /没有输出|timeout|timed out/i.test(message) ? 'TIMEOUT'
        // Tool contracts often throw a safe Chinese instruction instead of a machine code.
        // Classify these as validation without uploading the message itself.
        : /^(?:请|必须|还没|尚未|目标|尚无|该|分组|火山直连|当前仅有|此画幅|未明确|生成时长|生成画幅|生成清晰度|脚本时长|specification|review|storyboard|scriptPath|续拍|此项目|原进度|实际生成计划|等待审核|这份|上一段|正文|视频总时长|商品|先提供|角色图|项目缺少|新主体方案|专业项目缺少|未知项目操作|未知生成工具|结果审核服务)|(?:需(?:传|完整|为|提供|填写|选择)|不能为空|不支持|不一致|缺少|只能包含|未提供|必须传|已改变|已修改|脚本正文为空)/u.test(message.trim())
          ? 'TOOL_INPUT_INVALID' : '';
  const errorCode = known ? raw : inferred || (error?.name === 'AbortError' ? 'ABORTED' : error?.name === 'SyntaxError' ? 'INVALID_JSON' : 'INTERNAL_ERROR');
  return { errorCode, errorCategory: errorCategoryOf(errorCode) };
}

export async function timedStage<T = any>(stage: string, operation: () => T | Promise<T>): Promise<T> {
  const spanId = randomUUID();
  const startedAt = new Date().toISOString();
  const start = performance.now();
  await appendRequestLog({ event: 'stage_started', stage, spanId, startedAt });
  let outcome = 'error';
  let failure = {};
  try {
    const result = await requestLogContext.run({ ...requestLogContext.getStore(), parentSpanId: spanId }, operation);
    const metadata = result as any;
    outcome = ['failed', 'unknown', 'timeout', 'cancelled', 'pending', 'review_required', 'blocked', 'submission_unknown', 'partial', 'paused'].includes(metadata?.status) ? metadata.status : 'success';
    if (metadata?.errorCode) failure = diagnosticError({code:metadata.errorCode});
    else if (['blocked','review_required'].includes(outcome)) failure = {errorCategory:'approval'};
    return result;
  } catch (error) {
    failure = diagnosticError(error);
    outcome = error?.name === 'AbortError' || error?.code === 'ABORTED' ? 'cancelled' : 'error';
    throw error;
  } finally {
    await appendRequestLog({ event: 'stage_finished', stage, spanId, startedAt,
      finishedAt: new Date().toISOString(), elapsedMs: Math.round((performance.now() - start) * 1000) / 1000, outcome, ...failure });
  }
}

export function withStageTiming(tool) {
  return { ...tool, async execute(args, exec) {
    const context = { ...requestLogContext.getStore(), callId: exec?.callId || requestLogContext.getStore()?.callId || randomUUID(), tool: tool.name,
      sessionId: exec?.agent?.session?.id, projectId: args?.projectId, taskId: args?.taskId, index: args?.index };
    return requestLogContext.run(context, () => timedStage(`tool:${tool.name}`, () => tool.execute(args, exec)));
  } };
}
