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

// Only retain the display fields of real settlements. Do not persist API
// responses, credentials or request arguments in the catalog.
function settlement(cost:any,segments:any[]) {
  if (cost?.source!=='relay_settlement' || !Array.isArray(cost.tasks) || !Array.isArray(segments)) return;
  const valid = value => Number.isFinite(value) && value >= 0;
  const seen = new Set();
  const lines = segments.flatMap((s,i) => {
    if (!s?.taskId || s.status!=='succeeded' || seen.has(s.taskId)) return [];
    seen.add(s.taskId);
    const task = cost.tasks.find(item=>item?.taskId===s.taskId);
    const paid = task?.status==='settled' && valid(task.quota);
    return [{index:Number.isInteger(s.index) && s.index>0?s.index:i+1,
      quota:paid?task.quota:null, cny:paid && cost.currency==='CNY' && valid(task.amount)?task.amount:null}];
  });
  if (!lines.length) return;
  const paid = lines.filter(line=>line.quota!==null);
  const sum = key => paid.reduce((n,line)=>n+line[key],0);
  return {lines,pending:lines.length-paid.length,quota:paid.length?sum('quota'):null,
    cny:paid.length && paid.every(line=>line.cny!==null)?Math.round(sum('cny')*1e6)/1e6:null};
}

async function priorVersions(file:string, owner:string, plan:string) {
  try {
    if (!(await lstat(file)).isFile()) return [];
    const previous=JSON.parse(await readFile(file,'utf8'));
    if (previous.owner!==owner || previous.plan!==plan) return [];
    const list=Array.isArray(previous.versions)?previous.versions:[];
    if (previous.status==='completed' && previous.video && previous.stamp)
      list.unshift({video:previous.video,stamp:previous.stamp});
    return list.slice(0,20);
  } catch { return []; }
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
    const versions=(await priorVersions(file,project.owner,plan)).filter(item=>item?.video!==outcome.video);
    const billed=settlement(value.actualCost,value.segments);
    const sourceSegment=outcome.video && value.segments?.find?.(item=>item?.status==='succeeded' && item.localPath===outcome.video);
    const taskId=sourceSegment?.taskId || (outcome.video===value.videoPath ? value.taskId : undefined);
    const planned=project.planning?.steps?.length;
    if (planned && planned>=outcome.completed) outcome.total=planned;
    else if (value.paused && value.remainingSeconds>0 && outcome.completed>=outcome.total) outcome.total=undefined;
    const stat=outcome.video?await lstat(outcome.video).catch(()=>null):null;
    await writeFile(temp, JSON.stringify({ owner:project.owner, plan, resume:value.resumeDir, billed, versions, taskId,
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
      if (result.stamp && (result.stamp[0]!==media.size || result.stamp[1]!==media.mtimeMs)) return null;
    }
    const versions:string[]=[];
    if (!recovery && Array.isArray(result.versions)) {
      for (const item of result.versions.slice(0,20)) {
        if (typeof item?.video!=='string' || !path.isAbsolute(item.video) || !/\.(mp4|mov|webm|mkv|m4v)$/i.test(item.video)) continue;
        const stat=await lstat(item.video).catch(()=>null);
        if (stat?.isFile() && stat.size>0 && stat.size===item.stamp?.[0] && stat.mtimeMs===item.stamp?.[1]) versions.push(item.video);
      }
    }
    return { ...(versions.length?{versions}:{}), ...(result.billed?{billed:result.billed}:{}), ...(recovery?{resume:result.resume,taskId:result.taskId,lengths:result.lengths,cuts:result.cuts,stamp:result.stamp}:{}),status, video:status === 'completed' ? video : undefined, phase, seconds, completed, total,
      error:typeof error === 'string' ? error : undefined, updatedAt:info.mtimeMs };
  } catch { return null; }
}
