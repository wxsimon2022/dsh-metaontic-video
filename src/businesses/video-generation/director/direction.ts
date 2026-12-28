// Advice for the author, never injected as new facts into an approved take.
const genres = [
  ['电影预告片',/电影预告片|先导片|film trailer/i,'先抛出未解问题，再逐步提高风险，最后留下悬念。不要提前泄露结局。'],
  ['旅行日志',/vlog|旅行日志|旅行日记/i,'保持行进方向，以第一视角细节串起出发、途中发现和抵达。'],
  ['喜剧',/喜剧|搞笑|段子|反转|COMEDY/i,'先让观众相信一个预期，用动作或一句原话推翻它。笑点前让出半拍，笑点后看听者反应，不用旁白解释。'],
  ['真人口播',/口播|出镜讲解|talking.?head/i,'先给观看理由，视线落镜头，换气时自然移开再回来。手势只强调关键词，景别稳定，不切断一句话。'],
  ['音乐影像',/\bMV\b|音乐短片|music.video/i,'按已有节拍或歌词段落安排动作落点，同一意象在段落间变化。不猜 BPM，不虚构已有音轨。'],
  ['商品广告',/带货|广告|商品|电商|COMMERCIAL|PRODUCT/i,'从使用难点切入，展示一次真实操作及可见结果。包装方向与手持位置一致，反光避开文字，不增加功效。'],
  ['美食',/美食|烹饪|菜谱|探店|FOOD/i,'抓住质地改变的瞬间，侧逆光分离蒸汽和轮廓，近景与环境交代搭配，接触声跟随动作。'],
  ['乡村纪实',/乡村|瓜农|农村|农忙|田间|乡土|rural_documentary/i,'以劳动细节带出地方，机位停在动作发生处，让风、衣物、工具回应动作。保留自然肤色与现场声，不安排摆拍。'],
  ['城市宣传',/城市|地标|文旅|宣传片|PROMOTIONAL/i,'用一条空间线索串起地标与人的日常；先交代方向，再以同向动作或相似形状转场，结尾回收开场细节。'],
  ['旅行风景',/风景|风光|旅行|旅游|航拍|山水|TRAVEL|SCENERY/i,'前景引入尺度，中景给运动，远景留地平线。光线或天气推动时间，不强加人物和解说。'],
  ['情感故事',/亲情|情感|思念|重逢|离别|爱情|EMOTIONAL/i,'用旧物或未完成的动作承载情绪，把关键停顿留给反应，不用台词重复解释表情。'],
  ['剧情短剧',/短剧|剧情|对白|对话|DRAMA|FICTION/i,'明确谁想得到什么、谁在阻止。先建立人物站位与视线轴，再按说话和反应切换，结尾留下可见变化。'],
  ['观察记录',/纪录|DOCUMENTARY/i,'跟随真实事件推进，从环境找到细节再回到结果。只记录可见事实，避免为戏剧性编造冲突。'],
] as const;

export function direction(idea:string, kind='', role='quick', scenery=false, detailed=false) {
  const explicit=genres.find(([,re])=>re.test(kind));
  const detail=genres.find(([,re])=>re.test(idea));
  const moreSpecific=(explicit?.[0]==='剧情短剧' && ['喜剧','情感故事'].includes(detail?.[0] || ''))
    || (explicit?.[0]==='观察记录' && detail?.[0]==='乡村纪实');
  const strategy=moreSpecific ? detail : explicit || detail;
  const label=strategy?.[0] || '自由创作';
  const premise=strategy?.[2] || '围绕一个可见变化开场，过程给出原因，结尾留给结果。';
  const shot='每镜一个主要变化。写明入镜状态、动作触发、结束位置。景别服务信息，机位只选一个主运动并给出停点。交代主光方向、明暗层次和材质，不堆设备参数。';
  const acting=scenery?'空镜只写环境中的运动，不补人物或表演。':'有人物才写视线落点、重心和动作反馈；交接先托稳再松手，听者反应不抢词。';
  const sound='有声时让声源与动作同步，保留换气和反应时间；无声不补声音。跨镜承接方向、道具归属、光源和声场。';
  const scene='明确空间方向、光源和道具初始位置，分别记录可变状态。';
  const checklist='按创意、因果、镜头、'+(scenery?'':'表演、')+'摄影、连续性、声音、可执行性核对。';
  const audit=checklist+'只标问题镜号与证据，区分缺少描述和实际错误。';
  const constrained=/固定机位|固定镜头|锁定机位|不运镜|一镜到底|不切镜|单镜头|static camera|one take|single shot/i.test(idea);
  const camera=constrained
    ?'镜头约束优先：固定机位只安排画内运动，一镜到底时只用连续走位、景深与焦点变化承接情绪，忽略冲突的切镜建议。'
    :scenery?'远景先交代地形与日照方向，长焦压缩远近层次，留自然运动作切点。':
    /对话|短剧|对白/.test(idea+kind)?'建立双人位置后在180度轴线同侧拍正反打，50mm中近景保留视线空间。先说话再切听者反应，标明持物手、道具归属和下镜起始姿态。':
    /商品|产品|美食/.test(idea+kind)?'先交代产品比例，再用85mm近摄和侧逆光展示材质，操作动作中切细节，保持包装方向。':
    '根据空间用广角交代前后景、标准焦段跟随动作或长焦收取细节。主光、轮廓光和色温服从现场，逆光时保留主体层次。';
  const continuity=detailed
    ? scene+(scenery?'':'核对各角色外观、服装、站位和说话人，跨镜只改变剧情要求变化的部分。')
      +'交稿前内部自检，不输出检查过程。'+checklist
    : '';
  const rules:Record<string,string>={
    creative:premise,screenwriter:premise+acting,character:acting,scene,
    storyboard:shot+acting+sound,reviewer:audit,
    'prompt-engineer':'用主体与起始构图、动作变化、机位与落点、光线、声音的顺序写当前镜头。逐字保留台词、说话人和约束，删除策划解释及重复修饰，禁止把审核意见写进画面。'+sound,
    director:premise+audit,quick:premise+shot+acting+sound+continuity,
  };
  return '【导演建议 · '+label+'】仅在符合原需求时采用，已确认的事实、风格、声音和对白优先。'+(rules[role] || premise)+(constrained?'':cinematography(label,role))+(['quick','storyboard','director'].includes(role)?camera:'');
}

export interface Take {
  id:string; visual:string; camera?:string; sound?:string; seconds:number; spoken?:string; hasPeople?:boolean;
}
// Normalize the eight relative weights over applicable dimensions.
const criteria=[
  ['创意与吸引力',15,'以一个具体变化、问题或独特细节开场'],
  ['叙事逻辑',15,'补充动作触发和可见结果，删除重复事件'],
  ['镜头表现力',15,'给出景别与视点，选择一种有目的的运镜或固定机位'],
  ['人物表演',15,'补充视线、动作反馈或听者反应'],
  ['摄影与视觉',10,'明确主光方向、材质或空间层次'],
  ['动作连续性',10,'交代起止位置、运动方向或道具归属'],
  ['声音与对白',5,'交代声源或静音意图，核对对白时长'],
  ['执行可行性',5,'简化短镜头并行动作，核对时长和运镜冲突'],
] as const;
// Evidence coverage is a planning hint, never a signal to approve, bill or submit.
export function reviewTakes(takes:Take[],scenery=false) {
  if (!takes.length) return null;
  const seen=new Set<string>();
  const samples=takes.map((t,i)=>{
    const v=t.visual.trim(), c=t.camera || '', all=v+' '+c;
    const spoken=/^(?:无|无对白|无台词|无声|静音|[-—/]+)?$/.test(t.spoken?.trim() || '')?'':t.spoken;
    const people=!scenery && (t.hasPeople || !!spoken || /人物|男|女|他|她|孩子|老人|农人|瓜农|演员|顾客|母亲|父亲|青年|主角|人群|角色/.test(v));
    const duplicate=seen.has(v);
    seen.add(v);
    const cameraConflict=/固定机位|锁定机位/.test(c) && /推进|拉远|环绕|跟拍/.test(c);
    const checks=[
      i===0 ? /突然|露出|响起|打破|冲入|悬|裂开|滑落|划过|掀开|掠过|打开|[？?]|特写|微距/.test(all) : null,
      !duplicate && /从|到|后|前|随|才|变|渐|停|落|结果|转|接|消失|露出|出现|带出/.test(v),
      /全景|远景|中景|近景|特写|微距|俯|仰|平视|固定|跟拍|横移|推近|航拍|长镜头/.test(all),
      people ? /视线|目光|望|抬眼|看|皱眉|停顿|回头|吸气|呼吸|微笑|转身|重心|点头|手指/.test(v) : null,
      /光|影|亮|暗|前景|景深|纹理|质地|反射|色温|明暗|曝光/.test(all),
      /向左|向右|左侧|右侧|停在|保持|承接|接住|松手|沿着|落在|延续|从.+到|原位|不动/.test(v),
      !!t.sound?.trim() || !!spoken || /静音|无声|环境声|风声|脚步声|对白|音效/.test(v),
      t.seconds>0 && !cameraConflict && !(t.seconds<=5 && (v.match(/同时|一边|随后|接着/g)||[]).length>=2)
        && (spoken?.replace(/[\s，。！？、]/g,'').length || 0)<=t.seconds*6,
    ];
    return {id:t.id,checks};
  });
  const dimensions=criteria.map(([name,weight,advice],index)=>{
    const applicable=samples.filter(s=>s.checks[index]!==null);
    const gaps=applicable.filter(s=>!s.checks[index]);
    return {name,weight:applicable.length?weight:0,coverage:applicable.length?1-gaps.length/applicable.length:0,
      targets:gaps.slice(0,6).map(s=>s.id),advice};
  });
  const score=Math.round(100*dimensions.reduce((n,d)=>n+d.weight*d.coverage,0)/dimensions.reduce((n,d)=>n+d.weight,0));
  const sequence=takes.flatMap(t=>{
    const shots=cameraSequence(t.visual);
    const first=cues(t.camera || '');
    shots[0]=shots[0].map((v,k)=>v || first[k]);
    return shots;
  });
  const motionNote=repeatedMoves(sequence);
  const joins:string[]=[];
  for(let i=1;i<takes.length;i++) {
    const left=takes[i-1],right=takes[i];
    const a=left.visual,b=right.visual;
    for(const [first,second,label] of [['左手','右手','持物手'],['向左','向右','运动方向'],['左侧光','右侧光','主光方向']]) {
      if((a.includes(first)&&!a.includes(second)&&b.includes(second)&&!b.includes(first))||
        (a.includes(second)&&!a.includes(first)&&b.includes(first)&&!b.includes(second)))
        joins.push(left.id+'→'+right.id+' '+label+'变化，复核动作或转场依据。');
    }
  }
  const action=motionNote?'核对重复运镜':score<80?'重构问题镜头':score<90?'局部优化':'进入人工复核';
  const gaps=dimensions.filter(d=>d.targets.length).map(d=>d.name+'（'+d.targets.join('、')+'）'+d.advice);
  return {score,action,dimensions,motionNote,summary:motionNote+joins.slice(0,4).join('')+'分镜描述覆盖度 '+score+'/100，建议'+action+'。仅为规则提示，不代表成片质量或审批。'+gaps.join('；')};
}


// Use the same evidence checks before professional review, without changing the approved specification.
export function reviewShots(shots:any[], prompts:any[] = []) {
  if (!Array.isArray(shots) || !Array.isArray(prompts)) return null;
  const byId = new Map(prompts.map(p => [p.shot_id, p.prompt]));
  const review=reviewTakes(shots.map(s => ({
    id:s.shot_id, seconds:(s.end_ms-s.start_ms)/1000,
    visual:[s.subject_action,s.action,s.description,byId.get(s.shot_id)].filter(v=>typeof v==='string').join(' '),
    camera:[s.shot_size,s.camera_angle,s.camera_movement].filter(Boolean).join(' '),
    hasPeople:!!s.character_ids?.length,
    sound:typeof s.sound==='string' ? s.sound : s.audio?.mode,
  })));
  if (review && prompts.length) {
    const notes=transferNotes(shots.map(s=>({
      visual:[s.subject_action,s.action,s.description].filter(Boolean).join(' '),
      camera:[s.shot_size,s.camera_angle,s.camera_movement].filter(Boolean).join(' '),
    })), shots.map(s=>String(byId.get(s.shot_id) || '')));
    review.summary+=notes.map(n=>n.replace(/第(\d+)段第1镜/,(_,i)=>String(shots[Number(i)-1].shot_id))).join('');
  }
  return review;
}

// These checks describe the text. They never rewrite an approved prompt or infer creative merit.
const lensProfiles:Record<string,string>={
  '喜剧':'双人中景先建立误会，包袱落地再看听者；用停机留出反应，不在笑点中途换轴。',
  '真人口播':'平视稳定中近景，焦点留在眼睛，背景压低对比。只在完整语义结束后插入相关实物细节。',
  '音乐影像':'按已有节奏组织动静，形状或运动方向接下一镜，副段回收同一视觉母题。',
  '商品广告':'用侧逆光勾出轮廓，微距呈现接触点，焦点从操作位置转到结果，保留包装方向。',
  '美食':'侧光显质地，低机位见热气或汁液；从环境切到关键手部动作，用接触声接切。',
  '乡村纪实':'自然侧光保留肤色，贴近劳动高度，用前景遮挡揭示手上细节，保留现场声桥。',
  '城市宣传':'借近处门框或道路形成引导线，由局部揭示空间尺度，用同向运动接地标和生活细节。',
  '旅行风景':'广角前景作尺度参照，侧移产生视差，地平线稳定；必要时以长焦压缩远处层次。',
  '情感故事':'利用负空间留出视线方向，浅景深从旧物转到眼神，情绪落点停机，给沉默时间。',
  '剧情短剧':'先交代双方站位，过肩正反打守住180度轴线，视线匹配；按情绪选择听者反应或道具插入。',
  '观察记录':'保持观察距离，主体离开构图时再跟随，动作匹配剪辑，现场声可先于画面进入。',
};

export const directorRubric='导演判断与描述覆盖度分开。逐项依据可见动作和镜号评估：创意与记忆点10、故事情绪10、景别组合15、运镜动机15、构图空间10、光影色彩10、人物表演10、剪辑连续性10、声音对白5、执行可行性5。不适用项剔除后按比例折算百分制，证据不足不打总分。优先指出最影响观感的一处和可直接替换的拍法；仅在原审核格式允许时呈现，禁止把分数写进脚本或执行词。';

function cinematography(label:string,role:string) {
  const style=lensProfiles[label] || '以主体与环境的关系决定距离，给动作方向留出空间。';
  const visual='统一主光方向、冷暖关系和曝光重点。按需要选广角纵深或长焦压缩，用前景、主体、背景分层，明确焦点落在何处。';
  const move='先决定观众要发现什么。移动镜头写出起幅和机位高度、触发动作、相对主体的路径、速度变化、揭示内容和停幅。固定机位让人物、光影或焦点变化推动画面。';
  const cut='一个生成段可有多个叙事镜头，不为凑数切镜。按信息变化安排建立、细节、反应或空间揭示。切点靠动作、视线、形状或声音接续，保持轴线。连续同向推进需有动机。固定拍摄、一镜到底和用户指定节奏优先。';
  if(role==='reviewer') return directorRubric;
  if(role==='prompt-engineer') return '逐镜核对并保留已审景别、机位、焦点、光向、运动路径、停幅与接点。用可见变化表达动机，不带评语。';
  if(role==='scene') return visual;
  if(role==='creative'||role==='director') return style;
  return role==='quick'||role==='storyboard' ? style+visual+move+cut : '';
}

const cuePatterns=[
  /大特写|特写|微距|中近景|近景|中全景|中景|大全景|全景|大远景|远景/,
  /平视|过肩|仰视|俯视|仰拍|俯拍|贴地|低机位|高机位|航拍|主观/,
  /固定机位|固定镜头|锁定机位|固定|推进|推近|推镜|拉远|后拉|横移|侧移|环绕|跟拍|跟随|摇镜|升起|下降/,
  /逆光|侧光|顶光|柔光|轮廓光|窗光|自然光/,
  /前景|引导线|留白|负空间|框架构图|三分法|对称构图/,
  /转焦|移焦|焦点|对焦|景深/,
  /向左横移|向右横移|从左向右|从右向左|由左向右|由右向左/,
  /减速停稳|停稳|停幅|停在|停住/,
];
const aliases:Record<string,string>={
  推近:'推进',推镜:'推进',后拉:'拉远',侧移:'横移',固定机位:'固定',固定镜头:'固定',锁定机位:'固定',跟随:'跟拍',
  仰视:'仰拍',俯视:'俯拍',移焦:'转焦',由左向右:'从左向右',由右向左:'从右向左',
  减速停稳:'停稳',停住:'停稳',
};

function cues(body:string) {
  const clean=body.replace(/(?:不要|禁止|避免|取消|不做|不再|不)[^，。；、\n]{0,6}(?:推进|推近|横移|跟拍|环绕)/g,'');
  return cuePatterns.map(re=>{
    const word=clean.match(re)?.[0] || '';
    return aliases[word] || word;
  });
}

export function cameraSequence(text:string) {
  const clean=text.replace(/\{[^{}]*\}|“[^”]*”|「[^」]*」|〖[^〗]*〗|"[^"]*"/g,'');
  const ranges=[...clean.matchAll(/\[\d+\s*[-–]\s*\d+ms\]/g)];
  const markers=ranges.length ? ranges : [...clean.matchAll(/(?:镜头\s*[一二三四五六七八九十\d]+|第[一二三四五六七八九十\d]+镜)(?=\s|[（(:：、，.。】]|$)/g)];
  if (!markers.length) {
    const lines=clean.split(/[\n；。]+/).map(cues).filter(s=>s[0] && s[2]);
    return lines.length>=3 ? lines : [cues(clean)];
  }
  return markers.map((m,i)=>cues(clean.slice(i===0 ? 0 : m.index!+m[0].length,markers[i+1]?.index)));
}

export function repeatedMoves(sequence:string[][]) {
  const start=sequence.findIndex(([, ,move],i)=>i>=2 && move && move!=='固定' &&
    sequence[i-1][2]===move && sequence[i-2][2]===move);
  if (start<0) return '';
  const [size,angle,move]=sequence[start];
  const same=size && angle && sequence.slice(start-2,start).every(s=>s[0]===size && s[1]===angle);
  return '第'+(start-1)+'至'+(start+1)+'镜连续'+move+(same?'，景别和视角也相同':'')+'。核对是否刻意重复；可让中间一镜停稳观察细节，末镜再揭示新关系。';
}

export function transferNotes(rows:{visual:string;camera:string}[],prompts:string[]) {
  const notes:string[]=[];
  for (const [i,row] of rows.entries()) {
    const source=cameraSequence(row.visual);
    const first=cues(row.camera);
    source[0]=source[0].map((v,k)=>v || first[k]);
    const target=cameraSequence(prompts[i] || '');
    if (target.length!==source.length) {
      notes.push('第'+(i+1)+'段分镜标记有'+source.length+'镜，执行词识别到'+target.length+'镜，核对切点。');
      continue;
    }
    source.forEach((shot,j)=>{
      const missing=shot.filter((v,k)=>v && v!==target[j][k]);
      if(missing.length) notes.push('第'+(i+1)+'段第'+(j+1)+'镜请核对执行词是否保留'+missing.join('、')+'。');
    });
  }
  return notes.slice(0,5);
}
