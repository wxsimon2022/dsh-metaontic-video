/** workflow/execution：从宿主入口拆出的独立职责模块。 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The desktop host may not export its session writer to external plugins.
// Keep only live execution evidence in this runtime. No prompts, URLs or credentials.
export function createLiveProgress() {
  const active = new Map<string, Map<string, object>>();
  function update(exec, phase) {
    const id = exec?.agent?.session?.id || exec?.agent?.session?.header?.id;
    const callId = exec?.callId;
    if (!id || !callId) return;
    if (phase === 'end') {
      const calls = active.get(id);
      calls?.delete(callId);
      if (!calls?.size) active.delete(id);
      return;
    }
    if (!['video_generate','video_extend'].includes(exec.name)) return;
    const calls = active.get(id) ?? new Map();
    const step = exec.videoStep;
    const segment = step && [step.index,step.total,step.seconds].every(n=>Number.isSafeInteger(n)&&n>0)
      && step.index<=step.total ? {index:step.index,total:step.total,seconds:step.seconds} : undefined;
    calls.set(callId,{callId,toolName:exec.name,startedAt:Date.now(),segment});
    active.set(id,calls);
  }
  function handler(req,res) {
    res.setHeader('cache-control','no-store');
    res.setHeader('content-type','application/json; charset=utf-8');
    if (req.method !== 'GET') { res.statusCode=405; res.end(); return; }
    const id=req.headers['x-metaontic-session'];
    res.end(JSON.stringify([...(active.get(id)?.values() ?? [])]));
  }
  return { update, handler };
}

let progressRecordModule;

export async function appendVideoExecution(exec, phase) {
  if (!exec?.agent?.session || !exec.callId) return;
  try {
    exec.liveVideoProgress?.(exec,phase);
    // Local linked plugins may resolve outside the host's node_modules tree.
    const resolver = createRequire(import.meta.url);
    const modulePath = resolver.resolve('@deepseek-ai/dsh-session', {
      paths: [path.dirname(process.argv[1] || process.execPath), path.dirname(fileURLToPath(import.meta.url)),
        path.dirname(process.execPath)],
    });
    progressRecordModule ??= import(pathToFileURL(modulePath).href);
    const api = await progressRecordModule.catch(error => { progressRecordModule=undefined; throw error; });
    const append = api.appendPluginRecord ?? api.default?.appendPluginRecord;
    if (typeof append !== 'function') return;
    // A grouped tool can disappear from the chat tree while the provider is still working.
    // Never record the request, prompt, credentials or media URLs in progress events.
    const toolName=exec.name;
    const active=phase==='start' && ['video_generate','video_extend'].includes(toolName);
    const step=exec.videoStep;
    const segment=active && step && [step.index,step.total,step.seconds].every(n=>Number.isSafeInteger(n)&&n>0)
      && step.index<=step.total ? {segment:{index:step.index,total:step.total,seconds:step.seconds}} : {};
    await append(exec.agent.session, 'plugin:metaontic-video/execution', {
      callId:exec.callId, phase, ...segment, ...(active ? {toolName,startedAt:Date.now()} : {}),
    });
  } catch {
    // A missing display capability must never fail or repeat a paid request.
  }
}

/** 只包裹视频提交与等待生成，不能覆盖审批、图片处理、下载或合并。 */
export async function withGenerationProgress(exec, operation, report = appendVideoExecution) {
  await report(exec, 'start');
  try { return await operation(); }
  finally { await report(exec, 'end'); }
}

export function withVideoExecution(tool, onResult = undefined, report = appendVideoExecution, liveVideoProgress = undefined) {
  return {
    ...tool,
    async execute(args, exec) {
      if (liveVideoProgress) exec = { ...exec, name:tool.name, liveVideoProgress };
      let value;
      try {
        value = await tool.execute(args, exec);
      } finally {
        await report(exec, 'end');
      }
      // 记下这次真实交付了哪些分段与成片：present 提交前要用它校验成片排第一。
      // 记录会顺手量一遍文件大小（改名后的交付副本只能靠大小认领），因此这里要等它完成。
      try { await onResult?.(exec?.agent?.session, value, exec); } catch { /* 记录失败不能影响交付 */ }
      return value;
    },
  };
}
