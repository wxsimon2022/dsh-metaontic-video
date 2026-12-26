import { castPrompt } from './cast.js';
import { copyCharacter } from './characters.js';
import { canvasId } from './canvas-id.js';
import type { CanvasNodeData, VideoInput, VideoRun, VideoSettings } from './types.js';
import type { CanvasNode, CanvasProject } from './canvas-store.js';
import { displayedVersion } from './types.js';
import { promptFor } from './workflow.js';
import { validateVideo } from './video-validation.js';

export const videoDefaults = (model:string):VideoSettings => ({
  model, prompt:'', ratio:'16:9', resolution:'720p', duration:5, generateAudio:true,
});

export function videoInputs(project:CanvasProject, id:string) {
  return project.edges.filter(e=>e.target===id && e.targetHandle!=='prompt' && e.targetHandle!=='previous' && e.targetHandle!=='cast').map(edge=>{
    const data=project.nodes.find(node=>node.id===edge.source)?.data;
    return { edge, image:data && (data.asset || displayedVersion(data)?.image) };
  });
}

export function videoConfig(project:CanvasProject, id:string):VideoInput {
  return buildVideoInput(project,id);
}

// Reserve slots for upstream jobs only during planning. No placeholder reaches submission.
export function preflightVideo(project:CanvasProject,id:string,scheduled:ReadonlySet<string>):void {
  buildVideoInput(project,id,scheduled);
}

function buildVideoInput(project:CanvasProject,id:string,scheduled?:ReadonlySet<string>):VideoInput {
  const node=project.nodes.find(n=>n.id===id);
  const settings=node?.data.video;
  if (!settings) throw Error('视频节点不存在。');
  const images=videoInputs(project,id).map(({edge,image})=>{
    const role=edge.targetHandle;
    if (scheduled?.has(edge.source) && project.nodes.some(n=>n.id===edge.source && n.data.config))
      image={name:'待生成',url:'',runId:'pending:'+edge.source};
    if (!image) throw Error('请先完成上游图片生成，或移除空图片连接。');
    if (role!=='first' && role!=='last' && role!=='references') throw Error('图片端口无效。');
    return {role,image} as VideoInput['images'][number];
  });
  const raw=[promptFor(project,id),settings.prompt.trim()].filter(Boolean).join('\n\n');
  const {prompt,images:refs}=castPrompt(project,id,raw,images.map(i=>i.image),true);
  if (refs.length && (node.type==='video-extend' || images.some(i=>i.role!=='references')))
    throw Error('角色图需要多图参考模式。请移除首尾帧并改接多图参考，续拍请在原视频设置角色。');
  for (const image of refs) images.push({role:'references',image});
  const previous=node.type==='video-extend' ? connectedClips(project,id)[0]?.clip : undefined;
  const pendingPrevious=node.type==='video-extend' && scheduled && project.edges.some(e=>
    e.target===id && e.targetHandle==='previous' && scheduled.has(e.source) &&
    project.nodes.some(n=>n.id===e.source && n.data.video));
  if (node.type==='video-extend' && !previous && !pendingPrevious) throw Error('请先接入已生成的视频版本。');
  const input={...settings,prompt,images,...(previous ? {previousId:previous.id} : pendingPrevious ? {previousId:'pending'} : {})};
  validateVideo(input);
  return input;
}

export function applyVideoRun(data:CanvasNodeData, run:VideoRun):CanvasNodeData {
  const pending=data.videoPending;
  if (!pending || pending.id!==run.id) return data;
  if (run.state==='complete' && run.url && run.taskId && run.completedAt) {
    const clip={...(pending.estimateCny!=null?{estimateCny:pending.estimateCny}:{}),id:run.id,url:run.url,taskId:run.taskId,completedAt:run.completedAt,config:pending.config};
    return {...data,videoPending:undefined,selectedClip:run.id,clips:[clip,...(data.clips||[]).filter(v=>v.id!==run.id)]};
  }
  return {...data,videoPending:{...pending,run}};
}

export function taskLocked(data:CanvasNodeData) {
  return data.exportRun?.state==='running' || [data.pending,data.videoPending].some(p=>p && p.run?.state!=='failed');
}

export function duplicateSelection(project:CanvasProject):CanvasProject {
  const selected=project.nodes.filter(n=>n.selected);
  if (!selected.length) return project;
  const ids=new Map(selected.map(node=>[node.id,canvasId()]));
  const dx=Math.max(...selected.map(n=>n.position.x+(n.measured?.width || 360)))-Math.min(...selected.map(n=>n.position.x))+80;
  const copies=selected.map(node=>{
    const { text, config, asset, video }=node.data;
    return {...node,id:ids.get(node.id)!,data:{text,config,asset,video,...copyCharacter(node.data)},dragging:false,
      position:{x:node.position.x+dx,y:node.position.y}};
  });
  const edges=project.edges.filter(edge=>ids.has(edge.target)).map(edge=>({
    ...edge,id:canvasId(),selected:false,source:ids.get(edge.source) || edge.source,target:ids.get(edge.target)!,
  }));
  return {...project,nodes:[...project.nodes.map(node=>({...node,selected:false})),...copies],
    edges:[...project.edges.map(edge=>({...edge,selected:false})),...edges]};
}

export function selectedVideo(node?:CanvasNode) {
  const clips=node?.data.clips;
  return clips?.find(clip=>clip.id===node?.data.selectedClip) || clips?.[0];
}

// Edges pin an accepted version. Switching the preview upstream must not silently change the cut.
export function connectedClips(project:CanvasProject,target:string) {
  return project.edges.filter(e=>e.target===target && ['previous','clip'].includes(e.targetHandle)).map(edge=>{
    const source=project.nodes.find(node=>node.id===edge.source);
    const versions=source?.data.clips || [];
    const clip=edge.data?.clipId ? versions.find(v=>v.id===edge.data?.clipId) : selectedVideo(source);
    return {edge,clip,versions};
  });
}

export function videoEdges(project:CanvasProject,source:string,target:string,merge:boolean) {
  const edges:CanvasProject['edges']=[];
  const seen=new Set<string>();
  let node=project.nodes.find(n=>n.id===source);
  let clip=selectedVideo(node);
  while (node?.data.video && !seen.has(node.id)) {
    seen.add(node.id);
    edges.unshift({id:canvasId(),source:node.id,target,sourceHandle:'video',
      targetHandle:merge?'clip':'previous',data:clip?{clipId:clip.id}:undefined});
    if (!merge) break;
    if (!clip) {
      // A prewired extension has no version history yet. Follow its original input.
      const input=connectedClips(project,node.id)[0];
      if (!input) break;
      node=project.nodes.find(n=>n.id===input.edge.source);
      clip=input.clip;
      continue;
    }
    const parent=clip.config.previousId;
    if (!parent) break;
    node=project.nodes.find(n=>n.data.clips?.some(v=>v.id===parent));
    clip=node?.data.clips?.find(v=>v.id===parent);
  }
  return edges;
}

// New edge IDs let undo/redo restore the exact original frame ports.
export function framesAsReferences(project:CanvasProject,target:string):CanvasProject {
  return {...project,edges:project.edges.map(edge=>
    edge.target===target && (edge.targetHandle==='first' || edge.targetHandle==='last')
      ? {...edge,id:canvasId(),targetHandle:'references'} : edge)};
}
