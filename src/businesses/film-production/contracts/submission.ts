import { validateTimeline } from '../validation/timeline.validator.js';
import { normalizeScript } from '../scripts/script.document.js';
import { validateArtifact } from '../artifacts/artifact.service.js';
import { STAGE_ARRAYS, ITEM_ARRAYS } from './fields.js';
import { jsonParseDiagnostic, parseJsonContent } from './json-content.js';
/** 仅检查候选，不写材料、不改变修订或批准，更不补造剧情道具。 */
export function checkSubmission(state:any,stage:string,content:unknown) {
 const text=typeof content==='string'?content:'';
 let data:any;
 try {data=typeof content==='string'?parseJsonContent(content):content;} catch(error:any) {
  return {valid:false,error_code:'INVALID_ARTIFACT_JSON',issues:[{path:'content',message:jsonParseDiagnostic(text,error,'content')}],expectedRevision:state.revision};
 }
 const arrays=STAGE_ARRAYS[stage]||[];
 if(!data||typeof data!=='object'||Array.isArray(data))return {valid:false,error_code:'INVALID_ARTIFACT',issues:[{path:'content',message:'材料顶层必须是 JSON 对象。'}],expectedRevision:state.revision};
 const issues=arrays.filter(k=>!Array.isArray(data[k])).map(k=>({path:k,message:`顶层 ${k} 必须是数组。${Array.isArray(data.data?.[k])?`请把 data.${k} 移到材料顶层，去掉 data 外壳。`:stage==='assets'&&k==='scenes'?'从已批准剧本 scenes 沿用原场次 scene_id，逐场补齐资产登记。':stage==='assets'&&k==='props'?'从已有资产和当前剧本补齐本片道具；确实没有道具才传 props:[]。':'无适用内容时显式提供 []。'}如有已批准内容，须完整保留，不得为通过校验清空。`}));
 for(const [collection,fields] of Object.entries(ITEM_ARRAYS[stage]||{})) {
  if(!Array.isArray(data[collection]))continue;
  data[collection].forEach((item,index)=>{
   if(!item||typeof item!=='object'||Array.isArray(item)){issues.push({path:`${collection}[${index}]`,message:'必须是对象。'});return;}
   for(const key of fields)if(!Array.isArray(item[key]))issues.push({path:`${collection}[${index}].${key}`,message:`${key} 必须是数组；从已批准登记表填写本镜引用，无对应内容才使用 []。`});
  });
 }
 if(issues.length)return {valid:false,error_code:'REQUIRED_ARTIFACT_ARRAYS',issues,expectedRevision:state.revision};
 if(stage==='script'&&state.script_policy==='canonical_v1'&&Array.isArray(data.scenes)&&Array.isArray(data.dialogue)) {
  data.scenes.forEach((scene,index)=>{
   if(!Array.isArray(scene?.beats)||!scene.beats.length)return;
   const refs=new Set(scene.beats.map(beat=>beat?.dialogue_ref));
   const missing=data.dialogue.filter(line=>line?.scene_id===scene.scene_id&&!refs.has(line.dialogue_id)).map(line=>line.dialogue_id);
   if(missing.length)issues.push({path:`scenes[${index}].beats`,message:`BEAT_DIALOGUE_COVERAGE:${scene.scene_id} 缺少 dialogue_ref：${missing.join('、')}。将这些对白编号各引用一次，保持原台词与剧情顺序。`});
  });
 }
 if(stage==='assets'&&Array.isArray(data.scenes)&&Array.isArray(state.artifacts?.script?.data?.scenes)) {
  const allowed=new Set(state.artifacts.script.data.scenes.map(scene=>scene.scene_id));
  data.scenes.forEach((scene,index)=>{
   if(!allowed.has(scene?.scene_id))issues.push({path:`scenes[${index}].scene_id`,message:`SCRIPT_SCENE_REF_MISMATCH:${String(scene?.scene_id)} 不在已批准剧本的场次登记中。沿用现有 scene_id；同场不同布置使用 scene_states。`});
  });
 }
 if(issues.length)return {valid:false,error_code:'ARTIFACT_VALIDATION_FAILED',issues,expectedRevision:state.revision};
 try {data=normalizeScript(state,stage,data);validateArtifact(stage,data,state);}catch(error) {
  const message=String(error?.message||'材料未通过校验');
  const shots=stage==='shots' ? data.shots : undefined;
  const index=shots && typeof error?.shotId==='string' ? shots.findIndex(shot=>shot.shot_id===error.shotId) : -1;
  issues.push({path:index>=0 ? `shots[${index}].${error.field}` : stage,message});
  // Timing can be checked independently of bad references, scene bindings or audio.
  if(Array.isArray(shots) && !/^(DUPLICATE_OR_MISSING_ID|GAP_OR_OVERLAP|SHOT_DURATION_MISMATCH|DURATION_MISMATCH)\b/.test(message)) {
    try { validateTimeline(shots,state.duration_ms); }
    catch(timing) { issues.push({path:'shots',message:timing.message}); }
  }
  if(Array.isArray(shots) && !message.startsWith('DIALOGUE_COVERAGE_GAP:') &&
     shots.every(shot=>Array.isArray(shot.dialogue_refs))) {
    const lines=state.artifacts?.script?.data?.dialogue;
    if(Array.isArray(lines)){
      const covered=new Set(shots.flatMap(shot=>shot.dialogue_refs));
      const missing=lines.filter(line=>line?.dialogue_id && !covered.has(line.dialogue_id));
      if(missing.length)issues.push({path:'shots',message:'DIALOGUE_COVERAGE_GAP: 请按场次补齐 dialogue_refs，保留原话。'+
        missing.slice(0,12).map(line=>line.scene_id+' / '+line.dialogue_id).join('、')});
    }
  }
  return {valid:false,error_code:'ARTIFACT_VALIDATION_FAILED',issues,expectedRevision:state.revision};
 }
 return {valid:true,stage,expectedRevision:state.revision,next_action:'submit',note:'仅候选材料校验通过，尚未保存或批准；submit 仍校验依赖、审批和当前修订。'};
}
