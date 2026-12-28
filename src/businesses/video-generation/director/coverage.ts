// Planning suggestions only. Never change the approved shot list, spoken lines or provider request.
export const presets = ['drama','product','documentary','presenter','city','comedy','trailer','vlog'] as const;
export type Preset=typeof presets[number];
const plans:Record<Preset,{match:RegExp;light:string;beats:string[];en:string[]}> = {
  city:{match:/城市宣传|文旅|地标|城市形象|city promo/i,light:'同一时段的天光和地理方向贯穿全片，不虚构地标',
    beats:['用道路或河流的走向交代地理位置','借前景遮挡进入街巷','近看地方风物的材质','顺着相同方向揭示代表性空间','回到开头的空间线索，留出余韵'],
    en:['Establish geography','Enter a street','Show local texture','Reveal a landmark','Return to the opening motif']},
  documentary:{match:/乡土|乡村|农村|纪录片|瓜农|documentary/i,light:'顺现场自然光曝光，保护皮肤和劳动痕迹，环境声不盖原话',
    beats:['用现场动作建立环境','跟随真实劳动的起点','近看手部与工具接触','等动作完成再收反应','让环境声和劳动结果收尾'],
    en:['Open on location','Follow the work','Detail the tools','Hold a reaction','Leave on an outcome']},
  drama:{match:/短剧|剧情|对话|对白|drama/i,light:'维持主光方向和人物轴线，正反打视线相对',
    beats:['交代双方距离和各自目标','让动作或台词引发冲突','用物件或表情揭示转折','切到听者的无声反应','给决定或后果留停顿'],
    en:['Establish positions','Trigger conflict','Reveal a turn','Hold the listener','Show the consequence']},
  product:{match:/商品|产品|广告|带货|电商|product|commercial/i,light:'侧逆光交代材质，保持包装文字方向，不编造价格、功效和评价',
    beats:['在真实场景建立使用需求','展示产品形态与比例','展示关键操作和材质细节','同角度呈现可验证的结果','完整呈现产品，定住识别面'],
    en:['Establish a need','Reveal the product','Show real use','Show a verified result','Hold the product']},
  presenter:{match:/口播|出镜讲解|数字人|talking[ -]head|presenter/i,light:'柔和主光保留眼神光，保持唇部无遮挡，不跨句切镜',
    beats:['注视镜头提出核心问题','用自然手势指向要点','分意群说明关键信息','换气后强调结论','句末收回手势，视线停稳'],
    en:['Open with a question','Gesture to the point','Explain clearly','Emphasize the answer','Hold eye contact']},
  comedy:{match:/搞笑|喜剧|段子|笑话|comedy/i,light:'保留双人关系和反应空间，不提前揭露笑点，不擅加笑声',
    beats:['建立一个可信的日常预期','强化误解但不揭底','留半拍等待回答','让关键动作或原话完成反转','停在听者反应，不解释笑点'],
    en:['Set up expectations','Build the misunderstanding','Pause','Land the reversal','Hold the reaction']},
  trailer:{match:/预告片|先导片|trailer/i,light:'延续主色和光源，用明暗及节奏递进，不泄露结局',
    beats:['用未解的视觉细节开场','交代世界和风险','缩短动作之间的间隔','在冲突峰值前突然停顿','回扣开场意象，保留悬念'],
    en:['Open a mystery','Establish stakes','Accelerate','Break at the peak','Leave a question']},
  vlog:{match:/vlog|旅行记录|旅行日记|旅行日志/i,light:'按行进方向保持空间关系，切换室内外时平稳过渡曝光',
    beats:['用出发动作交代行程','沿路线进入目的地','第一视角观察当地细节','以动作匹配完成空间转换','回望来路，留下环境声'],
    en:['Depart','Arrive','Notice a detail','Match an action','Look back']},
};

export function detectPreset(text:string,kind=''):Preset|undefined {
  const marked=text.match(/^【(?:创作模板|Template) · ([^】]+)】/m)?.[1];
  if(marked) {
    const selected=presets.find(id=>plans[id].match.test(marked));
    if(selected) return selected;
  }
  const order:Preset[]=['trailer','comedy','vlog','presenter','drama','documentary','product','city'];
  const content=text.replace(/(?:无|不要|没有|禁止)(?:口播|对白|对话)/g,'');
  return order.find(k=>plans[k].match.test(content)) || order.find(k=>plans[k].match.test(kind));
}

export function hasTimeline(idea:string) {
  return /\[\d+\s*[-–]\s*\d+ms\]|(?:镜头|第)\s*[一二三四五六七八九十0-9]+镜?\s*[：:]|(?:^|\n)\s*\d+(?:\.\d+)?(?:s|秒)?\s*[-–~至]\s*\d+(?:\.\d+)?(?:s|秒)/i.test(idea);
}

export const rhythms:Record<Preset|'other',number[]> = {
  product:[0,.13,.33,.60,.87,1], comedy:[0,.21,.42,.65,.80,1],
  documentary:[0,.24,.45,.68,.83,1], presenter:[0,.15,.38,.62,.85,1],
  city:[0,.14,.35,.54,.82,1], trailer:[0,.11,.35,.57,.90,1],
  drama:[0,.16,.36,.60,.79,1], vlog:[0,.12,.32,.55,.78,1], other:[0,.15,.34,.56,.84,1],
};

export function coverage(idea:string,seconds:number,options:{kind?:string;scenery?:boolean;english?:boolean;preset?:Preset}={}) {
  if(!Number.isFinite(seconds)||seconds<1||hasTimeline(idea)) return [];
  const key=options.preset||detectPreset(idea,options.kind);
  if(!key) return [];
  const silent=/静音|无声|关闭音频|no audio|silent/i.test(idea);
  const empty=options.scenery||/空镜|无人出镜|不出现人物|no people/i.test(idea);
  const solo=/一镜到底|不切镜|单镜头|one take|single shot/i.test(idea);
  const fixed=/固定机位|固定镜头|不运镜|锁定机位|locked.off|static camera/i.test(idea);
  const ids=solo||seconds<4?[2]:seconds<8?[0,4]:seconds<12?[0,2,4]:[0,1,2,3,4];
  const cuts=ids.length===5?rhythms[key]:ids.map((_,i)=>i/ids.length).concat(1);
  const en=options.english;
  const emptyBeats=en?['Establish space','Reveal depth','Inspect texture','Follow the light','Hold the environment']:
    ['建立空间','展示前后景层次','观察物体或自然纹理','捕捉光影变化','停在空景余韵'];
  const plan=plans[key];
  return ids.map((id,i)=>{
    const beat=empty?emptyBeats[id]:(en?plan.en:plan.beats)[id];
    const visual=silent && /声|台词|原话|说|回答|句末|Explain|answer/i.test(beat)
      ?(en?'Tell this beat visually':'以画面变化交代这一拍，保持静音'):beat;
    const start=Math.round(seconds*cuts[i]),end=Math.round(seconds*cuts[i+1]);
    const framing=key==='presenter'&&!empty?'平视中近景':id===0?'广角全景':id===2?'近景细节':id===4?'稳定收幅':'中景';
    const move=fixed||key==='presenter'?'锁定机位':id===1?'随主体变化缓移至信息出现':id===3?'顺视线或形状接点停稳':'以画内变化带动节奏';
    return {start,end,beat:visual,camera:framing+'，'+move};
  });
}

export function directorPlan(idea:string,kind:string,seconds:number,scenery=false,ratio='') {
  const key=detectPreset(idea,kind);
  if(!key||!Number.isFinite(seconds)||seconds<1) return '';
  // The author may already have a time-coded storyboard. Preserve it instead of imposing new cuts.
  if(hasTimeline(idea))
    return '沿用已给出的镜号、时码和对白。逐镜核对起幅、动作触发、运动终点与下一镜接点，不重新分配时间。';
  const shots=coverage(idea,seconds,{preset:key,scenery});
  const layout=ratio==='9:16'?'竖屏沿纵深组织动作，脸与关键物件避开边缘。':ratio==='16:9'?'横屏给运动方向和视线留空间。':'';
  const light=scenery||/空镜|无人出镜|不出现人物|no people/i.test(idea)?'只用环境和物体表现变化，保持主光方向':/静音|无声|关闭音频|no audio|silent/i.test(idea)?plans[key].light.replace('，环境声不盖原话',''):plans[key].light;
  return ['【导演节奏建议】服从原有分镜、镜头数、声音和角色限制，不改台词或分段边界。'+layout+light+'。',
    shots.length===1?'全程一个镜头，起幅交代初态，画内变化后停稳。':seconds>30?'以下为全片叙事阶段，阶段内按原分段规划镜头。':'按动作、情绪或视线变化衔接，允许合并节拍。',
    shots.map(s=>s.start+'–'+s.end+'秒 '+s.beat+'（'+s.camera+'）').join('；')].join('\n');
}

export function canvasBrief(subject:string,preset:Preset|undefined,seconds:number) {
  if(!preset||hasTimeline(subject)) return subject;
  const beats=coverage(subject,seconds,{preset});
  return [subject,...beats.map(s=>s.start+'–'+s.end+'秒 '+s.beat+'，'+s.camera)].filter(Boolean).join('\n');
}
