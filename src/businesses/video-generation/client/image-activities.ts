import { imageUrl } from '../../canvas/image-url.js';
import { localMediaUrl } from './media-preview.js';

export function imageActivities(chat:any[],roles:any[],canvases:any[],t:any,base:string) {
  const seen=new Set<string>();
  const images:any[]=[];
  function add(taskId:string,runId:string,item:any) {
    const keys=[taskId && 'task:'+taskId,runId && 'run:'+runId].filter(Boolean);
    if (!keys.length || keys.some(key=>seen.has(key))) return;
    keys.forEach(key=>seen.add(key));
    images.push({...item,key:keys[0],taskId});
  }
  for (const row of chat) {
    const {sessionId,taskId,operation,quality,ratio,createdAt,status,localPath}=row;
    const label=operation==='create_character'?'stCharacterTask':operation==='convert_reference'?'stConvertTask':
      operation==='edit_image'?'stEditTask':'stCreateTask';
    add(taskId,'',{sessionId,source:'chat',name:t(label),status,createdAt,src:localMediaUrl(localPath,base),
      detail:[t('stChatSource'),quality==='high'?'2K':quality==='preview'?'1K':'',ratio].filter(Boolean).join(' · ')});
  }
  function versions(data:any,source:string,name:string,board?:string) {
    const {pending,results=[]}=data;
    const detail=t(source==='role'?'studioRoles':'stCanvasSource');
    if (pending) add(pending.run?.taskId,pending.id,{source,name,board,status:pending.run?.state || 'running',
      detail:[detail,pending.run?.message].filter(Boolean).join(' · ')});
    for (const version of results) {
      if (!version.taskId && version.billing!=='channel' && !version.image?.runId) continue;
      add(version.taskId,version.image?.runId || version.id,{source,name,board,detail,status:'completed',
        src:version.image && imageUrl(version.image),createdAt:version.completedAt});
    }
  }
  for (const role of roles) versions(role.data,'role',role.data.character.profile.name);
  for (const {id,project} of canvases) {
    for (const node of project.nodes) versions(node.data,'canvas',project.name+' · '+(node.data.title || t('stCreateTask')),id);
  }
  return images.sort((a,b)=>(b.createdAt||'').localeCompare(a.createdAt||''));
}
