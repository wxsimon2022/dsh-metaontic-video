import { normalizeResolution } from '../config.js';
import { normalizeProjectRatio } from './project-spec.js';
import { ensureProjectDuration } from './duration-choice.js';
import { writeProject } from './project.repository.js';
import { dictionReview } from '../director/diction.js';
import { cameraSequence, repeatedMoves } from '../director/direction.js';

// Writing depth changes the script guidance, never the approval path.
function signals(idea: string) {
  const brief = idea.replace(/“[^”]*”|「[^」]*」|"[^"]*"|\{[^}]*\}/g, ' ');
  const text = brief.replace(/(?:不要|不用|无需|不需要|不做|避免|禁止)(?:使用|采用|切换到|走|做)?(?:多角色|群像|双主角|双人对话|两人对话|多场景|多幕|分章|分阶段审[批核]|独立终审|专业(?:创作|模式)|对白|对话|剧情)/g, ' ');
  const cast = /多角色|群像|双主角|双人对话|两人对话|多人(?:物|剧情)|多主角|[三四五六七八九十3-9](?:个|位)?(?:角色|主角)/.test(text);
  const scenes = /多场景|多个场景|跨场景|转场到|切换到另一(?:地点|场景|城市)|多地点|多幕|多条故事线|多线叙事/.test(text);
  const drama = /短剧|连续剧|剧情|故事|微电影/.test(text);
  return {cast, scenes, drama,
    complex: (cast && (scenes || drama)) || (scenes && drama) || /分章|多幕剧|多线叙事/.test(text),
    visual: /宣传片|纪录片|城市宣传|地域宣传|文旅|多机位/.test(text),
    dialogue: /对白|对话|反转|对谈|互怼|两人交谈/.test(text) || /[：:]\s*[“「{]/.test(idea)};
}

// Once prepared, a regular project always stays on its original approval path.
export function dialogueMode(idea:string, seconds:number, choice?:string) {
  const request = signals(idea);
  const detailed = request.complex || request.scenes || request.cast || (seconds > 15 && request.visual);
  const simple = seconds <= 15 && !request.drama && !request.dialogue && !request.complex;
  const automatic = detailed ? 'deep' : simple ? 'quick' : 'standard';
  const mode = choice === 'quick' || choice === 'standard' ? choice : automatic;
  const reason = mode === 'quick' ? '集中一个动作和一个记忆点。'
    : mode === 'deep' ? '在同一份方案中核对场景转换、镜头节奏与连续性。'
    : '按动作和对白组织镜头，保留反应时间。';
  return {mode,recommended:automatic,reason};
}

export async function collectBrief(ctx,exec,data,args) {
  const prior=data.brief||{};
  const spec=data.planning||data.approved?.specification;
  const brief={
    idea:args.idea?.trim()||prior.idea,
    creationMode:args.creationMode??prior.creationMode,
    ratio:args.ratio??prior.ratio??spec?.ratio,
    resolution:args.resolution??prior.resolution??spec?.resolution,
    productionStrategy:args.productionStrategy??prior.productionStrategy,
    shotDurations:args.shotDurations??(args.productionStrategy==='continuous_segments'?undefined:prior.shotDurations),
    segmentSeconds:args.segmentSeconds??prior.segmentSeconds??spec?.segmentSeconds,
  };
  const fields=[
    {key:'ratio',header:'画幅',labels:['16:9','9:16'],descriptions:['横屏，适合宽景和多人构图','竖屏，适合手机观看'],normalize:normalizeProjectRatio},
    {key:'resolution',header:'清晰度',labels:['480p','720p'],descriptions:['适合快速试片','适合展示细节'],normalize:normalizeResolution},
  ];
  for(const f of fields) {
    if(!brief[f.key])continue;
    const value=f.normalize(brief[f.key]);
    if(!value)throw Object.assign(Error('请确认'+f.header),{code:'INVALID_'+f.key.toUpperCase(),diagnosticField:f.key});
    brief[f.key]=value;
  }
  const missing=fields.filter(f=>!brief[f.key]);
  const questions=missing.map(f=>({id:'video_'+f.key,header:f.header,question:'请选择视频'+f.header,multiSelect:false,
    options:f.labels.map((label,i)=>({label,description:f.descriptions[i]}))}));
  let asked=false;
  const accept=answers=>{
    asked=true;
    for(const f of missing) {
      const answer=answers?.find(a=>a.id==='video_'+f.key);
      const value=f.normalize(answer?.custom?.trim() || (answer?.selected?.length===1?answer.selected[0]:''));
      if(value)brief[f.key]=value;
    }
  };
  // Stage edits until input validation succeeds. A partial first round still has a stable project ID.
  const draft={...data,brief};
  const length=await ensureProjectDuration(ctx,exec,draft,args.duration,async()=>{}, {questions,accept});
  if(length.status==='confirmed' && !asked && questions.length && !exec.signal?.aborted) {
    const service=exec.agent?.ctx?.get?.('userQuestions')||ctx.get?.('userQuestions');
    if(service?.ask) {
      const result=await service.ask({agent:exec.agent,signal:exec.signal,...(exec.callId?{wait:{callId:exec.callId}}:{}),questions})
        .catch(error=>{if(error?.code!=='ASK_ABORTED')throw error;});
      if(!exec.signal?.aborted)accept(result?.answers);
    }
  }
  if((args.idea && brief.idea!==prior.idea) || (args.creationMode && brief.creationMode!==prior.creationMode)) {
    draft.approved=null;
    delete draft.storyboard;
  }
  const missingFields=[...(length.status==='confirmed'?[]:['duration']),...fields.filter(f=>!brief[f.key]).map(f=>f.key)];
  if(missingFields.length || exec.signal?.aborted) {
    await writeProject(draft);
    return {pending:{projectId:data.id,status:'pending',brief,missingFields,
      nextArguments:{action:'prepare',projectId:data.id,...brief,...(args.resetCharacterChoice?{resetCharacterChoice:true}:{})},
      nextAction:length.status==='pending'?length.reason:'仅补齐缺少的字段，继续使用同一项目。'}};
  }
  return {draft};
}

export function qualityCheck(rows:any[]) {
  const warnings:string[]=[];
  const dictionNotes:string[]=[];
  const sequence=rows.flatMap(row=>cameraSequence([row.camera,row.visual].filter(Boolean).join(' ')));
  const repeated=repeatedMoves(sequence);
  if(repeated)warnings.push(repeated);
  rows.forEach((row,i)=>{
    const label='第'+(i+1)+'段';
    const count=cameraSequence(row.visual).length;
    if(count>row.duration)warnings.push(label+'平均每镜不足一秒，建议减少切镜或延长动作时间。');
    if(!row.camera?.trim() && !/景|特写|机位|固定/.test(row.visual))warnings.push(label+'请补充景别和机位，明确观众先看哪里。');
    const lines=row.dialogue.map(d=>d.line.replace(/(?:^|[；;])[^：“”{}]{1,16}[：:](?=[“「{])/g,'')).join(' ');
    const note=dictionReview(lines,row.duration);
    if(note)dictionNotes.push(label+' '+note.summary);
  });
  warnings.unshift(...dictionNotes);
  return {dictionNotes:dictionNotes.slice(0,8),segments:rows.length,shots:sequence.length,warnings:warnings.slice(0,8),totalWarnings:warnings.length};
}
