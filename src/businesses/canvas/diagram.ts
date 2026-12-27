import type {CanvasNode,CanvasProject} from './canvas-store.js';
import {orderedLayers} from './workflow.js';

export const shotPort=(i:number)=>'scene-'+i;
export const clipPort=(i:number)=>'cut-'+i;
export const slotTop=(i:number,count:number,merge=false)=>{
  if(merge)return 50+(i-(count-1)/2)*Math.min(17,66/Math.max(count-1,1));
  return count<=3?94+i*84:53+(i+.5)*252/count;
};

// Projection only. Storage, validation and billing always use the original input edges.
// Collapse shared style links only if every frame in the same board actually shares them.
export function diagramEdges(edges:CanvasProject['edges'],expanded=new Set<string>()):CanvasProject['edges'] {
  const boards=new Map<string,typeof edges>();
  const prompt=new Map<string,string>();
  const frames=new Map<string,string>();
  const clips=new Map<string,number>();
  const seen=new Set<string>();
  for(const e of edges){
    if(e.targetHandle==='shot'){
      if(!boards.has(e.target))boards.set(e.target,[]);
      boards.get(e.target).push(e);
      if(frames.has(e.source))seen.add(e.source);
      frames.set(e.source,e.target);
    }
    if(e.targetHandle==='prompt')prompt.set(e.target,e.source);
  }
  const common=new Map<string,string>();
  for(const [id,shots] of boards){
    const style=prompt.get(shots[0].source);
    if(style && shots.every(s=>!seen.has(s.source)&&prompt.get(s.source)===style))common.set(id,style);
  }
  const inherited=new Set<string>();
  for(const edge of edges){
    if(!['first','references'].includes(edge.targetHandle))continue;
    const style=common.get(frames.get(edge.source));
    if(style && prompt.get(edge.target)===style)inherited.add(edge.target);
  }
  const result:typeof edges=[];
  for(const e of edges){
    if(e.targetHandle==='shot'){
      const slot=boards.get(e.target).indexOf(e);
      result.push({...e,source:e.target,target:e.source,sourceHandle:shotPort(expanded.has(e.target)?slot:Math.min(3,slot)),targetHandle:'scene'});
    }else if(e.targetHandle==='clip'){
      const i=clips.get(e.target)||0;
      clips.set(e.target,i+1);
      result.push({...e,targetHandle:clipPort(i)});
    }else if(e.targetHandle!=='prompt'||(!common.has(frames.get(e.target))&&!inherited.has(e.target)))result.push(e);
  }
  for(const [target,source] of common)result.push({id:'style:'+target,source,target,sourceHandle:'text',
    targetHandle:'style',selectable:false,deletable:false,focusable:false});
  return result;
}

export function diagramHeight(node:Pick<CanvasNode,'data'|'type'>,count:number){
  if(node.data.collapsed)return 110;
  if(node.type==='storyboard')return 94+Math.min(node.data.expandedShots?Infinity:3,Math.max(count,1))*84;
  if(node.type==='video-merge')return 298;
  if(node.type==='prompt')return 226;
  const ratio=node.data.video?.ratio||node.data.config?.ratio;
  const [w,h]=(ratio||'1:1').split(':').map(Number);
  return h>w?328:h===w?304:236;
}

// Arrange just the inserted group. Never move an existing project on open or when adding a template.
export function diagramLayout(p:CanvasProject,from=0):CanvasProject {
  const nodes=p.nodes.slice(from);
  if(!nodes.length)return p;
  const ids=new Set(nodes.map(n=>n.id));
  const edges=diagramEdges(p.edges).filter(e=>ids.has(e.source)&&ids.has(e.target));
  const count=new Map<string,number>();
  const rank=new Map<string,number>();
  for(const e of edges)if(e.targetHandle==='scene'){
    const i=count.get(e.source)||0;
    rank.set(e.target,i);count.set(e.source,i+1);
  }
  const layers=orderedLayers({...p,nodes,edges});
  const height=(n:CanvasNode)=>diagramHeight(n,count.get(n.id)||0);
  const offsets=new Map<string,number>();
  const moved=new Map<string,CanvasNode>();
  let x=from?Math.max(...p.nodes.slice(0,from).map(n=>n.position.x+Math.max(n.measured?.width||250,250)+96)):0;
  const incoming=new Map<string,string[]>();
  for(const e of edges){
    if(!incoming.has(e.target))incoming.set(e.target,[]);
    incoming.get(e.target).push(e.source);
  }
  for(const layer of layers){
    for(const node of layer){
      const parents=incoming.get(node.id)||[];
      const index=parents.map(id=>rank.get(id)).find(v=>v!==undefined);
      if(index!==undefined&&!rank.has(node.id))rank.set(node.id,index);
    }
    layer.sort((a,b)=>(rank.get(a.id)??0)-(rank.get(b.id)??0));
    let y=-(layer.reduce((s,n)=>s+height(n)+40,0)-40)/2;
    for(const n of layer){
      const parents=(incoming.get(n.id)||[]).filter(id=>offsets.has(id));
      const center=parents.reduce((s,id)=>s+offsets.get(id),0)/parents.length;
      const top=layer.length===1&&Number.isFinite(center)?center-height(n)/2:y;
      moved.set(n.id,{...n,position:{x,y:top}});
      offsets.set(n.id,top+height(n)/2);y+=height(n)+40;
    }
    x+=342;
  }
  return {...p,nodes:p.nodes.map(n=>moved.get(n.id)||n)};
}
