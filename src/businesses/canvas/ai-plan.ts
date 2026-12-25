import type { VideoSettings } from './types.js';

export type PlanMode='image'|'story'|'continuous';
export interface PlanBrief {
  idea:string;
  mode:PlanMode|'auto';
  ratio:VideoSettings['ratio']|'auto';
  count:number;
}
export interface Plan {
  title:string;
  style:string;
  mode:PlanMode;
  ratio:VideoSettings['ratio'];
  shots:{frame:string;motion:string}[];
}

function required(value:unknown,max:number) {
  if (typeof value!=='string' || !value.trim() || value.length>max) throw Error('请检查文字是否为空或超出长度。');
  return value.trim();
}
export function readBrief(value:PlanBrief):PlanBrief {
  const {idea,mode,ratio,count}=value;
  if (!['auto','image','story','continuous'].includes(mode) || !['auto','16:9','9:16'].includes(ratio) ||
    !Number.isInteger(count) || count<0 || count>6 || (mode==='image' && count>1))
    throw Error('请检查画幅和镜头数。');
  return {idea:required(idea,3000),mode,ratio,count};
}

// The model provides text only. Never accept node IDs, commands, models or asset URLs as graph inputs.
export function readPlan(value:Plan,brief?:PlanBrief):Plan {
  const {mode,ratio,shots}=value;
  if (!['image','story','continuous'].includes(mode) || !['16:9','9:16'].includes(ratio) ||
    !Array.isArray(shots) || shots.length<1 || shots.length>6 || (mode==='image' && shots.length!==1))
    throw Error('方案需要包含 1–6 个镜头，单图只允许一个画面。');
  if (brief && ((brief.mode!=='auto' && mode!==brief.mode) || (brief.ratio!=='auto' && ratio!==brief.ratio) ||
    (brief.count && shots.length!==brief.count))) throw Error('方案不符合指定的创作类型、画幅或镜头数。');
  return {title:required(value.title,32),style:required(value.style,1000),mode,ratio,
    shots:shots.map((shot,i)=>({
      frame:mode==='continuous' && i>0?'':required(shot.frame,1800),
      motion:mode==='image'?'':required(shot.motion,2000),
    }))};
}

export function planSummary({mode,shots}:Plan) {
  if (mode==='image') return '生成 1 张图片';
  return [mode==='story'?shots.length+' 张分镜图':'1 张首帧',
    mode==='continuous' && shots.length>1?'1 段视频 + '+(shots.length-1)+' 段续拍':shots.length+' 段视频',
    (shots.length>1?'合并为 ':'')+shots.length*5+' 秒视频'].join(' → ');
}
