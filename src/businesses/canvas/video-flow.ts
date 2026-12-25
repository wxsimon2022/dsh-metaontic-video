import type { CanvasNodeData, VideoInput, VideoRun, VideoSettings } from './types.js';
import type { CanvasProject } from './canvas-store.js';
import { displayedVersion } from './types.js';
import { promptFor } from './workflow.js';
import { validateVideo } from './video-validation.js';

export const videoDefaults = (model:string):VideoSettings => ({
  model, prompt:'', ratio:'16:9', resolution:'720p', duration:5, generateAudio:true,
});

export function videoInputs(project:CanvasProject, id:string) {
  return project.edges.filter(e=>e.target===id && e.targetHandle!=='prompt').map(edge=>{
    const data=project.nodes.find(node=>node.id===edge.source)?.data;
    return { edge, image:data && (data.asset || displayedVersion(data)?.image) };
  });
}

export function videoConfig(project:CanvasProject, id:string):VideoInput {
  const settings=project.nodes.find(n=>n.id===id)?.data.video;
  if (!settings) throw Error('视频节点不存在。');
  const images=videoInputs(project,id).map(({edge,image})=>{
    const role=edge.targetHandle;
    if (!image) throw Error('请先完成上游图片生成，或移除空图片连接。');
    if (role!=='first' && role!=='last' && role!=='references') throw Error('图片端口无效。');
    return {role,image} as VideoInput['images'][number];
  });
  const prompt=[promptFor(project,id),settings.prompt.trim()].filter(Boolean).join('\n\n');
  const input={...settings,prompt,images};
  validateVideo(input);
  return input;
}

export function applyVideoRun(data:CanvasNodeData, run:VideoRun):CanvasNodeData {
  const pending=data.videoPending;
  if (!pending || pending.id!==run.id) return data;
  if (run.state==='complete' && run.url && run.taskId && run.completedAt) {
    const clip={id:run.id,url:run.url,taskId:run.taskId,completedAt:run.completedAt,config:pending.config};
    return {...data,videoPending:undefined,selectedClip:run.id,clips:[clip,...(data.clips||[]).filter(v=>v.id!==run.id)]};
  }
  return {...data,videoPending:{...pending,run}};
}

export function taskLocked(data:CanvasNodeData) {
  return [data.pending,data.videoPending].some(p=>p && p.run?.state!=='failed');
}

export function duplicateSelection(project:CanvasProject):CanvasProject {
  const selected=project.nodes.filter(n=>n.selected);
  if (!selected.length) return project;
  const ids=new Map(selected.map(node=>[node.id,crypto.randomUUID()]));
  const dx=Math.max(...selected.map(n=>n.position.x+(n.measured?.width || 360)))-Math.min(...selected.map(n=>n.position.x))+80;
  const copies=selected.map(node=>{
    const { text, config, asset, video }=node.data;
    return {...node,id:ids.get(node.id)!,data:{text,config,asset,video},dragging:false,
      position:{x:node.position.x+dx,y:node.position.y}};
  });
  const edges=project.edges.filter(edge=>ids.has(edge.target)).map(edge=>({
    ...edge,id:crypto.randomUUID(),selected:false,source:ids.get(edge.source) || edge.source,target:ids.get(edge.target)!,
  }));
  return {...project,nodes:[...project.nodes.map(node=>({...node,selected:false})),...copies],
    edges:[...project.edges.map(edge=>({...edge,selected:false})),...edges]};
}
