import { videoResultState } from './result-state.js';
/** 仅投影已生成成果的媒体字段，供结果卡片使用；不把请求或完整配置送到客户端。 */
const PREVIEW_TOOLS = new Set(['video_generate', 'video_extend', 'video_status', 'video_prepare_image']);
function lossless(value) {
  if (Array.isArray(value)) return value.map(lossless);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (item !== undefined) out[key] = lossless(item);
  }
  return out;
}
export function mediaPreviewMeta(value, toolName) {
  const media: Array<Record<string, string>> = [];
  const seen = new Set();
  function add(kind, label, localPath, url, taskId = '') {
    const file = typeof localPath === 'string' && /^(?:\/(?!\/)|[a-z]:[/\\])/i.test(localPath) && !/[\u0000-\u001f]/.test(localPath) ? localPath : '';
    let remote = '';
    try { const parsed = new URL(String(url || '')); if (['https:', 'http:'].includes(parsed.protocol) && !parsed.username && !parsed.password) remote = parsed.href; } catch { /* no remote */ }
    const key = file || remote;
    if (!key || seen.has(key) || media.length >= 40) return;
    seen.add(key);
    media.push({ kind, label, ...(file ? { localPath: file } : {}), ...(remote ? { url: remote } : {}), ...(typeof taskId==='string'&&taskId?{taskId}: {}) });
  }
  if (toolName === 'video_prepare_image') add('image', '角色参考图', value?.localPath, value?.imageUrl);
  else {
    const state = videoResultState(value);
    const segments = (value?.segments || []).filter(s => s.status === 'succeeded');
    if (state.isFinal && value?.segments?.length === 1 && !(value.completedSegments > 1)) {
      const segment = segments[0];
      add('video', '完整视频', value.videoPath || segment?.localPath, segment?.videoUrl || value.videoUrl, segment?.taskId);
    } else {
      if (value?.videoPath && value?.merged) add('video', state.isFinal ? '完整视频' : '已完成部分合并视频', value.videoPath, '', '');
      for (const segment of segments) add('video', `第${segment.index}段`, segment.localPath, segment.videoUrl, segment.taskId);
      if (!segments.length && value?.status === 'succeeded') add('video', value.paused ? '本段视频' : '视频', value.previewPath || value.videoPath, value.videoUrl, value.taskId);
    }
    for (const [i, item] of (value?.convertedReferences || []).entries()) add('image', `转换参考图${i + 1}`, item.localPath, item.imageUrl);
  }
  return { version: 1, media };
}
export function withMediaPreview(tool) {
  if (!PREVIEW_TOOLS.has(tool.name)) return tool;
  return { ...tool, output: { ...tool.output,
    presentationMeta(args, value) {
      const base = { ...(tool.output.presentationMeta?.(args, value) || {}), metaonticMedia: mediaPreviewMeta(value, tool.name) };
      if (!['video_generate', 'video_extend'].includes(tool.name) || !value) return base;
      const state = videoResultState(value);
      const workbench: Record<string, unknown> = {
        version: 1,
        phase: value.status === 'submission_unknown' ? 'submission_unknown' : state.phase,
        completed: Math.max(state.completedCount, Number.isInteger(value.completedSegments) ? value.completedSegments : 0),
      };
      if (typeof args?.projectId === 'string' && args.projectId) workbench.projectId = args.projectId;
      if (Number.isFinite(value.remainingSeconds) && value.remainingSeconds >= 0) workbench.remaining = value.remainingSeconds;
      if (typeof value.resumeDir === 'string' && value.resumeDir) workbench.resume = value.resumeDir;
      return lossless({ ...base, metaonticWorkbench: workbench });
    },
  } };
}
