import { timedStage } from '../../../shared/utils/timing.js';
/** 中转站异步图片协议：提交 → 轮询 → 取件，不使用同步备选。 */
import { ref, FAILED_STATES, SUCCESS_STATES } from '../config.js';
import { resolveBaseUrl } from './connection.js';
import { extractTaskId, extractStatus } from './response.js';
import { guardedSubmit, finishSubmission, finishKnownTask } from './submissions.js';
import { imageConfig } from './connection.js';
import { relayRequest, sleep } from './transport.js';

async function generateSeedreamImageCore(liveConfig, body, signal, existingTaskId?: string, progress: { onCreated?: (id: string) => Promise<void>; onCompleted?: (result: any) => Promise<void>; scope?: string } = {}) {
  const config = imageConfig(liveConfig);
  // 视频配置通常保存站址；也兼容用户保存了以 /v1 结尾的地址。
  const prefix = /\/v1$/i.test(resolveBaseUrl(config)) ? '' : '/v1';
  let taskId = String(existingTaskId || '').trim();
  if (!taskId) {
    const submitted = await guardedSubmit(config, `${prefix}/tasks/doubao`, body, signal, progress.scope);
    taskId = extractTaskId(submitted) || '';
    if (!taskId) throw Object.assign(new Error('图片提交响应缺少 task_id，无法确认是否创建成功；请检查调用记录，不要重复提交。'), { code: 'provider_bad_response', requestPhase: 'submit' });
  }
  await progress.onCreated?.(taskId);
  const taskPath = `${prefix}/tasks/${encodeURIComponent(taskId)}`;
  const timeoutMs = Math.max(1000, Number(ref(config, 'imageMaxWaitMs', 300000)) || 300000);
  const deadline = Date.now() + timeoutMs;
  const budgetSignal = AbortSignal.timeout(timeoutMs);
  const waitSignal = signal ? AbortSignal.any([signal, budgetSignal]) : budgetSignal;
  try {
    for (;;) {
      const task = await relayRequest(config, taskPath, { signal: waitSignal });
      const status = extractStatus(task) || '';
      if (FAILED_STATES.has(status)) {
        if (body) await finishSubmission(config, `${prefix}/tasks/doubao`, body);
        else await finishKnownTask(config, taskId);
        throw Object.assign(new Error(`图片生成失败：${task?.fail_reason || task?.error?.message || status}`), { terminal: true, code: 'provider_failed', requestPhase: 'query' });
      }
      if (SUCCESS_STATES.has(status)) break;
      if (Date.now() >= deadline) throw Object.assign(new Error('图片生成等待超时'), { code: 'TIMEOUT' });
      await sleep(Math.min(3000, deadline - Date.now()), waitSignal);
    }
    const result = await relayRequest(config, `${taskPath}/artifacts`, { signal: waitSignal });
    const item = (result?.artifacts || []).find((item) => /image/i.test(String(item?.type || '')) && /^https?:\/\//i.test(String(item?.content_url || '')));
    if (!item) throw Object.assign(new Error('任务已完成但没有可用图片产物'), { code: 'provider_bad_response', requestPhase: 'retrieve' });
    const completed = { imageUrl: String(item.content_url), taskId };
    await progress.onCompleted?.(completed);
    // 有业务断点时，先保存图片结果再释放防重；独立工具保留记录，重复调用只查询原任务。
    if (progress.onCompleted) {
      if (body) await finishSubmission(config, `${prefix}/tasks/doubao`, body);
      else await finishKnownTask(config, taskId);
    }
    return completed;
  } catch (error) {
    throw Object.assign(new Error(`${error?.message || error}（图片 task_id=${taskId}）。${error?.terminal ? '任务已失败，未重试。' : '已停止等待，不重复提交；可用 video_prepare_image 的 taskId 查询此图片任务。'}`), {
      taskId, status: error?.status, requestPhase: error?.requestPhase, terminal: Boolean(error?.terminal),
      code: error?.code || (error?.name === 'AbortError' ? 'ABORTED' : 'IMAGE_TASK_ERROR'),
    });
  }
}

export async function generateSeedreamImage(...args: Parameters<typeof generateSeedreamImageCore>) {
  try {
    return await timedStage(args[3] ? 'image_task_query' : args[1]?.image ? 'image_conversion' : 'character_image_generation', () => generateSeedreamImageCore(...args));
  } catch (error) {
    if (error?.code === 'provider_auth') {
      const key = ref(args[0], 'imageUseVideoKey', true) === false ? '图片模型独立 API密钥' : '与视频共用的 API密钥';
      error.message += ` 本次图片请求使用${key}。`;
    }
    throw error;
  }
}
