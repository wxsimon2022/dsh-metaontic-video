import { castPrompt, resolveCast } from './cast.js';
import { canvasId } from './canvas-id.js';
import type { CanvasNode, CanvasProject } from './canvas-store.js';
import type { Edge, XYPosition } from '@xyflow/react';
import { displayedVersion, type ImageRef } from './types.js';

export function promptFor(project: CanvasProject, target: string) {
  const edge = project.edges.find(item => item.target === target && item.targetHandle === 'prompt');
  return edge && project.nodes.find(node => node.id === edge.source)?.data.text?.trim();
}

export function generationConfig(project: CanvasProject, id: string, upstream?:ImageRef) {
  const original=project.nodes.find(node=>node.id===id)?.data.config;
  if (original && !upstream) {
    const edge=project.edges.find(e=>e.target===id && e.targetHandle==='reference');
    const source=edge && project.nodes.find(n=>n.id===edge.source)?.data;
    if (edge && source) upstream=source.asset || displayedVersion(source)?.image;
  }
  const config=upstream && original?{...original,reference:upstream}:original;
  if (!config) return;
  const shared = promptFor(project,id);
  const sourcePrompt=shared?[shared,config.prompt.trim()].filter(Boolean).join('\n\n'):config.prompt;
  const {prompt,images}=castPrompt(project,id,sourcePrompt,config.reference?[config.reference]:[]);
  if (prompt!==sourcePrompt) return {...config,sourcePrompt,prompt,castImages:images};
  return shared?{...config,prompt}:config;
}

export function shotsFor(project: CanvasProject, id: string) {
  const nodes = new Map(project.nodes.map(node => [node.id,node]));
  return project.edges.filter(edge => edge.target === id && edge.targetHandle === 'shot').map(edge => {
    const source = nodes.get(edge.source);
    const version = source && displayedVersion(source.data);
    const image = source?.data.asset || version?.image;
    const base=[promptFor(project,edge.source),source?.data.config?.prompt].filter(Boolean).join(' ');
    const cast=resolveCast(project,edge.source,base,id);
    const seconds = Number(edge.data?.seconds ?? 5);
    return {
      id:edge.id, image, seconds:Number.isInteger(seconds) && seconds >= 1 && seconds <= 30 ? seconds : 5,
      cast:cast.actors.map(a=>a.data.character.profile.name),castError:cast.error,
      note:String(edge.data?.note ?? version?.config?.sourcePrompt ?? version?.config?.prompt ?? (source?.data.config ? base : undefined) ?? image?.name ?? ''),
    };
  });
}

export type Shot = ReturnType<typeof shotsFor>[number];

export function scriptFor(name: string, shots: Shot[]) {
  return [name + ' · 视频分镜', '总时长 '+shots.reduce((total,shot)=>total+shot.seconds,0)+' 秒',
    ...shots.map((shot,index) => [
      '镜头 '+(index+1)+' · '+shot.seconds+' 秒',
      shot.image ? '参考图：'+shot.image.name : '参考图待生成',
      ...(shot.cast?.length?['出镜角色：'+shot.cast.join('、')]:[]),
      shot.note.trim() || '待补充镜头描述',
    ].join('\n'))].join('\n\n');
}

export function moveShot(project: CanvasProject, id: string, delta: number): CanvasProject {
  const edges = [...project.edges];
  const index = edges.findIndex(edge => edge.id === id);
  const group = edges.filter(edge => edge.target === edges[index]?.target && edge.targetHandle === edges[index]?.targetHandle);
  const other = group[group.findIndex(edge => edge.id === id) + delta];
  if (index < 0 || !other) return project;
  // Move, don't swap. Preserve interleaved unrelated edges and pinned versions.
  const positions=group.map(edge=>edges.indexOf(edge));
  const from=group.indexOf(edges[index]);
  group.splice(from,1);
  group.splice(from+delta,0,edges[index]);
  positions.forEach((position,i)=>{edges[position]=group[i];});
  return {...project,edges};
}

// Longest path columns keep branches aligned and leave room for cards with history.
export function orderedLayers(project: CanvasProject) {
  const columns = new Map(project.nodes.map(node => [node.id,0]));
  const degree = new Map(columns);
  const outgoing = new Map<string,string[]>();
  for (const {source,target} of project.edges) {
    if (!degree.has(source) || !degree.has(target)) continue;
    degree.set(target,degree.get(target)!+1);
    if (!outgoing.has(source)) outgoing.set(source,[]);
    outgoing.get(source)!.push(target);
  }
  const queue = project.nodes.filter(node => !degree.get(node.id)).map(node => node.id);
  for (const source of queue) for (const target of outgoing.get(source) || []) {
    columns.set(target,Math.max(columns.get(target)!,columns.get(source)!+1));
    degree.set(target,degree.get(target)!-1);
    if (!degree.get(target)) queue.push(target);
  }
  // Size each layer independently and center short branches against the tallest layer.
  const layers=new Map<number,CanvasNode[]>();
  for (const node of project.nodes) {
    const col=columns.get(node.id)!;
    if (!layers.has(col)) layers.set(col,[]);
    layers.get(col)!.push(node);
  }
  // Keep project/shot order intact. Place parallel branches near their upstream neighbours.
  const parents=new Map<string,string[]>();
  for (const {source,target} of project.edges) {
    if (!parents.has(target)) parents.set(target,[]);
    parents.get(target)!.push(source);
  }
  const ranks=new Map<string,number>();
  const ordered=[...layers.entries()].sort(([a],[b])=>a-b).map(([,nodes])=>nodes);
  for (const layer of ordered) {
    const scores=new Map(layer.map(node=>{
      const sources=(parents.get(node.id) || []).filter(id=>ranks.has(id));
      return [node.id,sources.length ? sources.reduce((sum,id)=>sum+ranks.get(id)!,0)/sources.length : .5];
    }));
    layer.sort((a,b)=>scores.get(a.id)!-scores.get(b.id)!);
    layer.forEach((node,i)=>ranks.set(node.id,(i+.5)/layer.length));
  }
  return ordered;
}

export function arrange(project: CanvasProject): CanvasProject {
  const layers=orderedLayers(project);
  const height=(n:CanvasNode)=>n.measured?.height || (n.type==='prompt'?280:650);
  const totals=layers.map(layer=>layer.reduce((sum,n)=>sum+height(n)+60,0));
  const tallest=Math.max(0,...totals);
  const positions=new Map<string,XYPosition>();
  let x=0;
  for (const layer of layers) {
    let y=(tallest-layer.reduce((sum,n)=>sum+height(n)+60,0))/2;
    for (const n of layer) {
      positions.set(n.id,{x,y});
      y+=height(n)+60;
    }
    x+=Math.max(...layer.map(n=>n.measured?.width || 360))+110;
  }
  const nodes=project.nodes.map(node=>({...node,position:positions.get(node.id)!}));
  return {...project,nodes};
}

export function starter(project:CanvasProject, model:string, point:XYPosition):CanvasProject {
  const nodes:CanvasNode[] = [];
  const edges:Edge[] = [];
  const add = (type:CanvasNode['type'], data:CanvasNode['data'], dx:number, dy:number) => {
    const id = canvasId();
    nodes.push({id,type,data,position:{x:point.x+dx,y:point.y+dy},dragHandle:'.mov-canvas-card > header'});
    return id;
  };
  const source = add('prompt',{text:'清晨的村庄，真实纪录片摄影，暖色自然光，保持场景与色调一致。'},0,370);
  const board = add('storyboard',{},940,320);
  ['远景，薄雾中的田野与村庄。','中景，村民走在田埂上。','特写，叶片上的露珠映出晨光。'].forEach((prompt,index) => {
    const id = add('image-generation',{config:{prompt,model,ratio:'16:9',quality:'preview'}},470,index*610);
    edges.push({id:canvasId(),source,target:id,sourceHandle:'text',targetHandle:'prompt'},
      {id:canvasId(),source:id,target:board,sourceHandle:'image',targetHandle:'shot'});
  });
  return {...project,nodes:[...project.nodes,...nodes],edges:[...project.edges,...edges]};
}
