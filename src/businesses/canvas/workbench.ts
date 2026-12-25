import type { CanvasProject } from './canvas-store.js';
import { generationConfig } from './workflow.js';
import { taskLocked, videoConfig } from './video-flow.js';
import type { ImageConfig, VideoInput } from './types.js';

export type Job = {node:string} & ({kind:'image';config:ImageConfig} | {kind:'video';config:VideoInput});
export type Offer = Job & {id:string;compiledPrompt?:string;cny?:number;notes?:string[];inputSeconds?:number};

export function batchJobs(project:CanvasProject):Job[] {
  const selected=project.nodes.filter(n=>n.selected && (n.data.video || n.data.config));
  if (!selected.length || selected.length>6) throw Error('请框选 1–6 个图片生成、视频生成或续拍节点。');
  const ids=new Set(selected.map(n=>n.id));
  if (project.edges.some(e=>ids.has(e.target) && ids.has(e.source))) throw Error('所选节点之间有依赖，请先执行上游，再执行下游。');
  return selected.map(({id:node,data},i):Job=>{
    if (taskLocked(data)) throw Error('第 '+(i+1)+' 项仍有未结束的任务，请先核对。');
    if (data.video) return {node,kind:'video',config:videoConfig(project,node)};
    const config=generationConfig(project,node);
    if (!config?.prompt.trim() || !config.model) throw Error('请补全第 '+(i+1)+' 项的图片模型和描述。');
    return {node,kind:'image',config};
  });
}

export function activities(project:CanvasProject) {
  return project.nodes.flatMap(({id,data},index)=>{
    const pending=data.pending || data.videoPending;
    const run=pending?.run || data.exportRun;
    const last=data.results?.[0] || data.clips?.[0];
    if (!pending && !run && !last) return [];
    const kind=data.character?'角色':data.video?'视频':data.config?'图片':'导出';
    return [{id,label:kind+' · 节点 '+(index+1),state:run?.state || (pending?'running':'complete'),
      detail:run?.message || pending?.config.prompt || last?.config.prompt || ''}];
  });
}

export function openPosition(project:CanvasProject,center:{x:number;y:number}) {
  const x=center.x-180;
  let y=center.y-220;
  for (const n of [...project.nodes].sort((a,b)=>a.position.y-b.position.y)) {
    const bottom=n.position.y+(n.measured?.height || 650);
    if (n.position.x<x+400 && n.position.x+(n.measured?.width || 360)+40>x && bottom+40>y && n.position.y<y+760)
      y=bottom+40;
  }
  return {x,y};
}
