import { canvasId } from './canvas-id.js';
import type { Connection, XYPosition } from '@xyflow/react';
import type { CanvasNode, CanvasProject } from './canvas-store.js';
import { connectionError } from './image-connections.js';

export function groupSelection(project:CanvasProject,name?:string):CanvasProject {
  const ids=new Set(project.nodes.filter(n=>n.selected && n.data.group).map(n=>n.data.group!.id));
  const group=name?.trim() ? {id:canvasId(),name:name.trim().slice(0,32)} : undefined;
  return {...project,nodes:project.nodes.map(n=>n.selected || ids.has(n.data.group?.id)
    ? {...n,selected:true,data:{...n.data,group}} : n)};
}

export type Guides={x?:number;y?:number};
// Apply a single translation from drag start so snapping never changes group spacing.
export function alignDrag(before:CanvasProject,nodes:CanvasNode[],anchor:string,moving:Set<string>,threshold:number) {
  const original=new Map(before.nodes.map(n=>[n.id,n]));
  const start=original.get(anchor);
  const active=nodes.find(n=>n.id===anchor);
  const guides:Guides={};
  if (!start || !active) return {nodes,guides};
  const groups=new Set(before.nodes.filter(n=>moving.has(n.id) && n.data.group).map(n=>n.data.group!.id));
  const included=(n:CanvasNode)=>moving.has(n.id) || groups.has(n.data.group?.id);
  const delta:XYPosition={x:active.position.x-start.position.x,y:active.position.y-start.position.y};
  for (const axis of ['x','y'] as const) {
    const size=(n:CanvasNode)=>axis==='x' ? n.measured?.width || 360 : n.measured?.height || 440;
    let correction=0;
    let best=threshold;
    for (const other of nodes) {
      if (included(other)) continue;
      for (const factor of [0,.5,1]) {
        const line=other.position[axis]+factor*size(other);
        const gap=line-(active.position[axis]+factor*size(active));
        if (Math.abs(gap)<best) { best=Math.abs(gap);correction=gap;guides[axis]=line; }
      }
    }
    delta[axis]+=correction;
  }
  return {guides,nodes:nodes.map(n=>{
    const pos=original.get(n.id)?.position;
    return pos && included(n) ? {...n,position:{x:pos.x+delta.x,y:pos.y+delta.y}} : n;
  })};
}

const ports={cast:'出镜角色',prompt:'共享提示词',reference:'参考图',first:'首帧',last:'尾帧',references:'多图参考',shot:'分镜',previous:'续拍原片',clip:'合并片段'};
export function quickLinks(project:CanvasProject,source:CanvasNode,models:string[],onlyTarget?:string) {
  const sourceHandle=source.type==='character'?'cast':source.type==='prompt'?'text':source.data.video?'video':'image';
  if (source.type==='storyboard' || source.type==='video-merge') return [];
  return project.nodes.flatMap((target,index)=>{
    if (onlyTarget!==undefined && target.id!==onlyTarget) return [];
    const handles=source.type==='character'?['cast']:target.type==='storyboard'?['shot']:target.type==='video-merge'?['clip']:
      target.type==='video-extend'?['prompt','previous']:target.data.video?['prompt','first','last','references']:
      target.data.config?['prompt','reference']:[];
    return handles.flatMap(targetHandle=>{
      const link:Connection={source:source.id,target:target.id,sourceHandle,targetHandle};
      if (targetHandle==='reference' && target.data.config?.reference) return [];
      const incoming=project.edges.filter(e=>e.target===target.id);
      if (!['cast','references','shot','clip'].includes(targetHandle) && incoming.some(e=>e.targetHandle===targetHandle)) return [];
      if (targetHandle==='last' && !incoming.some(e=>e.targetHandle==='first')) return [];
      if (connectionError(project,link,models)) return [];
      const hint=target.data.video?.prompt || target.data.config?.prompt || target.data.group?.name || '';
      return [{link,port:ports[targetHandle],label:'节点 '+(index+1)+' · '+ports[targetHandle]+' '+hint.slice(0,18)}];
    });
  });
}

// Hints and drop handling share the same rules, including occupied input slots.
export function connectionHints(project:CanvasProject, source:CanvasNode, models:string[]) {
  const hints=new Map<string,string>();
  for (const {link,port} of quickLinks(project,source,models)) {
    const previous=hints.get(link.target);
    hints.set(link.target,previous ? previous+' / '+port : port);
  }
  return hints;
}

// Resolve collisions once on drop. Translate the entire selection together along the
// shortest clear axis, leaving the stationary nodes and internal spacing untouched.
export function clearDrop(before:CanvasProject,nodes:CanvasNode[]) {
  const origin=new Map(before.nodes.map(n=>[n.id,n.position]));
  const moved=new Set(nodes.filter(n=>{
    const p=origin.get(n.id);
    return p&&(p.x!==n.position.x||p.y!==n.position.y);
  }));
  if(!moved.size||moved.size===nodes.length)return nodes;
  const fixed=nodes.filter(n=>!moved.has(n));
  const horizontal:number[][]=[],vertical:number[][]=[];
  for(const a of moved)for(const b of fixed){
    const dx=b.position.x-a.position.x,dy=b.position.y-a.position.y;
    const l=dx-(a.measured?.width||250)-16,r=dx+(b.measured?.width||250)+16;
    const t=dy-(a.measured?.height||346)-16,bottom=dy+(b.measured?.height||346)+16;
    if(t<0&&bottom>0)horizontal.push([l,r]);
    if(l<0&&r>0)vertical.push([t,bottom]);
  }
  function nearest(intervals:number[][]){
    let start=Infinity,end=-Infinity;
    for(const [lo,hi] of intervals.sort((a,b)=>a[0]-b[0])){
      if(lo>=end){if(start<0&&end>0)break;start=lo;}
      end=Math.max(end,hi);
    }
    return start<0&&end>0?(-start<end?start:end):0;
  }
  const x=nearest(horizontal),y=nearest(vertical);
  if(!x||!y)return nodes;
  const axis=Math.abs(x)<Math.abs(y)?'x':'y';
  return nodes.map(n=>moved.has(n)?{...n,position:{...n.position,
    [axis]:n.position[axis]+(axis==='x'?x:y)}}:n);
}
