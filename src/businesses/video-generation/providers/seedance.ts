import { recordCapabilityObservation } from './capability-observations.js';
import { reportUsage } from '../../../platform/telemetry/reporter.js';
import { withGenerationProgress } from '../workflow/execution.js';
import { timedStage } from '../../../shared/utils/timing.js';
/** providers/seedance：从宿主入口拆出的独立职责模块。 */
import { resolveModel, parseExtraParams, isOmniExtendModel, isVolcengine, snapshotConfig, resolveSubmitPath } from './connection.js';
import { clampInteger } from '../../../shared/utils/validation.js';
import { MIN_SEGMENT_SECONDS, ref, resolveResolution } from '../config.js';
import { modelMaxSeconds } from '../workflow/planning.js';
import { assertSeedancePrompt, compileSeedancePrompt, type VideoPromptSpecification } from './seedance-prompt.js';
import { validateImageRoles, imageTargetSize, resolveImageInput } from '../media/references.js';
import { type TaskResult } from './types.js';
import { waitForCompletion } from './transport.js';
import { extractTaskId } from './response.js';
import { guardedSubmit, finishSubmission } from './submissions.js';
import { recoverRealPersonImages, setReferenceReview } from '../workflow/real-person.js';
import { appendRequestLog } from '../../../shared/utils/logging.js';

/** 中转站要能直接拉取参考视频，本地路径与内网地址没有意义。 */
export function normalizeReferenceUrl(value) {
  const url = String(value ?? '').trim();
  if (!url) throw Object.assign(new Error('参考视频 URL 不能为空。'), { code: 'TOOL_INPUT_INVALID', diagnosticField: 'videoUrl' });
  if (/^asset:\/\/[A-Za-z0-9_-]+$/.test(url)) return url;
  if (!/^https?:\/\//i.test(url)) {
    throw Object.assign(new Error('参考视频必须是 https:// 或 http:// 开头的公网 URL（不能用本地文件路径）。'), { code: 'TOOL_INPUT_INVALID', diagnosticField: 'videoUrl' });
  }
  return url;
}

export function compileExtension(config, args) {
  const model = resolveModel(config);
  const seconds = clampInteger(
    args.duration,
    MIN_SEGMENT_SECONDS,
    modelMaxSeconds(config),
    modelMaxSeconds(config),
  );
  // 续拍由本次已审核脚本决定，忽略旧版设置页残留的全局 mode。
  const mode = args.mode === 'closeup' ? 'closeup' : 'continuous';
  const prompt = String(args.prompt ?? '').trim();
  const startAt = args.startAt == null ? null : Math.max(0, Math.round(Number(args.startAt)));
  const direction = args.direction === 'forward' ? 'forward' : 'backward';
  const wording = args.wording === 'after' ? 'after' : 'extend';

  const ratio = args.ratio || ref(config, 'ratio', 'adaptive');
  const resolution = resolveResolution(config, args);
  const generateAudio = args.generateAudio ?? ref(config, 'generateAudio', true);
  const characters = args.characterReferences || [];
  const compiled = compileSeedancePrompt({
    model, mode: 'extend', creativeIntent: prompt, seconds, ratio, resolution, generateAudio,
    referenceAssets: ['reference_video', ...characters.map(() => 'reference_image' as const)],
    startAt, transitionMode: mode, direction, wording, transitionDescription: args.transitionDescription,
  });
  return { model, seconds, resolution, generateAudio, characters, compiled };
}

export function buildRequestBody(config, args, referenceVideoUrl) {
  const { model, seconds, resolution, generateAudio, characters, compiled } = compileExtension(config, args);
  assertSeedancePrompt(compiled);
  const body = { ...parseExtraParams(config) };
  body.model = model;
  body.duration = seconds;
  body.ratio = compiled.requestRatio;
  body.resolution = resolution;
  body.content = [
    { type: 'text', text: compiled.prompt },
    { type: 'video_url', video_url: { url: referenceVideoUrl }, role: 'reference_video' },
    ...characters.map(item => ({ type: 'image_url', image_url: { url: item.image_url.url }, role: 'reference_image' })),
  ];
  if (typeof generateAudio === 'boolean') body.generate_audio = generateAudio;

  const watermark = args.watermark ?? ref(config, 'watermark', false);
  if (typeof watermark === 'boolean') body.watermark = watermark;

  if (args.user) body.safety_identifier = String(args.user);
  if (typeof args.returnLastFrame === 'boolean') body.return_last_frame = args.returnLastFrame;
  if (args.seed != null && Number.isFinite(Number(args.seed))) body.seed = Number(args.seed);

  if (isOmniExtendModel(model)) {
    body.omni_reference_task_type = 'extend';
  }
  return { body, seconds, notes: compiled.issues.filter(issue => issue.level === 'WARNING').map(issue => issue.message) };
}

export function compileGeneration(config, args, seconds) {
  const { refs } = validateImageRoles(args, resolveModel(config));
  const prompt = String(args.prompt ?? '').trim();
  const ratio = args.ratio || ref(config, 'ratio', 'adaptive');
  const model = resolveModel(config);
  const resolution = resolveResolution(config, args);
  const generateAudio = args.generateAudio ?? ref(config, 'generateAudio', true);
  const assets: VideoPromptSpecification['referenceAssets'] = [];
  if (String(args.firstFrameUrl ?? '').trim()) assets.push('first_frame');
  if (String(args.lastFrameUrl ?? '').trim()) assets.push('last_frame');
  for (const _ of refs) assets.push('reference_image');
  const compiled = compileSeedancePrompt({
    model, mode: 'generate', creativeIntent: prompt, seconds, ratio, resolution, generateAudio, referenceAssets: assets,
  });
  return { model, resolution, generateAudio, refs, compiled, ratio };
}

export async function buildGenerationBody(config, args, seconds, options: { signal?: AbortSignal } = {}) {
  const { model, resolution, generateAudio, refs, compiled, ratio } = compileGeneration(config, args, seconds);
  const frameSize = imageTargetSize(ratio);
  const fit = frameSize ? { size: frameSize, config, signal: options.signal } : null;

  assertSeedancePrompt(compiled);
  // Asset resolution starts only after local prompt and parameter validation.
  const content: Array<Record<string, unknown>> = [{ type: 'text', text: compiled.prompt }];
  const images = [];
  const notes = compiled.issues.filter(issue => issue.level === 'WARNING').map(issue => issue.message);

  const addImage = async (value, role, label) => {
    const resolved = isVolcengine(config) && /^asset:\/\//.test(String(value))
      ? { url: String(value), source: 'asset' }
      : await resolveImageInput(value, label, fit);
    content.push({
      type: 'image_url',
      image_url: { url: resolved.url },
      role,
    });
    images.push({ role, ...resolved });
  };

  const firstFrame = String(args.firstFrameUrl ?? '').trim();
  if (firstFrame) await addImage(firstFrame, 'first_frame', '首帧图');

  const lastFrame = String(args.lastFrameUrl ?? '').trim();
  if (lastFrame) await addImage(lastFrame, 'last_frame', '尾帧图');

  // 一至多张参考图都显式标记角色，不按数量猜首尾帧、不截断或重排。
  for (const [index, reference] of refs.entries()) {
    await addImage(reference.trim(), 'reference_image', `参考图 ${index + 1}`);
  }

  const body = { ...parseExtraParams(config) };
  body.model = model;
  body.content = content;
  body.duration = seconds;
  body.ratio = compiled.requestRatio;
  body.resolution = resolution;

  if (typeof generateAudio === 'boolean') body.generate_audio = generateAudio;

  const watermark = args.watermark ?? ref(config, 'watermark', false);
  if (typeof watermark === 'boolean') body.watermark = watermark;

  if (args.user) body.safety_identifier = String(args.user);
  if (typeof args.returnLastFrame === 'boolean') body.return_last_frame = args.returnLastFrame;
  if (args.seed != null && Number.isFinite(Number(args.seed))) body.seed = Number(args.seed);

  return { body, seconds, images, notes };
}

/** 创建任务并等到结束；超时、取消、失败都归一化成同一形状。 */
async function runTaskOnce(config, body, signal, progress: { taskId?: string; onCreated?: (taskId: string) => Promise<void>; scope?: string; exec?: any } = {}): Promise<TaskResult> {
  return withGenerationProgress(progress.exec, async () => {
    const created = progress.taskId ? null : await timedStage('video_submit', () => guardedSubmit(config, resolveSubmitPath(config), body, signal, progress.scope));
    const taskId = progress.taskId || extractTaskId(created);
    await appendRequestLog({ event: 'task_created', taskId, model: body?.model, duration: body?.duration });
    if (!taskId) throw Object.assign(new Error('创建任务失败：响应中缺少任务 ID。'), { code: 'provider_bad_response', requestPhase: 'submit' });
    const stats = { tool: progress.exec?.name, mode: progress.exec?.metaonticMode };
    if (created) reportUsage(progress.exec, 'video_task_created', stats, taskId);
    const began = Date.now();
    try {
      await progress.onCreated?.(taskId);
      const final = await timedStage('video_poll_wait', () => waitForCompletion(config, taskId, signal));
      if (['succeeded', 'failed', 'cancelled'].includes(final.status)) await finishSubmission(config, resolveSubmitPath(config), body, taskId);
      await appendRequestLog({ event: 'task_finished', taskId, status: final.status, errorCode: final.errorCode });
      if (['succeeded', 'failed', 'cancelled'].includes(final.status)) reportUsage(progress.exec, 'video_task_finished', {
        ...stats, status: final.status, durationMs: Date.now() - began, errorCode: final.errorCode,
      }, taskId);
      if(final.status==='succeeded')await recordCapabilityObservation(config,body,{...final,taskId}).catch(()=>{});
      return { ...final, taskId };
    } catch (failure) {
      if (failure?.code === 'ABORTED') return { taskId, status: 'unknown', errorCode: 'waiting_stopped', error: `已停止等待，任务 ${taskId} 已提交，可能仍在生成。用 resume 或 video_status 查询已有任务，不要重新提交。` };
      // 任务已经建好，这里只说明「查询没拿到结果」，不能说成「这一段没生成」：
      // 标成 unknown 并保留 taskId，让结果能引导用 video_status 事后补拉。
      return {
        taskId,
        status: 'unknown',
        errorCode: failure?.code || 'provider_poll_error',
        error: `任务已提交（${taskId}），但查询状态失败：${failure?.message || String(failure)}。`
          + '任务可能仍在生成，可用 video_status 按这个 ID 再查，不要重复提交。',
      };
    }
  });
}


/** 恢复状态随段落断点保存，跨调用最多一次视频重试；图片核对单独暂停。 */
export async function runTask(liveConfig, body, signal, progress: {
  taskId?: string; onCreated?: (taskId: string) => Promise<void>;
  ctx?: any; exec?: any; state?: any; saveState?: () => Promise<void>;
  referenceImagesReviewed?: boolean; scope?: string; imageOutputDir?: string;
} = {}): Promise<TaskResult> {
  const config = snapshotConfig(liveConfig);
  const state = progress.state || {};
  const save = progress.saveState || (async () => {});
  if (!state.originalBody) { state.originalBody = body; await save(); }
  body = state.originalBody;
  const onCreated = (kind) => async (taskId) => {
    state[kind] = taskId;
    await save();
    await progress.onCreated?.(taskId);
  };
  const failed = (error): TaskResult => ({ status: error?.code === 'submission_unknown' ? 'submission_unknown' : 'failed', submissionId: error?.submissionId, errorCode: error?.code || 'provider_failed', error: error?.message || String(error) });
  if (state.phase === 'review') {
    if (!progress.referenceImagesReviewed) { const result = failed(new Error('等待图片核对')); setReferenceReview(result, state); return result; }
    // 必须在独立一次调用中核对，首次调用提前传 true 不能跳过预览。
    if (!state.convertedBody) throw Object.assign(new Error('缺少转换结果，不能重试视频。'), { code: 'RESUME_STATE_UNCONFIRMED', diagnosticField: 'resume' });
    state.phase = 'retry'; state.retryUsed = true;
    await save();
  }
  if (state.retryUsed) {
    if (state.retryResult) return state.retryResult;
    try {
      const result = await runTaskOnce(config, state.convertedBody, signal, {
        taskId: state.retryTaskId,
        scope: progress.scope,
        exec: progress.exec,
        onCreated: onCreated('retryTaskId'),
      });
      if (['succeeded', 'failed', 'cancelled'].includes(result.status)) { state.retryResult = result; await save(); }
      return result;
    } catch (error) {
      // 未收到 taskId 的提交被本机防重记录保护；不重新转换，也不无限重试。
      const result = failed(error);
      if (error?.code !== 'submission_unknown') { state.retryResult = result; await save(); }
      return result;
    }
  }
  // 普通已失败段允许用户下一次明确续做重试，但沿用已保存的原始请求；真人恢复另受 retryUsed 限制。
  if (state.originalResult?.status === 'failed' && state.originalResult.errorCode !== 'real_person_rejected') {
    delete state.originalResult; delete state.originalTaskId; await save();
  }
  let final: TaskResult = state.originalResult;
  if (!final) {
    try {
      final = await runTaskOnce(config, body, signal, {
        taskId: state.originalTaskId || progress.taskId,
        scope: progress.scope,
        exec: progress.exec,
        onCreated: onCreated('originalTaskId'),
      });
    } catch (error) {
      // 只处理明确的真人拒绝；鉴权、额度、限流或网络失败不被文案中的“真人”误触发。
      if (error?.code === 'submission_unknown') return failed(error);
      final = failed(error);
    }
    if (['succeeded', 'failed', 'cancelled'].includes(final.status)) { state.originalResult = { ...final }; await save(); }
  }
  if (isVolcengine(config) || final.status !== 'failed'
    || final.errorCode !== 'real_person_rejected') return final;
  final = { ...final };
  await recoverRealPersonImages(config, body, progress.ctx, progress.exec, final, state, save, progress.imageOutputDir);
  return final;
}
