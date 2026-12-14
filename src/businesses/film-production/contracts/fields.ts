/** 角色任务、候选预检与提交校验共用的数组字段定义。 */
export const STAGE_ARRAYS:Record<string,string[]>={
 creative:['structure','must_preserve','assumptions'],script:['characters','chapters','scenes','dialogue'],assets:['characters','scenes','locations','scene_states','props'],shots:['shots'],prompts:['prompts'],review:['issues','review_scope','unverified_items'],
};
export const ITEM_ARRAYS:Record<string,Record<string,string[]>>={
 shots:{shots:['character_ids','prop_ids','costume_ids','dialogue_refs']},
 prompts:{prompts:['dialogue_refs']},
};
export const ITEM_TEXT_FIELDS: Record<string,string[]> = {
 shots:['chapter_id','scene_id','location_id','scene_state_id','narrative_purpose'],
 prompts:['shot_id','location_id','scene_state_id','generation_mode','prompt'],
};
const STAGE_INSTRUCTIONS: Record<string,string> = {
 script:'场次 beats 的动作写 action，原台词使用 dialogue_ref，按实际发生顺序排列。存在已批准 creative.product_bible 时必须提供 product_claim_refs 数组；每项为 {scene_id,selling_point_ids}，将含商品事实或卖点的场次映射到已批准商品档案中的 selling_points.id。纯展示场次可以不映射；全片没有事实主张时传 []。不得引用未知、推断或创意信息作为商品事实。没有商品档案时不要添加该字段。',
 assets:'assets 顶层必须包含 characters、scenes、locations、scene_states、props 五个数组；地点和状态分别放在 locations、scene_states，不合并对象或增加临时字段。同一物理地点在 locations 只登记一次；时段、灯光或陈设变化写成独立 scene_states，各自引用原 location_id 且使用唯一 scene_state_id。场次如填 scene_state_id，必须引用已登记且 location_id 与该场次匹配的状态。道具放在 props，不只写入描述；保留已有人物与道具，无对应内容才用 []。人物可选 performance_profile，其中 attributes 为 {key,value,source} 数组，source 仅 user/reference/inferred/creative；前两种仅记录用户明确或素材已证实的特征。relationships 为 {character_id,behavior} 数组，只引用在档人物，写熟悉程度、站位或应答方式，不套年龄性别职业刻板印象。',
 shots:'每镜使用唯一 shot_id，start_ms 和 end_ms 为整数毫秒，按顺序首尾相接，覆盖完整时间线。镜头已引用已登记的场次和状态时，可省略可推导的 chapter_id、location_id，duration_ms 可从起止时间推导。连续续拍先按 execution_plan.segments 分配镜头，每镜完整落在一个生成段内，动作和原台词不跨切点，同一生成段只安排一个地点。scene_state_id 按镜头 scene_id 和 location_id 从资产登记一起核对；同地点的其他场次状态不能复用。character_ids、prop_ids、costume_ids、dialogue_refs 引用批准登记表；costume_ids 只列本镜实际出镜人物的已登记服装，先核对服装的 character_id 已在本镜 character_ids；空镜或仅旁白且角色未出镜时不填该角色服装，dialogue_refs 引用本镜剧本对白，无对白才为空。剧本角色明确标记 VOICE_OVER 的旁白可引用同场对白，无需列为出镜人物。复杂人物镜头可加 performance：entry/exit 为 {character_id,position,posture,gaze,gaze_target_id,emotion,costume_id} 数组；props_start/props_end 为 {prop_id,holder_id,position} 数组，落在桌上等无持有人时省略 holder_id。beats 按本镜相对毫秒记录 {actor_id,start_ms,end_ms,action,target_id,prop_ids,dialogue_id,expression}，actor_id、两端时间与 action 必须填写，其他字段按需；同一动作与其对白写在同一 beat。人物站位、姿态或视线发生变化时，必须为该人物填入实际动作 beat；entry/exit 只记录状态。换造型、换情绪、跳接或刻意抢话分别补 costume_change_reason、emotion_trigger、transition_reason 或 overlap_dialogue_reason。表情标记仅按需选一项 happy/surprised/awkward/angry/tense/sad/doubtful/smug/dismissive/resigned/shy/moved/hesitant/calm/afraid/thoughtful。',
 prompts:'逐镜传批准镜头的 shot_id、dialogue_refs，优先省略可推导字段，勿重新估算时长；location_id、scene_state_id、duration_ms 可由该镜头补齐，显式提供时必须一致；generation_mode 按实际输入填写 text_to_video 或 image_to_video；prompt 逐字保留本镜对白；一镜一提示词不授权新增付费调用。',
};

const AUDIO_INSTRUCTIONS: Record<string, string> = {
 script: '可选 pronunciation_dictionary 数组，每项 original_text、pronunciation、source（user/verified/inferred/unconfirmed）及可选 dialogue_id。只对实际原句中的词登记，用户明确读音优先，未确认读音不能发送给模型。台词 exact_text 不变，language/accent 仅按真实要求记录。',
 assets: '人物 voice_profile 可记录 language/accent/pitch/timbre/speaking_style 和可选 locked_attributes。locked_attributes 是上述已填写属性的字段名数组，不填写属性值或中文标签；锁只用于已明确指定的声音属性，不猜测民族、地域或年龄，不承诺音色克隆。',
 shots: '需要精细声音设计时用 sound_design。strategy 可为 native/silent，未接通外部语音；no_music 只关闭配乐；ambience_only=true 仅用于无对白、无旁白且只保留环境声的镜头。有 dialogue_refs 的口播镜头用 native，省略 ambience_only 或设 false。cues 用本镜相对毫秒 start_ms/end_ms，track 为 dialogue/narration/ambience/foley/sfx/music。对白/旁白通过 dialogue_id 引用原稿，说话人沿原 ID，可加 listener_ids、performance、action、pause_ms、rate 和 lip_sync；音效及配乐给 sound，foley 同时给对应动作 action。可按需记录 mixing_intent、continuity、overlap_reason。无声无轨；刻意抢话需要剧情依据。',
};

export function submissionContract(stage:string) {
 return {stage,quality_evidence:{creative:['structure[].purpose','structure[].visual_evidence'],script:['scenes[].scene_goal','scenes[].key_actions','scenes[].entry_state','scenes[].exit_state'],review:['score_evidence','theme_evidence（scene_id/evidence）','budget_checks（有超时风险时）']}[stage]||[],required_arrays:structuredClone(STAGE_ARRAYS[stage]||[]),item_required_arrays:structuredClone(ITEM_ARRAYS[stage]||{}),item_required_text:stage==='shots'?['shot_id','scene_id','scene_state_id','narrative_purpose']:stage==='prompts'?['shot_id','generation_mode','prompt']:[],
 item_integer_fields:stage==='shots'?['start_ms','end_ms']:[],
 item_derived_fields:stage==='shots'?['chapter_id','location_id','duration_ms']:stage==='prompts'?['location_id','scene_state_id','duration_ms']:[],
 item_positive_integer_fields:[],instructions:'调用时在工具参数顶层传projectId（复制当前project_id）、stage、expectedRevision（当前项目revision），content内的project_id不能替代。nextTask.tool_arguments 存在时原样复制其中的提交参数，再添加完整 artifact 对象并省略 content；直接传材料字段（例如 artifact: {shots: [...]}），不要包 data 或复制 read 的 artifact 元数据。材料必须是一个完整 JSON 对象，全部字段位于同一对最外层 { } 内；不要在根对象结束后追加对象。所有列出的数组必须显式提供。'+(STAGE_INSTRUCTIONS[stage] || '')+' '+(AUDIO_INSTRUCTIONS[stage] || '')+' JSON 语法错误按返回的行列和附近文本修复，不为通过校验清空批准内容。直接 submit 会集中校验，无需固定增加 validate；validate 不代表保存或批准。'};
}
