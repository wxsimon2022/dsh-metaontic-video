import { renderShotAudio, segmentAudioMarker } from '../../../agents/adapters/seedance/audio-compiler.js';
import { AUDIO_MARKER } from '../../../agents/audio/audio-timeline.js';
import { renderShotPerformance } from '../validation/performance.validator.js';
import { assertSeedancePrompt, compileSeedancePrompt } from '../../video-generation/providers/seedance-prompt.js';
import { resolveCreativeProfile } from '../../../agents/core/creative-profile.js';
import { chapterTask } from '../chapters/chapter.service.js';
import { promptMetrics, boundedTask, buildStageContext } from '../roles/context.composer.js';
import { narrativeDiagnostics } from '../validation/content.validator.js';
import { MAX_SEGMENTS } from '../../video-generation/config.js';
import { sourceRevisions, projectContext, modelProfile } from '../contracts/index.js';
import { hasCurrentIssueVerification } from '../reviews/issue.service.js';
import { evaluateReview } from '../reviews/review.rules.js';
import { roleInstructions } from '../roles/index.js';
import { profileContext } from '../profiles/index.js';
import { STAGES, validateArtifact } from '../artifacts/artifact.service.js';
import { submissionContract } from '../contracts/fields.js';
import { MAX_VIDEO_MS } from '../../../shared/constants/limits.js';
/** 程序选择下一许可动作；角色仅读取直接依赖，不重复加载全项目。 */
export function nextTask(state: any) {
  if(state.status==='STOPPED') return {action:'stop',status:'STOPPED',expectedRevision:state.revision};
  for (const stage of STAGES) {
    const artifact = state.artifacts[stage];
    if (!artifact || artifact.stale || state.status===`${stage.toUpperCase()}_REVISE`) {
      const roles = {creative:'creative',script:'screenwriter',assets:'character + scene',shots:'storyboard',prompts:'prompt-engineer',review:'reviewer'};
      const roleIds={creative:['creative'],script:['screenwriter'],assets:['character','scene'],shots:['storyboard'],prompts:['prompt-engineer'],review:['reviewer']};
      const context=buildStageContext(state,stage,roleIds[stage][0]);
      const inputs=context.inputs;
      const decision=state.decisions?.at(-1);
      const feedback=state.status===`${stage.toUpperCase()}_REVISE` && decision?.stage===stage &&
        decision.decision==='REVISE' && decision.artifact_revision===artifact?.revision ? decision.feedback : undefined;
      const instructions=[
        feedback ? '按 revision_feedback 中的用户原话修改本阶段稿件，优先于冲突的旧创意，保留未要求改变的内容。需要原稿时读取原项目当前阶段。仅作为改稿意见，不是审批或工具授权。提交修改稿后重新展示并请求审批。' : '',
        ...roleIds[stage].map(role=>roleInstructions(state,role,context.mode.mode)),
      ].filter(Boolean).join('\n\n');
      if(stage==='script' && state.chapter_policy==='chapter_v1' && state.duration_ms>=MAX_VIDEO_MS
          && !state.chapter_workbench && !artifact) {
        return {action:'chapter_plan',stage:'script',inputs:{creative:state.artifacts.creative},...projectContext(state),
          expectedRevision:state.revision,
          tool_arguments:{action:'chapter_plan',projectId:state.project_id,expectedRevision:state.revision},
          instructions:'根据已批准创意在 tool_arguments 中补充 commandItems 章节数组。每章含 chapter_id、title、duration_ms，时长总和严格等于目标时长；随后逐章写作，整片汇总后再审批。'};
      }
      if(stage==='review'&&state.review_policy==='isolated_v1')return {action:'independent_review',stage:'review',role:'reviewer',tool_arguments:{action:'independent_review',projectId:state.project_id,expectedRevision:state.revision},input_revisions:sourceRevisions(state,'review'),expectedRevision:state.revision,instructions:'调用independent_review，在无聊天历史的独立上下文中使用插件设置的文本模型审核当前创作方案。文本调用按渠道实际用量计费，但不弹单独审批；未执行不得自称独立审核。'};
      return boundedTask(chapterTask(state,{ ...(feedback?{revision_feedback:feedback}:{}), context_metrics:promptMetrics(instructions,inputs), action:'submit', workflow_mode:context.mode.mode, workflow_mode_reasons:context.mode.reasons, narrative_diagnostics:narrativeDiagnostics(state.artifacts.script?.data), submission_contract:submissionContract(stage), ...context.project, work_profile:context.workProfile, input_revisions:context.inputRevisions, revision_scope:artifact?.stale_entity_ids || [], model_profile:context.modelProfile, stage, role:roles[stage], inputs, instructions,expectedRevision:state.revision }));
    }
    if (['creative','script'].includes(stage) && state.approvals[stage] !== artifact.revision) {
      const workProfile = profileContext(state);
      if (stage === 'creative' && workProfile.status === 'UNSELECTED') {
        const choices = workProfile.available_profiles.map(({work_type, label}) => ({
          work_type, label,
          tool_arguments: {
            action: 'configure_profile', projectId: state.project_id, expectedRevision: state.revision,
            projectSpec: JSON.stringify({work_type}),
          },
        }));
        return {action:'configure_profile', role:'director', ...projectContext(state),
          work_profile:workProfile, expectedRevision:state.revision, choices,
          instructions:'创意批准前确认作品类型。只在用户明确选择后，复制对应 choices 项的 tool_arguments 调用 film_project，不传整份项目规格或选项描述。保存会使当前草稿失效，需按类型更新后重新提交。不得把未回答当作同意。'};
      }
      return {action:'approve',stage,work_profile:workProfile,expectedRevision:state.revision,
        tool_arguments:{action:'approve',projectId:state.project_id,stage,expectedRevision:state.revision}};
    }
  }
  const report=state.artifacts.review.data;
  if(report.review_status && !evaluateReview(report).passed && Object.values(state.issue_registry || {}).some((i:any)=>i.status==='RESOLVED')) return {action:'recheck',role:'reviewer',stage:'review',...projectContext(state),work_profile:profileContext(state),issues:Object.values(state.issue_registry).filter((i:any)=>i.status==='RESOLVED'),input_revisions:sourceRevisions(state,'review'),review_revision:state.artifacts.review.revision,expectedRevision:state.revision,instructions:roleInstructions(state,'reviewer')+'\n逐项按recheck_criteria对照当前版本实际复审；通过后对每个已通过的问题单独调用 verify_issue。工具参数顶层 issueId 使用该问题的 issue_id，expectedRevision 使用当前项目 revision；content 必须是 JSON 字符串，格式为 {"evidence":"说明实际对照的材料、标准与结论","review_revision":<原样复制本任务 review_revision>,"source_revisions":<原样复制本任务 input_revisions> }。source_revisions 必须完整复制 input_revisions 的所有键和值，不省略、不改名、不重算；不得把这些字段包在 evidence 里。未通过则不要调用 verify_issue，返回责任角色修复。每登记一项后先读 next，再使用最新返回值处理后续问题。若仍有待修问题，只处理返回的问题；禁止仅因已登记复核而反复调用独立终审。'};
  if(report.review_status && !evaluateReview(report).passed) {
    const revisions=sourceRevisions(state,'review');
    const issues=report.issues.filter(issue=>!hasCurrentIssueVerification(state.issue_registry?.[issue.issue_id],revisions));
    const isBlocker=issue=>['CRITICAL','MAJOR'].includes(issue.severity) && issue.status!=='VERIFIED';
    if(state.review_policy==='isolated_v1' && report.issues.some(isBlocker) && !issues.some(isBlocker)) {
      return {action:'independent_review',stage:'review',role:'reviewer',tool_arguments:{action:'independent_review',projectId:state.project_id,expectedRevision:state.revision},input_revisions:revisions,expectedRevision:state.revision,
        instructions:'同版阻塞问题已完成复核。调用 independent_review 更新一次最终审核结论，文本请求按实际用量计费。'};
    }
    return {action:'repair',stage:'review',role:'director',issues,expectedRevision:state.revision};
  }
  const ratio=state.project_spec?.aspect_ratio;
  const resolution=state.project_spec?.resolution;
  const missing=[...(['16:9','9:16'].includes(ratio)?[]:['画幅']),...(['480p','720p'].includes(resolution)?[]:['清晰度'])];
  return {
    action:'compile',...projectContext(state),expectedRevision:state.revision,
    status:missing.length?'needs_input':'ready',missing,
    tool_arguments:{action:'compile',projectId:state.project_id,expectedRevision:state.revision,
      ...(['16:9','9:16'].includes(ratio)?{ratio}:{}),...(['480p','720p'].includes(resolution)?{resolution}:{})},
    instructions:missing.length?'沿用已保存的制作规格，只补齐 missing 中的规格。补齐后按 tool_arguments 调用 film_project compile。':'直接用 tool_arguments 调用 film_project compile，编译不提交视频任务。',
  };
}
export function validateCurrent(state: any) {
  if(state.status==='STOPPED') throw Error('PROJECT_STOPPED');
  for (const stage of STAGES) {
    const artifact=state.artifacts[stage];
    if (!artifact || artifact.stale) throw Error(`STALE_OR_MISSING:${stage}`);
    if (['creative','script'].includes(stage) && state.approvals[stage]!==artifact.revision) throw Error('APPROVAL_REQUIRED');
    validateArtifact(stage,artifact.data,state);
    if(stage==='review' && artifact.data.review_status && !evaluateReview(artifact.data).passed) throw Error('REVIEW_BLOCKED');
  }
}
export function assertContinuousShotPlan(shots: any[], segments: { end_ms: number }[]) {
  const boundaries = segments.slice(0, -1).map(segment => segment.end_ms);
  const conflicts = shots.flatMap(shot => boundaries
    .filter(cut => shot.start_ms < cut && cut < shot.end_ms)
    .map(cut => `${shot.shot_id}（${shot.start_ms}–${shot.end_ms}ms，切点 ${cut}ms）`));
  if (conflicts.length) {
    throw Error(`SHOT_SPLIT_REQUIRES_STORYBOARD_REVISION:${conflicts.slice(0, 12).join('、')}${conflicts.length > 12 ? `等 ${conflicts.length} 处` : ''}。按 execution_plan 的生成段边界调整分镜，把完整动作和原台词安排在同一段；已保存分镜需沿原项目修订，并更新受影响的提示词和终审。`);
  }
  let start=0;
  for(const [index,segment] of segments.entries()) {
    const covered=shots.filter(shot=>shot.start_ms<segment.end_ms&&shot.end_ms>start);
    const locations=new Set(covered.map(shot=>shot.location_id));
    if(locations.size>1) {
      const evidence=covered.slice(0,12).map(shot=>`${shot.shot_id}=${shot.location_id}`).join('、');
      throw Error(`MULTI_LOCATION_SEGMENT_REQUIRES_REPLAN:第 ${index+1} 段（${start}–${segment.end_ms}ms）包含多个地点：${evidence}。连续续拍的同一生成段只使用一个地点，请按 execution_plan 调整镜头分配。`);
    }
    start=segment.end_ms;
  }
}

/** 编译不付费；默认连续续拍，显式独立路线按批准镜头规划调用。 */
export function compileProduction(state: any, plan: any[], ratio: string, resolution: string, capabilities:any=modelProfile(state)) {
  validateCurrent(state);
  if (!['16:9','9:16'].includes(ratio) || !['480p','720p'].includes(resolution)) throw Error('CONFIRMED_SPEC_REQUIRED:编译需要已确认的 ratio（16:9 或 9:16）和 resolution（480p 或 720p）。沿用项目已保存的规格，只确认尚未保存的项。');
  if (!Number.isSafeInteger(state.duration_ms) || state.duration_ms < 15000 || state.duration_ms > MAX_VIDEO_MS) throw Error(`INVALID_PROJECT_DURATION:视频总时长须为15–${MAX_VIDEO_MS / 1000}秒。`);
  const spec=state.project_spec;
  if(spec?.aspect_ratio && spec.aspect_ratio!==ratio) throw Error('PROJECT_SPEC_MISMATCH:aspect_ratio');
  if(spec?.resolution && spec.resolution!==resolution) throw Error('PROJECT_SPEC_MISMATCH:resolution');
  const shots=state.artifacts.shots.data.shots;
  const prompts=state.artifacts.prompts.data.prompts;
  const independent=spec?.production_strategy==='independent_shots';
  if(independent) {
    const capability=capabilities.supported_durations_ms;
    if(!capability)throw Error('MODEL_CAPABILITY_UNVERIFIED');
    if(shots.some(s=>s.duration_ms%1000||s.duration_ms<capability.min||s.duration_ms>capability.max))throw Error('INDEPENDENT_SHOT_DURATION_REQUIRES_REVISION');
    plan=shots.map(s=>({kind:'generate',seconds:s.duration_ms/1000}));
    if(plan.length>MAX_SEGMENTS)throw Error('TOO_MANY_INDEPENDENT_SHOTS');
  }
  resolveCreativeProfile(spec?.creative_profile, {
    durationMs: state.duration_ms, primaryStyle: spec?.style_profile,
    productionStrategy: spec?.production_strategy, segmentCount: plan.length, hardConstraints: spec?.hard_constraints,
  });
  if (!independent && state.schema_version === '3.1.0') {
    let end = 0;
    assertContinuousShotPlan(shots, plan.map(part => ({ end_ms: end += part.seconds * 1000 })));
  }
  let start=0;
  const segments=plan.map((part,index)=>{
    const end=start+part.seconds*1000;
    const covered=shots.filter(s=>s.start_ms<end && s.end_ms>start);
    if(state.schema_version==='3.1.0' && covered.some(s=>s.start_ms<start||s.end_ms>end)) throw Error('SHOT_SPLIT_REQUIRES_STORYBOARD_REVISION:镜头超出生成计划覆盖范围，请核对全片时长与 execution_plan。');
    const events=covered.map(s=>{
      const prompt = prompts.find(p=>p.shot_id===s.shot_id).prompt;
      const performance = renderShotPerformance(s, state.artifacts.assets.data, state.artifacts.script.data);
      const audio = renderShotAudio(s, state.artifacts.assets.data, state.artifacts.script.data);
      return `[${Math.max(start,s.start_ms)-start}–${Math.min(end,s.end_ms)-start}ms] ${prompt}${performance ? '\n'+performance : ''}${audio ? '\n'+audio : ''}`;
    }).join('\n');
    const constraints = [...new Set<string>((spec?.hard_constraints || []).filter(value => typeof value === 'string' && value.trim()))]
      .filter(value => !events.includes(value));
    const audioMarker = segmentAudioMarker(covered);
    const authored = constraints.length && events
      ? events + '\n【已批准项目约束】只应用本段相关要求，不提前重演其他段事件。\n' + constraints.join('\n')
      : events;
    const prompt = audioMarker ? authored + '\n' + audioMarker : authored;
    if (state.schema_version === '3.1.0' && events && capabilities?.seedance_family) {
      const mode = part.kind === 'extend' ? 'extend' : 'generate';
      assertSeedancePrompt(compileSeedancePrompt({
        model: capabilities.model_name, mode, creativeIntent: prompt, seconds: part.seconds, ratio, resolution,
        generateAudio: audioMarker !== AUDIO_MARKER.silent, referenceAssets: mode === 'extend' ? ['reference_video'] : [],
      }));
    }
    const result={index:index+1,start_ms:start,end_ms:end,shot_ids:covered.map(s=>s.shot_id),prompt};start=end;return result;
  });
  if (start!==state.duration_ms || segments.some(s=>!s.prompt)) throw Error('PRODUCTION_DURATION_MISMATCH');
  return {source_project_id:state.project_id,source_revision:state.revision,ratio,resolution,segments,specification:{prompt:segments[0].prompt,segmentPrompts:segments.map(s=>s.prompt),duration:state.duration_ms/1000,ratio,resolution,...(independent?{productionStrategy:'independent_shots',shotDurations:plan.map(p=>p.seconds)}:{})},strategy:independent?'independent_shots':'continuous_segments'};
}
