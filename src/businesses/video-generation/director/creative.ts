import { coverage, rhythms, detectPreset, hasTimeline } from './coverage.js';

export type Brief = {idea:string; seconds:number; ratio:string; kind?:string; scenery?:boolean; style?:string};
export const concepts = ['contrast','trace','return','reaction','detail','original'] as const;
type Concept = typeof concepts[number];

// A proposal has no authority over the screenplay or the generation request.
const material = [
  [/蜜瓜|白兰瓜|西瓜|果肉|梨|桃|柑橘/, '果皮纹路', '切面上将落未落的汁液', '果皮的弧线'],
  [/茶|咖啡|饮料/, '杯沿', '液面映出的倒影', '水纹'],
  [/海边|海浪|湖|河流/, '岸线', '水面被风分开的反光', '水边的轮廓'],
  [/沙丘|沙漠|戈壁/, '沙脊', '逆光里移动的细沙', '沙纹'],
  [/街|城市|建筑|古镇/, '建筑边缘', '光从街角移向远处的亮面', '街巷的消失点'],
  [/金属|汽车|手表|机械/, '高光边线', '沿曲面移动的窄光带', '金属接缝'],
  [/雨|水滴/, '一滴水的边缘', '水滴里倒置的景物', '反光的轮廓'],
] as const;

export function pitch(brief:Brief, choice?:string) {
  const {seconds,ratio}=brief;
  const idea=[brief.idea,brief.style].filter(Boolean).join(' ')
    .replace(/(?:不要|避免|禁止|取消|不采用|不用)(?:固定机位|固定镜头|一镜到底|空镜|黑白|微距|逆光|广角)/g,'');
  const genre=detectPreset(idea,brief.kind)||'other';
  const authored=hasTimeline(brief.idea)||/严格按原稿|不改分镜|照原脚本/.test(brief.idea);
  const fixed=/固定机位|固定镜头|锁定机位|不运镜|static camera|locked.off/i.test(idea);
  const continuous=/一镜到底|不切镜|单镜头|one take|single shot/i.test(idea);
  const empty=brief.scenery||/空镜|无人出镜|不出现人物|纯产品|no people/i.test(idea);
  const actor=!empty && (/人物|父亲|母亲|老人|孩子|男女|演员|对话|讲述者/.test(idea)||['drama','comedy','presenter'].includes(genre));
  const product=genre==='product'||/商品|产品|广告/i.test(brief.kind||'');
  const fact=genre==='documentary'||/纪实|实拍|真实记录/.test(idea);
  const motif=material.find(([pattern])=>pattern.test(idea));
  const [,edge,detail,line]=motif||[null,'主体的局部轮廓','动作造成的可见变化','原场景的形状或色块'];
  const hero=/不切开|完整果实|不切瓜|不展示切面/.test(idea)?'完整外轮廓上的光影变化':detail;
  const dry=/沙漠|干旱|戈壁|干裂/.test(idea)&&/瓜|水|果/.test(idea);
  const emotional=/故乡|思念|亲情|回家|告别|重逢|温暖/.test(idea);
  const fast=/快节奏|强烈|爆发|反转/.test(idea);
  const options: {id:Concept;title:string;opening:string;turn:string;ending:string;fit:number;cost:number}[]=[];
  const add=(id:Concept,title:string,opening:string,turn:string,ending:string,fit:number,cost:number)=>
    options.push({id,title,opening,turn,ending,fit,cost});
  if(authored) add('original','沿用原分镜','沿用原起幅','保留原动作顺序与时码','沿用原收幅',5,1);
  else {
    add('contrast','反差揭示',dry?'干燥表面先占满画面':'让'+edge+'遮住整体信息',
      dry?'用相同形状承接干湿两种质感':'让光或动作揭开被遮住的关系','停在'+hero+'，揭晓主体',dry?5:product||fast?4:2,3);
    add('trace','沿线发现','从'+line+'进入','沿同一方向串起近处细节和远处来源','回到起点的方向，让观众看清整体关系',
      genre==='city'||genre==='vlog'||fact?5:2,2);
    add('return','首尾回环','留下一个未完成的画面，记住'+edge,'让同一个细节在事件中改变含义','回到同一构图，只改变一个可见状态',
      emotional?5:genre==='drama'?4:3,2);
    add('detail','微观观察','先看清'+edge,'等到'+hero+'发生','保留变化后的痕迹，不再解释',
      product||fact||seconds<8?5:motif?3:2,1);
    if(actor) add('reaction','反应先行','先看原有人物的细微反应','随后让引发反应的原因进入观众视野',
      genre==='comedy'?'笑点后留半拍，不解释':'停在反应后的选择',genre==='comedy'||genre==='drama'?5:4,2);
  }
  const ranked=options.map(o=>{
    const original=o.id==='original';
    const scores={
      relevance:o.fit,
      distinction:original?5:dry&&o.id==='contrast'?5:o.id==='return'||o.id==='reaction'?4:motif?3:2,
      visual:motif&&['contrast','detail','trace'].includes(o.id)?5:o.id==='reaction'?4:3,
      emotion:emotional&&['reaction','return'].includes(o.id)?5:o.id==='reaction'?4:3,
      shareability:dry&&o.id==='contrast'||fast&&o.id==='reaction'||emotional&&o.id==='return'?5:motif||o.id==='reaction'?4:3,
      feasibility:Math.max(1,5-(o.cost>1&&seconds<8?2:0)-(continuous&&o.id==='return'?2:0)-(fixed&&o.id==='trace'?2:0)),
    };
    return {id:o.id,title:o.title,opening:o.opening,turn:o.turn,ending:o.ending,scores,total:scores.relevance*3+scores.distinction+scores.visual+scores.emotion+scores.shareability+scores.feasibility*2};
  }).sort((a,b)=>b.total-a.total);
  const selected=ranked.find(o=>o.id===choice)||ranked[0];
  const lighting=idea.match(/(?:自然光|顶光|正面光|侧逆光|逆光|烛光|柔光|硬光|顺光)/)?.[0];
  const optics=idea.match(/(?:\d+(?:\.\d+)?\s*mm|长焦|微距|广角|鱼眼)/i)?.[0];
  const light=lighting?'沿用'+lighting+'，跨镜保持方向和阴影一致':fact?'沿用现场主光与真实色温，保住暗部纹理':
    product?'窄侧逆光勾边，正面柔补，避开商标眩光':
    actor?'侧前柔光保留眼神，背景压低一档':'侧光分层，保留亮部色彩和阴影细节';
  const palette=/黑白|单色/.test(idea)?'以明度分离主体，不加彩色':
    dry?'低饱和砂土色衬清透亮面':/夜|霓虹/.test(idea)?'让已有环境光形成冷暖层次，保留夜色':
    '从已有场景取主色，以主体原色作唯一强调';
  const composition=ratio==='9:16'?'竖屏沿纵深组织动作，关键动作留在中轴安全区':
    ratio==='16:9'?'横屏给运动方向和视线留空间，前景引导到主体':'沿主体方向留白';
  const lens=optics?'维持'+optics+'的透视关系'+(fixed?'，固定机位':continuous?'，连续拍摄':''):fixed?'固定机位与焦段，靠画内关系变化':continuous?'同一支镜头连续跟随或移焦，不切镜':
    product?'微距看纹理，中焦还原比例':actor?'中焦保留表情与反应，避免广角贴脸':'广角交代纵深，中长焦分离细节';
  const visual={...(brief.style?{style:brief.style}:{}),palette,light,composition,lens,
    focus:/深景深|全景深|全焦/.test(idea)?'前中后景均清晰，靠明暗分离层次':actor?'焦点跟随视线与动作落点':'前景留出通道，焦点落在变化处，背景简化',
    transition:continuous?'以画内变化衔接，不切镜':actor?'在原动作或视线落点接下一镜':'用'+line+'的位置和方向连接下一镜',
    signature:authored?'沿用原稿的核心画面':dry&&selected.id==='contrast'?'在干燥纹理相同位置揭出'+hero:selected.turn};
  const indices=seconds<3?[4]:seconds<8?[0,4]:seconds<12?[0,2,4]:[0,1,2,3,4];
  const beats=[selected.opening,'交代变化前的关系','给出触发原因',selected.turn,selected.ending];
  const genreBeats=coverage(idea,seconds,{kind:brief.kind,scenery:empty});
  const cuts=indices.length===2?[0,.42,1]:indices.map(id=>rhythms[genre][id]).concat(1);
  const pace=fast?['直入动作','压缩铺垫','加速','骤停','留住余波']:
    emotional?['保留空白','渐近','等待','停在反应','留白']:['建立悬念','展开','蓄势','揭示','停稳'];
  const rhythm=authored?[]:indices.map((id,i)=>({
    start:i?Math.round(seconds*cuts[i]):0,end:i===indices.length-1?seconds:Math.round(seconds*cuts[i+1]),
    pace:pace[id],staging:continuous?'':genreBeats[i]?.beat||'',
    purpose:indices.length===2&&i===1?selected.turn+'，'+selected.ending:
      indices.length===3&&i===1?selected.turn:beats[id],
  }));
  const reasons=[selected.scores.distinction>=4?'反差或回扣容易辨认':'',selected.scores.visual===5?'能落到具体材质和轮廓':'',
    selected.scores.emotion===5?'保留人物情绪落点':'',selected.scores.feasibility===5?'符合当前时长与机位限制':''].filter(Boolean);
  return {version:2,genre,ranked,selected,reasons:authored?['沿用用户原稿']:reasons,visual,rhythm,continuous,fixed,authored,empty,style:brief.style};
}

export function directorNotes(plan:ReturnType<typeof pitch>) {
  const {selected,ranked,visual,rhythm}=plan;
  return [
    '【导演系统 2.0】已确认的原稿、风格、参考图和分段优先。以下是可舍弃的构思，不能据此新增人物、场地、商品特性或台词。',
    plan.authored?'不重新分配原镜号、时码、运镜或对白。':
      '对照'+ranked.slice(0,3).map(o=>o.title+'（'+o.turn+'）').join('、')+'。以「'+selected.title+'」构思一版，逐镜落实为本题独有的具体物件和变化，删掉能套用到任意题材的空话。',
    plan.authored?'':'仅在本次写作内部，为各候选分别设想可拍的第一帧、触发事件与最后一帧。若换个主角仍完全成立，改用原素材的形状、行为或声音重写；只输出选定版本。',
    plan.authored?'逐镜核对原定焦点、光向、动作接点，原稿优先。':'【视觉导演】'+Object.values(visual).join('。')+'。保持光源方向、主体比例和材质，高潮画面只出现一次。',
    rhythm.length?'【导演节奏建议】以下为全片内部节拍，跨生成段承接，不改变分段行数。'+
      (plan.continuous?'全程一个镜头，拍点仅表示画内变化。':'')+rhythm.map(b=>b.start+'–'+b.end+'秒 '+[b.pace,b.purpose,b.staging].filter(Boolean).join('，')).join('；'):'',
    plan.empty?'仅用环境与物体展示变化，禁止补人物。':'',
  ].filter(Boolean).join('\n');
}
