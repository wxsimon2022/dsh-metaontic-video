import { validateAudio } from '../../../agents/quality/audio-validator.js';
import { validatePerformance } from '../validation/performance.validator.js';
import { evaluateStory } from '../evaluation/story-evaluation.js';
import { validateReviewProvenance } from '../reviews/review.provenance.js';
import { normalizeScript } from '../scripts/script.document.js';
import { validateTimeline } from '../validation/timeline.validator.js';
export { validateTimeline } from '../validation/timeline.validator.js';
import { validateContentEvidence } from '../validation/content.validator.js';
import { resolveDimensions } from '../profiles/profile.resolver.js';
import { validateIssueLifecycle, updateIssueRegistry } from '../reviews/issue.service.js';
import { validateV31 } from '../validation/schema.validator.js';
import { sourceRevisions } from '../contracts/index.js';
import { validateReferences } from '../validation/continuity.validator.js';
import { evaluateReview } from '../reviews/review.rules.js';
import { validateProfileArtifact } from '../profiles/index.js';
/** V2 创作数据与确定性校验。执行阶段独立于现有视频任务。 */
export const STAGES = ['creative', 'script', 'assets', 'shots', 'prompts', 'review'] as const;
function canonicalJson(value: any): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}
export function validateArtifact(stage: string, value: any, state: any) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('INVALID_ARTIFACT');
  const nonempty = (key: string) => { if (typeof value[key] !== 'string' || !value[key].trim()) throw Error(`MISSING_FIELD:${key}`); };
  if(stage==='review') {
    validateReviewProvenance(state,value);
    if(state.review_policy==='isolated_v1'&&['PASS','PASS_WITH_WARNINGS'].includes(value.review_status)) {
      const quality=evaluateStory(state.artifacts.script.data,value.story_assessment);
      if(['NOT_EVALUATED','PARTIAL'].includes(quality.artistic_status)) {
        const pending='pending' in quality ? quality.pending : undefined;
        const field=pending?.length?'criteria':'story_assessment';
        const missing=pending?.length ? pending.join('、') : 'story_assessment';
        throw Object.assign(Error(`STORY_QUALITY_NOT_EVALUATED: 未完成故事评价 ${missing}。请逐项核对批准稿场次，提供 scene_id 和 reason。证据不足时返回 REVISE_REQUIRED。`),{diagnosticField:field});
      }
      for(const criterion of value.story_assessment.criteria)if(criterion.status==='CONCERN'&&!value.issues?.some(i=>i.issue_id===criterion.issue_id))throw Error('STORY_CONCERN_ISSUE_REQUIRED');
    }
  }
  validateV31(stage,value,state);
  validateReferences(stage,value,state);
  validatePerformance(stage,value,state);
  validateAudio(stage,value,state);
  validateProfileArtifact(stage,value,state);
  validateContentEvidence(stage,value,state);
  if (stage === 'creative') {
    nonempty('theme'); nonempty('logline');
    if (value.structure !== undefined) {
      if (!Array.isArray(value.structure) || !value.structure.length) throw Error('INVALID_CREATIVE_STRUCTURE');
      const ids=value.structure.map(s=>s?.section_id);
      if (ids.some(id=>typeof id!=='string'||!id.trim()) || new Set(ids).size!==ids.length) throw Error('INVALID_SECTION_ID');
      if (value.structure.some(s=>!Number.isSafeInteger(s.duration_ms)||s.duration_ms<=0) || value.structure.reduce((n,s)=>n+s.duration_ms,0)!==state.duration_ms) throw Error('CREATIVE_DURATION_MISMATCH');
    }
    if (value.approval_questions !== undefined && (!Array.isArray(value.approval_questions)||value.approval_questions.length>3)) throw Error('TOO_MANY_CREATIVE_QUESTIONS');
  }
  if (stage === 'script') { nonempty('screenplay'); if (!Array.isArray(value.chapters) || !value.chapters.length || value.chapters.some(c => !Number.isSafeInteger(c.duration_ms) || c.duration_ms <= 0) || value.chapters.reduce((n,c) => n+c.duration_ms,0) !== state.duration_ms) throw Error('CHAPTER_DURATION_MISMATCH'); }
  if (stage === 'script') {
    if (value.approved_creative_revision !== undefined && value.approved_creative_revision !== state.approvals.creative) throw Error('CREATIVE_REVISION_MISMATCH');
    if (value.scenes !== undefined) {
      if (!Array.isArray(value.scenes) || !value.scenes.length) throw Error('INVALID_SCRIPT_SCENES');
      const ids=value.scenes.map(s=>s?.scene_id);
      if (ids.some(id=>typeof id!=='string'||!id.trim()) || new Set(ids).size!==ids.length) throw Error('INVALID_SCENE_ID');
      const chapterIds=value.chapters.map(c=>c.chapter_id);
      if (chapterIds.some(id=>typeof id!=='string'||!id.trim()) || new Set(chapterIds).size!==chapterIds.length) throw Error('INVALID_CHAPTER_ID');
      if (value.scenes.some(s=>!chapterIds.includes(s.chapter_id)||!Number.isSafeInteger(s.duration_ms)||s.duration_ms<=0)) throw Error('INVALID_SCENE_BUDGET');
      for (const chapter of value.chapters) {
        const scenes=value.scenes.filter(s=>s.chapter_id===chapter.chapter_id);
        if (!scenes.length || scenes.reduce((n,s)=>n+s.duration_ms,0)!==chapter.duration_ms) throw Error('SCENE_DURATION_MISMATCH');
        if (chapter.scene_ids !== undefined && (!Array.isArray(chapter.scene_ids)||chapter.scene_ids.length!==scenes.length||new Set(chapter.scene_ids).size!==scenes.length||chapter.scene_ids.some(id=>!scenes.some(s=>s.scene_id===id)))) throw Error('SCRIPT_SCENE_REF_MISMATCH');
      }
      if (value.dialogue !== undefined && (!Array.isArray(value.dialogue)||value.dialogue.some(d=>!d||typeof d.speaker_id!=='string'||!d.speaker_id.trim()||!ids.includes(d.scene_id)))) throw Error('INVALID_DIALOGUE_REF');
    }
  }
  if (stage === 'assets') for (const key of ['characters','scenes']) {
    if (!Array.isArray(value[key])) throw Error(`MISSING_FIELD:${key}`);
    const ids = value[key].map(v => v[key === 'characters' ? 'character_id' : 'scene_id']);
    if (ids.some(id => typeof id !== 'string' || !id) || new Set(ids).size !== ids.length) throw Error('INVALID_ASSET_ID');
  }
  if (stage === 'shots') {
    if (!Array.isArray(value.shots)) throw Error('MISSING_SHOTS');
    validateTimeline(value.shots, state.duration_ms);
    const assets = state.artifacts.assets.data;
    for (const shot of value.shots) if (!assets.scenes.some(s => s.scene_id === shot.scene_id) || !Array.isArray(shot.character_ids) || shot.character_ids.some(id => !assets.characters.some(c => c.character_id === id))) throw Error('MISSING_REF');
  }
  if (stage === 'prompts') {
    if (!Array.isArray(value.prompts)) throw Error('MISSING_PROMPTS');
    const shots = state.artifacts.shots.data.shots;
    const required = new Set(shots.map(s=>s.shot_id));
    const seen = new Set();
    const invalid = new Set();
    for (const item of value.prompts) {
      const id=item?.shot_id;
      if (!required.has(id) || seen.has(id) || typeof item?.prompt !== 'string' || !item.prompt.trim()) invalid.add(id || '缺少 shot_id');
      seen.add(id);
    }
    for (const id of required) if (!seen.has(id)) invalid.add(id);
    if (invalid.size || value.prompts.length!==shots.length) throw Error(`PROMPT_COVERAGE: 每个镜头须对应一条非空提示词，请核对缺失、重复或无效的镜头编号 ${[...invalid].slice(0,12).join('、')}。`);
  }
  if (stage === 'review' && value.review_status !== undefined) { evaluateReview(value); validateIssueLifecycle(value,state); return; }
  if (stage === 'review' && Array.isArray(value.issues) && value.issues.some(i => !i || !['blocker','major','minor','info'].includes(String(i.severity).toLowerCase()))) throw Error('INVALID_SEVERITY');
  if (stage === 'review' && (!Number.isInteger(value.score) || value.score < 85 || value.score > 100 || !Array.isArray(value.issues) || value.issues.some(i => String(i.severity).toLowerCase() === 'blocker') || value.passed !== true)) throw Error('REVIEW_BLOCKED');
}
export function commitArtifact(state: any, stage: string, value: any, expected: number) {
  if (state.revision !== expected) throw Error('REVISION_CONFLICT');
  if (state.status === 'STOPPED') throw Error('PROJECT_STOPPED');
  const index = STAGES.indexOf(stage as any);
  if (index < 0) throw Error('INVALID_STAGE');
  for (const upstream of STAGES.slice(0,index)) {
    if (!state.artifacts[upstream] || state.artifacts[upstream].stale) throw Error(`UPSTREAM_REQUIRED:${stage} 依赖的 ${upstream} ${state.artifacts[upstream] ? '已随上游修订失效' : '尚未提交'}。在原项目调用 next，先完成返回的阶段。`);
    if (['creative','script'].includes(upstream) && state.approvals[upstream] !== state.artifacts[upstream].revision) throw Error('APPROVAL_REQUIRED');
  }
  value=normalizeScript(state,stage,value);
  validateArtifact(stage,value,state);
  const previous=state.artifacts[stage];
  if (['creative','script'].includes(stage) && previous && !previous.stale
    && canonicalJson(previous.data)===canonicalJson(value)
    && canonicalJson(previous.source_revisions||{})===canonicalJson(sourceRevisions(state,stage))) return state;
  const next = structuredClone(state);
  next.revision++;
  if(stage==='review' && state.schema_version==='3.1.0') updateIssueRegistry(next,value);
  const dimensions=resolveDimensions(state.project_spec);
  next.artifacts[stage] = { dimension_profile_ref:{revision:dimensions.revision,profiles:Object.fromEntries(Object.entries(dimensions.profiles).map(([k,p]:[string,any])=>[k,{id:p.id,revision:p.revision}]))}, revision: next.revision, source_revisions:sourceRevisions(state,stage), ...(state.project_spec?.work_type?{profile_ref:{work_type:state.project_spec.work_type,profile_revision:state.project_spec.profile_revision}}:{}), data: value, stale: false };
  for (const downstream of STAGES.slice(index+1)) if (next.artifacts[downstream]) next.artifacts[downstream].stale = true;
  for (const approved of ['creative','script']) if (STAGES.indexOf(approved as any) >= index) delete next.approvals[approved];
  next.status = ['creative','script'].includes(stage) ? `WAIT_${stage.toUpperCase()}_APPROVAL` : stage === 'review' ? (value.review_status && !evaluateReview(value).passed ? value.review_status : 'FINAL_DELIVERY') : `${stage.toUpperCase()}_READY`;
  return next;
}
