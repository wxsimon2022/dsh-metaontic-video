import { CREATIVE_PROFILE_REVISION, resolveCreativeProfile } from '../../../agents/core/creative-profile.js';
import { DIMENSION_FIELDS, assertDimensions, normalizeDimensionFields } from '../profiles/profile.resolver.js';
import { WORK_TYPES, NARRATIVE_MODES, canonicalWorkType, canonicalNarrativeMode, profileRevision, resolveProfile } from '../profiles/index.js';
const FIELDS=['production_strategy','genre','aspect_ratio','resolution','language','visual_style','target_audience','distribution_channel','target_model','work_type','narrative_mode','format','purpose','style_profile','tone'];
function normalizeEnums(input:any) {
 if(!input||typeof input!=='object'||Array.isArray(input))return input;
 const next={...input};
 if(next.work_type!==undefined)next.work_type=canonicalWorkType(next.work_type);
 if(next.narrative_mode!==undefined)next.narrative_mode=canonicalNarrativeMode(next.narrative_mode);
 return next;
}
function selectedCreativeProfile(spec: any, durationMs?: number) {
 return resolveCreativeProfile(spec.creative_profile, {
  durationMs, primaryStyle: spec.style_profile, workType: spec.work_type,
  productionStrategy: spec.production_strategy, hardConstraints: spec.hard_constraints, softPreferences: spec.soft_preferences,
 }).selected;
}
function validateTargetModel(value:any) {
 if(value==null)return;
 if(typeof value!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/.test(value)||/^(placeholder|unknown|tbd|todo|example|model_id|target_model)$/i.test(value))throw Error('INVALID_TARGET_MODEL:请使用工具 execution_plan.model_name 返回的实际模型ID；未指定时省略，不能填写占位文字。');
}
/** 原始需求永远保留；未指定规格明确为UNKNOWN，不能替用户确认。 */
export function createProjectSpec(title:string,idea:string,duration:number,input:any={}) {
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('INVALID_PROJECT_SPEC');
  input=normalizeEnums(input);
  if(Object.keys(input).some(k=>!FIELDS.includes(k)&&!['hard_constraints','soft_preferences','references','creative_profile'].includes(k)))throw Error('UNKNOWN_PROJECT_SPEC_FIELD');
  for(const key of FIELDS)if(input[key]!==undefined&&(typeof input[key]!=='string'||!input[key].trim()))throw Error(`INVALID_PROJECT_SPEC:${key}`);
  if(input.aspect_ratio && !['16:9','9:16'].includes(input.aspect_ratio))throw Error('INVALID_PROJECT_SPEC:aspect_ratio');
  if(input.resolution && !['480p','720p'].includes(input.resolution))throw Error('INVALID_PROJECT_SPEC:resolution');
  if(input.production_strategy && !['continuous_segments','independent_shots'].includes(input.production_strategy))throw Error('INVALID_PRODUCTION_STRATEGY');
  validateTargetModel(input.target_model);
  if(input.work_type && !WORK_TYPES.includes(input.work_type))throw Error(`UNKNOWN_WORK_TYPE:收到无效选项 ${JSON.stringify(input.work_type)}；可用 ID：${WORK_TYPES.join(', ')}`);
  if(input.narrative_mode && !NARRATIVE_MODES.includes(input.narrative_mode))throw Error(`UNKNOWN_NARRATIVE_MODE:收到无效选项 ${JSON.stringify(input.narrative_mode)}；可用 ID：${NARRATIVE_MODES.join(', ')}`);
  for(const key of ['hard_constraints','soft_preferences','references'])if(input[key]!==undefined&&(!Array.isArray(input[key])||input[key].some(v=>typeof v!=='string'||!v.trim())))throw Error(`INVALID_PROJECT_SPEC:${key}必须是非空字符串数组，例如[\"保留用户原台词\"]；没有要求时省略或用[]，不能传一段文字或对象。`);
  input=normalizeDimensionFields(input);
  const dimensionSelected=['genre','format','purpose','style_profile'].some(k=>input[k]!==undefined);
  assertDimensions({...input,dimension_profile_revision:dimensionSelected?'1':null});
  const creative = selectedCreativeProfile(input, duration);
  return {...(input.creative_profile !== undefined ? {creative_profile:creative,creative_profile_revision:CREATIVE_PROFILE_REVISION} : {}),dimension_profile_revision:dimensionSelected?'1':null,title,original_idea:idea,target_duration_ms:duration,...Object.fromEntries(FIELDS.map(k=>[k,input[k] || null])),profile_revision:input.work_type?profileRevision(input.work_type):null,hard_constraints:input.hard_constraints || [],soft_preferences:input.soft_preferences || [],references:input.references || [],provenance:{title:'USER_SPECIFIED',original_idea:'USER_SPECIFIED',target_duration_ms:'USER_SPECIFIED',...Object.fromEntries(FIELDS.map(k=>[k,input[k]?'USER_SPECIFIED':'UNKNOWN']))}};
}

/** 类型变更保留材料但使其失效，清除旧批准并增加修订；不会付费或重做视频。 */
export function configureProfile(state:any,input:any,expected:number) {
  if(state.revision!==expected)throw Error('REVISION_CONFLICT');
  if(state.status==='STOPPED')throw Error('PROJECT_STOPPED');
  const scope=input?.change_scope;
  if(scope!==undefined&&!['visual_only','story'].includes(scope))throw Error('INVALID_CHANGE_SCOPE');
  if(input && typeof input==='object'&&!Array.isArray(input)) {input={...input};delete input.change_scope;}
  input=normalizeEnums(input);
  if(scope==='visual_only' && Object.keys(input||{}).some(k=>!['visual_style','style_profile','tone','creative_profile'].includes(k)))throw Error('VISUAL_SCOPE_CONFLICT');
  const allowed=['production_strategy','work_type','narrative_mode','visual_style','target_model','creative_profile',...DIMENSION_FIELDS];
  if(!input||typeof input!=='object'||Array.isArray(input)||!Object.keys(input).length||Object.keys(input).some(k=>!allowed.includes(k)))throw Error('INVALID_PROFILE_SELECTION:只传本次修改的字段。选择作品类型时请复制用户确认的 nextTask.choices 对应的 tool_arguments，不要传整份项目或候选项。可修改字段：'+allowed.join(', '));
  if(input.work_type!==undefined&&!WORK_TYPES.includes(input.work_type))throw Error(`INVALID_PROFILE_SELECTION:work_type 收到无效选项 ${JSON.stringify(input.work_type)}；可用 ID：${WORK_TYPES.join(', ')}`);
  if(input.narrative_mode!==undefined&&!NARRATIVE_MODES.includes(input.narrative_mode))throw Error(`UNKNOWN_NARRATIVE_MODE:收到无效选项 ${JSON.stringify(input.narrative_mode)}；可用 ID：${NARRATIVE_MODES.join(', ')}`);
  for(const [key,value] of Object.entries(input))if(key!=='creative_profile'&&!(value===null&&[...DIMENSION_FIELDS,'visual_style','target_model'].includes(key as any))&&(typeof value!=='string'||!value.trim()))throw Error(`INVALID_PROJECT_SPEC:${key}`);
  if(input.production_strategy && !['continuous_segments','independent_shots'].includes(input.production_strategy))throw Error('INVALID_PRODUCTION_STRATEGY');
  validateTargetModel(input.target_model);
  input=normalizeDimensionFields(input);
  const old=state.project_spec || {};
  const spec={...old,...input};
  spec.profile_revision=spec.work_type?profileRevision(spec.work_type):null;
  if(DIMENSION_FIELDS.some(k=>Object.hasOwn(input,k)&&k!=='tone'))spec.dimension_profile_revision='1';
  const oldCreative = selectedCreativeProfile(old, state.duration_ms);
  let creative = oldCreative;
  if (Object.hasOwn(input, 'creative_profile')) {
    const patch = selectedCreativeProfile({ creative_profile: input.creative_profile });
    creative = selectedCreativeProfile({
      ...spec, creative_profile: Object.fromEntries(Object.entries({
        ...(input.creative_profile === null ? {} : oldCreative),
        ...Object.fromEntries(Object.keys(input.creative_profile || {}).map(key => [key, patch[key] || []])),
      }).filter(([, values]) => values.length)),
    }, state.duration_ms);
    spec.creative_profile = creative;
    spec.creative_profile_revision = CREATIVE_PROFILE_REVISION;
  }
  resolveProfile(spec);assertDimensions(spec);selectedCreativeProfile(spec, state.duration_ms);
  const creativeChanges = [...new Set([...Object.keys(oldCreative), ...Object.keys(creative)])]
    .filter(key => JSON.stringify(oldCreative[key]) !== JSON.stringify(creative[key]));
  if (scope === 'visual_only' && creativeChanges.some(key => ['genres','narrative'].includes(key))) throw Error('VISUAL_SCOPE_CONFLICT');
  const changed=Object.keys(input).filter(k=>k==='creative_profile'?creativeChanges.length>0:old[k]!==spec[k]);
  if((old.profile_revision??null)!==spec.profile_revision)changed.push('profile_revision');
  if((old.dimension_profile_revision??null)!==(spec.dimension_profile_revision??null))changed.push('dimension_profile_revision');
  if(!changed.length)return structuredClone(state);
  const next=structuredClone(state);
  next.project_spec={...spec,provenance:{...old.provenance,...Object.fromEntries(Object.keys(input).map(k=>[k,'USER_SPECIFIED']))}};
  next.revision++;
  const creativeVisualOnly = creativeChanges.every(key=>['styles','cinematography','mood'].includes(key));
  if(scope!=='story' && creativeVisualOnly && changed.every(k=>['creative_profile','target_model','production_strategy','visual_style','style_profile','dimension_profile_revision',...(scope==='visual_only'?['tone']:[])].includes(k))) {
    const visualStages = changed.every(k => k === 'creative_profile') && !creativeChanges.includes('styles')
      ? ['shots','prompts','review'] : ['assets','shots','prompts','review'];
    const affected=visualStages.filter(k=>next.artifacts[k]);
    for(const stage of affected)next.artifacts[stage].stale=true;
    next.status=visualStages.includes('assets')?'ASSET_DESIGN':'SHOTS_REVISE';
    next.last_change={stage:'project_spec',changed_fields:changed,previous_target_model:old.target_model||null,affected_artifacts:affected,approval_impact:changed.some(k=>['visual_style','style_profile','tone','creative_profile'].includes(k))?'PRESERVE_STORY_RECHECK_VISUAL_ARTIFACTS':changed.includes('production_strategy')?'PRESERVE_STORY_RECHECK_PRODUCTION_PLAN':'PRESERVE_CREATIVE_AND_SCRIPT_RECHECK_MODEL_DEPENDENT_ARTIFACTS'};
    return next;
  }
  for(const artifact of Object.values(next.artifacts) as any[])artifact.stale=true;
  next.approvals={};next.status='REQUIREMENT_ANALYSIS';
  next.last_change={stage:'project_spec',changed_fields:changed,previous_profile:{work_type:old.work_type || null,profile_revision:old.profile_revision || null},affected_artifacts:Object.keys(next.artifacts),approval_impact:'REAPPROVE_CREATIVE_AND_SCRIPT'};
  return next;
}
