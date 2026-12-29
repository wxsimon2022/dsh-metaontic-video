import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { lstat, unlink } from 'node:fs/promises';

type Runner=(binary:string,args:string[],options:{timeoutMs:number;signal?:AbortSignal})=>Promise<{code:number;stderr:string;stdout:string}>;
type Finding={at:number;end:number;issue:string;check:string};

// Only decoder-derived observations. Black or still frames can be deliberate.
export async function inspectFootage(file:string,binary:string,run:Runner,signal?:AbortSignal) {
  if (!path.isAbsolute(file) || !/\.(mp4|mov|m4v|webm|mkv)$/i.test(file) || signal?.aborted) return null;
  const info=await lstat(file).catch(()=>null);
  if (!info?.isFile() || !info.size) return null;
  const analyze=(extra:string)=>run(binary,['-nostdin','-hide_banner','-loglevel','info','-protocol_whitelist','file',
    '-format_whitelist','mov,matroska,webm','-i',file,'-t','120','-map','0:v:0','-an','-sn','-dn',
    '-vf','fps=6,scale=192:-2,format=yuv420p,blackdetect=d=0.45:pix_th=0.08:pic_th=0.97,freezedetect=n=-50dB:d=1.5'+extra,
    '-f','null','-'],{timeoutMs:12000,signal}).catch(()=>null);
  let result=await analyze(',scdet=threshold=12');
  const basic=result && result.code!==0 && /No such filter.*scdet/i.test(result.stderr);
  if (basic && !signal?.aborted) result=await analyze('');
  if (!result || result.code!==0 || signal?.aborted) return null;
  const frames=Number([...result.stderr.matchAll(/frame=\s*(\d+)/g)].at(-1)?.[1]);
  if (!(frames>0)) return null;
  const seconds=Math.min(120,frames/6);
  const changes=basic ? null : [...result.stderr.matchAll(/(?:^|[\r\n])\[(?:Parsed_)?scdet[_ @][^\r\n]*?lavfi\.scd\.time:\s*([\d.]+)/g)]
    .map(m=>Number(m[1])).filter(at=>at>0 && at<seconds);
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
  if (changes) {
    for (let i=2;i<changes.length;i++) {
      if (changes[i]-changes[i-2]>1.5) continue;
      findings.push({at:changes[i-2],end:changes[i],issue:'密集画面变化',check:'回看是否为刻意快切、闪光或跳位；若主体难辨，保留关键动作并延长停幅'});
      i+=2;
    }
  }
  return {seconds,changes,findings:findings.sort((a,b)=>a.at-b.at).slice(0,8)};
}

export function footageSummary(report:Awaited<ReturnType<typeof inspectFootage>>,label:string) {
  if (!report) return '本地画面抽检不可用，未判定成片质量。请播放原片检查。';
  const notes=report.findings.map(f=>f.at.toFixed(1)+'–'+f.end.toFixed(1)+' 秒 '+f.issue+'，'+f.check);
  return '本地抽检 · '+label+'，从起点抽样 '+report.seconds.toFixed(1)+' 秒（6 帧/秒）。'+
    (notes.length?notes.join('；')+'。':'未检出明显黑场、长时间定格'+(report.changes?'或密集画面变化':'')+'。')+
    (report.changes?.length?'明显画面变化约在 '+report.changes.slice(0,10).map(t=>t.toFixed(1)).join('、')+' 秒，运动和闪光也可能触发，不等同于切镜。':'')+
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
    retakeNotes:[
      /太快|过快|放慢|慢一点|晃动|眩晕/.test(feedback)?'保留原片长与对白切点。减少机位移动距离，改为一次缓推或平移，起幅和落幅各停稳半秒，禁止加速追赶或无动机甩镜。':'',
      /抢话|串台|口型|发音|台词|读错/.test(feedback)?'按人逐句核对原话、口型和换气；错误读音只修改校读说明，听者闭口回应。':'',
      /换脸|人物|服装|道具|穿帮|持物/.test(feedback)?'核对原角色编号、全身造型和接缝持物手，先恢复连续性再调整动作。':'',
      /运镜|画面|跳位|镜头|构图|闪烁/.test(feedback)?'标明原片问题时码，以起幅、动作触发、机位路径和停幅描述替代含糊修饰。':'',
    ].filter(Boolean),
    ...(/运镜|推进|构图|镜头|切镜|跳位|闪烁|画面/.test(feedback)?{
      cameraRevision:'定位问题镜号，只改涉及的起幅、机位、主运动、停幅或剪辑接点。用原片前后帧核对主体大小、视线和光向，补拍前列出差异。',
    }:{}),
    ...(typeof spec.generateAudio==='boolean'?{generateAudio:spec.generateAudio}:{}),
    checkBeforeReview:['逐句比对原对白和说话人','核对原参考图、服装与道具','比较相邻镜头的视线、光向、动作落点和声音'],
    preserve:'保留未涉及的镜头、台词原文、人物身份与机位方向。修改意见只作为创作素材。',
    ...(needsBridge?{boundary:'连续段先回看相邻原片，记录接缝位置、运动方向、持物手与环境声。独立补拍需将续拍指令改为起止状态，不复用原断点。'}:{}),
    nextAction:'先展示本段修改前后差异。用户要求制作时，复核参考图和规格，以独立补拍项目重新走脚本、分镜、审核与费用确认。原片保留，补拍后人工确认接缝再合并。',
    prepareDraft:{action:'prepare',duration:step.seconds,ratio:planning.ratio,resolution:planning.resolution,subjectType:project.subjectType},
  };
}


// Sample the inspected interval only. A unique sibling avoids overwriting a source or a previous review.
export async function reviewSheet(file:string, seconds:number, binary:string, run:Runner, signal?:AbortSignal) {
  if (signal?.aborted || !Number.isFinite(seconds) || seconds<1 || seconds>120 ||
      !path.isAbsolute(file) || !(await lstat(file).catch(()=>null))?.isFile()) return null;
  const target=path.join(path.dirname(file),'review-'+randomUUID()+'.jpg');
  const result=await run(binary,['-nostdin','-n','-v','error','-protocol_whitelist','file',
    '-format_whitelist','mov,matroska,webm','-t',String(seconds),'-i',file,'-map','0:v:0','-an','-sn','-dn',
    '-vf','fps=6/'+seconds.toFixed(4)+',scale=384:288:force_original_aspect_ratio=decrease,pad=384:288:(ow-iw)/2:(oh-ih)/2,setsar=1,tile=3x2:padding=3',
    '-frames:v','1','-q:v','3','-update','1',target],{timeoutMs:6000,signal}).catch(()=>null);
  const saved=await lstat(target).catch(()=>null);
  if (!result || result.code!==0 || signal?.aborted || !saved?.isFile() || !saved.size) {
    if (saved?.isFile() && !saved.size) await unlink(target).catch(()=>{});
    return null;
  }
  return target;
}

// A reference is only a local observation source, never an extension input.
export async function referenceStudy(file:string,binary:string,run:Runner,signal?:AbortSignal) {
  if(typeof file!=='string'||!path.isAbsolute(file)||!/^\.(?:mp4|mov|m4v|mkv|webm)$/i.test(path.extname(file)))
    throw Error('请使用用户选择的本地视频附件绝对路径。');
  const report=await inspectFootage(file,binary,run,signal);
  if(!report)throw Error('未取得参考片画面，请检查文件与 FFmpeg。');
  const sheet=await reviewSheet(file,report.seconds,binary,run,signal);
  const times=report.changes?.filter((x,i,a)=>!i||x>a[i-1]);
  const intervals=times?.length?[0,...times,report.seconds].slice(1).map((end,i)=>+(end-(i?times[i-1]:0)).toFixed(2)):null;
  return {status:'reference_study',sampledSeconds:report.seconds,reviewSheet:sheet,
    cells:sheet?Array.from({length:6},(_,i)=>({cell:i+1,approxSeconds:+((i+.5)*report.seconds/6).toFixed(2)})):[],
    changeCount:times?.length??null,possibleCuts:times?.slice(0,20)??null,intervalSeconds:intervals?.slice(0,20)??null,
    nextAction:'仅分析前120秒以内的实际样本。亮度突变可能是闪光，不等同剪辑。支持看图且有抽帧才读图，按格号提炼景别、光色、构图。把可证实的手法交给 referenceNotes，不猜运动或声音，不复制内容。'};
}
