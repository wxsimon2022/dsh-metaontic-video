import { validateProductBible, validateProductClaimRefs } from '../../../agents/skills/commercial-product.js';
/** 确定性部分只检查证据齐备和可执行预算，不把艺术偏好作为事实错误。 */
export function narrativeDiagnostics(script:any) {
 return (script?.scenes||[]).flatMap(scene=>{
  const lines=(script.dialogue||[]).filter(d=>d.scene_id===scene.scene_id);
  const chars=lines.reduce((n,d)=>n+Array.from(String(d.exact_text||'').replace(/[\s，。！？、；：,.!?]/g,'')).length,0);
  const estimate=Math.ceil(chars/4*1000);
  return estimate>scene.duration_ms?[{category:'SPEECH_BUDGET_RISK',scene_id:scene.scene_id,speech_estimate_ms:estimate,duration_ms:scene.duration_ms,kind:'WARNING',reason:'按每秒约4字初估已超过场次预算，需结合语速、动作与停顿人工复核。'}]:[];
 });
}
export function validateContentEvidence(stage:string,value:any,state:any) {
 if(stage==='creative'&&value.product_bible!==undefined)validateProductBible(value.product_bible);
 if(stage==='script'&&(value.product_claim_refs!==undefined||state.artifacts?.creative?.data?.product_bible))validateProductClaimRefs(value,state.artifacts?.creative?.data?.product_bible);
 if(state.quality_policy!=='evidence_v1')return;
 const text=(v:any)=>typeof v==='string'&&!!v.trim();
 if(stage==='creative')for(const section of value.structure||[]) {
  if(!text(section.purpose)||!(text(section.visual_evidence)||Array.isArray(section.visual_evidence)&&section.visual_evidence.some(text)))throw Error('CREATIVE_VISIBLE_EVIDENCE_REQUIRED');
 }
 if(stage==='script')for(const scene of value.scenes||[]) {
  const missing=['scene_goal','entry_state','exit_state'].filter(key=>!text(scene[key]));
  if(!Array.isArray(scene.key_actions)||!scene.key_actions.length||!scene.key_actions.every(text))missing.push('key_actions');
  if(missing.length)throw Error(`SCENE_ACTION_EVIDENCE_REQUIRED:${scene.scene_id} 缺少 ${missing.join('、')}。动作节拍使用 action，台词使用 dialogue_ref，保留原稿顺序。`);
 }
 if(stage==='review'&&['PASS','PASS_WITH_WARNINGS'].includes(value.review_status)) {
  for(const [key,score] of Object.entries(value.scores||{}))if(score!==null&&!text(value.score_evidence?.[key]))throw Error('REVIEW_SCORE_EVIDENCE_REQUIRED:'+key);
  const scenes=state.artifacts.script.data.scenes;
  if(!Array.isArray(value.theme_evidence)||!value.theme_evidence.length||value.theme_evidence.some(e=>!scenes.some(s=>s.scene_id===e.scene_id)||!text(e.evidence)))throw Error('THEME_EVIDENCE_REQUIRED');
  const warnings=narrativeDiagnostics(state.artifacts.script.data);
  const checks=Array.isArray(value.budget_checks)?value.budget_checks:[];
  const missing=warnings.filter(w=>!checks.some(c=>c?.scene_id===w.scene_id&&['ACCEPTED_WITH_REASON','REVISED'].includes(c.status)&&text(c.evidence)));
  if(missing.length)throw Error('SPEECH_BUDGET_REVIEW_REQUIRED:'+missing.map(w=>w.scene_id).join('、')+' 缺少对白时长复核依据。请核对实际语速、停顿与动作时间，无法容纳时修订剧本再审核。');
 }
}
