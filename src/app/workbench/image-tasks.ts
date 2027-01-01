import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';
import { dshHome } from '../../shared/paths/index.js';
import { DATA_DIR } from '../../shared/constants/plugin.js';
import { sessionImageTasks } from '../../businesses/image-generation/history.js';
import { checkedImageConfig, prepareImageTool } from '../../businesses/image-generation/tools/prepare-image.js';
import { submissionIdentity } from '../../businesses/media/providers/submissions.js';
import { sessionOwner } from '../../businesses/video-generation/workflow/project.repository.js';

const directory=()=>path.join(dshHome(),'state',DATA_DIR);
const validTask=(id:unknown):id is string=>typeof id==='string' && /^[\w-][\w.:-]{0,179}$/.test(id);
async function localCopy(file?:string) {
  if (!file || !path.isAbsolute(file) || !/\.(?:png|jpe?g|webp|gif)$/i.test(file)) return;
  const info=await lstat(file).catch(()=>null);
  if (info?.isFile() && info.size>0) return file;
}

type TaskRow={
  sessionId:string; taskId:string; operation:string; ratio:string; quality:string;
  createdAt:string; localPath?:string; status:'running'|'failed'|'completed'|'recoverable';
};

export async function listChatImages(sessionIds:string[],signal:AbortSignal) {
  const files=await readdir(path.join(directory(),'image-sessions')).catch(error=>{
    if (error.code==='ENOENT') return [];
    throw error;
  });
  const names=new Set(files);
  const rows=new Map<string,TaskRow>();
  let partial=false;
  for (const sessionId of new Set(sessionIds)) {
    signal.throwIfAborted();
    if (!names.has(sessionOwner({agent:{session:{id:sessionId}}})+'.json')) continue;
    const images=await sessionImageTasks(sessionId).catch(()=>{ partial=true;return []; });
    for (const image of images) {
      if (!validTask(image.taskId)) continue;
      const localPath=await localCopy(image.localPath);
      const status=localPath?'completed':image.active?'running':image.failed?'failed':'recoverable';
      const {taskId,operation,quality,ratio,createdAt}=image;
      const previous=rows.get(taskId);
      if (previous && (previous.localPath || (!localPath && previous.createdAt>=createdAt))) continue;
      rows.set(taskId,{sessionId,taskId,operation,quality,ratio,createdAt,localPath,status});
    }
  }
  return {items:[...rows.values()].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),partial};
}

const restoring=new Set<string>();
export async function restoreChatImage(config:any,sessionId:string,taskId:string,signal:AbortSignal) {
  if (!validTask(taskId) || restoring.has(taskId)) return false;
  restoring.add(taskId);
  try {
    const image=(await sessionImageTasks(sessionId)).find(row=>row.taskId===taskId);
    if (!image || image.active || image.failed) return false;
    if (await localCopy(image.localPath)) return true;
    const connection=checkedImageConfig(config);
    if (image.connection && image.connection!==submissionIdentity(connection)) return false;
    // Only query the recorded task. No browser-supplied generation parameters or output paths.
    const tool=prepareImageTool(connection,{},async()=>path.join(directory(),'recovered'));
    const result=await tool.execute({taskId},{agent:{session:{id:sessionId}},signal} as DshToolExec);
    return Boolean(result.localPath && !result.contextWarning);
  } finally { restoring.delete(taskId); }
}
