import type { CanvasNode, CanvasProject } from './canvas-store.js';
import type { CanvasNodeData, ImageRef } from './types.js';
import {durationRange} from './shot-guide.js';
import { canvasId } from './canvas-id.js';

type Part={type:CanvasNode['type'];x:number;y:number;data:Pick<CanvasNodeData,'text'|'config'|'video'>};
type Wire={from:number;to:number;port:string;seconds?:number;note?:string};
export interface CustomTemplate {
  format:'metaontic.canvas';version:1;name:string;nodes:Part[];edges:Wire[];
}
export interface CustomInput {template:CustomTemplate;images:ImageRef[]}
export const maxTemplateBytes=1024*1024;
const prefix='metaontic-video.template.v1.';
function check(ok:unknown,message='模板格式或参数不正确。'):asserts ok {
  if (!ok) throw Error(message);
}
function field(value:unknown,max=5000) {
  check(typeof value==='string' && value.length<=max);
  return value;
}
const imageTypes=['image-asset','image-generation'];
const videoTypes=['video-generation','video-extend'];
const allowed:Record<string,string[]>={
  prompt:['image-generation',...videoTypes],reference:['image-generation'],shot:['storyboard'],
  first:['video-generation'],last:['video-generation'],references:['video-generation'],
  previous:['video-extend'],clip:['video-merge'],
};

// Both local saves and imported files pass through the same explicit allowlist.
// Never spread an untrusted node or a live canvas data object into a template.
function cleanNode(node:Part):Part {
  const {type,x,y,data}=node;
  check(['prompt','storyboard','video-merge',...imageTypes,...videoTypes].includes(type));
  check([x,y].every(n=>Number.isFinite(n) && Math.abs(n)<=1e6));
  const out:Part={type,x,y,data:{}};
  if (type==='prompt') out.data.text=field(data.text ?? '',4000);
  if (type==='image-generation') {
    const c=data.config;
    check(c && ['16:9','9:16','3:2','2:3','4:3','3:4','1:1'].includes(c.ratio ?? '1:1'));
    check(['preview','high'].includes(c.quality ?? 'high'));
    out.data.config={prompt:field(c.prompt),model:field(c.model,160),ratio:c.ratio ?? '1:1',quality:c.quality ?? 'high'};
  }
  if (videoTypes.includes(type)) {
    const v=data.video;
    check(v && ['16:9','9:16'].includes(v.ratio) && ['480p','720p'].includes(v.resolution));
    check(Number.isInteger(v.duration) && v.duration>=4 && v.duration<=durationRange(v.model).max && typeof v.generateAudio==='boolean');
    out.data.video={model:field(v.model,160),prompt:field(v.prompt),duration:v.duration,
      resolution:v.resolution,ratio:v.ratio,generateAudio:v.generateAudio};
  }
  const model=out.data.config?.model ?? out.data.video?.model;
  check(!model || /^[a-zA-Z0-9_.-]+$/.test(model));
  return out;
}

function clean(value:CustomTemplate):CustomTemplate {
  check(value?.format==='metaontic.canvas' && value.version===1,'不支持该模板格式或版本。');
  const name=field(value.name,64).trim();
  check(name,'请填写模板名称。');
  check(Array.isArray(value.nodes) && value.nodes.length && value.nodes.length<=500 &&
    Array.isArray(value.edges) && value.edges.length<=2000,'模板需包含 1–500 个节点，最多 2000 条连线。');
  const nodes=value.nodes.map(cleanNode);
  const degree=nodes.map(()=>0);
  const outgoing=nodes.map(()=>[] as number[]);
  const ports=nodes.map(()=>new Set<string>());
  const edges=value.edges.map(({from,to,port,seconds,note}):Wire=>{
    check(Number.isInteger(from) && Number.isInteger(to) && nodes[from] && nodes[to] && from!==to,'连线指向无效节点。');
    check(typeof port==='string' && Object.hasOwn(allowed,port) && allowed[port].includes(nodes[to].type),'目标端口不匹配。');
    const source=nodes[from].type;
    check(port==='prompt'?source==='prompt':['previous','clip'].includes(port)?videoTypes.includes(source):imageTypes.includes(source),'来源端口不匹配。');
    check(!ports[to].has(port) || ['clip','shot','references'].includes(port),'输入端口重复。');
    ports[to].add(port);
    check(!ports[to].has('references') || !(ports[to].has('first') || ports[to].has('last')),'多图参考不能与首尾帧混用。');
    degree[to]++;
    if (port==='clip') check(degree[to]<=30,'单次合并最多 30 段。');
    outgoing[from].push(to);
    const edge:Wire={from,to,port};
    if (port==='shot') {
      if (seconds!==undefined) {check(Number.isInteger(seconds) && seconds>=1 && seconds<=30);edge.seconds=seconds;}
      if (note!==undefined) edge.note=field(note);
    }
    return edge;
  });
  const queue=nodes.map((_,i)=>i).filter(i=>!degree[i]);
  for (const i of queue) for (const child of outgoing[i]) if (!--degree[child]) queue.push(child);
  check(queue.length===nodes.length,'模板不能包含循环连线。');
  return {format:'metaontic.canvas',version:1,name,nodes,edges};
}

export function parseTemplate(raw:string):CustomTemplate {
  check(new TextEncoder().encode(raw).length<=maxTemplateBytes,'模板不能超过 1 MB。');
  try { return clean(JSON.parse(raw)); }
  catch (e) { if (e instanceof SyntaxError || e instanceof TypeError) throw Error('模板 JSON 内容不完整或格式错误。');throw e; }
}

export function captureTemplate(project:CanvasProject,name:string,selected:boolean):CustomTemplate {
  const chosen=project.nodes.filter(n=>n.type!=='character' && (!selected || n.selected));
  check(chosen.length,'请先添加或选中节点。');
  const indices=new Map(chosen.map((n,i)=>[n.id,i]));
  const nodes=chosen.map(n=>cleanNode({type:n.type,x:n.position.x,y:n.position.y,data:n.data}));
  const edges:Wire[]=[];
  for (const e of project.edges) {
    if (e.targetHandle==='cast') continue;
    const to=indices.get(e.target);
    if (to===undefined) continue;
    const from=indices.get(e.source);
    check(from!==undefined,'选区缺少上游节点，请一并选中或保存整张画布。');
    edges.push({from,to,port:e.targetHandle || 'reference',seconds:e.data?.seconds as number,note:e.data?.note as string});
  }
  // A reference selected directly in the image inspector has no source node.
  let y=0;
  const x=Math.min(...nodes.map(n=>n.x))-480;
  chosen.forEach((n,to)=>{
    if (!n.data.config?.reference || edges.some(e=>e.to===to && e.port==='reference')) return;
    edges.push({from:nodes.length,to,port:'reference'});
    nodes.push({type:'image-asset',x,y,data:{}});
    y+=500;
  });
  return clean({format:'metaontic.canvas',version:1,name,nodes,edges});
}

export function applyCustomTemplate(project:CanvasProject,input:CustomInput):CanvasProject {
  const template=clean(input.template);
  const group={id:canvasId(),name:template.name.slice(0,32)};
  const left=project.nodes.reduce((x,n)=>Math.max(x,n.position.x+(n.measured?.width || 360)+140),0);
  const dx=left-Math.min(...template.nodes.map(n=>n.x));
  const dy=-Math.min(...template.nodes.map(n=>n.y));
  let slot=0;
  const nodes=template.nodes.map(({type,x,y,data}):CanvasNode=>{
    const asset=type==='image-asset'?input.images[slot++]:undefined;
    if (type==='image-asset') check(asset?.url && (asset.assetId || asset.runId),'请补齐所有图片素材。');
    return {id:canvasId(),type,position:{x:x+dx,y:y+dy},selected:true,dragHandle:'.mov-canvas-card > header',
      data:{...data,asset,group}};
  });
  const edges=template.edges.map(({from,to,port,seconds,note})=>{
    if (port==='reference' && nodes[from].data.asset) nodes[to].data.config!.reference=nodes[from].data.asset;
    return {id:canvasId(),source:nodes[from].id,target:nodes[to].id,targetHandle:port,
      sourceHandle:port==='prompt'?'text':['previous','clip'].includes(port)?'video':'image',
      data:port==='shot'?{seconds,note}:undefined};
  });
  return {...project,nodes:[...project.nodes.map(n=>n.selected?{...n,selected:false}:n),...nodes],
    edges:[...project.edges.map(e=>e.selected?{...e,selected:false}:e),...edges]};
}

export function saveTemplate(template:CustomTemplate,storage=localStorage) {
  const raw=JSON.stringify(clean(template));
  check(new TextEncoder().encode(raw).length<=maxTemplateBytes,'模板不能超过 1 MB。');
  const key=prefix+canvasId();
  storage.setItem(key,raw);
  return key;
}

export function listTemplates(storage=localStorage) {
  const items:{key:string;template:CustomTemplate}[]=[];
  for (let i=0;i<storage.length;i++) {
    const key=storage.key(i);
    if (!key?.startsWith(prefix)) continue;
    const raw=storage.getItem(key);
    if (!raw) continue;
    try {items.push({key,template:parseTemplate(raw)});} catch { /* Isolate malformed entries. */ }
  }
  return items;
}
