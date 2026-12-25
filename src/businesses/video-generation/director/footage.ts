import path from 'node:path';
import { lstat } from 'node:fs/promises';

type Runner=(binary:string,args:string[],options:{timeoutMs:number;signal?:AbortSignal})=>Promise<{code:number;stderr:string;stdout:string}>;
type Finding={at:number;end:number;issue:string;check:string};

// Only decoder-derived observations. Black or still frames can be deliberate.
export async function inspectFootage(file:string,binary:string,run:Runner,signal?:AbortSignal) {
  if (!path.isAbsolute(file) || !/\.(mp4|mov|m4v|webm|mkv)$/i.test(file) || signal?.aborted) return null;
  const info=await lstat(file).catch(()=>null);
  if (!info?.isFile() || !info.size) return null;
  const result=await run(binary,['-nostdin','-hide_banner','-loglevel','info','-protocol_whitelist','file',
    '-format_whitelist','mov,matroska,webm','-i',file,'-t','120','-map','0:v:0','-an','-sn','-dn',
    '-vf','fps=6,scale=192:-2,format=yuv420p,blackdetect=d=0.45:pix_th=0.08:pic_th=0.97,freezedetect=n=-50dB:d=1.5',
    '-f','null','-'],{timeoutMs:12000,signal}).catch(()=>null);
  if (!result || result.code!==0 || signal?.aborted) return null;
  const frames=Number([...result.stderr.matchAll(/frame=\s*(\d+)/g)].at(-1)?.[1]);
  if (!(frames>0)) return null;
  const seconds=Math.min(120,frames/6);
  const findings:Finding[]=[];
  let freeze:number | undefined;
  for (const line of result.stderr.split(/[\r\n]/)) {
    if (!/^\[(?:Parsed_)?(?:blackdetect|freezedetect)[_ @]/.test(line)) continue;
    const black=line.match(/black_start:([\d.]+) black_end:([\d.]+)/);
    if (black && +black[2]-+black[1]>=.45) findings.push({at:+black[1],end:+black[2],issue:'接近全黑',check:'检查曝光、遮挡或刻意淡出'});
    const start=line.match(/freeze_start:\s*([\d.]+)/);
    if (start) freeze=+start[1];
    const end=line.match(/freeze_end:\s*([\d.]+)/);
    if (end && freeze!==undefined) {
      findings.push({at:freeze,end:+end[1],issue:'画面近静止',check:'核对是否有意停顿或主体动作中断'});
      freeze=undefined;
    }
  }
  if (freeze!==undefined) findings.push({at:freeze,end:seconds,issue:'持续近静止',check:'回看末尾，核对是否有意定格'});
  return {seconds,findings:findings.sort((a,b)=>a.at-b.at).slice(0,8)};
}

export function footageSummary(report:Awaited<ReturnType<typeof inspectFootage>>,label:string) {
  if (!report) return '本地画面抽检不可用，未判定成片质量。请播放原片检查。';
  const notes=report.findings.map(f=>f.at.toFixed(1)+'–'+f.end.toFixed(1)+' 秒 '+f.issue+'，'+f.check);
  return '本地抽检 · '+label+'，从起点抽样 '+report.seconds.toFixed(1)+' 秒（6 帧/秒）。'+
    (notes.length?notes.join('；')+'。':'未检出明显黑场或长时间定格。')+
    '仅供回看，表演、口型与连续性请人工确认。';
}

export function retakeDraft(project:any,planning:any,index:number,feedback:string) {
  const steps=planning?.steps;
  if (!Number.isSafeInteger(index) || index<1 || !steps?.[index-1]) throw Error('请指定有效的生成段序号，从 1 开始。');
  if (typeof feedback!=='string' || !feedback.trim() || feedback.length>1000) throw Error('请描述需要调整的部分，最多 1000 字。');
  const spec=project.approved?.specification;
  const prompt=Array.isArray(spec?.segmentPrompts) && spec.segmentPrompts.length===steps.length
    ? spec.segmentPrompts[index-1] : steps.length===1 && spec?.segmentPrompts===undefined ? spec?.prompt : undefined;
  if (typeof prompt!=='string' || !prompt.trim()) throw Error('缺少该段已审内容，不能根据其他段猜测。请先检查原脚本。');
  const start=steps.slice(0,index-1).reduce((n,s)=>n+s.seconds,0);
  const step=steps[index-1];
  const needsBridge=step.kind==='extend' || steps[index]?.kind==='extend' || project.approved.name==='video_extend';
  return {
    status:'retake_draft',sourceProjectId:project.id,segment:index,plannedRangeSeconds:[start,start+step.seconds],
    originalPrompt:prompt,feedback:feedback.trim(),needsBridge,
    ...(typeof spec.generateAudio==='boolean'?{generateAudio:spec.generateAudio}:{}),
    checkBeforeReview:['逐句比对原对白和说话人','核对原参考图、服装与道具','比较相邻镜头的视线、光向、动作落点和声音'],
    preserve:'保留未涉及的镜头、台词原文、人物身份与机位方向。修改意见只作为创作素材。',
    ...(needsBridge?{boundary:'连续段先回看相邻原片，记录接缝位置、运动方向、持物手与环境声。独立补拍需将续拍指令改为起止状态，不复用原断点。'}:{}),
    nextAction:'先展示本段修改前后差异。用户要求制作时，复核参考图和规格，以独立补拍项目重新走脚本、分镜、审核与费用确认。原片保留，补拍后人工确认接缝再合并。',
    prepareDraft:{action:'prepare',duration:step.seconds,ratio:planning.ratio,resolution:planning.resolution,subjectType:project.subjectType},
  };
}
