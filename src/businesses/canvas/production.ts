import type {CanvasProject,CanvasNode} from './canvas-store.js';
import {connectedClips,selectedVideo,taskLocked} from './video-flow.js';
import {canvasId} from './canvas-id.js';

export function pronunciation(text:string,source:string) {
  const terms=new Map<string,string>();
  for(const row of source.split(/\r?\n/)) {
    if (!row.trim()) continue;
    const match=row.trim().match(/^([\p{L}\d· -]{1,32})\s*[=＝]\s*([\p{L}\d\p{M} ·'-]{1,64})$/u);
    if(!match) throw Error('每行填写“词语=读音”，例如 民勤=mín qín');
    const key=match[1].trim();
    if(!key || !match[2].trim() || terms.has(key)) throw Error('请检查空词或重复读音：'+key);
    terms.set(key,match[2].trim());
    if(terms.size>60) throw Error('每个工作区最多保存 60 个词条。');
  }
  const hits=[...terms].filter(([name])=>text.includes(name));
  return hits.length?'【发音词典，仅校读，不朗读说明、不改字幕，原文优先】'+hits.map(([name,sound])=>name+'读作'+sound).join('；'):'';
}

// A cut has its own ordering and may pin a clip that differs from the node preview.
export function shotList(project:CanvasProject,cut='') {
  const entries=cut ? connectedClips(project,cut).filter(({edge})=>edge.targetHandle==='clip').map(({edge,clip})=>
    ({node:project.nodes.find(n=>n.id===edge.source),clip,key:edge.id}))
    :project.nodes.filter(n=>n.data.video).map(node=>({node,clip:selectedVideo(node),key:node.id}));
  let time=0;
  return entries.flatMap(({node,clip,key})=>{
    if(!node?.data.video) return [];
    const config=(cut && clip ? clip.config : node.data.video);
    const start=time;
    time+=config.duration;
    return [{node,clip,key,start,end:time,config}];
  });
}

export function cameraDraft(prompt:string,index:number,total:number) {
  const talk=/对话|台词|说话|回答|旁白|口播|[“{]/.test(prompt);
  const still=/固定|静止机位|不运镜/.test(prompt);
  const product=/产品|商品|特产|美食|食材/.test(prompt);
  const opening=index===0 && total>1;
  const closing=index===total-1 && total>1;
  const lens=talk ? '50mm 中近景，平视，眼睛落在上三分线，视线前方留白' :
    product ? '85mm 细节特写，斜侧俯拍，浅景深突出材质' :
    opening ? '24mm 全景，略高机位，借前景建立空间纵深' :
    closing ? '35mm 中全景，借引导线把主体放在留白边缘' : '50mm 中景，平视，前景与主体错层';
  const move=still || talk || product?'固定机位，焦点随主要动作落稳':
    opening?'从前景后缓慢横移，揭示主体后减速停稳':closing?'缓慢后拉，显露空间后停稳':'沿动作方向短距跟拍，主体停下时同步停稳';
  return [lens,move,'沿用场景主光方向，侧面柔光塑形，保留暗部细节和环境色温',
    talk?'说话者自然换气，听者闭口，以眼神和微表情回应；保持对话轴线':'动作接点保持方向和物体位置，停幅留出剪辑余量'].join('。')+'。';
}

export function continuity(previous:string,current:string) {
  const notes:string[]=[];
  for(const [name,a,b] of [['持物手','左手','右手'],['运动方向','向左','向右'],['光线','白天','夜晚'],['人物朝向','面向左','面向右']]) {
    if((previous.includes(a)&&!previous.includes(b)&&current.includes(b)&&!current.includes(a))||
       (previous.includes(b)&&!previous.includes(a)&&current.includes(a)&&!current.includes(b)))
      notes.push(name+'变化，核对是否有意转场');
  }
  return notes;
}

export function snapshot(project:CanvasProject) {
  if(project.execution || project.nodes.some(n=>taskLocked(n.data))) throw Error('请先核对运行中的任务并结束工作流。');
  return {name:project.name,viewport:project.viewport,edges:project.edges,nodes:project.nodes.map(({id,type,data,position})=>{
    const copy={...data};
    delete copy.pending;delete copy.videoPending;delete copy.exportRun;
    if(copy.character) copy.character={...copy.character,saved:undefined};
    return {id,type,position,data:copy};
  })};
}

export function restoreCopy(project:CanvasProject,backup:ReturnType<typeof snapshot>):CanvasProject {
  snapshot(project);
  if(!Array.isArray(backup?.nodes)||!Array.isArray(backup.edges)||!backup.viewport) throw Error('备份损坏，原画布未改动。');
  return {...project,...snapshot({...project,...backup}),id:canvasId(),name:backup.name+' · 恢复副本',storageRevision:undefined,
    createdAt:Date.now(),updatedAt:Date.now(),execution:undefined};
}

export function canEditShot(project:CanvasProject,node:CanvasNode) {
  return !project.execution && !!node?.data.video && !taskLocked(node.data);
}

// A review choice belongs to one revision at one position in a cut.
export function replaceCutClip(project:CanvasProject,cut:string,edgeId:string,clipId:string) {
  const edge=project.edges.find(e=>e.id===edgeId&&e.target===cut&&e.targetHandle==='clip');
  const source=edge&&project.nodes.find(n=>n.id===edge.source);
  const target=project.nodes.find(n=>n.id===cut&&n.type==='video-merge');
  if(!source||!target||!canEditShot(project,source)||taskLocked(target.data)||
      !source.data.clips?.some(v=>v.id===clipId))return project;
  return {...project,edges:project.edges.map(e=>e===edge?{...e,data:{...e.data,clipId}}:e)};
}

export function cameraTags(prompt:string) {
  return [prompt.match(/大远景|远景|大全景|全景|中全景|中近景|中景|近景|大特写|特写/)?.[0],
    prompt.match(/固定机位|固定镜头|静止机位|缓慢推近|推近|推进|拉远|后拉|横移|平移|环绕|跟拍|摇镜|俯拍|航拍/)?.[0]]
    .filter(Boolean).join(' · ');
}
