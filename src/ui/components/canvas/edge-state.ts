import type { CanvasProject } from '../../../businesses/canvas/canvas-store.js';

const labels:Record<string,string>={
  cast:'出镜角色',prompt:'共享提示词',shot:'分镜',reference:'图片参考',
  first:'首帧',last:'尾帧',references:'多图参考',previous:'续拍原片',clip:'合并片段',
};
export function edgeTheme(port='reference') {
  if(port.startsWith('cut-'))return {label:'合并片段',color:'#5275eb'};
  if(port==='scene')return {label:'所属分镜',color:'#9262ec'};
  if(port==='style')return {label:'共用创意',color:'#5968ed'};
  if(['first','last','references'].includes(port))return {label:labels[port],color:'#119c96'};
  const color=port==='cast'?'#cf588c':port==='prompt'?'#5968ed':port==='shot'?'#cf8727':
    ['first','last','references','previous','clip'].includes(port)?'#9064de':'#4386e5';
  return {color,label:labels[port] || '图片参考'};
}

// Ignore position and viewport changes when calculating the active connections.
export function edgeFocus(nodes:CanvasProject['nodes']) {
  const selected:string[]=[],running:string[]=[];
  for (const {id,data,selected:chosen} of nodes) {
    if (chosen) selected.push(id);
    const task=data.pending || data.videoPending;
    if ((task && (!task.run || task.run.state==='running')) || data.exportRun?.state==='running') running.push(id);
  }
  return JSON.stringify([selected,running]);
}

// Walk in each direction separately. Reaching a shared parent must not light up sibling shots.
function branch(edges:CanvasProject['edges'],id:string) {
  const ids=new Set<string>();
  if(!id)return ids;
  for(const reverse of [false,true]){
    const adjacent=new Map<string,typeof edges>();
    for(const e of edges){
      const key=reverse?e.target:e.source;
      if(!adjacent.has(key))adjacent.set(key,[]);
      adjacent.get(key).push(e);
    }
    const queue=new Set([id]);
    for(const node of queue)for(const e of adjacent.get(node)||[]){
      ids.add(e.id);
      queue.add(reverse?e.source:e.target);
    }
  }
  return ids;
}

export function edgeAppearance(edges:CanvasProject['edges'],focus:string,hover='') {
  const path=branch(edges,hover);
  const [nodes,jobs]:string[][]=JSON.parse(focus);
  const selected=new Set(nodes),running=new Set(jobs);
  const hasSelection=edges.some(e=>e.selected);
  const trace=!hasSelection && selected.size>0 && edges.some(e=>selected.has(e.source) || selected.has(e.target));
  return edges.map(edge=>{
    const active=running.has(edge.target);
    const related=path.size?path.has(edge.id):Boolean(edge.selected || (trace && (selected.has(edge.source) || selected.has(edge.target))));
    const muted=!active && !related && (path.size>0 || hasSelection || trace);
    const {color,label}=edgeTheme(edge.targetHandle);
    return {edge,color,label,classes:[
      'mov-link',active && 'is-running',related && 'is-related',muted && 'is-muted',
      !muted && (edges.length<=60 || active || edge.selected || (related && selected.size===1)) && 'is-flowing',
    ].filter(Boolean).join(' ')};
  });
}
