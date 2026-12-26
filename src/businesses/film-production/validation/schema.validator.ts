import { ITEM_ARRAYS, ITEM_TEXT_FIELDS, STAGE_ARRAYS } from '../contracts/fields.js';
export function requiredReviewScores(assets:any) {
  const required=['requirement_fidelity','narrative_quality','cinematic_quality','temporal_consistency','prompt_executability','structural_completeness'];
  if(assets?.characters?.length)required.push('character_consistency');
  if(assets?.scenes?.length)required.push('scene_consistency');
  return required;
}

/** 新项目使用严格协议；历史项目保持兼容，不把缺少旧字段自动认定为新稿。 */
export function validateV31(stage: string, value: any, state: any) {
  if(state.schema_version!=='3.1.0') return;
  const array=(object:any,key:string)=>{
    if(!Array.isArray(object?.[key])) throw Object.assign(
      Error(`SCHEMA_REQUIRED_ARRAY:${key}: 请在当前材料中以 JSON 数组提交 ${key}，保留已确认的条目，不要改成字符串或对象。`),
      {diagnosticField:key});
  };
  const text=(object:any,key:string)=>{if(typeof object[key]!=='string'||!object[key].trim())throw Error(`SCHEMA_REQUIRED_TEXT:${key}`);};
  const positive=(object:any,key:string,path:string)=>{if(!Number.isSafeInteger(object[key])||object[key]<=0)throw Error(`SCHEMA_REQUIRED_DURATION:${path}.${key}`);};
  if(stage==='creative') {array(value,'structure');array(value,'must_preserve');array(value,'assumptions');}
  if(stage==='script') {
    array(value,'scenes');array(value,'characters');array(value,'dialogue');
    for(const line of value.dialogue){text(line,'dialogue_id');text(line,'exact_text');text(line,'speaker_id');text(line,'scene_id');}
  }
  if(stage==='assets') {
    for(const key of STAGE_ARRAYS.assets) array(value,key);
    for(const scene of value.scenes){text(scene,'location_id');text(scene,'scene_state_id');}
    for(const current of value.scene_states)text(current,'location_id');
  }
  const requiredFields=ITEM_TEXT_FIELDS[stage];
  if(requiredFields) {
    const items=value[stage] || [];
    const missing=new Map<string,string>();
    for(const [index,item] of items.entries()) {
      for(const key of requiredFields) {
        if(!missing.has(key) && (typeof item?.[key]!=='string'||!item[key].trim())) {
          missing.set(key,`SCHEMA_REQUIRED_TEXT:${key} (${stage}[${index}])`);
        }
      }
    }
    if(missing.size)throw Error([...missing.values()].join('；'));
    for(const [index,item] of items.entries()) {
      positive(item,'duration_ms',`${stage}[${index}] shot_id=${String(item?.shot_id||'missing')}`);
      for(const key of ITEM_ARRAYS[stage][stage])array(item,key);
    }
  }
  if(stage==='review') {
    const fragment=(issue:any)=>JSON.stringify({issue_id:issue?.issue_id,description:issue?.description,evidence:issue?.evidence,location:issue?.location,responsible_agent:issue?.responsible_agent,recheck_criteria:issue?.recheck_criteria}).slice(0,360);
    text(value,'review_status');text(value,'review_id');text(value,'review_stage');
    array(value,'review_scope');array(value,'unverified_items');
    if(!value.reviewed_revisions||typeof value.reviewed_revisions!=='object')throw Error('MISSING_REVIEWED_REVISIONS');
    for(const stage of ['creative','script','assets','shots','prompts']) if(value.reviewed_revisions[stage]!==state.artifacts[stage]?.revision)throw Error(`REVIEW_REVISION_MISMATCH:${stage}`);
    const final=value.review_status==='PASS'||value.review_status==='PASS_WITH_WARNINGS';
    if(final) {
      if(value.review_stage!=='FINAL_REVIEW')throw Error('FINAL_REVIEW_REQUIRED');
      if(['creative','script','assets','shots','prompts'].some(s=>!value.review_scope.includes(s)))throw Error('FINAL_REVIEW_SCOPE_INCOMPLETE');
      const missing=requiredReviewScores(state.artifacts.assets?.data).filter(k=>!Number.isFinite(value.scores?.[k]));
      if(missing.length)throw Error('FINAL_REVIEW_SCORE_NOT_EVALUATED:缺少有效评分 '+missing.join(', ')+'。未核实项应列入 unverified_items 并返回 REVISE_REQUIRED，不能虚构分数。');
    }
    const ids=new Set();
    for(const [index,issue] of (value.issues || []).entries()) {
      for(const key of ['issue_id','description','evidence','location','responsible_agent','recheck_criteria']) {
        if(typeof issue?.[key]!=='string'||!issue[key].trim())throw Error(`SCHEMA_REQUIRED_TEXT:${key}:issues[${index}] issue_id=${String(issue?.issue_id||'missing')} fragment=${fragment(issue)}`);
      }
      if(!['director','creative','screenwriter','character','scene','storyboard','prompt-engineer','reviewer'].includes(issue.responsible_agent))throw Error(`INVALID_ISSUE_OWNER:issues[${index}] issue_id=${issue.issue_id} owner=${String(issue.responsible_agent)} fragment=${fragment(issue)}`);
      if(ids.has(issue.issue_id))throw Error(`DUPLICATE_ISSUE_ID:issues[${index}] issue_id=${issue.issue_id} fragment=${fragment(issue)}`);ids.add(issue.issue_id);
    }
  }
}
