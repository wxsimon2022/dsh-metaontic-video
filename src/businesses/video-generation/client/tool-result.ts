import { videoResultState } from '../workflow/result-state.js';
/** 工具结果和运行进度分开：完成后只显示成果预览，不显示生成进度。
 *  脚本审核、费用试算这类只返回结构化数据的工具没有自定义卡片时，宿主会用默认卡片把返回 JSON 铺成代码块；
 *  这里给它们换成插件自己的摘要卡片：默认只列关键结论，原始返回折叠在下面，按普通正文换行显示，不铺代码块。 */

/** 需要摘要卡片的结构化工具。<key> 是工具名，值是卡片标题。 */
const SUMMARY_TOOLS: Record<string, string> = { video_project: '脚本审核', video_estimate: '费用试算', video_script: '脚本生成' };
const ACTION_LABELS: Record<string, string> = { prepare: '准备项目', review: '脚本审核', review_segment: '分段结果审核', status: '读取项目状态', storyboard:'分镜检查',plan_retake:'补拍方案',inspect_film:'成片质检',compose_retake:'补拍审片' };
const STATUS_LABELS: Record<string, string> = { approved: '已通过', draft: '待修改', pending: '待确认', blocked: '未通过校验', running: '进行中' };

const PHASES:Record<string,[string,string,string]> = {
  requirements:['待补充需求','done','补齐缺少的选项，已经确认的内容会保留。'],
  script:['准备脚本','done','核对参考素材和脚本，再查看分镜。'],
  script_review:['待审稿','done','查看完整脚本与分镜，通过后还需确认制作费用。'],
  approved:['脚本已通过','done','尚未核实制作进度，请先核对原任务，避免重复提交。'],
  task_pending:['等待原任务','running','可能已产生费用。请让助手查询原任务，核实前不要重新提交。'],
  submission_unknown:['提交待核实','warn','提交结果不明，可能已产生费用。请先核对原任务，不要重复提交。'],
  delivery_pending:['待恢复交付','warn','请让助手恢复原任务的下载或合并，不要重新生成。'],
  segment_review:['待审片','done','先回看片段，核对画面、动作衔接和对白。通过后再确认下一段费用。'],
  segment_approved:['本段已通过','ok','沿用原进度继续，下一段仍需确认费用。'],
  partial:['部分完成','warn','请让助手核对原任务和已完成片段，再决定是否继续。'],
  reference_review:['待确认参考图','done','请先核对转换后的参考图，确认后再继续视频制作。'],
  revision:['待修改','warn','沿用已提交的修改意见，核对新版后再继续。'],
  failed:['未完成','error','请让助手核对原任务状态和费用，再决定下一步。'],
  recovery_required:['进度待核实','warn','请核对原任务和暂停记录，不要重新提交。'],
  stale:['方案已变化','warn','重新核对脚本和分镜，再审核当前版本。'],
  generated:['已生成','ok','请核对已有视频和交付位置。'],
  complete:['已完成','ok','查看已交付的成片。'],
};

function phaseCard(phase:string, progress:any, raw:string, planning?:any) {
  const [stateLabel,state,next]=PHASES[Object.hasOwn(PHASES,phase)?phase:'recovery_required'];
  const rows:string[][]=[];
  const done=progress.segment?.completed??progress.completed;
  const total=progress.total??planning?.steps?.length;
  const remaining=progress.segment?.remaining??progress.remaining;
  if(Number.isSafeInteger(done)&&done>=0)rows.push(['已生成',Number.isSafeInteger(total)&&total>=done?done+' / '+total+' 段':done+' 段']);
  if(Number.isFinite(remaining)&&remaining>0)rows.push(['剩余片长',remaining+' 秒']);
  if(planning?.duration)rows.push(['目标规格',[planning.duration+' 秒',planning.ratio,planning.resolution?.toUpperCase?.()].filter(Boolean).join(' · ')]);
  rows.push(['下一步',next]);
  return {title:'视频制作',state,stateLabel,rows,raw};
}

const textOf = (block: any) => (Array.isArray(block?.content) ? block.content : [])
  .filter(part => part?.type === 'text').map(part => String(part.text || '')).join('\n').trim();
const money = (value: any) => Number.isFinite(Number(value)) ? `¥${(Math.round(Number(value) * 10000) / 10000).toFixed(4)}` : '';
function parseJson(text: string) {
  const body = text.trim().replace(/^```[a-zA-Z]*\s*/, '').replace(/```$/, '').trim();
  try { const data = JSON.parse(body); return data && typeof data === 'object' ? data : null; } catch { return null; }
}

/** 纯函数：给定工具名与卡片数据，得出标题、状态、关键行与原始返回，便于直接断言。 */
export function toolSummary(toolName: string, block: any) {
  const title = SUMMARY_TOOLS[toolName];
  if (!title) return null;
  const raw = textOf(block);
  if (!block || !('kind' in block)) {
    const args = block?.args || {};
    const rows: string[][] = [];
    if (args.action) rows.push(['动作', ACTION_LABELS[String(args.action)] || String(args.action)]);
    if (args.duration) rows.push(['目标时长', `${Number(args.duration)} 秒`]);
    if (args.resolution) rows.push(['清晰度', String(args.resolution).toUpperCase()]);
    const runningTitle=toolName==='video_project' && Object.hasOwn(ACTION_LABELS,args.action)?ACTION_LABELS[args.action]:title;
    return { title:runningTitle, state: 'running', stateLabel: '进行中', rows, raw: '' };
  }
  if (block.isError) return { title, state: 'error', stateLabel: '未完成', rows: [] as string[][], raw };
  const script=block.meta?.metaonticScript;
  if(toolName==='video_script' && script?.version===1 && script.segments>0) {
    const rows=[['拍摄方案',[script.seconds+' 秒',script.segments+' 段','识别到 '+script.shots+' 镜'].join(' · ')],
      ['审前检查',script.warnings>0?script.warnings+' 条建议，请展开查看并核对原稿。':'请核对脚本与分镜。']];
    return {title:script.mode==='deep'?'深度创作':script.mode==='quick'?'快速创作':'标准创作',state:script.warnings?'warn':'ok',stateLabel:'脚本已生成',rows,raw};
  }
  const data = parseJson(raw);
  if (!data) return { title, state: 'done', stateLabel: '已完成', rows: [] as string[][], raw };
  const rows: string[][] = [];
  const push = (label: string, value: any) => { if (value !== undefined && value !== null && String(value) !== '') rows.push([label, String(value)]); };
  if (toolName === 'video_script') {
    push('文本模型', data.model);
    push('目标时长', data.totalSeconds ? `${data.totalSeconds} 秒` : '');
    push('分段数', data.segments);
    push('输出状态', data.truncated ? '可能被截断，请检查完整性' : '脚本草稿已生成');
    return { title, state: data.truncated ? 'warn' : 'ok', stateLabel: data.truncated ? '需检查' : '已完成', rows, raw };
  }
  if (toolName === 'video_estimate') {
    push('目标时长', data.duration ? `${data.duration} 秒` : '');
    push('画幅 / 清晰度', [data.ratio, data.resolution && String(data.resolution).toUpperCase()].filter(Boolean).join(' · '));
    push('火山官方方案', money(data.official?.cny));
    push('插件方案', money(data.plugin?.cny));
    push('价目日期', data.priceDate);
    return { title, state: 'ok', stateLabel: '已试算', rows, raw };
  }
  const action=block.call?.args?.action??parseJson(String(block.call?.argsRaw||''))?.action;
  if(['film_review','retake_composed','retake_draft'].includes(data.status)){
    const draft=data.status==='retake_draft',review=data.status==='film_review';
    if(data.segment)push('补拍范围','第 '+data.segment+' 段');
    if(draft){push('修改意见',data.feedback);push('保留内容',data.preserve);}
    if(data.quality){
      push('本地抽检',data.quality.sampledSeconds?'抽样 '+Number(data.quality.sampledSeconds).toFixed(1)+' 秒，'+data.quality.findings.length+' 处需回看':'不可用，请播放原片核对');
      push('回看位置',data.quality.findings.slice(0,4).map(f=>(f.segments?.length?'第 '+f.segments.join('、')+' 段 · ':'')+f.at.toFixed(1)+' 秒 '+f.issue).join('\n'));
    }
    push('下一步',data.nextAction);
    return {title:draft?'补拍方案':review?'成片质检':'补拍合成',state:draft||review?'done':'ok',
      stateLabel:draft?'待核对':review?'请回看':data.reused?'已保留新版':'已另存新版',rows,raw};
  }
  if(action==='compose_retake'&&data.status==='paused')return {title:'补拍合成',state:'done',stateLabel:'已暂停',rows:[['说明',data.reason]],raw};
  if(data.retake&&data.production?.phase==='complete'){
    push('补拍范围','第 '+data.retake.segment+' 段');
    push('下一步',data.retake.nextAction);
    return {title:'补拍进度',state:'ok',stateLabel:data.retake.videoPath?'新版已合成':'补拍片已生成',rows,raw};
  }
  if(data.production?.phase)return phaseCard(data.production.phase,data.production,raw,data.planning);
  if(data.status==='route'&&data.nextTool==='film_project'){
    push('下一步','沿用已填需求，分阶段审核创意和剧本。');
    return {title:'专业创作',state:'done',stateLabel:'待准备',rows,raw};
  }
  if(action==='review_segment'||(data.resumeDir && !data.projectId)) {
    if(data.status==='approved')return phaseCard('segment_approved',{completed:data.done},raw);
    if(data.revisionFeedback)push('修改意见',data.revisionFeedback);
    push('说明',data.reason);
    return {title:'分段审片',state:'warn',stateLabel:data.status==='paused'?'已暂停':'待确认',rows,raw};
  }
  if(data.status==='prepared'||data.missingFields||data.qualityCheck) {
    const plan=data.planning;
    const labels:Record<string,string>={subjectType:'画面主体',duration:'时长',ratio:'画幅',resolution:'清晰度'};
    if(Array.isArray(data.missingFields))push('待补充',data.missingFields.map(k=>labels[k]).filter(Boolean).join('、'));
    if(plan)push('制作规格',[plan.duration+' 秒',plan.ratio,plan.resolution?.toUpperCase?.(),plan.steps?.length+' 段'].join(' · '));
    if(data.direction)push('创作模式',data.direction.mode==='deep'?'深度':data.direction.mode==='quick'?'快速':'标准');
    if(data.qualityCheck) {
      const check=data.qualityCheck;
      push('分镜',check.segments+' 段 · 识别到 '+check.shots+' 镜');
      if(Array.isArray(check.warnings))push('审前提醒',check.warnings.slice(0,2).join('\n'));
      push('下一步',data.status==='approved'?'本版已审核，制作前仍需确认费用。':'对照脚本查看分镜，确认后再制作。');
      return {title:'分镜检查',state:check.totalWarnings?'warn':'done',stateLabel:check.totalWarnings?'请核对':'已生成',rows,raw};
    }
    if(data.status==='prepared')push('下一步','核对素材与创意，准备完整脚本。');
    return {title:'创作需求',state:'done',stateLabel:data.status==='prepared'?'已确认':'待补充',rows,raw};
  }
  if(data.status==='approved'&&data.generationArguments) {
    push('下一步','确认本次视频制作费用后开始生成。');
    return {title:'脚本审核',state:'ok',stateLabel:'已通过',rows,raw};
  }
  push('状态', STATUS_LABELS[String(data.status)] || data.status);
  push('项目', data.projectId);
  push('下一步', data.nextAction);
  push('说明', data.reason);
  const state = data.status === 'approved' ? 'ok' : ['draft', 'blocked'].includes(String(data.status)) ? 'warn' : 'done';
  return { title, state, stateLabel: STATUS_LABELS[String(data.status)] || '已完成', rows, raw };
}

/** 摘要卡片的样式：沿用宿主的卡片与标签语言（描边、10px 圆角、结果胶囊）。 */
const SUMMARY_CSS = `
  .mov-summary { box-sizing: border-box; width: 100%; min-width: 0; margin: 6px 0; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l2,#dfe3eb); border-radius: 10px; color: inherit; }
  .mov-summary-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .mov-summary-chip { margin-left:auto; border-radius:999px; padding:3px 9px; font-size:12px; color:var(--dsw-alias-label-primary,inherit); background:color-mix(in srgb,currentColor 8%,transparent); }
  .mov-summary-ok { background:color-mix(in srgb,#12b886 16%,transparent); }
  .mov-summary-warn { background:color-mix(in srgb,#ed9d25 18%,transparent); }
  .mov-summary-error { background:color-mix(in srgb,#e25555 16%,transparent); }
  .mov-summary-running { background:color-mix(in srgb,#547cf5 16%,transparent); }
  .mov-summary-title { font-size: 13px; font-weight: 600; }
  .mov-summary-rows { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 4px 10px; margin: 8px 0 0; font-size: 12.5px; }
  .mov-summary-key { color: var(--dsw-alias-label-caption,#737b8b); }
  .mov-summary-val { margin: 0; min-width: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
  .mov-summary-raw { margin-top: 8px; font-size: 12px; }
  .mov-summary-raw > summary { color: var(--dsw-alias-label-caption,#737b8b); cursor: pointer; }
  .mov-summary-text { margin-top: 6px; color: var(--dsw-alias-label-caption,#737b8b); line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
`;

export function createToolResultView({ h, MediaPreview, suggestion, InlineVideoProgress }: any) {
  /** 摘要卡片没有状态，直接算成节点返回，省一层组件。 */
  function summaryView(summary: ReturnType<typeof toolSummary>) {
    if (!summary) return null;
    const chip = 'mov-summary-chip mov-summary-'+summary.state;
    return h('div', { className: 'mov-summary', 'data-field': 'tool-summary' }, [
      h('style', { key: 'style' }, SUMMARY_CSS),
      h('div', { key: 'head', className: 'mov-summary-head' }, [
        h('span', { key: 'title', className: 'mov-summary-title' }, summary.title),
        h('span', { key: 'state', className: chip }, summary.stateLabel),
      ]),
      summary.rows.length ? h('dl', { key: 'rows', className: 'mov-summary-rows' }, summary.rows.flatMap(([key, value]) => [
        h('dt', { key: `${key}-key`, className: 'mov-summary-key' }, key),
        h('dd', { key: `${key}-value`, className: 'mov-summary-val' }, value),
      ])) : null,
      summary.raw ? h('details', { key: 'raw', className: 'mov-summary-raw' }, [
        h('summary', { key: 'label' }, '查看完整返回'),
        h('div', { key: 'text', className: 'mov-summary-text' }, summary.raw),
      ]) : null,
    ]);
  }
  function ToolResultView(props: any) {
    const summary=toolSummary(props?.toolName||props?.block?.call?.name,props?.block);
    if(summary)return summaryView(summary);
    if (props.block && 'kind' in props.block) {
      const media = h(MediaPreview, {...props,key:'preview'});
      if (!['video_generate', 'video_extend', 'video_status'].includes(props.toolName)) return media;
      // Production tools render prose. Prefer the host's structured snapshot, with JSON fallback for old sessions.
      const meta=props.block.meta?.metaonticWorkbench;
      const snapshot=meta?.version===1 && typeof meta.phase==='string'?meta:null;
      const data=snapshot?null:parseJson(textOf(props.block));
      if(!snapshot&&!data)return media;
      const state=data?videoResultState(data):null;
      const phase=snapshot?.phase ?? (data?.status==='submission_unknown'?'submission_unknown':state?.phase);
      if(phase==='complete'||phase==='generated')return suggestion?h('div',null,media,suggestion()):media;
      if(!Object.hasOwn(PHASES,phase))return media;
      return h('div',{'data-field':'video-recovery-guidance'},[
        media,
        h('div',{key:'guide',role:'status'},summaryView(phaseCard(phase,snapshot||{completed:state?.completedCount,remaining:data.remainingSeconds},''))),
      ]);
    }
    const toolName=props.toolName || props.block?.name;
    const callId=props.callId || props.block?.callId;
    if (InlineVideoProgress && callId && props.useVideoExecutions &&
        ['video_generate','video_extend'].includes(toolName) && ['start','running'].includes(props.block?.phase)) {
      return h(InlineVideoProgress,{...props,toolName,callId});
    }
    return null;
  }
  return { ToolResultView };
}
