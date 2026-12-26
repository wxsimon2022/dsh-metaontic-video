import type { CanvasNode, CanvasProject } from './canvas-store.js';
import { displayedVersion, type ImageConfig, type ImageRef, type VideoInput } from './types.js';
import { connectedClips, selectedVideo, videoConfig } from './video-flow.js';
import { generationConfig } from './workflow.js';

// Compare effective render inputs. UI state, temporary URLs and presentation names are not inputs.
function identity(ref?:ImageRef) {
  if (!ref) return null;
  return ref.runId ? ['run',ref.runId] : ref.assetId ? ['asset',ref.workspace,ref.assetId] : ['url',ref.url];
}
function settings(config:ImageConfig | VideoInput) {
  const base=[config.prompt,config.model,config.ratio];
  return JSON.stringify('images' in config
    ? [...base,config.duration,config.resolution,config.generateAudio,config.previousId,
      config.images.map(item=>[item.role,identity(item.image)])]
    : [...base,config.quality,identity(config.reference),(config.castImages || []).map(identity)]);
}

function changed(project:CanvasProject,node:CanvasNode) {
  const {id,data}=node;
  const image=data.config && displayedVersion(data);
  if (image) return settings(image.config)!==settings(generationConfig(project,id)!);
  const video=data.video && selectedVideo(node);
  if (video) return settings(video.config)!==settings(videoConfig(project,id));
  const output=data.exports?.[0];
  if (output) return JSON.stringify(output.clips)!==JSON.stringify(connectedClips(project,id).map(item=>item.clip?.id));
  return false;
}

// Node positions and selection change on every pointer move. Only graph inputs affect renders.
export function createRevisionSelector() {
  let last:CanvasProject | undefined;
  let result=new Map<string,string>();
  return (project:CanvasProject)=>{
    if (last && last.edges===project.edges && last.nodes.length===project.nodes.length &&
      project.nodes.every((n,i)=>n.id===last!.nodes[i].id && n.type===last!.nodes[i].type && n.data===last!.nodes[i].data))
      return result;
    result=revisions(project);
    last=project;
    return result;
  };
}

export function revisions(project:CanvasProject) {
  const reasons=new Map<string,string>();
  const nodes=new Map(project.nodes.map(n=>[n.id,n]));
  const children=new Map<string,string[]>();
  for (const edge of project.edges) {
    const source=nodes.get(edge.source);
    // A cut explicitly using an older clip is independent of changes to the current version.
    if (edge.data?.clipId && edge.data.clipId!==selectedVideo(source)?.id) continue;
    if (!children.has(edge.source)) children.set(edge.source,[]);
    children.get(edge.source)!.push(edge.target);
  }
  for (const node of project.nodes) {
    try {
      if (changed(project,node)) reasons.set(node.id,'参数或引用素材已变化');
    } catch { reasons.set(node.id,'请检查输入、模型或上游素材'); }
  }
  const queue=[...reasons.keys()];
  for (const id of queue) for (const target of children.get(id) || []) {
    const data=nodes.get(target)?.data;
    if (!data || reasons.has(target)) continue;
    if (!data.results?.length && !data.clips?.length && !data.exports?.length) continue;
    reasons.set(target,'上游节点待更新');
    queue.push(target);
  }
  return reasons;
}

export function adoptClip(project:CanvasProject,id:string,clipId:string) {
  const node=project.nodes.find(n=>n.id===id);
  if (!node?.data.clips?.some(c=>c.id===clipId) || project.execution) return project;
  return {...project,nodes:project.nodes.map(n=>n.id===id?{...n,data:{...n.data,selectedClip:clipId}}:n),
    edges:project.edges.map(e=>e.source===id && ['previous','clip'].includes(e.targetHandle)
      ? {...e,data:{...e.data,clipId}} : e)};
}
