import type { CanvasNode, CanvasProject } from './canvas-store.js';
import { revisions } from './revisions.js';
import { activities } from './workbench.js';
import { orderedLayers } from './workflow.js';

const kinds = {
  character:'角色', prompt:'共享提示词', storyboard:'分镜', 'image-asset':'图片素材',
  'image-generation':'生成图片', 'video-generation':'生成视频', 'video-extend':'视频续拍', 'video-merge':'合并成片',
};

export function creationSteps(project:CanvasProject) {
  const steps=orderedLayers(project).flat().filter(n=>n.data.config || n.data.video || n.type==='video-merge');
  const todo=steps.filter(({data})=>!data.results?.length && !data.clips?.length && !data.exports?.length);
  return {steps,missing:todo[0],incomplete:todo.length};
}

function describe(node:CanvasNode) {
  const {character,asset,video,config,text}=node.data;
  return character?.profile.name || asset?.name || video?.prompt || config?.prompt || text || '';
}

export function directory(project:CanvasProject) {
  const stale=revisions(project);
  const tasks=new Map(activities(project).map(item=>[item.id,item]));
  const counts=new Map(project.nodes.map(node=>[node.id,{inputs:0,outputs:0}]));
  for (const edge of project.edges) {
    const a=counts.get(edge.source), b=counts.get(edge.target);
    if (a && b) { a.outputs++; b.inputs++; }
  }
  return project.nodes.map((node,i)=>{
    const task=tasks.get(node.id);
    const status=stale.has(node.id) && (!task || task.state==='complete') ? '待更新' : task ? ({complete:'已完成',running:'进行中',failed:'失败',unknown:'待核对'} as const)[task.state]
      : node.data.config || node.data.video || node.type==='video-merge' ? '待生成' : '素材与设定';
    const label=node.data.title || kinds[node.type] || '节点';
    const description=describe(node).trim();
    const group=node.data.group?.name;
    const number=i+1;
    const keywords=[number,'节点 '+number,label,description,group,node.data.character?.profile.role,status].join(' ').toLowerCase();
    return {id:node.id,number,label,description,group,keywords,status,...counts.get(node.id)!};
  });
}

export const filters=['全部','待更新','待生成','进行中','需处理','已完成','素材与设定'] as const;
export function matchingNodes(rows:ReturnType<typeof directory>,query:string,filter:typeof filters[number]) {
  const terms=query.toLowerCase().trim().split(/\s+/);
  return rows.filter(row=>(filter==='全部' || row.status===filter ||
    (filter==='需处理' && (row.status==='失败' || row.status==='待核对'))) &&
    terms.every(term=>row.keywords.includes(term)));
}

export function taskQueue(project:CanvasProject) {
  const priority={unknown:0,failed:1,running:2,complete:3};
  return activities(project).sort((a,b)=>priority[a.state]-priority[b.state]);
}
