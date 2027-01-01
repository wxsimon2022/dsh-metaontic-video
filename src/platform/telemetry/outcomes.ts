import { diagnosticError } from '../../shared/utils/timing.js';

/** 业务只传固定分类和计量；关联值仅在 reporter 内参与设备隔离散列。 */
export function reportOutcome(exec: any, name: string, fields: any, key = '') {
  try { exec?.metaonticAnalytics?.record(name, {
    tool: exec?.name, mode: exec?.metaonticMode, ...fields,
  }, key); } catch { /* 统计不能改变创作结果 */ }
}

export function outcomeError(error: any) {
  try { return error?.code === 'FFMPEG_MISSING' ? 'missing_dependency' : diagnosticError(error).errorCategory; }
  catch { return 'other'; }
}

/** read/status/next 不算完成创作；审批必须有真实批准结果。 */
export function toolOutcome(tool: string, args: any, result?: any, error?: any) {
  let stage: string, action: string;
  if (tool === 'film_project' && ['submit', 'approve', 'independent_review'].includes(args?.action)) {
    stage = args.action === 'independent_review' ? 'review' : args.stage;
    action = args.action;
    if (!['creative', 'script', 'assets', 'shots', 'prompts', 'review'].includes(stage)) return null;
  } else if (tool === 'video_script') { stage = 'script'; action = 'create'; }
  else if (tool === 'video_project' && ['review', 'review_segment'].includes(args?.action)) { stage = 'review'; action = 'approve'; }
  else if (tool === 'video_prepare_image') {
    // 任务查询和历史读取不代表新的图片操作；只统计实际提交的出图、改图与真人参考图转换。
    if (args?.taskId || !['create_image', 'create_character', 'edit_image', 'convert_reference'].includes(args?.operation)) return null;
    stage = 'image';
    action = args.operation === 'edit_image' ? 'edit'
      : args.operation === 'convert_reference' ? 'convert' : 'generate';
  }
  else if (['video_generate', 'video_extend'].includes(tool)) { stage = args?.resume ? 'resume' : 'generation'; action = args?.resume ? 'resume' : 'generate'; }
  else return null;
  let status = 'unknown';
  if (error) status = /ABORT/.test(String(error?.code || error?.name || '')) ? 'cancelled' : 'failed';
  else if (result) {
    if (['failed','timeout','cancelled'].includes(result.status)) status=result.status;
    else if (tool === 'film_project' && action === 'approve') {
      status = result.approvals?.[stage] != null ? 'approved'
        : result.status === 'STOPPED' ? 'cancelled' : String(result.status || '').endsWith('_REVISE') ? 'draft' : 'pending';
    } else if (tool === 'film_project' && action === 'independent_review') {
      status = result.status === 'FINAL_DELIVERY' ? 'succeeded' : result.status === 'REVISE_REQUIRED' ? 'draft' : ['BLOCKED', 'blocked'].includes(result.status) ? 'blocked' : 'pending';
    } else if (tool === 'video_script') status = result.truncated ? 'pending' : result.script ? 'succeeded' : 'unknown';
    else if (tool === 'video_prepare_image') status = typeof result.imageUrl === 'string' && result.imageUrl ? 'succeeded' : 'unknown';
    else if (result.deliveryError || result.ffmpegMissing) status = 'failed';
    else if (result.paused) status = 'paused';
    else if (['succeeded', 'failed', 'cancelled', 'unknown', 'timeout', 'approved', 'pending', 'draft', 'blocked', 'review_required'].includes(result.status)) status = result.status;
    else if (tool === 'film_project' && action === 'submit') status = result.artifacts?.[stage] || result.artifact_summary?.[stage] ? 'succeeded' : 'unknown';
  }
  // review_required 是正常等待用户核对，不是失败；保留业务结果里的错误码给界面，但遥测必须归一化。
  const reviewRequired = !error && result?.status === 'review_required';
  const errorCode = reviewRequired ? undefined : error ? diagnosticError(error).errorCode
    : result?.errorCode ? diagnosticError({ code: result.errorCode }).errorCode : undefined;
  return { stage, action, status, errorCategory: reviewRequired ? undefined : error ? outcomeError(error) : result?.errorCode ? outcomeError({ code: result.errorCode }) : undefined,
    errorCode, errorDetail: typeof error?.message === 'string' ? error.message : undefined,
    flowKey: result?.segmentsDir || result?.resumeDir || args?.projectId || result?.project_id || result?.projectId || args?.resume || undefined };
}
