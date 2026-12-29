import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, readFile, rm } from 'node:fs/promises';
import { dshHome } from '../../../shared/paths/index.js';
import { DATA_DIR } from '../../../shared/constants/plugin.js';
import { inspectFootage, footageSummary, reviewSheet } from '../director/footage.js';
import { probeMedia, resolveBinary, runProcess } from '../media/ffmpeg.js';
import { approvalPolicy } from './approval.js';
import { approvedPlanReference, currentProductionApproval, readProject, scriptDigest, writeProject } from './project.js';
import { readOutcome } from './studio-outcome.js';
import { readPauseFile, resumeDirOf } from './resume.js';

type Span={index:number;start:number;end:number;head:number;tail:number};
const secondsOf=media=>media?.videoDurationSeconds||media?.durationSeconds||0;
const round=(n:number)=>Math.round(n*1000)/1000;

// Use measured lengths. A cumulative provider response must not be counted again as a new clip.
export function measuredSpans(steps:any[],lengths:number[],cuts:any[],duration:number):Span[] {
  if(!steps?.length||!Array.isArray(lengths)||steps.length!==lengths.length||!Array.isArray(cuts))return [];
  const spans:Span[]=[];
  let cursor=0,planned=0;
  for(const [i,step] of steps.entries()) {
    planned+=step.seconds;
    const actual=lengths[i];
    if(!Number.isFinite(actual)||actual<=0)return [];
    const cumulative=i>0 && step.kind==='extend' && Math.abs(actual-planned)<0.15;
    // Mixed cumulative and seam-trimmed files lack an exact per-source edit list.
    if(cumulative&&cuts.length)return [];
    const cut=cuts.find(c=>c.index===i+1);
    const head=cut?.seconds??0,tail=cut?.tailSeconds??0;
    if(![head,tail].every(v=>Number.isFinite(v)&&v>=0))return [];
    const length=cumulative?actual-cursor:actual;
    if(Math.abs(length-step.seconds)>0.5||length-head-tail<0.5)return [];
    const end=cursor+length-head-tail;
    spans.push({index:i+1,start:round(cursor),end:round(end),head,tail});
    cursor=end;
  }
  if(!Number.isFinite(duration)||Math.abs(cursor-duration)>0.12)return [];
  spans[spans.length-1].end=duration;
  return spans;
}

async function film(config,exec,id) {
  const project=await readProject(id,exec);
  const source=project.filmSource?JSON.parse(await readFile(project.filmSource.path,'utf8')):undefined;
  if(!(await currentProductionApproval(config,project,source)).current)throw Error('制作方案已变化，请核对当前审批版本。');
  const board=project.storyboard;
  if(!board?.imageHash||board.scriptHash!==project.approved.scriptHash||await scriptDigest(board.path).catch(()=>null)!==board.imageHash)
    throw Error('分镜已变化，无法核实成片版本。');
  const plan=approvedPlanReference(project);
  const outcome=await readOutcome(path.join(dshHome(),DATA_DIR),project,plan,true);
  if(!outcome?.video)throw Error('未找到本版完整成片，请先恢复原任务的本地交付。');
  const file=outcome.video;
  const stat=await lstat(file);
  if(!stat.isFile()||(outcome.stamp&&(stat.size!==outcome.stamp[0]||stat.mtimeMs!==outcome.stamp[1])))
    throw Error('本地成片已变化，请核对原始交付文件。');
  const media=await probeMedia(file,config,exec.signal);
  if(!media?.width||!media.height||!secondsOf(media))throw Error('无法核验本地视频，请检查文件和 ffprobe。');
  const key=createHash('sha256').update(JSON.stringify([plan,file,stat.size,stat.mtimeMs,outcome.updatedAt])).digest('hex');
  const steps=project.planning?.steps;
  let lengths=outcome.lengths;
  if((!lengths?.length||lengths.some(n=>!n))&&outcome.resume) {
    const saved=await readPauseFile(resumeDirOf(outcome.resume)).catch(()=>null);
    if(saved?.options?.projectId===id&&saved.done===steps?.length)lengths=saved.steps?.map(step=>step.durationSeconds);
  }
  const duration=secondsOf(media);
  const spans=steps?.length===1?[{index:1,start:0,end:duration,head:0,tail:0}]
    :measuredSpans(steps,lengths,outcome.cuts||[],duration);
  return {project,plan,key,file,media,spans,duration};
}

async function savedVersion(project,key) {
  const prior=project.retakeVersion;
  if(!prior?.videoPath||prior.key!==key)return null;
  const stat=await lstat(prior.videoPath).catch(()=>null);
  return stat?.isFile()&&stat.size===prior.size&&stat.mtimeMs===prior.mtimeMs?prior.videoPath:null;
}

export async function retakeStatus(config,exec,project) {
  const child=await film(config,exec,project.id);
  const version=await savedVersion(project,child.key);
  return version?{videoPath:version,nextAction:'优先展示已合成的新版成片。'}
    :{nextArguments:{action:'compose_retake',projectId:project.id},nextAction:'先展示补拍片，确认后可合成新版。'};
}

export async function bindRetake(config,exec,args) {
  const original=await film(config,exec,args.sourceProjectId);
  const span=original.spans[args.segmentIndex-1];
  if(!span||span.index!==args.segmentIndex||original.plan!==args.sourcePlan)
    throw Error('原片版本或片段边界无法核实，请先检查原片。');
  const {ratio,resolution,steps}=original.project.planning;
  const duration=steps[span.index-1].seconds;
  if(args.duration!==duration||args.ratio!==ratio||args.resolution!==resolution||args.subjectType!==original.project.subjectType)
    throw Error('补拍需沿用原段时长、画幅、清晰度和主体类型。');
  return {sourceId:original.project.id,key:original.key,span,ratio,resolution,duration};
}

async function check(file:string,spans:Span[],config,signal) {
  const binary=resolveBinary(config,'ffmpegBinary','ffmpeg');
  const report=await inspectFootage(file,binary,runProcess,signal);
  const findings=report?.findings.map(f=>({...f,segments:spans.filter(s=>s.start<f.end&&s.end>f.at).map(s=>s.index)}))||[];
  const sheet=report?await reviewSheet(file,report.seconds,binary,runProcess,signal):null;
  return {summary:footageSummary(report,'成片'),findings,reviewSheet:sheet||null,sampledSeconds:report?.seconds||0};
}

export async function inspectFilm(config,exec,id) {
  const original=await film(config,exec,id);
  const quality=await check(original.file,original.spans,config,exec.signal);
  const spec=original.project.approved.specification;
  // fps=6/T selects approximately the middle of each interval, in row-major order.
  const cells=quality.reviewSheet?Array.from({length:6},(_,i)=>{
    const at=(i+.5)*quality.sampledSeconds/6;
    const span=original.spans.find(s=>s.start<=at&&at<s.end);
    const target=span&&(spec.segmentPrompts?.[span.index-1]??(original.spans.length===1?spec.prompt:null));
    return {cell:i+1,approxSeconds:round(at),segment:span?.index??null,
      expectedExcerpt:target?target.slice(0,240):null};
  }):[];
  const visualReview={
    status:cells.length?'pending_visual_check':'unavailable',cells,
    aestheticChecks:cells.length?[
      {cells:[1],question:'第一格有什么主体独有的细节能引出期待？'},
      {cells:[2,3,4,5],question:'哪一格最容易复述？对照邻格指出尺度、视线或材质的实际变化，找出可删的重复画面。'},
      {cells:[1,6],question:'末格是否回应开场，主体或情绪有什么可见变化？'},
    ]:[],
    unsampledSegments:original.spans.filter(s=>!cells.some(cell=>cell.segment===s.index)).map(s=>s.index),
    instructions:cells.length?'按从左到右、从上到下对照抽帧与预期。回答 aestheticChecks。每项给出保留、修改或证据不足，报告格号、观察证据、主体一致性、光向与构图偏差、建议改法。镜头运动和声音须回看原片，未覆盖处不可推断。':'没有可核对的抽帧，不作视觉判断。',
  };
  return {projectId:id,status:'film_review',duration:original.duration,spans:original.spans,
    quality,visualReview,
    nextAction:original.spans.length?'展示抽检结果，按标注时间回看。用户指定问题段后再 plan_retake。':'未能确认分段边界，只能按时间回看，不自动剪辑。'};
}

// Trim aligned video and audio together. Only the new take is scaled; no extra seam trimming on the master.
async function splice(config,signal,original,child,span:Span,file:string) {
  const {width,height,hasAudio,fps}=original.media;
  const intervals:Array<[number,number,number]>=[];
  if(span.start>0)intervals.push([0,0,span.start]);
  intervals.push([1,span.head,span.end-span.start]);
  if(span.end<original.duration)intervals.push([0,span.end,original.duration-span.end]);
  const filters:string[]=[],pads:string[]=[];
  intervals.forEach(([input,start,duration],i)=>{
    filters.push('['+input+':v:0]trim=start='+start+':duration='+duration+',setpts=PTS-STARTPTS,scale='+width+':'+height+
      ',setsar=1,fps='+(fps||24)+',format=yuv420p,tpad=stop_mode=clone:stop_duration=0.15,trim=duration='+duration+'[v'+i+']');
    pads.push('[v'+i+']');
    if(hasAudio) {
      filters.push('['+input+':a:0]atrim=start='+start+':duration='+duration+',asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,apad,atrim=duration='+duration+'[a'+i+']');
      pads.push('[a'+i+']');
    }
  });
  filters.push(pads.join('')+'concat=n='+intervals.length+':v=1:a='+(hasAudio?'1[v][a]':'0[v]'));
  const input=video=>['-protocol_whitelist','file','-format_whitelist','mov,matroska,webm','-i',video];
  const result=await runProcess(resolveBinary(config,'ffmpegBinary','ffmpeg'),[
    '-nostdin','-n','-v','error',...input(original.file),...input(child.file),'-filter_complex',filters.join(';'),
    '-map','[v]',...(hasAudio?['-map','[a]','-c:a','aac']:[]),'-c:v','libx264','-preset','veryfast','-crf','17','-movflags','+faststart',file,
  ],{signal,timeoutMs:300000});
  const output=result.code===0?await probeMedia(file,config,signal):null;
  if(!output||output.width!==width||output.height!==height||output.hasAudio!==hasAudio||
    Math.abs(secondsOf(output)-original.duration)>0.15 || (hasAudio&&Math.abs(output.audioDurationSeconds-original.duration)>0.2))
    throw Error('本地合成或音画时长校验失败，请检查 FFmpeg。原片与补拍片已保留。');
}

export async function composeRetake(config,ctx,exec,id) {
  const child=await film(config,exec,id);
  const binding=child.project.retake;
  if(!binding||child.project.planning?.steps?.length!==1||child.project.approved.name!=='video_generate')
    throw Error('请选择已交付的独立单段补拍项目。');
  const original=await film(config,exec,binding.sourceId);
  const span=original.spans[binding.span.index-1];
  if(original.key!==binding.key||!span||JSON.stringify(span)!==JSON.stringify(binding.span))throw Error('原片已变化，请重新核对补拍范围。');
  const a=original.media,b=child.media;
  if(a.hasAudio!==b.hasAudio||Math.abs(a.width/a.height-b.width/b.height)>0.015||
    Math.abs(child.duration-binding.duration)>0.12||child.duration+0.08<span.head+span.end-span.start)
    throw Error('补拍片声音轨、画幅或实测时长不匹配，已停止替换。');
  const version=await savedVersion(child.project,child.key);
  if(version)return {status:'retake_composed',projectId:id,videoPath:version,segment:span.index,reused:true};
  const service=ctx.get?.('userQuestions')||exec.agent?.ctx?.get?.('userQuestions');
  const pending={status:'paused',projectId:id,reason:'未确认合成，保留原片和独立补拍片。'};
  if(!service?.ask||approvalPolicy(ctx,exec)==='never'||exec.signal?.aborted)return pending;
  const label='已回看，合成新版';
  const answer=await service.ask({agent:exec.agent,signal:exec.signal,...(exec.callId?{wait:{callId:exec.callId}}:{}),
    questions:[{id:'retake_review',header:'补拍审片',question:'确认用补拍片替换第 '+span.index+' 段（'+span.start+'–'+span.end+' 秒）'+
      (a.hasAudio?'及本段声音':'')+'？请核对前后动作、光线和声音。仅本地导出新文件，保留原片。',multiSelect:false,
      options:[{label:'暂不合成',description:'保留两份素材。'},{label,description:'只替换指定段，不重新生成。'}]}]})
    .catch(error=>{if(error?.code!=='ASK_ABORTED')throw error;return null;});
  const choice=answer?.answers?.find(a=>a.id==='retake_review');
  if(exec.signal?.aborted||choice?.custom||choice?.selected?.length!==1||choice.selected[0]!==label)return pending;
  const verify=async()=>{
    if(exec.signal?.aborted||(await film(config,exec,id)).key!==child.key||
      (await film(config,exec,binding.sourceId)).key!==original.key)throw Error('素材或审批已改变，请重新检查。');
  };
  await verify();
  const file=path.join(path.dirname(original.file),'retake-'+span.index+'-'+randomUUID()+'.mp4');
  try {
    await splice(config,exec.signal,original,child,span,file);
    const quality=await check(file,original.spans,config,exec.signal);
    await verify();
    const {size,mtimeMs}=await lstat(file);
    child.project.retakeVersion={key:child.key,videoPath:file,size,mtimeMs};
    await writeProject(child.project);
    return {status:'retake_composed',projectId:id,videoPath:file,segment:span.index,quality,
      nextAction:'先展示新版成片，回看替换段两端，原片与独立补拍片均保留。'};
  } catch(error) {
    await rm(file,{force:true}).catch(()=>{});
    throw error;
  }
}
