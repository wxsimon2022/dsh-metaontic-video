import { sourceRevisions } from '../contracts/index.js';
import { validateArtifact, commitArtifact, STAGES } from './artifact.service.js';
/** 局部修订保留无关实体；全局时间或结构变化仍使整个相关阶段失效。 */
export function reviseEntities(state: any, stage: string, replacements: any[], expected: number) {
  const fields={script:['scenes','dialogue','characters','chapters'],assets:['characters','scenes','locations','scene_states','props'],shots:['shots'],prompts:['prompts']};
  const keys={dialogue:'dialogue_id',chapters:'chapter_id',characters:'character_id',scenes:'scene_id',locations:'location_id',scene_states:'scene_state_id',props:'prop_id',shots:'shot_id',prompts:'shot_id'};
  if (!fields[stage] || !Array.isArray(replacements) || !replacements.length) throw Error('INVALID_REVISION_SCOPE:局部 revise 必须提供至少一项 {collection,entity}；整段分镜重排请用 submit(stage:"shots")，不要改写 script。');
  const artifact=state.artifacts[stage];
  if (!artifact || artifact.stale) throw Error('UPSTREAM_REQUIRED');
  const data=structuredClone(artifact.data);
  const changed=new Set<string>();
  for (const replacement of replacements) {
    if (!fields[stage].includes(replacement?.collection)) {
      throw Error(`INVALID_COLLECTION:${stage} 修订须传 {collection,entity}，collection 可用 ${fields[stage].join('、')}；entity 使用原 ID 并保留未修改字段，从 read 读取完整实体。`);
    }
    const key=keys[replacement.collection];const id=replacement.entity?.[key];
    const items=data[replacement.collection];
    const index=Array.isArray(items)&&typeof id==='string'&&id.trim()?items.findIndex(v=>v?.[key]===id):-1;
    if(index<0)throw Error(`UNKNOWN_OR_DUPLICATE_ENTITY:${replacement.collection} 未找到对应的 ${key}。请 read 当前阶段，复制已有实体的原编号和完整字段；新增实体使用完整 submit。`);
    if(changed.has(`${replacement.collection}:${id}`))throw Error(`UNKNOWN_OR_DUPLICATE_ENTITY:${replacement.collection} 中同一个 ${key} 被多次修改。请合并为一份完整实体再提交。`);
    data[replacement.collection][index]=replacement.entity;changed.add(`${replacement.collection}:${id}`);
  }
  const next=commitArtifact(state,stage,data,expected);
  const affected=stage==='script' ? (state.artifacts.shots?.data.shots||[]).filter(s=>replacements.some(r=>r.collection==='chapters'||r.collection==='characters'&&s.character_ids?.includes(r.entity.character_id)||r.collection==='scenes'&&s.scene_id===r.entity.scene_id||r.collection==='dialogue'&&s.dialogue_refs?.includes(r.entity.dialogue_id))).map(s=>s.shot_id) : stage==='assets' ? state.artifacts.shots?.data.shots.filter(s=>changed.has(`scenes:${s.scene_id}`)||changed.has(`locations:${s.location_id}`)||changed.has(`scene_states:${s.scene_state_id}`)||s.character_ids.some(id=>changed.has(`characters:${id}`))||(s.prop_ids||[]).some(id=>changed.has(`props:${id}`))).map(s=>s.shot_id) || [] : replacements.map(r=>r.entity[keys[r.collection]]);
  // 仍将阶段标stale以阻止制作，但保留明确的实体集合供定向重写与重审。
  for (const downstream of STAGES.slice(STAGES.indexOf(stage as any)+1)) {
    if (next.artifacts[downstream]) next.artifacts[downstream].stale_entity_ids=affected;
  }
  next.last_change={stage,entity_ids:replacements.map(r=>r.entity[keys[r.collection]]),changed_entities:[...changed],affected_shot_ids:affected};
  return next;
}
/** 创建可恢复任务；幂等键绑定阶段与输入版本，重复调度返回同一任务。 */
export function scheduleTask(state: any, task: any) {
  const key=`${task.action}:${task.stage || 'production'}:${state.revision}`;
  const tasks=state.tasks || [];
  const existing=tasks.find(t=>t.key===key);
  if(existing)return existing;
  const result={...task,key,task_id:`TASK_${String(tasks.length+1).padStart(3,'0')}`,project_id:state.project_id,status:'ready',attempts:0,source_revision:state.revision,input_revisions:sourceRevisions(state,task.stage),revision_scope:task.scope || [],expected_outputs:task.stage?[`project.json#/artifacts/${task.stage}`]:[]};
  state.tasks=[...tasks,result];return result;
}
export function taskResult(state: any,key: string,status: string,errorCode?: string) {
  const task=state.tasks?.find(t=>t.key===key);
  if(!task)throw Error('UNKNOWN_TASK');
  if(task.source_revision!==state.revision && status!=='completed')throw Error('STALE_TASK');
  if(!['running','completed','failed'].includes(status))throw Error('INVALID_TASK_STATUS');
  if(task.status==='completed')return task;
  if(status==='completed') {
    const artifact=state.artifacts[task.stage];
    if(task.action!=='submit'||!artifact||artifact.stale||artifact.revision<=task.source_revision) throw Error('TASK_OUTPUT_REQUIRED');
    const inputs=sourceRevisions(state,task.stage);
    if(JSON.stringify(inputs)!==JSON.stringify(task.input_revisions)) throw Error('STALE_TASK_INPUTS');
    validateArtifact(task.stage,artifact.data,state);
    task.output_refs=[{artifact_ref:`project.json#/artifacts/${task.stage}`,revision:artifact.revision}];
    task.validation={status:'PASS',validated_at:new Date().toISOString()};
  }
  if(status==='running') {
    if(task.attempts>=3)throw Error('RETRY_EXHAUSTED');
    task.attempts++;
  }
  task.status=status;task.error_code=errorCode || null;return task;
}
