import type { CustomInput, CustomTemplate } from './custom-templates.js';
import { readPlan, type Plan } from './ai-plan.js';

export function compilePlan(input:Plan,imageModel:string,videoModel:string,framesOnly=false):CustomInput {
  const {mode,ratio,shots,title,style}=readPlan(input);
  const storyboardOnly=mode==='story' && framesOnly;
  const template:CustomTemplate={format:'metaontic.canvas',version:1,name:title,nodes:[],edges:[]};
  const {nodes,edges}=template;
  const multi=shots.length>1;
  const middle=mode==='story'?(shots.length-1)*440:0;
  nodes.push({type:'prompt',data:{text:style},x:0,y:middle});
  const videos:number[]=[];
  const frames:number[]=[];
  for (const [i,shot] of shots.entries()) {
    const extend=mode==='continuous' && i>0;
    const y=mode==='story'?i*880:0;
    if (!extend) {
      const index=nodes.length;
      nodes.push({type:'image-generation',x:480,y,data:{config:{
        model:imageModel,quality:'preview',ratio,prompt:shot.frame,
      }}});
      edges.push({from:0,to:index,port:'prompt'});
      frames.push(index);
    }
    if (mode==='image' || storyboardOnly) continue;
    const to=nodes.length;
    nodes.push({type:extend?'video-extend':'video-generation',x:960+(extend?i*480:0),y,data:{video:{
      model:videoModel,ratio,prompt:shot.motion,duration:5,resolution:'720p',generateAudio:true,
    }}});
    edges.push({from:0,to,port:'prompt'},{from:extend?videos[i-1]:frames[i],to,port:extend?'previous':'first'});
    videos.push(to);
  }
  if (mode==='story' && (multi || storyboardOnly)) {
    const to=nodes.length;
    nodes.push({type:'storyboard',x:960,y:storyboardOnly?middle:shots.length*880,data:{}});
    frames.forEach((from,i)=>edges.push({from,to,port:'shot',seconds:5,note:shots[i].motion}));
  }
  if (videos.length>1) {
    const to=nodes.length;
    nodes.push({type:'video-merge',x:mode==='story'?1440:960+shots.length*480,y:middle,data:{}});
    videos.forEach(from=>edges.push({from,to,port:'clip'}));
  }
  return {template,images:[]};
}
