import type {CanvasProject,CanvasNode} from './canvas-store.js';
import {canvasId} from './canvas-id.js';
import {selectedVideo,taskLocked} from './video-flow.js';
import {displayedVersion} from './types.js';

type Wire=CanvasProject['edges'][number];
export function insertionKind(edge:Wire,source:CanvasNode,target:CanvasNode,models:string[]) {
  if(!source||!target||taskLocked(source.data)||taskLocked(target.data))return;
  if(source.data.video && (edge.targetHandle==='clip'||edge.targetHandle==='previous'))return '续拍';
  // Never detach an auto-staged shot from its storyboard.
  if(target.type==='video-generation'&&!target.data.shotLink&&
    ['first','last','references'].includes(edge.targetHandle)&&models.length&&
    (source.data.asset||displayedVersion(source.data)?.image))return '图片';
}

// Re-check the current document on click. Keep transient presentation edges out of storage.
export function insertOnWire(p:CanvasProject,edgeId:string,models:string[],id=canvasId()):CanvasProject {
  const edge=p.edges.find(e=>e.id===edgeId);
  if(!edge||p.execution)return p;
  const source=p.nodes.find(n=>n.id===edge.source);
  const target=p.nodes.find(n=>n.id===edge.target);
  const kind=insertionKind(edge,source,target,models);
  if(!kind)return p;
  const merge=edge.targetHandle==='clip';
  if(merge&&p.edges.filter(e=>e.target===target.id&&e.targetHandle==='clip').length>=30)return p;
  const version=displayedVersion(source.data);
  const pinned=edge.data?.clipId;
  const clip=pinned?source.data.clips?.find(v=>v.id===pinned):selectedVideo(source);
  if(pinned&&!clip)return p;
  const x=source.position.x+Math.max(source.measured?.width||250,250)+92;
  const shift=target.position.x>source.position.x?Math.max(0,x+342-target.position.x):0;
  const nodes=p.nodes.map(n=>{
    const move=n.position.x>source.position.x && shift;
    return {...n,selected:false,position:move?{...n.position,x:n.position.x+shift}:n.position};
  });
  let y=source.position.y;
  for(const n of [...nodes].sort((a,b)=>a.position.y-b.position.y)){
    const bottom=n.position.y+(n.measured?.height||346);
    if(n.position.x<x+282 && n.position.x+(n.measured?.width||250)+32>x && bottom+32>y && n.position.y<y+360)y=bottom+32;
  }
  const node:CanvasNode={id,position:{x,y},selected:true,dragHandle:'.mov-canvas-card > header',
    type:kind==='续拍'?'video-extend':'image-generation',data:{}};
  if(kind==='续拍'){
    const {model,resolution,duration,ratio,generateAudio}=clip?.config||source.data.video;
    node.data.video={model,resolution,duration,ratio,generateAudio,prompt:''};
  }else{
    node.data.config={prompt:'',model:models[0],ratio:version?.config.ratio||target.data.video.ratio,
      quality:'preview',reference:source.data.asset||version.image};
  }
  const input:Wire={id:canvasId(),source:source.id,target:id,sourceHandle:edge.sourceHandle,
    targetHandle:merge?'previous':kind==='图片'?'reference':edge.targetHandle,data:clip?{clipId:clip.id}:undefined};
  const output:Wire={id:canvasId(),source:id,target:target.id,sourceHandle:kind==='图片'?'image':'video',targetHandle:edge.targetHandle,
    data:merge?{afterClip:edge.id}:undefined};
  const edges=p.edges.flatMap(e=>e.id===edgeId?
    [...(merge?[{...e,selected:false}]:[]),input,output]:[e.selected?{...e,selected:false}:e]);
  return {...p,nodes:[...nodes,node],edges};
}
