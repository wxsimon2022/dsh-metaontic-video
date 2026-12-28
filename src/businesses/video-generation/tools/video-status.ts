import { artifactLink } from './results.js';
/** tools/video-status：从宿主入口拆出的独立职责模块。 */
import { resolveApiKey, assertConfigured, resolveModel, snapshotConfig } from '../providers/connection.js';
import { getTask } from '../providers/transport.js';
import { extractStatus, findKey, extractVideoUrl, extractImageUrl } from '../providers/response.js';
import { SUCCESS_STATES, FAILED_STATES, CONTENT_REJECTION_HINT } from '../config.js';
import { classifyError, isContentRejection } from '../utils/errors.js';

export function taskTool(liveConfig) {
  return {
    name: 'video_status',
    description:
      '按任务 ID 查询 Seedance 视频生成或延长任务（不查询本地下载与合并进度）的状态；'
      + '任务完成（status 为 succeeded）时返回视频下载链接（有效期以上游为准）。'
      + 'submission_unknown 时先用 media_submission 的 get 核对 submissionId，没有原 taskId 不调用本工具。'
      + 'video_generate / video_extend 返回 timeout 或某段 unknown（查询失败、任务已提交）时，'
      + '用它们给出的 taskId 在这里继续等——unknown 只表示「没查到」，任务的实际状态尚未确认，'
      + '不要因此重新提交同一段任务。A/B接入在任务成功后还会查询中转站最终结算；待结算或费用查询失败可用同一taskId补查，不重新生成。',
    parameters: {
      type: 'object',
      properties: {
        taskId: {
          type: 'string',
          description: '使用 video_generate / video_extend 返回的 taskId 或 pendingTaskId，不能用项目编号代替。',
        },
        pendingTaskId: { type: 'string', description: '也可原样传入待查询的 pendingTaskId。两个字段只需提供一个。' },
      },
      required: [],
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          taskId: { type: 'string' },
          status: { type: 'string' },
          model: { type: 'string' },
          videoUrl: { type: 'string' },
          error: { type: 'string' },
          errorCode: { type: 'string' },
        },
      },
      render(_args, value) {
        const { taskId, status, videoUrl, error, model } = value || {};
        if (status === 'succeeded') {
          return [
            {
              type: 'text',
              text: [
                '上游已确认这一段生成成功，并返回视频链接；此查询不执行下载或本地合并。',
                `任务 ID：${taskId}`,
                `模型：${model || '-'}`,
                `视频链接（有效期以上游为准，请及时保存）：${artifactLink('观看视频', '', videoUrl) || '（无）'}`,
                '正文须保留上述可点击链接，有卡片也不能省略；查询不会重新生成视频。',
              ].join('\n'),
            },
          ];
        }
        if (status === 'failed') {
          return [{ type: 'text', text: `视频任务失败（任务 ${taskId}）：${error || '未知错误'}` }];
        }
        if (status === 'unknown') {
          const detail = String(error || '查询失败').replace(/。+$/, '');
          return [
            {
              type: 'text',
              text: `任务 ${taskId} 这次没查到状态：${detail}。`
                + '尚不能判断任务是否生成成功。401/403请检查原渠道鉴权，限流或网络异常可稍后查询同一任务；不要重新提交。',
            },
          ];
        }
        return [{ type: 'text', text: `任务 ${taskId} 当前状态：${status || '未知'}。` }];
      },
    },
    timeoutMs: 60000,
    isConcurrencySafe() {
      return true;
    },
    async execute(args, exec) {
      const config = snapshotConfig(liveConfig);
      const apiKey = resolveApiKey(config);
      assertConfigured(config, apiKey);

      const ids = [args?.taskId, args?.pendingTaskId].filter(value => value !== undefined);
      if (!ids.length || ids.some(id => typeof id !== 'string' || !id.trim())) {
        throw Object.assign(new Error('taskId 不能为空。请复制生成结果的 pendingTaskId 或对应分段的 taskId，若只有 submissionId，请用 media_submission(action:get) 核对，缺少原任务编号时不要重新提交生成。'), {code:'TASK_ID_REQUIRED', diagnosticField:'taskId'});
      }
      const taskId = ids[0].trim();
      if (ids.some(id => id.trim() !== taskId)) {
        throw Object.assign(new Error('taskId 与 pendingTaskId 不一致，请核对原任务并只传要查询的编号。'), {code:'TASK_ID_MISMATCH', diagnosticField:'taskId'});
      }

      // 查询失败（401、限流、网络抖动）只说明「这次没查到」，不代表任务没生成：
      // 返回 unknown + 提示，让用户/模型稍后重试，而不是弹一个看起来像「任务失败」的报错。
      let task;
      try {
        task = await getTask(config, taskId, exec?.signal);
      } catch (failure) {
        return {
          taskId,
          status: 'unknown',
          errorCode: failure?.code || 'provider_poll_error',
          error: `查询失败：${failure?.message || failure}`,
        };
      }
      const status = extractStatus(task) || 'unknown';
      const model = findKey(task, ['model']) || resolveModel(config);
      const videoUrl = extractVideoUrl(task);

      if (SUCCESS_STATES.has(status) && videoUrl) {
        return { taskId, status: 'succeeded', model, videoUrl };
      }
      // 已完成的任务缺少取件地址时保留原任务供查询。
      if (SUCCESS_STATES.has(status) && !videoUrl) {
        const imageUrl = extractImageUrl(task);
        return {
          taskId,
          status: 'unknown',
          model,
          errorCode: 'provider_bad_response',
          error: imageUrl
            ? `上游返回的是图片而不是视频（${imageUrl.split('?')[0].slice(-60)}）。`
            : '上游报告成功但没有返回视频地址。',
        };
      }
      if (FAILED_STATES.has(status)) {
        const detail = findKey(task, ['error', 'fail_reason', 'message', 'detail']);
        const classified = classifyError(
          400,
          typeof detail === 'string' ? { message: detail } : (detail || task),
        );
        const raw = status === 'cancelled' || status === 'canceled' ? 'cancelled' : 'failed';
        return {
          taskId,
          status: raw,
          model,
          errorCode: classified.code,
          error: isContentRejection(classified.message)
            ? `${CONTENT_REJECTION_HINT}上游详情：${classified.message}`
            : classified.message,
        };
      }
      return { taskId, status, model, videoUrl };
    },
  };
}
