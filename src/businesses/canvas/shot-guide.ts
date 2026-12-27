import type {CanvasProject,CanvasNode} from './canvas-store.js';
import {videoCapabilities} from '../video-generation/providers/capabilities.js';

export function durationRange(model:string) {
  const limits=videoCapabilities(model||'').supported_durations_ms;
  return {min:(limits?.min||4000)/1000,max:(limits?.max||15000)/1000};
}

export function shotNumbers(project:CanvasProject) {
  const order=new Map<string,number>(),counts=new Map<string,number>(),shots=new Map<string,number>();
  const shared=new Set<string>();
  for(const e of project.edges)if(e.targetHandle==='shot'){
    const i=counts.get(e.target)||0;
    if(order.has(e.source))shared.add(e.source);
    order.set(e.source,i);
    shots.set(e.id,i);
    counts.set(e.target,i+1);
  }
  for(const id of shared)order.delete(id);
  const candidates=new Map<string,Set<number>>();
  for(const e of project.edges)if(['first','references'].includes(e.targetHandle)&&order.has(e.source)){
    if(!candidates.has(e.target))candidates.set(e.target,new Set());
    candidates.get(e.target).add(order.get(e.source));
  }
  for(const n of project.nodes)if(n.data.video){
    const i=shots.get(n.data.shotLink?.edge);
    const inferred=candidates.get(n.id);
    if(i!==undefined)order.set(n.id,i);
    else if(inferred?.size===1)order.set(n.id,[...inferred][0]);
  }
  return order;
}

export function shotTitle(node:CanvasNode,index?:number){
  const title=node.data.title;
  if(index===undefined)return title;
  const label=(node.data.video?'镜头 ':'分镜图 ')+String(index+1).padStart(2,'0');
  return !title || /^镜头 \d+$/.test(title)?label:label+' · '+title;
}

export function preferredCut(project:CanvasProject,requested?:string){
  const connected=new Set(project.edges.filter(e=>e.targetHandle==='clip').map(e=>e.target));
  const cuts=project.nodes.filter(n=>n.type==='video-merge'&&connected.has(n.id));
  return (cuts.find(n=>n.id===requested)||cuts.find(n=>n.selected)||cuts[0])?.id||'';
}
