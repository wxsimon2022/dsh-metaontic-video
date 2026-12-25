// Advice for the author, never injected as new facts into an approved take.
const genres = [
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

export function direction(idea:string, kind='', role='quick', scenery=false) {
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
  const audit='按创意、因果、镜头、表演、摄影、连续性、声音、可执行性核对。只标问题镜号与证据，区分缺少描述和实际错误。';
  const rules:Record<string,string>={
    creative:premise,screenwriter:premise+acting,character:acting,scene:'明确空间方向、光源和道具初始位置，分别记录可变状态。',
    storyboard:shot+acting+sound,reviewer:audit,
    'prompt-engineer':'用主体与起始构图、动作变化、机位与落点、光线、声音的顺序写当前镜头。逐字保留台词、说话人和约束，删除策划解释及重复修饰，禁止把审核意见写进画面。'+sound,
    director:premise+audit,quick:premise+shot+acting+sound,
  };
  return '【导演建议 · '+label+'】仅在符合原需求时采用，已确认的事实、风格、声音和对白优先。'+(rules[role] || premise);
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
  const action=score<80?'重构问题镜头':score<90?'局部优化':'进入人工复核';
  const gaps=dimensions.filter(d=>d.targets.length).map(d=>d.name+'（'+d.targets.join('、')+'）'+d.advice);
  return {score,action,dimensions,summary:'分镜描述覆盖度 '+score+'/100，建议'+action+'。仅为规则提示，不代表成片质量或审批。'+gaps.join('；')};
}


// Use the same evidence checks before professional review, without changing the approved specification.
export function reviewShots(shots:any[], prompts:any[] = []) {
  if (!Array.isArray(shots) || !Array.isArray(prompts)) return null;
  const byId = new Map(prompts.map(p => [p.shot_id, p.prompt]));
  return reviewTakes(shots.map(s => ({
    id:s.shot_id, seconds:(s.end_ms-s.start_ms)/1000,
    visual:[s.subject_action,s.action,s.description,byId.get(s.shot_id)].filter(v=>typeof v==='string').join(' '),
    camera:[s.shot_size,s.camera_movement].filter(Boolean).join(' '),
    hasPeople:!!s.character_ids?.length,
    sound:typeof s.sound==='string' ? s.sound : s.audio?.mode,
  })));
}
