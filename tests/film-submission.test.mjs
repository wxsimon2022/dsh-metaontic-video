import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const result=await build({stdin:{contents:"export * from './src/businesses/film-production/contracts/fields.ts'; export * from './src/businesses/film-production/contracts/submission.ts'; export * from './src/businesses/film-production/scripts/script.document.ts'; export * from './src/businesses/film-production/contracts/commands.ts'; export * from './src/businesses/film-production/validation/continuity.validator.ts';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node'});
const {submissionContract,checkSubmission,parseFilmCommand,validateReferences,normalizeScript}=await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
const state=()=>({revision:5,schema_version:'3.1.0',duration_ms:15000,artifacts:{script:{data:{characters:[],scenes:[],dialogue:[]}}},approvals:{script:2}});
test('多余字符与缺失资产数组在预检集中返回，不改变状态或猜测道具',()=>{
 const s=state(),before=structuredClone(s);
 assert.equal(checkSubmission(s,'assets','{}x').error_code,'INVALID_ARTIFACT_JSON');
 const check=checkSubmission(s,'assets','{"characters":[],"scenes":[]}');
 assert.deepEqual(check.issues.map(i=>i.path),['locations','scene_states','props']);
 const missing={characters:[],scenes:[],locations:[],scene_states:[]};
 assert.equal(checkSubmission(s,'assets',JSON.stringify(missing)).issues[0].path,'props');
 assert.equal(missing.props,undefined);
 assert.deepEqual(s,before);
});
test('只去掉外围 JSON 代码围栏和 BOM，不修补 JSON 正文',()=>{
 const data={characters:[],scenes:[],locations:[],scene_states:[],props:[]};
 const fenced=`\uFEFF\n  \`\`\`json\n${JSON.stringify(data)}\n\`\`\`  `;
 assert.equal(checkSubmission(state(),'assets',fenced).valid,true);
 assert.equal(checkSubmission(state(),'assets',`\`\`\`json\n{"characters":[],}\n\`\`\``).error_code,'INVALID_ARTIFACT_JSON');
});
test('film_project 的 JSON 错误返回行列、附近内容和缺失逗号提示',()=>{
 const id='123e4567-e89b-12d3-a456-426614174000';
 assert.throws(
  ()=>parseFilmCommand({action:'create',title:'关系变化',sourceBrief:'一次决定',durationSeconds:15,projectSpec:'{"genre":"drama" "format":"short_film"}'}),
  error=>/INVALID_PROJECT_SPEC_JSON/.test(error.message)&&/第 1 行第 \d+ 列/.test(error.message)&&/附近为/.test(error.message)&&/逗号/.test(error.message),
 );
 assert.throws(
  ()=>parseFilmCommand({action:'configure_profile',projectId:id,expectedRevision:0,projectSpec:'{"genre":"emotional_drama",}'}),
  error=>/INVALID_COMMAND_JSON/.test(error.message)&&/第 1 行第 \d+ 列/.test(error.message),
 );
 const fenced=parseFilmCommand({action:'create',title:'围栏规格',sourceBrief:'一次观察',durationSeconds:15,projectSpec:'```json\n{"genre":"drama"}\n```'});
 assert.deepEqual(fenced.projectSpecPayload,{genre:'drama'});
 assert.throws(
  ()=>parseFilmCommand({action:'chapter_submit',projectId:id,stage:'script',chapterId:'1',expectedRevision:0,content:'{}',continuity:'{"established_facts":[] "unresolved_threads":[],"character_state":{}}'}),
  error=>/CHAPTER_CONTINUITY_REQUIRED/.test(error.message)&&/第 1 行第 \d+ 列/.test(error.message)&&/逗号/.test(error.message),
 );
});
test('显式空道具可通过，错误引用仍被拦截，预检不代表保存批准',()=>{
 const s=state();const data={characters:[],scenes:[],locations:[],scene_states:[],props:[]};
 const good=checkSubmission(s,'assets',JSON.stringify(data));assert.equal(good.valid,true);assert.equal(good.expectedRevision,5);
 assert.equal(s.artifacts.assets,undefined);assert.equal(s.revision,5);
 const bad={...data,scene_states:[{scene_state_id:'STATE_001',location_id:'missing'}]};
 assert.equal(checkSubmission(s,'assets',JSON.stringify(bad)).valid,false);
});
test('一次报告所有镜头缺少的服装和对白引用，不逐字段试错或自动清空',()=>{
 const s=state();const before=structuredClone(s);
 const candidate={shots:[{shot_id:'SHOT_001',character_ids:['CHAR_001'],prop_ids:[]},{shot_id:'SHOT_002',character_ids:[],prop_ids:[],costume_ids:[]}]};
 const result=checkSubmission(s,'shots',JSON.stringify(candidate));
 assert.equal(result.valid,false);
 assert.deepEqual(result.issues.map(i=>i.path),['shots[0].costume_ids','shots[0].dialogue_refs','shots[1].dialogue_refs']);
 assert.equal(candidate.shots[0].costume_ids,undefined);assert.deepEqual(s,before);
});
test('提示词对白引用和非法镜头对象也会在提交前报告',()=>{
 const s=state();
 assert.equal(checkSubmission(s,'prompts','{"prompts":[{}]}').issues[0].path,'prompts[0].dialogue_refs');
 assert.equal(checkSubmission(s,'shots','{"shots":[null]}').issues[0].path,'shots[0]');
});

test('资产可直接传对象，场次和道具缺失仍分别报告',()=>{
 const input={characters:[],locations:[],scene_states:[]};
 const args={action:'submit',projectId:'76287f28-fb3b-5ede-a32c-e757e7ba9df2',expectedRevision:5,stage:'assets'};
 assert.equal(parseFilmCommand({...args,artifact:input}).payload,input);
 assert.deepEqual(parseFilmCommand({...args,artifact:JSON.stringify(input)}).payload,input);
 assert.throws(()=>parseFilmCommand({...args,artifact:'{"scenes":'}),/INVALID_ARTIFACT_JSON/);
 assert.throws(()=>parseFilmCommand({...args,artifact:'[]'}),/INVALID_ARTIFACT_ARGUMENT/);
 assert.deepEqual(parseFilmCommand({...args,content:JSON.stringify(input)}).payload,input);
 assert.throws(()=>parseFilmCommand({...args,artifact:input,content:'{}'}),/INVALID_ARTIFACT_ARGUMENT/);
 assert.deepEqual(checkSubmission(state(),'assets',input).issues.map(issue=>issue.path),['scenes','props']);
 assert.equal(checkSubmission(state(),'assets',{...input,scenes:[],props:[]}).valid,true);
});

test('已批准的画外旁白可用于同场无人镜头，跨场和未登记说话人仍报错',()=>{
 const s=state();
 const speaker={character_id:'speaker',role:'VOICE_OVER'};
 s.artifacts.script.data={characters:[speaker],dialogue:[{dialogue_id:'line',speaker_id:'speaker',scene_id:'s1'}]};
 s.artifacts.assets={data:{characters:[speaker],scenes:[{scene_id:'s1'},{scene_id:'s2'}]}};
 const shot={shot_id:'sh01',scene_id:'s1',character_ids:[],dialogue_refs:['line']};
 assert.doesNotThrow(()=>validateReferences('shots',{shots:[shot]},s));
 assert.throws(()=>validateReferences('shots',{shots:[{...shot,scene_id:'s2'}]},s),/sh01.*s2.*line.*s1/);
 speaker.role='LEAD';
 assert.throws(()=>validateReferences('shots',{shots:[shot]},s),/sh01.*line.*speaker/);
});

test('镜头省略章节和地点时沿用场次及状态，明确填写的冲突值仍由校验拦截',()=>{
 const project=state();
 project.artifacts.script.data.scenes=[{scene_id:'SC1',chapter_id:'CH1'}];
 project.artifacts.assets={data:{characters:[],scenes:[{scene_id:'SC1',location_id:'LOC1',scene_state_id:'SS1'}],
  locations:[{location_id:'LOC1'}],scene_states:[{scene_id:'SC1',scene_state_id:'SS1',location_id:'LOC1'}],props:[]}};
 const shot={shot_id:'S1',scene_id:'SC1',scene_state_id:'SS1',start_ms:0,end_ms:15000,
  narrative_purpose:'铺垫',character_ids:[],prop_ids:[],costume_ids:[],dialogue_refs:[]};
 const input={shots:[shot]};
 const normalized=normalizeScript(project,'shots',input);
 assert.deepEqual(normalized.shots[0],{...shot,chapter_id:'CH1',location_id:'LOC1',duration_ms:15000});
 assert.equal(shot.chapter_id,undefined);
 assert.equal(checkSubmission(project,'shots',input).valid,true);
 assert.match(checkSubmission(project,'shots',{shots:[{...shot,chapter_id:'wrong'}]}).issues[0].message,/SHOT_CHAPTER_MISMATCH/);
});

test('提示词提交遗漏材料时，错误指向顶层 artifact 和下一步参数',()=>{
 assert.throws(()=>parseFilmCommand({action:'submit',stage:'prompts',projectId:'123e4567-e89b-12d3-a456-426614174000',expectedRevision:13}),
  /JSON_CONTENT_REQUIRED:submit\(prompts\).*nextTask.tool_arguments.*artifact/);
});

test('提示词复用当前镜头的地点、状态和时长，保留手填冲突及失效稿校验',()=>{
 const project=state();
 project.artifacts.shots={data:{shots:[{shot_id:'S1',location_id:'LOC1',scene_state_id:'SS1',duration_ms:15000}]}};
 const prompt={shot_id:'S1',generation_mode:'text_to_video',dialogue_refs:[],prompt:'暮色中的河岸'};
 const input={prompts:[prompt]};
 const normalized=normalizeScript(project,'prompts',input);
 assert.deepEqual(normalized.prompts[0],{...prompt,location_id:'LOC1',scene_state_id:'SS1',duration_ms:15000});
 assert.equal(prompt.location_id,undefined);
 assert.equal(normalizeScript(project,'prompts',{prompts:[{...prompt,location_id:'wrong'}]}).prompts[0].location_id,'wrong');
 project.artifacts.shots.stale=true;
 assert.equal(normalizeScript(project,'prompts',input),input);
});

test('提交说明区分输入和自动补齐字段，显式冲突指出具体镜头与原值',()=>{
 const shots=submissionContract('shots'),prompts=submissionContract('prompts');
 assert.deepEqual(shots.item_integer_fields,['start_ms','end_ms']);
 assert.ok(shots.item_required_text.includes('shot_id'));
 for(const contract of [shots,prompts]){
  for(const key of contract.item_derived_fields){
   assert.ok(!contract.item_required_text.includes(key));
   assert.ok(!contract.item_positive_integer_fields.includes(key));
  }
 }
 const s=state();
 s.artifacts.assets={data:{characters:[],scenes:[],props:[]}};
 s.artifacts.shots={data:{shots:[{shot_id:'S1',character_ids:[],dialogue_refs:[],duration_ms:15000}]}};
 assert.throws(()=>validateReferences('prompts',{prompts:[{shot_id:'S1',duration_ms:15,dialogue_refs:[],prompt:'河岸'}]},s),/PROMPT_SHOT_MISMATCH:duration_ms.*S1.*15000/);
});

test('项目编号兼容复制空格和大写，缺少项目要求时准确提示，不猜测项目和修订',()=>{
 const id='123e4567-e89b-12d3-a456-426614174000';
 assert.equal(parseFilmCommand({action:'read',projectId:' '+id.toUpperCase()+' '}).projectId,id);
 assert.equal(parseFilmCommand({action:'read',project_id:id,projectId:' '+id.toUpperCase()+' '}).projectId,id);
 assert.throws(()=>parseFilmCommand({action:'read',projectId:[id]}),/INVALID_PROJECT_ID/);
 assert.throws(()=>parseFilmCommand({action:'create',durationSeconds:15,title:'河岸'}),/INVALID_REQUIREMENTS:.*sourceBrief/);
 assert.throws(()=>parseFilmCommand({action:'read',content:JSON.stringify({project_id:id})}),/INVALID_PROJECT_ID/);
 assert.throws(()=>parseFilmCommand({action:'submit',projectId:id,stage:'shots'}),/EXPECTED_REVISION_REQUIRED/);
});

test('分镜引用与时长错误一次返回，修正后通过且不改写输入',()=>{
 const project=state();
 project.artifacts.script.data.scenes=[{scene_id:'SC1',chapter_id:'CH1'}];
 project.artifacts.assets={data:{characters:[],scenes:[{scene_id:'SC1',location_id:'L',scene_state_id:'SS'}],
  locations:[{location_id:'L'}],scene_states:[{scene_id:'SC1',scene_state_id:'SS',location_id:'L'}],props:[{prop_id:'cup'}]}};
 const shot={shot_id:'S1',scene_id:'SC1',scene_state_id:'SS',start_ms:0,end_ms:14000,
  narrative_purpose:'铺垫',character_ids:[],prop_ids:['cup','cup','missing'],costume_ids:[],dialogue_refs:[]};
 const before=structuredClone(shot);
 const result=checkSubmission(project,'shots',{shots:[shot]});
 assert.equal(result.valid,false);
 assert.equal(result.issues[0].path,'shots[0].prop_ids');
 assert.match(result.issues[0].message,/S1.*重复引用 cup.*未登记 missing/);
 assert.match(result.issues[1].message,/DURATION_MISMATCH.*S1.*还差 1000ms/);
 assert.deepEqual(shot,before);
 assert.equal(checkSubmission(project,'shots',{shots:[{...shot,prop_ids:['cup'],end_ms:15000}]}).valid,true);
});

test('专业命令直接接收原生参数，保留引号换行，不合并冲突内容',()=>{
 const base={projectId:'123e4567-e89b-12d3-a456-426614174000',expectedRevision:1};
 for(const action of ['chapter_plan','revise','configure_profile','verify_issue']){
  const value={text:'第一行\n"台词"'};
  const list=['chapter_plan','revise'].includes(action);
  const args={...base,action,issueId:'issue_1',stage:'script',...(list?{commandItems:[value]}:{commandData:value})};
  assert.deepEqual(parseFilmCommand(args).payload,list?[value]:value);
  assert.throws(()=>parseFilmCommand({...args,content:'{}'}),/INVALID_COMMAND_PAYLOAD/);
  assert.throws(()=>parseFilmCommand({...args,commandData:value,commandItems:[value]}),/INVALID_COMMAND_PAYLOAD/);
 }
});

test('分镜预检同时定位音频提示、总时长及缺失对白，不写回候选材料',()=>{
 const project=state();
 project.artifacts.script.data.scenes=[{scene_id:'SC1',chapter_id:'CH1'}];
 project.artifacts.assets={data:{characters:[],scenes:[{scene_id:'SC1',location_id:'L',scene_state_id:'SS'}],
   locations:[{location_id:'L'}],scene_states:[{scene_id:'SC1',scene_state_id:'SS',location_id:'L'}],props:[]}};
 const shot={shot_id:'S1',scene_id:'SC1',scene_state_id:'SS',start_ms:0,end_ms:14000,
   narrative_purpose:'铺垫',character_ids:[],prop_ids:[],costume_ids:[],dialogue_refs:[],
   sound_design:{cues:[{track:'ambience',start_ms:0,end_ms:15000}]}};
 const before=structuredClone(shot);
 const result=checkSubmission(project,'shots',{shots:[shot]});
 assert.equal(result.valid,false);
 assert.equal(result.issues[0].path,'shots[0].sound_design.cues[0]');
 assert.match(result.issues[0].message,/INVALID_AUDIO_CUE:.*14000/);
 assert.match(result.issues[1].message,/DURATION_MISMATCH/);
 project.artifacts.script.data.dialogue=[{scene_id:'SC1',dialogue_id:'D1',speaker_id:'C1',exact_text:'原话'}];
 const missing=checkSubmission(project,'shots',{shots:[{...shot,prop_ids:['unknown']}]});
 assert.ok(missing.issues.some(issue=>issue.message.includes('SC1 / D1')));
 assert.deepEqual(shot,before);
});
