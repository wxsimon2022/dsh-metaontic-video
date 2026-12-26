import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, rename, rm, lstat, readFile } from 'node:fs/promises';
import path from 'node:path';
import { videoResultState } from './result-state.js';
import { WORKBENCH_PROJECT_ID } from '../../../shared/constants/workbench.js';

export function outcomeFor(value:any) {
  const state = videoResultState(value);
  const file = state.canPresent && (value.videoPath || (value.segments?.length === 1 && value.segments[0].localPath));
  const video = file && path.isAbsolute(file) && /\.(mp4|mov|webm|mkv|m4v)$/i.test(file) ? file : undefined;
  const status = video ? 'completed' : state.phase === 'failed' ? 'failed' :
    state.phase === 'task_pending' ? 'pending' : 'review';
  return { status, video, phase:state.phase, seconds:value.actualSeconds || value.totalSeconds,
    completed:state.completedCount, total:value.segments?.length, error:value.errorCode };
}

// Separate from project and approval files. Only the same reviewed plan may display a result.
export async function recordOutcome(root:string, project:any, plan:string, value:any) {
  if (!WORKBENCH_PROJECT_ID.test(project.id)) return;
  const dir = path.join(root, 'studio-results');
  const file = path.join(dir, project.id + '.json');
  const temp = file + '.' + randomUUID();
  await mkdir(dir, { recursive:true, mode:0o700 });
  try {
    const outcome=outcomeFor(value);
    const stat=outcome.video?await lstat(outcome.video).catch(()=>null):null;
    await writeFile(temp, JSON.stringify({ owner:project.owner, plan, resume:value.resumeDir,
      ...(stat?.isFile()?{stamp:[stat.size,stat.mtimeMs]}:{}),
      lengths:Array.isArray(value.segments)?value.segments.map(s=>s.durationSeconds):undefined,
      cuts:value.seamCuts, ...outcome }), { flag:'wx', mode:0o600 });
    await rename(temp, file);
  } finally { await rm(temp, { force:true }); }
}

export async function readOutcome(root:string, project:any, plan:string, recovery=false) {
  try {
    if (!WORKBENCH_PROJECT_ID.test(project.id)) return null;
    const file = path.join(root, 'studio-results', project.id + '.json');
    const info = await lstat(file);
    if (!info.isFile()) return null;
    const result = JSON.parse(await readFile(file,'utf8'));
    if (result.owner !== project.owner || result.plan !== plan) return null;
    const { status, video, phase, seconds, completed, total, error } = result;
    if (!['completed','failed','pending','review'].includes(status)) return null;
    if (status === 'completed') {
      const media = await lstat(video);
      if (!media.isFile() || !media.size) return null;
    }
    return { ...(recovery?{resume:result.resume,lengths:result.lengths,cuts:result.cuts,stamp:result.stamp}:{}),status, video:status === 'completed' ? video : undefined, phase, seconds, completed, total,
      error:typeof error === 'string' ? error : undefined, updatedAt:info.mtimeMs };
  } catch { return null; }
}
