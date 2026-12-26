import {currentStep} from './execution.js';
import {canvasId} from './canvas-id.js';
import {resolveCast} from './cast.js';
import {shotsFor,promptFor} from './workflow.js';
import {videoDefaults} from './video-flow.js';
import type {CanvasNode,CanvasProject} from './canvas-store.js';
import type {VideoSettings} from './types.js';

function wire(source:string,target:string,sourceHandle:string,targetHandle:string) {
  return {id:canvasId(),source,target,sourceHandle,targetHandle};
}

// Keep the original frames and actor nodes. The draft has its own editable motion and cut order.
export function stageStoryboard(project:CanvasProject,id:string,model:string,ratio:VideoSettings['ratio'],selection?:string[]) {
  const run=project.execution;
  if(run && (!run.steps?.length || run.steps.some(s=>s.kind!=='image') || currentStep(project,run)))
    throw Error('请先完成出图，或在「查看工作流」中结束当前计划。');
  const board=project.nodes.find(n=>n.id===id&&n.type==='storyboard');
  const all=shotsFor(project,id);
  const shots=selection?all.filter(s=>selection.includes(s.id)):all;
  if(run && !project.edges.some(e=>e.target===id && e.targetHandle==='shot' && run.steps.some(s=>s.node===e.source)))
    throw Error('请先结束其他分镜的工作流计划。');
  if(selection && (!shots.length || shots.length!==selection.length))throw Error('请重新选择要转为视频的镜头。');
  if(!board||!shots.length)throw Error('请先接入分镜图。');
  if(shots.length>30)throw Error('一次最多合并 30 个镜头，请分组制作。');
  const group={id:canvasId(),name:(board.data.title||'分镜')+' · 视频草稿'};
  const x=project.nodes.reduce((right,n)=>Math.max(right,n.position.x+(n.measured?.width||360)+140),0);
  const nodes:CanvasNode[]=[],edges:CanvasProject['edges']=[];
  for(const [i,shot] of shots.entries()) {
    const number=all.indexOf(shot)+1;
    const source=project.edges.find(e=>e.id===shot.id)?.source;
    const frame=project.nodes.find(n=>n.id===source);
    const label='镜头 '+number+'：';
    if(!frame||(!frame.data.config&&!frame.data.asset))throw Error(label+'请重新连接图片。');
    if(shot.seconds<4)throw Error(label+'视频至少需要 4 秒，请先调整分镜时长。');
    if(!shot.note.trim()||shot.note.length>5000)throw Error(label+'请填写 1–5000 字镜头描述。');
    const shared=promptFor(project,frame.id);
    const cast=resolveCast(project,frame.id,[shared,frame.data.config?.prompt,shot.note].filter(Boolean).join('\n'));
    if(cast.error)throw Error(label+cast.error);
    const target=canvasId();
    nodes.push({id:target,type:'video-generation',position:{x,y:i*880},selected:true,dragHandle:'.mov-canvas-card > header',
      data:{title:'镜头 '+String(number).padStart(2,'0'),group,video:{...videoDefaults(model),ratio,duration:shot.seconds,prompt:shot.note}}});
    // Default notes already include the shared prompt. Edited notes and AI motion do not.
    const style=project.edges.find(e=>e.target===frame.id && e.targetHandle==='prompt');
    if(style && shared && !shot.note.trimStart().startsWith(shared))edges.push(wire(style.source,target,'text','prompt'));
    edges.push(wire(frame.id,target,'image',cast.actors.length?'references':'first'));
    for(const actor of cast.actors)edges.push(wire(actor.id,target,'cast','cast'));
  }
  if(nodes.length>1) {
    const target=canvasId();
    for(const video of nodes)edges.push(wire(video.id,target,'video','clip'));
    nodes.push({id:target,type:'video-merge',position:{x:x+500,y:(shots.length-1)*440},selected:true,
      dragHandle:'.mov-canvas-card > header',data:{group}});
  }
  return {...project,execution:undefined,nodes:[...project.nodes.map(n=>n.selected?{...n,selected:false}:n),...nodes],
    edges:[...project.edges.map(e=>e.selected?{...e,selected:false}:e),...edges]};
}

export function bindPlanActor(before:CanvasProject,next:CanvasProject,actorId:string):CanvasProject {
  const actor=before.nodes.find(n=>n.id===actorId);
  if(!actor?.data.character?.profile.name.trim())throw Error('请先填写主角名称。');
  const targets=new Set(next.nodes.slice(before.nodes.length).filter(n=>n.type==='image-generation'||n.type==='video-generation').map(n=>n.id));
  const edges=next.edges.map(e=>targets.has(e.target)&&e.targetHandle==='first'?{...e,targetHandle:'references'}:e);
  for(const target of targets)edges.push(wire(actorId,target,'cast','cast'));
  return {...next,edges};
}
