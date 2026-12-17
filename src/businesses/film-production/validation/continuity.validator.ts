import { sourceRevisions } from '../contracts/index.js';
function registry(items: any, key: string) {
  if (!Array.isArray(items)) throw Error(`INVALID_REGISTRY:${key}`);
  const rows=new Map<string,any>();
  const firstIndexes=new Map<string,number>();
  const problems:string[]=[];
  for(const [index,item] of items.entries()) {
    const id=item?.[key];
    if(typeof id!=='string'||!id.trim()) {
      problems.push(`第 ${index+1} 项缺少有效的 ${key}`);
    } else if(firstIndexes.has(id)) {
      problems.push(`编号 ${id} 在第 ${firstIndexes.get(id)!+1}、${index+1} 项重复`);
    } else {
      firstIndexes.set(id,index);
      rows.set(id,item);
    }
  }
  if(problems.length) {
    const hint=key==='location_id'?'同一物理地点在 locations 只登记一次。不同时间、灯光和道具状态写入 scene_states，引用原 location_id。':'保留原有引用，核对登记项编号后再提交。';
    throw Error(`INVALID_REGISTRY_ID:${key}：${problems.slice(0,8).join('；')}${problems.length>8?`等 ${problems.length} 处`:''}。${hint}`);
  }
  return rows;
}
function refs(ids: any, map: Map<any,any>, kind: string, item:any) {
  if (!Array.isArray(ids)) throw Error(`INVALID_REFERENCE:${kind}`);
  const seen = new Set();
  const problems:string[] = [];
  for (const id of ids) {
    if (seen.has(id)) problems.push(`重复引用 ${String(id)}`);
    else if (!map.has(id)) problems.push(`未登记 ${String(id)}`);
    seen.add(id);
    if (problems.length === 8) break;
  }
  if (problems.length) {
    const field = kind === 'dialogue' ? 'dialogue_refs' : kind + '_ids';
    const context = item.shot_id ? `镜头 ${item.shot_id} 的 ` : '';
    throw Object.assign(Error(`INVALID_REFERENCE:${kind}:${context}${field} 存在${problems.join('、')}。请核对已批准的编号，保留实际需要的引用。`), {shotId:item.shot_id, field});
  }
}
export function validateReferences(stage: string, value: any, state: any) {
  const expected=sourceRevisions(state,stage);
  if(value.source_revisions !== undefined) {
    if(!value.source_revisions||typeof value.source_revisions!=='object'||Array.isArray(value.source_revisions)) throw Error('INVALID_SOURCE_REVISIONS');
    for(const [key,rev] of Object.entries(value.source_revisions)) if(expected[key]!==rev) throw Error(`SOURCE_REVISION_MISMATCH:${key}`);
    if(state.schema_version==='3.1.0' && Object.keys(expected).some(k=>value.source_revisions[k]!==expected[k])) throw Error('INCOMPLETE_SOURCE_REVISIONS');
  }
  const script=stage==='script'?value:state.artifacts.script?.data;
  const lines=script?.dialogue_lines || script?.dialogue || [];
  const dialogue=lines.some(d=>d.dialogue_id!==undefined)?registry(lines,'dialogue_id'):new Map();
  if(stage==='script' && dialogue.size) for(const line of lines) if(typeof line.exact_text!=='string'||!line.exact_text.trim()) throw Error('INVALID_DIALOGUE_TEXT');
  if(stage==='script'||stage==='creative') return;
  const assets=stage==='assets'?value:state.artifacts.assets?.data;
  if(!assets) return;
  const characters=registry(assets.characters,'character_id');
  const scenes=registry(assets.scenes,'scene_id');
  const locations=assets.locations===undefined?null:registry(assets.locations,'location_id');
  const states=assets.scene_states===undefined?null:registry(assets.scene_states,'scene_state_id');
  const props=assets.props===undefined?null:registry(assets.props,'prop_id');
  const costumes=registry(assets.characters.flatMap(c=>c.costumes || []),'costume_id');
  const check=(item:any)=>{
    if(item.character_ids!==undefined) refs(item.character_ids,characters,'character',item);
    if(item.location_id!==undefined && (!locations||!locations.has(item.location_id))) throw Error('INVALID_REFERENCE:location');
    if(item.scene_state_id!==undefined) {
      const current=states?.get(item.scene_state_id);
      if(!current || (item.location_id!==undefined && current.location_id!==item.location_id)) {
        if(stage==='shots'||stage==='prompts') throw Error(`INVALID_REFERENCE:scene_state:${stage==='prompts'?'提示词对应的':''}镜头 ${item.shot_id||'未知'} 引用的地点状态 ${item.scene_state_id} 不存在或对应地点 ${current?.location_id||'未登记'} 与镜头地点 ${item.location_id||'未填写'} 不一致；请为该镜头选择地点匹配的已登记状态。`);
        throw Error(`INVALID_REFERENCE:scene_state:资产的场次 ${item.scene_id||'未指定'} 引用状态 ${item.scene_state_id}，登记地点为 ${current?.location_id||'未登记'}，本项地点为 ${item.location_id||'未填写'}。请在 scene_states 登记该状态，并使地点与引用处一致。`);
      }
    }
    if(item.prop_ids!==undefined) refs(item.prop_ids,props || new Map(),'prop',item);
    if(item.costume_ids!==undefined) refs(item.costume_ids,costumes,'costume',item);
  };
  if(stage==='assets') {
    for(const scene of assets.scenes) {
      check(scene);
      if(script?.scenes && !script.scenes.some(s=>s.scene_id===scene.scene_id)) throw Error('SCRIPT_SCENE_REF_MISMATCH');
    }
    if(script?.scenes?.some(s=>!scenes.has(s.scene_id))) throw Error('MISSING_SCRIPT_SCENE');
    for(const current of assets.scene_states || []) {
      check(current);
      if(current.scene_id!==undefined&&!scenes.has(current.scene_id))throw Error('INVALID_REFERENCE:scene_state_scene');
    }
    for(const costume of costumes.values()) if(costume.character_id!==undefined&&!characters.has(costume.character_id)) throw Error('INVALID_REFERENCE:costume_owner');
    if(script?.characters) {
      const cast=registry(script.characters,'character_id');
      if([...cast.keys()].some(id=>!characters.has(id)) || [...characters.keys()].some(id=>!cast.has(id))) throw Error('SCRIPT_CHARACTER_COVERAGE');
    }
    for(const line of lines) if(!characters.has(line.speaker_id)) throw Error('INVALID_REFERENCE:speaker');
  }
  if(stage==='shots'||stage==='prompts') {
    const voiceOverSpeakers = new Set((script?.characters || [])
      .filter(character => character.role === 'VOICE_OVER')
      .map(character => character.character_id));
    const shots=stage==='shots'?value.shots:state.artifacts.shots.data.shots;
    const shotMap=new Map(shots.map(s=>[s.shot_id,s]));
    for(const item of stage==='shots'?shots:value.prompts) {
      check(item);
      const shot:any=stage==='shots'?item:shotMap.get(item.shot_id);
      if(!shot) throw Error('INVALID_REFERENCE:shot');
      if(stage==='shots') {
        const scene=scenes.get(shot.scene_id);
        if(!scene) throw Error('INVALID_REFERENCE:scene');
        const current=states?.get(shot.scene_state_id);
        if(current?.scene_id!==undefined&&current.scene_id!==shot.scene_id) {
          const candidates=[...(states?.values()||[])].filter(entry=>
            entry.location_id===shot.location_id &&
            (entry.scene_id===shot.scene_id || (entry.scene_id===undefined && entry.scene_state_id===scene.scene_state_id)));
          const recovery=candidates.length
            ? `场次 ${shot.scene_id} 在当前地点已登记的状态：${candidates.map(entry=>entry.scene_state_id).join('、')}。请按镜头实际内容选择。`
            : `场次 ${shot.scene_id} 在当前地点没有可用状态，请先核对资产登记和剧本场次。`;
          throw Error(`SHOT_SCENE_STATE_MISMATCH:镜头 ${shot.shot_id} 属于场次 ${shot.scene_id}，状态 ${shot.scene_state_id} 属于场次 ${current.scene_id}。${recovery}`);
        }
        const registeredLocation=current?.scene_id===shot.scene_id&&current?.location_id===shot.location_id;
        if(shot.location_id!==undefined && scene.location_id!==shot.location_id&&!registeredLocation) throw Error(`SHOT_LOCATION_MISMATCH:镜头 ${shot.shot_id} 的地点 ${shot.location_id} 未绑定场次 ${shot.scene_id}；请选择场次主地点 ${scene.location_id} 或该场次已登记的地点状态，不要为通过校验随意修改画面地点。`);
        if(shot.chapter_id!==undefined && script?.scenes && !script.scenes.some(s=>s.scene_id===shot.scene_id&&s.chapter_id===shot.chapter_id)) throw Error('SHOT_CHAPTER_MISMATCH');
        for(const id of shot.costume_ids || []) if(!shot.character_ids.includes(costumes.get(id)?.character_id)) throw Error(`COSTUME_CHARACTER_MISMATCH:镜头 ${shot.shot_id} 的服装 ${id} 未匹配出镜人物。核对已登记服装的归属；仅旁白的角色无需登记为出镜人物。`);
      }
      if(item.dialogue_refs!==undefined) {
        refs(item.dialogue_refs,dialogue,'dialogue',item);
        for(const id of item.dialogue_refs) {
          const line=dialogue.get(id);
          const narration = Array.isArray(shot.sound_design?.cues) && shot.sound_design.cues.some(cue => cue?.track === 'narration' && cue.dialogue_id === id);
          if(line.scene_id!==shot.scene_id) throw Error(`DIALOGUE_CONTEXT_MISMATCH:镜头 ${shot.shot_id} 属于场次 ${shot.scene_id}，对白 ${id} 属于场次 ${line.scene_id}。请将该对白安排在原场次的镜头，保留原台词。`);
          const voiceOver = characters.has(line.speaker_id) && (narration || voiceOverSpeakers.has(line.speaker_id));
          if(!shot.character_ids.includes(line.speaker_id) && !voiceOver) throw Error(`DIALOGUE_CONTEXT_MISMATCH:镜头 ${shot.shot_id} 引用对白 ${id}，但镜头未登记说话人 ${line.speaker_id}。请核对人物是否出镜；确属旁白时，用 narration 声轨引用原对白。`);
          if(stage==='prompts' && !(shot.dialogue_refs || []).includes(id)) throw Error('DIALOGUE_NOT_IN_SHOT');
        }
      }
      if(stage==='prompts') {
        const required=shot.dialogue_refs || [];
        for(const id of required) if(!item.prompt.includes(dialogue.get(id)?.exact_text)) throw Error(`DIALOGUE_TEXT_MISMATCH:${shot.shot_id} 缺少对白 ${id} 原文。`);
        if(script?.document_source==='structured_script_v1'&&required.length>1) {
          const canonical=script.scenes.find(scene=>scene.scene_id===shot.scene_id)?.beats
            ?.map(beat=>beat.dialogue_ref).filter(id=>required.includes(id)) || [];
          if(canonical.length===required.length) {
            let cursor=0;
            for(const id of canonical) {
              const text=dialogue.get(id).exact_text;
              const index=item.prompt.indexOf(text,cursor);
              if(index<0)throw Error(`DIALOGUE_ORDER_MISMATCH:${shot.shot_id} 请按批准稿顺序呈现对白 ${canonical.join(' → ')}，逐字保留原文。`);
              cursor=index+text.length;
            }
          }
        }
        for(const key of ['location_id','scene_state_id','duration_ms']) if(item[key]!==undefined&&item[key]!==shot[key]) throw Error(`PROMPT_SHOT_MISMATCH:${key}：镜头 ${shot.shot_id} 的 ${key} 应为 ${JSON.stringify(shot[key])}。请省略提示词中的该字段以沿用原分镜，或核对 shot_id，不要改写原分镜。`);
      }
    }
    if(stage==='shots' && dialogue.size) {
      const covered=new Set(shots.flatMap(s=>s.dialogue_refs || []));
      const missing=[...dialogue.keys()].filter(id=>!covered.has(id));
      if(missing.length) throw Error(`DIALOGUE_COVERAGE_GAP: 缺少 ${missing.length} 条对白引用，请在对应场次的镜头 dialogue_refs 中补齐批准稿编号 ${missing.slice(0,12).join('、')}${missing.length>12?' 等':''}。`);
      if(script?.document_source==='structured_script_v1') {
        const placements=new Map<string,{shot_id:string;start_ms:number}>();
        for(const shot of shots) for(const id of shot.dialogue_refs || []) {
          const previous=placements.get(id);
          if(previous) throw Error(`DIALOGUE_DUPLICATE_PLACEMENT:对白 ${id} 同时出现在镜头 ${previous.shot_id} 和 ${shot.shot_id}。请保留一次完整对白；刻意重复时须在剧本中登记为独立节拍。`);
          placements.set(id,shot);
        }
        for(const scene of script.scenes) {
          let previous:{shot_id:string;start_ms:number}|undefined;
          for(const beat of scene.beats || []) {
            const current=placements.get(beat.dialogue_ref);
            if(!current)continue;
            if(previous && current.start_ms<previous.start_ms) throw Error(`DIALOGUE_ORDER_MISMATCH:${scene.scene_id} 的镜头 ${previous.shot_id} 与 ${current.shot_id} 改变了批准稿的对白顺序。请按原节拍调整镜头。`);
            previous=current;
          }
        }
      }
    }
  }
}
