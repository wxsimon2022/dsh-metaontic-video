import { canvasId } from './canvas-id.js';
import type { CanvasNode, CanvasProject } from './canvas-store.js';
import type { CanvasNodeData, ImageRef, VideoSettings } from './types.js';
import { videoDefaults } from './video-flow.js';

export const templates=[
  {id:'image',title:'文生图',summary:'主题与构图',sample:'民勤瓜田的清晨，藤叶上的露珠映着第一束阳光，真实纪实摄影。'},
  {id:'animate',title:'图生视频',summary:'原图作为首帧',sample:'保持原图主体和光线，镜头缓慢推进，背景轻微运动，收尾平稳。'},
  {id:'product',title:'商品宣传片',summary:'亮相、细节、定格',sample:'民勤白兰瓜，浅色果皮，放在木桌上，窗边自然光，真实食品摄影。'},
  {id:'story',title:'多镜头短视频',summary:'全景、中景、特写',sample:'甘肃民勤，沙漠边缘的绿洲，日出时分的瓜田，暖色乡土纪录片。'},
] as const;
export interface TemplateInput {
  id:typeof templates[number]['id'];
  subject:string;
  ratio:VideoSettings['ratio'];
  asset?:ImageRef;
}

export function templateSummary(id:TemplateInput['id'],hasAsset:boolean) {
  switch (id) {
    case 'image':return '1 张图片';
    case 'animate':return '1 段视频 · 5 秒';
    case 'product':return (hasAsset?'商品图':'生成 1 张首帧')+' → 1 段视频 + 2 段续拍 → 15 秒成片';
    case 'story':return '3 张分镜图 → 3 段视频 → 15 秒成片';
  }
}

export function insertTemplate(project:CanvasProject,input:TemplateInput,imageModel:string,videoModel:string):CanvasProject {
  const {id,ratio,asset}=input;
  const definition=templates.find(item=>item.id===id);
  const text=input.subject.trim();
  if (!definition || !text || text.length>3600) throw Error('请输入 1–3600 字的创作描述。');
  if (id==='animate' && !asset) throw Error('请先选择首帧图片。');
  const nodes:CanvasNode[]=[];
  const edges:CanvasProject['edges']=[];
  const group={id:canvasId(),name:definition.title};
  const left=project.nodes.reduce((x,n)=>Math.max(x,n.position.x+(n.measured?.width || 360)+140),0);
  function add(type:CanvasNode['type'],data:CanvasNodeData,column:number,y=0) {
    const key=canvasId();
    nodes.push({id:key,type,position:{x:left+column*480,y},selected:true,
      data:{...data,group},dragHandle:'.mov-canvas-card > header'});
    return key;
  }
  function connect(source:string,target:string,targetHandle:string) {
    const sourceHandle=targetHandle==='prompt'?'text':['previous','clip'].includes(targetHandle)?'video':'image';
    edges.push({id:canvasId(),source,target,sourceHandle,targetHandle});
  }
  const shared=add('prompt',{text},0,id==='story'?880:0);
  function still(prompt:string,y=0) {
    const key=add('image-generation',{config:{prompt,ratio,model:imageModel,quality:'preview'}},1,y);
    connect(shared,key,'prompt');
    return key;
  }
  function motion(source:string,prompt:string,column:number,y=0,extend=false) {
    const video={...videoDefaults(videoModel),ratio,prompt,duration:5};
    const key=add(extend?'video-extend':'video-generation',{video},column,y);
    connect(shared,key,'prompt');
    connect(source,key,extend?'previous':'first');
    return key;
  }
  if (id==='image') {
    still('突出主体，构图清晰，注意光影层次和材质细节。');
  } else if (id==='story') {
    const board=add('storyboard',{},2,2640);
    const cut=add('video-merge',{},3,880);
    const scenes=[
      ['远景交代环境、时间与空间层次。','平稳横移，逐渐揭示主体。'],
      ['中景呈现主体与周围环境的关系，延续上镜色调。','缓慢跟随主体，保留自然环境声。'],
      ['特写捕捉主体最有辨识度的细节，浅景深。','缓慢推近，最后一秒定格收尾。'],
    ];
    scenes.forEach(([frame,action],i)=>{
      const key=still(frame,i*880);
      connect(key,board,'shot');
      connect(motion(key,action,2,i*880),cut,'clip');
    });
  } else {
    const frame=asset?add('image-asset',{asset},1):still('商品完整入画，保留真实外观和比例，背景整洁。');
    if (id==='animate') motion(frame,'从首帧自然起动，保持主体外观一致，避免突变。',2);
    else {
      const first=motion(frame,'开场展示商品全貌，镜头轻微环绕，保持商品外观与包装一致。',2);
      const detail=motion(first,'延续上一镜运动方向，推近至商品材质细节，不添加未经说明的功效或文字。',3,0,true);
      const end=motion(detail,'镜头缓慢拉回，商品居中，光线保持一致，结尾稳定停留一秒。',4,0,true);
      const cut=add('video-merge',{},5);
      for (const clip of [first,detail,end]) connect(clip,cut,'clip');
    }
  }
  return {...project,nodes:[...project.nodes.map(n=>n.selected?{...n,selected:false}:n),...nodes],
    edges:[...project.edges.map(e=>e.selected?{...e,selected:false}:e),...edges]};
}
