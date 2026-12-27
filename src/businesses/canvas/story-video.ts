import {currentStep} from './execution.js';
import {canvasId} from './canvas-id.js';
import {durationRange} from './shot-guide.js';
import {resolveCast} from './cast.js';
import {shotsFor,promptFor} from './workflow.js';
import {taskLocked,videoDefaults} from './video-flow.js';
import type {CanvasNode,CanvasProject} from './canvas-store.js';
import type {VideoSettings} from './types.js';

function wire(source:string,target:string,sourceHandle:string,targetHandle:string) {
  return {id:canvasId(),source,target,sourceHandle,targetHandle};
}

// Keep the original frames and actor nodes. The draft has its own editable motion and cut order.
export function stageStoryboard(project:CanvasProject,id:string,model:string,ratio:VideoSettings['ratio'],selection?:string[],fork=false) {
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
    const linked=!fork&&existingVideo(project,id,shot.id);
    const {min,max}=durationRange(linked?linked.data.video.model:model);
    if(shot.seconds<min||shot.seconds>max)throw Error(label+'视频至少需要 '+min+' 秒，最长 '+max+' 秒，请调整分镜时长。');
    if(!shot.note.trim()||shot.note.length>5000)throw Error(label+'请填写 1–5000 字镜头描述。');
    const shared=promptFor(project,frame.id);
    const cast=resolveCast(project,frame.id,[shared,frame.data.config?.prompt,shot.note].filter(Boolean).join('\n'),id);
    if(cast.error)throw Error(label+cast.error);
    const target=canvasId();
    nodes.push({id:target,type:'video-generation',position:{x,y:i*880},selected:true,dragHandle:'.mov-canvas-card > header',
      data:{shotLink:{edge:shot.id,prompt:shot.note,duration:shot.seconds},title:'镜头 '+String(number).padStart(2,'0'),group,video:{...videoDefaults(model),ratio,duration:shot.seconds,prompt:shot.note}}});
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
      dragHandle:'.mov-canvas-card > header',data:{group,cutBoard:id}});
  }
  return reconcileDrafts(project,id,nodes,edges,fork);
}

// Only bind unambiguous older drafts. A manually connected video may serve another cut.
export function existingVideo(p:CanvasProject,board:string,shot:string) {
  const edge=p.edges.find(e=>e.id===shot);
  if(!edge)return;
  const ids=new Set(p.edges.filter(e=>e.source===edge.source && ['first','references'].includes(e.targetHandle)).map(e=>e.target));
  const candidates=p.nodes.filter(n=>ids.has(n.id)&&n.type==='video-generation');
  const bound=candidates.find(n=>n.data.shotLink?.edge===shot);
  if(bound)return bound;
  const group=p.nodes.find(n=>n.id===board)?.data.group?.id;
  const unique=p.edges.filter(e=>e.source===edge.source && e.targetHandle==='shot').length===1;
  const legacy=candidates.filter(n=>!n.data.shotLink && ((group && n.data.group?.id===group) ||
    (unique && n.data.group?.name.endsWith(' · 视频草稿'))));
  if(legacy.length===1)return legacy[0];
}

function reconcileDrafts(p:CanvasProject,board:string,drafts:CanvasNode[],links:CanvasProject['edges'],fork:boolean):CanvasProject {
  const replacements=new Map<string,CanvasNode>();
  const remap=new Map<string,string>();
  const fresh:CanvasNode[]=[];
  const wires=[...p.edges.map(e=>e.selected?{...e,selected:false}:e)];
  for(const draft of drafts) {
    const link=draft.data.shotLink;
    if(!link)continue;
    const old=!fork && existingVideo(p,board,link.edge);
    if(!old){fresh.push(draft);continue;}
    if(taskLocked(old.data))throw Error('视频仍在生成或待核对，请先查看原任务。');
    const video=old.data.video;
    const prior=old.data.shotLink;
    if((video.prompt!==prior?.prompt && video.prompt!==link.prompt) ||
      (video.duration!==prior?.duration && video.duration!==link.duration))
      throw Error('视频已单独编辑。请保留原稿并另建一组，或先统一分镜和视频描述、时长。');
    remap.set(draft.id,old.id);
    replacements.set(old.id,{...old,selected:true,data:{...old.data,shotLink:link,
      video:{...video,ratio:draft.data.video.ratio,duration:link.duration,prompt:link.prompt}}});
    const inputs=links.filter(e=>e.target===draft.id);
    for(let i=wires.length-1;i>=0;i--){
      const e=wires[i];
      if(e.target!==old.id)continue;
      const match=inputs.find(w=>w.source===e.source && w.targetHandle===e.targetHandle);
      if(match){links.splice(links.indexOf(match),1);continue;}
      if(e.targetHandle==='prompt' && !p.edges.some(w=>w.source===e.source && inputs.some(i=>i.sourceHandle==='image' && i.source===w.target)))
        throw Error('视频有独立提示词，请另建一组以保留原稿。');
      if(e.targetHandle!=='cast' && e.targetHandle!=='prompt' && !inputs.some(w=>w.source===e.source))
        throw Error('视频有独立参考图，请另建一组以保留原稿。');
      wires.splice(i,1);
    }
  }
  const merge=drafts.find(n=>n.type==='video-merge');
  if(merge){
    const order=links.filter(e=>e.target===merge.id).map(e=>remap.get(e.source)||e.source);
    const ids=new Set(order);
    const old=!fork && p.nodes.find(n=>{
      if(n.type!=='video-merge')return false;
      const clips=p.edges.filter(e=>e.target===n.id && e.targetHandle==='clip');
      return clips.length===order.length && new Set(clips.map(e=>e.source)).size===ids.size &&
        clips.every(e=>ids.has(e.source)) && (n.data.cutBoard===board ||
          (!n.data.cutBoard && n.data.group && order.every(id=>replacements.get(id)?.data.group?.id===n.data.group.id)));
    });
    if(old){
      if(taskLocked(old.data))throw Error('请等待当前合并完成。');
      replacements.set(old.id,{...old,selected:true});
      const clips=wires.filter(e=>e.target===old.id && e.targetHandle==='clip');
      const sorted=order.map(id=>clips.find(e=>e.source===id));
      let i=0;
      wires.forEach((e,j)=>{if(clips.includes(e))wires[j]=sorted[i++];});
      links=links.filter(e=>e.target!==merge.id);
    }else fresh.push(merge);
  }
  return {...p,execution:undefined,nodes:[...p.nodes.map(n=>replacements.get(n.id) || (n.selected?{...n,selected:false}:n)),...fresh],
    edges:[...wires,...links.map(e=>({...e,source:remap.get(e.source)||e.source,target:remap.get(e.target)||e.target}))]};
}

export function bindPlanActor(before:CanvasProject,next:CanvasProject,actorId:string):CanvasProject {
  const actor=before.nodes.find(n=>n.id===actorId);
  if(!actor?.data.character?.profile.name.trim())throw Error('请先填写主角名称。');
  const targets=new Set(next.nodes.slice(before.nodes.length).filter(n=>n.type==='image-generation'||n.type==='video-generation').map(n=>n.id));
  const edges=next.edges.map(e=>targets.has(e.target)&&e.targetHandle==='first'?{...e,targetHandle:'references'}:e);
  for(const target of targets)edges.push(wire(actorId,target,'cast','cast'));
  return {...next,edges};
}

// Keep hand-edited motion intact. A conflicting edit is resolved explicitly on staging.
export function updateShotDraft(p:CanvasProject,id:string,fields:Record<string,unknown>,overwrite=false):CanvasProject {
  const edge=p.edges.find(e=>e.id===id);
  if(!edge || edge.targetHandle!=='shot' || p.execution)return p;
  const video=existingVideo(p,edge.target,id);
  const edges=p.edges.map(e=>e===edge?{...e,data:{...e.data,...fields}}:e);
  if(!video || taskLocked(video.data))return {...p,edges};
  const prior=video.data.shotLink;
  const current=video.data.video;
  const motion=prior?.prompt ?? String(edge.data?.note ?? '');
  const length=prior?.duration ?? Number(edge.data?.seconds ?? 5);
  if(!overwrite&&(motion!==current.prompt || length!==current.duration))return {...p,edges};
  const prompt=String(fields.note??motion),duration=Number(fields.seconds??length);
  const {min,max}=durationRange(current.model);
  if(duration<min || duration>max || !Number.isInteger(duration) || !prompt.trim())return {...p,edges};
  return {...p,edges,nodes:p.nodes.map(n=>n!==video?n:{...n,data:{...n.data,
    shotLink:{edge:id,prompt,duration},video:{...current,prompt,duration}}})};
}

// Reorder only auto-linked cuts. Preserve each clip edge, including its adopted version.
export function syncCutOrder(p:CanvasProject,edgeId:string):CanvasProject {
  const edge=p.edges.find(e=>e.id===edgeId);
  if(edge?.targetHandle!=='shot')return p;
  const order=new Map<string,number>();
  for(const shot of p.edges.filter(e=>e.target===edge.target && e.targetHandle==='shot')){
    const video=existingVideo(p,edge.target,shot.id);
    if(video)order.set(video.id,order.size);
  }
  const edges=[...p.edges];
  for(const cut of p.nodes.filter(n=>n.type==='video-merge' && !taskLocked(n.data))){
    const group=p.nodes.find(n=>n.id===edge.target)?.data.group;
    if(cut.data.cutBoard!==edge.target && !(group && group.id===cut.data.group?.id))continue;
    const clips=edges.filter(e=>e.target===cut.id && e.targetHandle==='clip');
    // Carry explicitly inserted continuations with their original shot. Leave
    // manual cuts alone if any clip cannot be traced back to the same board.
    const rank=new Map<string,number>();
    for(const clip of clips){
      const parent=clips.find(e=>e.id===clip.data?.afterClip);
      const follows=parent&&edges.some(e=>e.source===parent.source&&e.target===clip.source&&e.targetHandle==='previous');
      const index=follows?rank.get(parent.id):order.get(clip.source);
      if(index!==undefined)rank.set(clip.id,index);
    }
    if(rank.size!==clips.length)continue;
    const sorted=[...clips].sort((a,b)=>rank.get(a.id)-rank.get(b.id));
    const indices=clips.map(e=>edges.indexOf(e));
    indices.forEach((index,i)=>{edges[index]=sorted[i];});
  }
  return {...p,edges};
}
