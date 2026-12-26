import { normalizeResolution } from '../config.js';
import { normalizeProjectRatio } from './project-spec.js';
import { ensureProjectDuration } from './duration-choice.js';
import { writeProject } from './project.repository.js';
import { dictionReview } from '../director/diction.js';
import { cameraSequence, repeatedMoves } from '../director/direction.js';

export function dialogueMode(idea:string, seconds:number, choice?:string) {
  const complex=/多角色|群像|多场景|多幕|分章|独立终审|分阶段批准/.test(idea);
  const recommended=complex && seconds>=15 ? 'professional'
    : !complex && seconds<=15 && !/对白|对话|反转|剧情|短剧/.test(idea) ? 'quick' : 'standard';
  // A recommendation never moves an ordinary project into the separate approval workflow.
  const mode=choice==='quick'||choice==='standard'?choice:recommended==='quick'?'quick':'standard';
  return {mode,recommended,reason:recommended==='professional'?'多线内容建议分阶段审核，切换前需用户确认。'
    :recommended==='quick'?'单一短场景，集中一个动作和一个记忆点。':'分镜组织情绪节奏，逐段核对连续性。'};
}

export async function collectBrief(ctx,exec,data,args) {
  const prior=data.brief||{};
  const spec=data.planning||data.approved?.specification;
  const brief={
    idea:args.idea?.trim()||prior.idea,
    creationMode:args.creationMode??prior.creationMode,
    ratio:args.ratio??prior.ratio??spec?.ratio,
    resolution:args.resolution??prior.resolution??spec?.resolution,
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
