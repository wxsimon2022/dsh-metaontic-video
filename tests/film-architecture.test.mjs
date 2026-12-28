import './no-network-analytics.mjs';
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm,readFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const folder=await mkdtemp(path.join(tmpdir(),'film 架构 '));
after(()=>rm(folder,{recursive:true,force:true}));
await build({stdin:{resolveDir:process.cwd(),contents:`
export * from './src/businesses/film-production/scripts/script.document.ts';
export * from './src/businesses/film-production/chapters/chapter.service.ts';
export * from './src/businesses/film-production/artifacts/artifact.service.ts';
export * from './src/businesses/film-production/artifacts/artifact.version.ts';
export * from './src/businesses/film-production/reviews/independent-review.ts';
export * from './src/businesses/film-production/reviews/review.provenance.ts';
export * from './src/businesses/film-production/workflows/workflow.engine.ts';
export * from './src/businesses/film-production/evaluation/story-evaluation.ts';
export * from './src/businesses/film-production/roles/index.ts';
export * from './src/businesses/film-production/roles/context.composer.ts';
export * from './src/businesses/film-production/contracts/index.ts';
export * from './src/businesses/film-production/contracts/fields.ts';
export * from './src/businesses/film-production/contracts/submission.ts';
export * from './src/businesses/film-production/validation/content.validator.ts';
export * from './src/businesses/film-production/validation/continuity.validator.ts';
export {readable} from './src/businesses/film-production/approvals/approval.presenter.ts';
export * from './src/agents/skills/commercial-product.ts';
export * from './src/businesses/video-generation/providers/capabilities.ts';
export * from './src/businesses/video-generation/providers/capability-observations.ts';
export * from './src/agents/core/token-budget.ts';
`},outfile:path.join(folder,'api.mjs'),bundle:true,platform:'node',format:'esm'});
const api=await import(pathToFileURL(path.join(folder,'api.mjs')));
const chapter=(id)=>({chapter_id:id,duration_ms:15000,scene_ids:['s'+id]});
const scene=(id)=>({scene_id:'s'+id,chapter_id:id,duration_ms:15000,scene_goal:'修好椅子',entry_state:'椅子摇晃',exit_state:'椅子不再摇晃',key_actions:['拧紧螺丝'],location:'院中',time_of_day:'午后'});
const piece=(id)=>({characters:[],chapters:[chapter(id)],scenes:[scene(id)],dialogue:[]});
const continuity={established_facts:['螺丝已拧紧'],unresolved_threads:[],character_state:{}};
function state(){return {revision:1,title:'修椅子',duration_ms:30000,script_policy:'canonical_v1',chapter_policy:'chapter_v1',status:'SCRIPT_WRITING',approvals:{creative:1},artifacts:{creative:{revision:1,data:{theme:'协作',logline:'父女修椅子'},stale:false}}};}
function ready(){const s=state();s.review_policy='isolated_v1';s.artifacts.script={revision:2,stale:false,data:{...piece('1'),screenplay:'作者正文',self_review:{secret:'AUTHOR_SCORE'},scores:{narrative:100}}};s.approvals.script=2;for(const [i,k]of ['assets','shots','prompts'].entries())s.artifacts[k]={revision:i+3,stale:false,data:k==='assets'?{characters:[],scenes:[],locations:[],props:[],scene_states:[]}:k==='shots'?{shots:[]}:{prompts:[]}};s.chat_history='NEVER_SHARE_CHAT';return s;}
function report(s){return {review_id:'r',review_stage:'FINAL_REVIEW',review_scope:['creative','script','assets','shots','prompts'],reviewed_revisions:api.sourceRevisions(s,'review'),unverified_items:[],review_status:'PASS',delivery_allowed:true,scores:Object.fromEntries(['requirement_fidelity','narrative_quality','character_consistency','scene_consistency','cinematic_quality','temporal_consistency','prompt_executability','structural_completeness'].map(k=>[k,90])),issues:[],story_assessment:{reviewer:'mock-isolated',criteria:api.STORY_CRITERIA.map(id=>({id,status:'PASS',evidence:[{scene_id:'s1',reason:'修理行为使椅子从摇晃变为稳定'}]}))}};}
test('结构化节拍决定动作与对白顺序，独立正文被重新渲染',()=>{
 const data=piece('1');data.characters=[{character_id:'c',name:'父亲'}];data.dialogue=[{dialogue_id:'d',speaker_id:'c',scene_id:'s1',exact_text:'先别坐。'}];data.scenes[0].beats=[{action:'扶住椅背'},{dialogue_ref:'d'},{action:'拧紧螺丝'}];data.screenplay='错误的另一份故事';
 const normalized=api.normalizeScript(state(),'script',data);
 assert.ok(!normalized.screenplay.includes('错误'));assert.ok(normalized.screenplay.indexOf('扶住')<normalized.screenplay.indexOf('先别坐'));assert.ok(normalized.screenplay.indexOf('先别坐')<normalized.screenplay.indexOf('拧紧'));
 assert.deepEqual(normalized.scenes[0].key_actions,['扶住椅背','拧紧螺丝']);assert.equal(data.screenplay,'错误的另一份故事');
 data.scenes[0].beats=[{action:'扶住椅背'}];assert.throws(()=>api.renderScript(data),/BEAT_DIALOGUE_COVERAGE/);
 data.scenes[0].beats=[{dialogue_ref:'d'},{dialogue_ref:'d'}];assert.throws(()=>api.renderScript(data),/INVALID_BEAT_DIALOGUE/);
});
test('结构化长片剧本的动作 text 按原节拍渲染，保留对白顺序',()=>{
 const data=piece('1');
 data.characters=[{character_id:'c',name:'父亲'}];
 data.dialogue=[{dialogue_id:'d',speaker_id:'c',scene_id:'s1',exact_text:'先别坐。'}];
 data.scenes[0].beats=[{type:'action',text:'扶住椅背'},{type:'dialogue',dialogue_ref:'d'},{type:'action',text:'拧紧螺丝'}];
 const next=api.normalizeScript(state(),'script',data);
 assert.deepEqual(next.scenes[0].key_actions,['扶住椅背','拧紧螺丝']);
 assert.match(next.screenplay,/扶住椅背[\s\S]*先别坐。[\s\S]*拧紧螺丝/);
 assert.equal(data.scenes[0].beats[0].action,undefined);
});
test('长片资产接受场次地点别名，并继续校验地点状态引用',()=>{
 const s=ready();s.schema_version='3.1.0';
 const assets={
  characters:[],props:[],
  scenes:[{scene_id:'s1',loc_id:'loc1',scene_state_id:'state1'}],
  locations:[{location_id:'loc1'}],
  scene_states:[{scene_state_id:'state1',scene_id:'s1',location_id:'loc1'}],
 };
 const normalized=api.normalizeScript(s,'assets',assets);
 assert.equal(normalized.scenes[0].location_id,'loc1');
 assert.equal(assets.scenes[0].location_id,undefined);
 api.validateArtifact('assets',normalized,s);
 assets.scenes[0].location_id='missing';
 assert.throws(()=>api.validateArtifact('assets',api.normalizeScript(s,'assets',assets),s),/INVALID_REFERENCE:location/);
});
test('统一创作上下文按阶段依赖裁剪，并以确定性规则选择创作深度',()=>{
 const s=ready();s.chat_history='不得进入创作上下文';
 const context=api.buildStageContext(s,'shots','storyboard');
 assert.deepEqual(Object.keys(context.inputs).sort(),['assets','script','shots']);
 assert.equal(context.mode.mode,'STANDARD');
 assert.equal(JSON.stringify(context).includes('不得进入创作上下文'),false);
 assert.equal(api.resolveCreativeMode({direct:true}).mode,'DIRECT');
 assert.equal(api.resolveCreativeMode({intent:'revise_dialogue'}).mode,'REVISION');
 assert.equal(api.resolveCreativeMode({durationMs:15000,characters:1,scenes:1,locations:1}).mode,'QUICK');
 assert.equal(api.resolveCreativeMode({durationMs:180000,characters:2}).mode,'STANDARD');
});
test('220 秒分镜任务保留结构化剧本和分段线索，避免重复正文挤占上下文',()=>{
 const project=ready();project.duration_ms=220000;
 const script=project.artifacts.script.data;
 script.document_source='structured_script_v1';
 script.screenplay='重复投影'.repeat(23000);
 const inputs=api.buildStageContext(project,'shots','storyboard').inputs;
 assert.deepEqual(inputs.script.data.scenes,script.scenes);
 assert.deepEqual(inputs.script.data.dialogue,script.dialogue);
 assert.equal(inputs.script.data.screenplay,undefined);
 assert.ok(script.screenplay.length>80000);
 const execution_plan={segments:[{end_ms:15000},{end_ms:220000}]};
 const submission_contract=api.submissionContract('shots');
 const blocked=api.boundedTask({
  stage:'shots',expectedRevision:8,execution_plan,submission_contract,inputs:project.artifacts,
 });
 assert.equal(blocked.action,'scope_required');
 assert.equal(blocked.inputs,undefined);
 assert.deepEqual(blocked.execution_plan,execution_plan);
 assert.deepEqual(blocked.submission_contract,submission_contract);
 script.document_source='legacy';
 assert.equal(api.buildStageContext(project,'shots','storyboard').inputs.script.data.screenplay,script.screenplay);
});
test('逐章保存不冒充整片完成，恢复指向未写章，汇总后才允许剧本审批',()=>{
 let s=api.defineChapters(state(),[chapter('1'),chapter('2')],1);
 s=api.submitChapter(s,'script','1',piece('1'),continuity,s.revision);
 assert.equal(s.status,'SCRIPT_PARTIAL');assert.equal(s.artifacts.script,undefined);assert.equal(s.approvals.script,undefined);
 const task=api.chapterTask(s,{stage:'script',action:'submit',instructions:'写作'});assert.equal(task.chapter.chapter_id,'2');assert.deepEqual(task.previous_chapters[0].continuity,continuity);
 s=api.submitChapter(s,'script','2',piece('2'),continuity,s.revision);
 assert.equal(s.artifacts.script.data.scenes.length,2);assert.equal(s.artifacts.script.data.chapters.reduce((n,c)=>n+c.duration_ms,0),30000);assert.match(s.artifacts.script.data.screenplay,/0–15 秒/);assert.match(s.artifacts.script.data.screenplay,/15–30 秒/);assert.deepEqual(s.artifacts.script.data.scenes.map(scene=>scene.scene_id),['s1','s2']);assert.equal(s.approvals.script,undefined);
});
test('章节预算、连续性、错章与旧版本均阻断',()=>{
 assert.throws(()=>api.defineChapters(state(),[chapter('1')],1),/INVALID_CHAPTER_PLAN/);
 const s=api.defineChapters(state(),[chapter('1'),chapter('2')],1);
 assert.throws(()=>api.submitChapter(s,'script','1',piece('2'),continuity,s.revision),/CHAPTER_SCENE_MISMATCH/);
 assert.throws(()=>api.submitChapter(s,'script','1',piece('1'),{},s.revision),/CONTINUITY_REQUIRED/);
 const stale=structuredClone(s);stale.approvals.creative=99;assert.throws(()=>api.submitChapter(stale,'script','1',piece('1'),continuity,stale.revision),/STALE/);
 assert.throws(()=>api.submitChapter(s,'script','1',piece('1'),continuity,0),/REVISION_CONFLICT/);
});
test('逐章分镜在返回部分保存前校验表演和声音',()=>{
 let s=api.defineChapters(state(),[chapter('1'),chapter('2')],1);
 for(const id of ['1','2'])s=api.submitChapter(s,'script',id,piece(id),continuity,s.revision);
 s.approvals.script=s.artifacts.script.revision;
 s.artifacts.assets={revision:s.revision,data:{characters:[{character_id:'c'}],scenes:[{scene_id:'s1'},{scene_id:'s2'}]}};
 const shot={shot_id:'h1',chapter_id:'1',scene_id:'s1',start_ms:0,end_ms:15000,character_ids:['c']};
 const submit=fields=>api.submitChapter(s,'shots','1',{shots:[{...shot,...fields}]},continuity,s.revision);
 assert.throws(()=>submit({performance:{entry:[{character_id:'c',position:'门口'}],exit:[{character_id:'c',position:'桌边'}]}}),/PERFORMANCE_ACTOR_ACTION_REQUIRED:h1:c/);
 assert.throws(()=>submit({sound_design:{strategy:'external'}}),/AUDIO_EXTERNAL_UNSUPPORTED/);
 assert.equal(s.chapter_workbench.entries['1'].shots,undefined);
 assert.equal(submit({sound_design:{strategy:'silent',cues:[]}}).status,'SHOTS_PARTIAL');
});
test('局部剧本修改重新渲染，仅替换目标实体并失效批准和下游',()=>{
 let s=api.defineChapters(state(),[chapter('1'),chapter('2')],1);for(const id of ['1','2'])s=api.submitChapter(s,'script',id,piece(id),continuity,s.revision);
 s.approvals.script=s.artifacts.script.revision;s.artifacts.assets={revision:99,data:{},stale:false};
 const untouched=structuredClone(s.artifacts.script.data.scenes[1]);
 const next=api.reviseEntities(s,'script',[{collection:'scenes',entity:{...s.artifacts.script.data.scenes[0],key_actions:['重新拧紧椅腿螺丝']}}],s.revision);
 assert.deepEqual(next.artifacts.script.data.scenes[1],untouched);assert.match(next.artifacts.script.data.screenplay,/重新拧紧/);assert.equal(next.approvals.script,undefined);assert.equal(next.artifacts.assets.stale,true);
});
test('独立审核不带聊天、作者自评与旧审核，输入摘要绑定当前版本',()=>{
 const s=ready();const a=api.independentReviewInput(s);assert.ok(!JSON.stringify(a).includes('NEVER_SHARE_CHAT'));assert.ok(!JSON.stringify(a).includes('AUTHOR_SCORE'));assert.equal(a.input.inputs.script.data.scores,undefined);
 s.artifacts.script.revision++;s.approvals.script=s.artifacts.script.revision;assert.notEqual(a.digest,api.independentReviewInput(s).digest);
 s.approvals.creative=0;assert.throws(()=>api.independentReviewInput(s),/APPROVAL_REQUIRED/);
});
test('独立审核将已修复但被旧证据复活的问题按当前材料确定性标记为待复核',async()=>{
 const s=ready();s.schema_version='3.1.0';
 s.artifacts.script.data.scenes[0].beats=[{dialogue_ref:'d6'},{dialogue_ref:'d7'},{dialogue_ref:'d8'}];
 s.artifacts.script.data.dialogue=[
  {dialogue_id:'d6',speaker_id:'char_chen',scene_id:'s1',exact_text:'够了。'},
  {dialogue_id:'d7',speaker_id:'char_lin',scene_id:'s1',exact_text:'大爷，多了。'},
  {dialogue_id:'d8',speaker_id:'char_chen',scene_id:'s1',exact_text:'一个，不碍事。'},
 ];
 s.artifacts.assets.data={characters:[{character_id:'char_chen',name:'陈大爷'},{character_id:'char_lin',name:'林小满'}],scenes:[{scene_id:'s1',location_id:'loc_gate',scene_state_id:'st_s1'}],locations:[{location_id:'loc_gate'}],scene_states:[{scene_state_id:'st_s1',scene_id:'s1',location_id:'loc_gate'}],props:[]};
 s.artifacts.shots.data.shots=[{shot_id:'sh04',scene_id:'s1',location_id:'loc_gate',scene_state_id:'st_s1',dialogue_refs:['d6','d7','d8'],character_ids:['char_chen','char_lin']}];
 s.artifacts.prompts.data.prompts=[{shot_id:'sh04',prompt:'陈大爷先说：够了。林小满说：大爷，多了。陈大爷说：一个，不碍事。'}];
 const old=api.sourceRevisions(s,'review');
 s.artifacts.assets.revision++;s.artifacts.shots.revision++;s.artifacts.prompts.revision++;
 const revisions=api.sourceRevisions(s,'review');
 const issues=[
  {issue_id:'old-dialogue',category:'DIALOGUE_ORDER',artifact_id:'prompts.sh04',description:'当前提示词对白顺序错误',location:'prompts.sh04',evidence:'旧版提示词把对白顺序颠倒',responsible_agent:'prompt-engineer',recheck_criteria:'核对提示词对白顺序',severity:'MAJOR',status:'OPEN'},
  {issue_id:'old-state-map',category:'SCENE_STATE_MAPPING',artifact_id:'assets.scenes.s1',description:'当前场景状态未覆盖镜头',location:'assets.scenes.s1',evidence:'旧版场景表引用了其他状态',responsible_agent:'scene',recheck_criteria:'核对场景与镜头状态',severity:'MAJOR',status:'OPEN'},
 ];
 s.issue_registry=Object.fromEntries(issues.map(issue=>[issue.issue_id,{...issue,reported_source_revisions:old}]));
 const raw=report(s);raw.review_status='REVISE_REQUIRED';raw.delivery_allowed=false;raw.issues=structuredClone(issues);
 const result=await api.runIndependentReview({},s,{complete:async()=>({script:JSON.stringify(raw),model:'mock'})});
 assert.deepEqual(result.issues.map(issue=>issue.status),['RESOLVED','RESOLVED']);
 assert.match(result.issues[0].evidence,/确定性对白核验通过/);
 assert.match(result.issues[1].evidence,/确定性场景状态核验通过/);
 assert.deepEqual(result.reviewed_revisions,revisions);
});
test('实际独立请求支持断点复用；伪造执行标记不能提交审核',async()=>{
 const s=ready(),r=report(s),cache={};let calls=0;
 const options={cache,complete:async(_config,_brief,opts)=>{calls++;assert.equal(opts.taskMessages.length,2);assert.ok(!opts.taskMessages[1].content.includes('NEVER_SHARE_CHAT'));return {script:JSON.stringify(r),model:'mock',usage:{promptTokens:4}};},onCheckpoint:async(k,v)=>{cache[k]=v;}};
 const cfg={connectionMode:'metaontic',baseUrl:'https://mock.invalid',metaonticApiKey:'not-real'};
 const result=await api.runIndependentReview(cfg,s,options);assert.equal(calls,1);assert.equal(result.execution_provenance.requests,1);
 const reused=await api.runIndependentReview(cfg,s,options);assert.equal(calls,1);assert.equal(reused.execution_provenance.reused_requests,1);
 assert.throws(()=>api.validateReviewProvenance(s,reused),/INDEPENDENT_REVIEW_REQUIRED/);
 s.independent_review_receipt={input_revisions:api.sourceRevisions(s,'review'),report_digest:api.reportDigest(reused)};api.validateReviewProvenance(s,reused);
 reused.scores.narrative_quality=100;assert.throws(()=>api.validateReviewProvenance(s,reused),/INDEPENDENT_REVIEW_REQUIRED/);
});
test('独立审核只修正含义明确的字段，保留审核范围和阻断门槛',async()=>{
 const s=ready();
 s.schema_version='3.1.0';
 s.artifacts.assets.data.scenes=[{scene_id:'s1'}];
 const r=report(s);
 r.review_scope=r.review_scope.join('、');
 r.issues=[{issue_id:'p1',description:'提示词可再简化',location:'s1',evidence:'螺丝动作重复描述',responsible_agent:' Prompt_Engineer ',recheck_criteria:'只保留一次',severity:'MINOR',status:'OPEN'}];
 let requests=0;
 const complete=async(_cfg,_brief,options)=>{
  requests++;
  assert.equal(options.timeoutMs,600000);
  assert.equal(options.idleTimeoutMs,180000);
  assert.equal(options.taskMaxTokens,16000);
  assert.match(options.taskMessages[0].content,/review_scope 必须是字符串数组/);
  assert.match(options.taskMessages[0].content,/必评项：requirement_fidelity.*scene_consistency/);
  assert.match(options.taskMessages[0].content,/review_stage="FINAL_REVIEW"/);
  return {script:JSON.stringify(r),model:'mock'};
 };
 const result=await api.runIndependentReview({},s,{complete,timeoutMs:900000,idleTimeoutMs:300000});
 assert.deepEqual(result.review_scope,['creative','script','assets','shots','prompts']);
 assert.equal(result.issues[0].responsible_agent,'prompt-engineer');
 assert.equal(requests,1);
 r.issues[0].responsible_agent='unknown-owner';
 await assert.rejects(()=>api.runIndependentReview({},s,{complete}),/INVALID_ISSUE_OWNER/);
 s.issue_registry={p1:{issue_id:'p1',severity:'MAJOR',status:'OPEN',location:'s1',responsible_agent:'screenwriter',reported_source_revisions:api.sourceRevisions(s,'review')}};
 r.review_status='REVISE_REQUIRED';r.delivery_allowed=false;r.blocking_issue_count=1;
 r.issues=[{issue_id:'p1',description:'提示词可再简化',location:'s1',evidence:'螺丝动作重复描述',responsible_agent:'director',recheck_criteria:'只保留一次',severity:'MINOR',status:'OPEN'}];
 const preserved=await api.runIndependentReview({},s,{complete});
 assert.equal(preserved.issues[0].responsible_agent,'screenwriter');
 assert.equal(preserved.issues[0].severity,'MAJOR');
 Object.assign(s.issue_registry.p1,{description:'历史阻塞问题',evidence:'原审核证据',recheck_criteria:'核对当前版本'});
 r.issues=[];
 r.review_status='PASS';
 r.delivery_allowed=true;
 const carried=await api.runIndependentReview({},s,{complete});
 assert.equal(carried.review_status,'REVISE_REQUIRED');
 assert.equal(carried.delivery_allowed,false);
 assert.equal(carried.issues[0].issue_id,'p1');
 assert.equal(carried.issues[0].status,'OPEN');
 assert.match(carried.issues[0].evidence,/本轮报告未复核.*原审核证据/);
 s.issue_registry={};
 r.review_status='PASS';r.delivery_allowed=true;delete r.blocking_issue_count;
 r.issues=[];
 r.review_scope=undefined;
 assert.deepEqual((await api.runIndependentReview({},s,{complete})).review_scope,['creative','script','assets','shots','prompts']);
 r.review_scope='script';
 await assert.rejects(()=>api.runIndependentReview({},s,{complete}),/FINAL_REVIEW_SCOPE_INCOMPLETE/);
});

test('分章审核汇总沿用登记问题ID并按最保守状态合并',()=>{
 const id='CH1_ISSUE_01';
 const issue={issue_id:id,description:'剧本因果需补足',location:'s1',evidence:'章节证据',responsible_agent:'screenwriter',recheck_criteria:'复核动作因果',severity:'MAJOR',status:'OPEN'};
 const registryIssue={...issue};
 const makeReport=(status,owner)=>({review_status:'REVISE_REQUIRED',scores:{narrative_quality:90},issues:[{...issue,status,responsible_agent:owner}],score_evidence:{narrative_quality:'章节场景证据'},story_assessment:{criteria:[]},execution_provenance:{}});
 const s=ready();s.issue_registry={[id]:registryIssue};
 const later=makeReport('OPEN','creative');
 later.scores.scene_consistency=82;
 later.scores.character_consistency=null;
 const result=api.combineReports([makeReport('RESOLVED','director'),later],s);
 assert.equal(result.scores.scene_consistency,82);
 assert.equal(result.scores.character_consistency,null);
 assert.equal(result.issues.length,1);
 assert.equal(result.issues[0].issue_id,id);
 assert.equal(result.issues[0].responsible_agent,'screenwriter');
 assert.equal(result.issues[0].status,'OPEN');
});

test('独立审核仅按唯一产物ID补齐模型遗漏的问题责任角色',async()=>{
 const s=ready();s.schema_version='3.1.0';
 s.artifacts.prompts.data.prompts=[{shot_id:'prompt-shot-1'}];
 s.artifacts.shots.data.shots=[{shot_id:'shot-other',scene_id:'s1'}];
 const r=report(s);r.issues=[{issue_id:'p1',description:'提示词需精简',location:'prompt-shot-1',evidence:['提示词重复描述','动作重复'],recheck_criteria:['复核提示词'],severity:'MINOR',status:'OPEN'}];
 const complete=async()=>({script:JSON.stringify(r),model:'mock'});
 const result=await api.runIndependentReview({},s,{complete});
 assert.equal(result.issues[0].responsible_agent,'prompt-engineer');
 assert.equal(result.issues[0].evidence,'提示词重复描述\n动作重复');
 r.issues[0].location='whole-film';
 await assert.rejects(()=>api.runIndependentReview({},s,{complete}),/SCHEMA_REQUIRED_TEXT:responsible_agent/);
});

test('审核输出截断、无效JSON或没有六维创作证据均不能通过',async()=>{
 const s=ready();for(const result of [{script:'{}',truncated:true},{script:'不是JSON'},{script:JSON.stringify({...report(s),story_assessment:undefined})}])await assert.rejects(()=>api.runIndependentReview({},s,{complete:async()=>result}),/TRUNCATED|INVALID_|NOT_EVALUATED/);
});
test('自动评测报告重复事实，但不会将艺术质量冒充自动通过',()=>{
 const script=piece('1');script.scenes.push({...scene('2'),key_actions:['拧紧螺丝']});
 const result=api.evaluateStory(script);assert.equal(result.artistic_status,'NOT_EVALUATED');assert.deepEqual(result.automated_facts.repeated_actions,['拧紧螺丝']);
 const assessment=report(ready()).story_assessment;assert.equal(api.evaluateStory(piece('1'),assessment).artistic_status,'PASS');assessment.criteria[0].evidence[0].scene_id='absent';assert.throws(()=>api.evaluateStory(piece('1'),assessment),/EVALUATION_EVIDENCE/);
});
test('六类评测题覆盖事实边界、短片与长片，不通过流量词硬判艺术分',async()=>{
 const cases=JSON.parse(await readFile('tests/fixtures/story-evaluation/cases.json','utf8'));assert.equal(new Set(cases.map(c=>c.id)).size,6);assert.ok(cases.some(c=>c.genre==='documentary'));assert.ok(cases.some(c=>c.duration_ms>=180000));assert.ok(cases.every(c=>c.duration_ms<=180000));assert.ok(cases.every(c=>c.must_preserve.length&&c.review_focus.length));
});
test('角色按阶段组合上下文，记录明确标注的估算成本，局部镜头只带相关场次',()=>{
 const s=ready();const instructions=api.roleInstructions(s,'screenwriter');assert.match(instructions,/canonical_v1/);assert.doesNotMatch(instructions,/# COMMON_CONTRACT V4.0/);
 s.artifacts.script.data={characters:[],chapters:[chapter('1'),chapter('2')],scenes:[scene('1'),scene('2')],dialogue:[],screenplay:'WHOLE_SCRIPT'};
 s.artifacts.shots.data.shots=[{shot_id:'a',scene_id:'s1',character_ids:[]},{shot_id:'b',scene_id:'s2',character_ids:[]}];
 const input=api.scopedInputs(s,'shots','storyboard',['a']);assert.equal(input.shots.data.shots.length,1);assert.equal(input.script.data.scenes.length,1);assert.ok(!JSON.stringify(input).includes('WHOLE_SCRIPT'));
 const m=api.promptMetrics(instructions,input);assert.ok(m.input_bytes>0);assert.match(m.token_estimate_method,/not_provider_usage/);
});
test('渠道与地址隔离样本，仅真实成功任务写入，不推断音频与时长上限',async()=>{
 const prior=process.env.DSH_HOME;process.env.DSH_HOME=path.join(folder,'样本');
 try{
 const a={connectionMode:'metaontic',baseUrl:'https://a.invalid',metaonticApiKey:'NEVER_STORE_KEY'},b={...a,baseUrl:'https://b.invalid'};
 assert.notEqual(api.capabilityChannel(a),api.capabilityChannel(b));
 const body={model:'doubao-seedance-2-0-mini-260615',duration:5,prompt:'NEVER_STORE_PROMPT'};
 await api.recordCapabilityObservation(a,body,{status:'failed',taskId:'failed'});assert.deepEqual(await api.readCapabilityObservations(),[]);
 await api.recordCapabilityObservation(a,body,{status:'succeeded',taskId:'task'});
 const samples=await api.readCapabilityObservations();assert.equal(samples.length,1);assert.ok(!JSON.stringify(samples).includes('NEVER_STORE'));
 const profile=api.channelCapabilities(body.model,api.capabilityChannel(a),samples);assert.equal(profile.verification_scope,'OBSERVED_TASKS_ONLY');assert.equal(profile.supported_durations_ms.max,15000);assert.equal(api.channelCapabilities(body.model,api.capabilityChannel(b),samples).verified_at,null);
 assert.equal(api.channelCapabilities(body.model,'unknown',samples).native_audio_supported,null);
 const files=await readdir(path.join(process.env.DSH_HOME,'state','metaontic-video','capability-observations'));assert.equal(files.length,1);
 }finally{if(prior===undefined)delete process.env.DSH_HOME;else process.env.DSH_HOME=prior;}
});
test('长稿逐章审核不截正文，合并报告覆盖全片场次并保持输入不变',async()=>{
 const s=ready();s.artifacts.script.data={characters:[],chapters:[chapter('1'),chapter('2')],scenes:[{...scene('1'),screenplay_detail:'甲'.repeat(45000)},{...scene('2'),screenplay_detail:'乙'.repeat(45000)}],dialogue:[]};
 const original=JSON.stringify(s);const batches=api.reviewBatches(s);assert.equal(batches.length,2);assert.equal(batches[0].input.inputs.script.data.scenes.length,1);assert.equal(batches[0].input.inputs.script.data.scenes[0].screenplay_detail.length,45000);
 let calls=0;const cache={};const r=await api.runIndependentReview({},s,{cache,onCheckpoint:async(key,value)=>{cache[key]=value;},complete:async(_cfg,_brief,opts)=>{calls++;const input=JSON.parse(opts.taskMessages[1].content);if(input.review_scope==='CROSS_CHAPTER_STRUCTURE')return {script:JSON.stringify({status:'PASS',checks:['causal_progression','character_arc','continuity','setup_payoff','requirements'].map(id=>({id,status:'PASS',evidence:[{scene_id:'s1',reason:'前章动作'},{scene_id:'s2',reason:'后章回收'}]}))}),model:'mock'};const result=report(s);for(const c of result.story_assessment.criteria)c.evidence[0].scene_id=input.inputs.script.data.scenes[0].scene_id;return {script:JSON.stringify(result),model:'mock'};}});
 assert.equal(calls,3);assert.equal(r.global_review.status,'PASS');assert.equal(r.chapter_reviews.length,2);const replay=await api.runIndependentReview({},s,{cache,complete:async()=>{throw Error('不得重放成功审核');}});assert.equal(replay.execution_provenance.requests,0);assert.equal(replay.execution_provenance.reused_requests,3);assert.deepEqual(new Set(r.story_assessment.criteria[0].evidence.map(e=>e.scene_id)),new Set(['s1','s2']));assert.equal(JSON.stringify(s),original);
});
test('前章修改会使后章连续性草稿失效，禁止带旧输入继续汇总',()=>{
 let s=api.defineChapters(state(),[{chapter_id:'1',duration_ms:10000},{chapter_id:'2',duration_ms:10000},{chapter_id:'3',duration_ms:10000}],1);
 const part=id=>{const p=piece(id);p.chapters[0].duration_ms=10000;p.scenes[0].duration_ms=10000;return p;};
 s=api.submitChapter(s,'script','1',part('1'),continuity,s.revision);s=api.submitChapter(s,'script','2',part('2'),continuity,s.revision);assert.ok(s.chapter_workbench.entries['2'].script);
 s=api.submitChapter(s,'script','1',part('1'),{...continuity,established_facts:['改为更换螺丝']},s.revision);assert.equal(s.chapter_workbench.entries['2'].script,undefined);assert.equal(api.chapterTask(s,{stage:'script',action:'submit',instructions:''}).chapter.chapter_id,'2');
});
test('场景局部上下文通过地点引用找到场次；没有人物出场证据时不丢掉全稿',()=>{
 const s=ready();s.artifacts.script.data={characters:[{character_id:'c'}],chapters:[chapter('1'),chapter('2')],scenes:[scene('1'),scene('2')],dialogue:[]};s.artifacts.assets.data.scenes=[{scene_id:'s1',location_id:'loc1'},{scene_id:'s2',location_id:'loc2'}];
 const input=api.scopedInputs(s,'assets','scene',['loc2']);assert.deepEqual(input.script.data.scenes.map(s=>s.scene_id),['s2']);assert.equal(input.script.data.characters.length,1);
 const unknown=api.scopedInputs(s,'assets','character',['c']);assert.equal(unknown.script.data.scenes.length,2);
});

test('单章审核超限在调用前阻断，不能截断正文或产生请求',async()=>{
 const s=ready();s.artifacts.script.data.scenes[0].key_actions=['完整正文'.repeat(25000)];let calls=0;
 await assert.rejects(()=>api.runIndependentReview({},s,{complete:async()=>{calls++;}}),/REVIEW_CONTEXT_BUDGET_EXCEEDED|CHAPTER_REVIEW_CONTEXT_TOO_LARGE/);assert.equal(calls,0);
});

test('审核去掉机器生成正文与重复动作，保留节拍对白顺序、独立旧稿和未知证据',()=>{
 const s=ready();
 const script={...piece('1'),document_source:'structured_script_v1',characters:[{character_id:'c',name:'父亲'}],dialogue:[{dialogue_id:'d',scene_id:'s1',speaker_id:'c',exact_text:'先别坐。'}]};
 script.scenes[0].beats=[{action:'拧紧螺丝'},{dialogue_ref:'d'}];
 script.scenes[0].unknown_evidence='木纹仍然清楚';
 script.screenplay=api.renderScript(script);
 s.artifacts.script.data=script;const before=structuredClone(s);
 const projected=api.independentReviewInput(s).input.inputs.script.data;
 assert.equal(projected.screenplay,undefined);assert.equal(projected.scenes[0].key_actions,undefined);
 assert.deepEqual(projected.scenes[0].beats,script.scenes[0].beats);assert.deepEqual(projected.dialogue,script.dialogue);
 assert.equal(projected.scenes[0].unknown_evidence,'木纹仍然清楚');assert.deepEqual(s,before);
 assert.ok(JSON.stringify(projected).length<JSON.stringify(script).length);
 script.scenes[0].key_actions=['必须保留的独立行动'];
 assert.deepEqual(api.independentReviewInput(s).input.inputs.script.data.scenes[0].key_actions,['必须保留的独立行动']);
 delete script.document_source;script.screenplay='独立旧稿不可删';
 assert.equal(api.independentReviewInput(s).input.inputs.script.data.screenplay,'独立旧稿不可删');
});

test('分章保持净化后的上下文，并保留同场次次要地点及镜头引用',()=>{
 const s=ready();s.artifacts.script.data={characters:[],chapters:[chapter('1'),chapter('2')],scenes:[{...scene('1'),detail:'甲'.repeat(41000)},{...scene('2'),detail:'乙'.repeat(41000)}],dialogue:[],document_source:'structured_script_v1',screenplay:'重复机器正文',self_review:{secret:'AUTHOR_SCORE'}};
 s.artifacts.assets.data={characters:[],props:[],scenes:[{scene_id:'s1',location_id:'primary',scene_state_id:'p'}],locations:[{location_id:'primary'},{location_id:'secondary'},{location_id:'unrelated'}],scene_states:[{scene_state_id:'p',location_id:'primary',scene_id:'s1'},{scene_state_id:'alt',location_id:'secondary',scene_id:'s1'},{scene_state_id:'other',location_id:'unrelated',scene_id:'s2'}]};
 s.artifacts.shots.data.shots=[{shot_id:'h',scene_id:'s1',location_id:'secondary',scene_state_id:'alt'}];
 const before=structuredClone(s),b=api.reviewBatches(s);
 assert.equal(b.length,2);assert.doesNotMatch(JSON.stringify(b),/AUTHOR_SCORE|重复机器正文/);
 assert.deepEqual(b[0].input.inputs.assets.data.locations.map(v=>v.location_id),['primary','secondary']);
 assert.ok(b[0].input.inputs.assets.data.scene_states.some(v=>v.scene_state_id==='alt'));assert.deepEqual(s,before);
});

test('已知文本上下文预留输出预算，超限不发请求，未知容量不借用视频模型',async()=>{
 assert.equal(api.reviewInputBudget(),80000);
 assert.ok(api.reviewInputBudget({modelProfile:{context_window:16000,max_output_tokens:4000}})<80000);
 const unknown=api.resolveTokenBudget({});
 assert.equal(unknown.source,'local_character_guard_only');
 assert.equal(unknown.maxInputCharacters,80000);
 const explicit=api.resolveTokenBudget({context_window:16000,max_output_tokens:4000});
 assert.equal(explicit.source,'explicit_model_limits_and_local_guard');
 assert.equal(explicit.maxInputCharacters,Math.floor((16000-4000-1024)/3));
 let calls=0;
 await assert.rejects(()=>api.runIndependentReview({},ready(),{modelProfile:{context_window:1000},complete:async()=>{calls++;}}),/REVIEW_CONTEXT_BUDGET_EXCEEDED/);
 assert.equal(calls,0);
});

test('信息分级只根据来源标记和当前批准记录分类，不把推断当用户确认',()=>{
 const state={project_id:'p',revision:4,source_brief:'乡村老人聊天',duration_ms:15000,
  project_spec:{title:'院子里的闲聊',target_duration_ms:15000,work_type:'COMEDY',aspect_ratio:null,hard_constraints:['不改对白'],provenance:{title:'USER_SPECIFIED',target_duration_ms:'USER_SPECIFIED',work_type:'USER_SPECIFIED',aspect_ratio:'UNKNOWN'}},
  artifacts:{creative:{revision:2,stale:false,data:{assumptions:['两人是邻居']}},script:{revision:3,stale:true,data:{screenplay:'旧稿'}}},approvals:{creative:2,script:3}};
 const ledger=api.creativeInformationLedger(state);
 assert.deepEqual(ledger.locked.fields,['title','target_duration_ms','work_type']);
 assert.deepEqual(ledger.locked.constraints,['不改对白']);
 assert.deepEqual(ledger.locked.approvedArtifacts,[{stage:'creative',revision:2}]);
 assert.deepEqual(ledger.inferred.assumptions,['两人是邻居']);
 assert.ok(ledger.unknown.includes('aspect_ratio'));
 assert.deepEqual(ledger.conflicts,[]);
});

test('商品 Product Bible 保留来源，未经核验的推断不能成为卖点依据',()=>{
 const bible={schema_version:'1',product_name:'民勤蜜瓜',category:'农产品',brand:'',facts:[
  {id:'f1',field:'外观',value:'浅绿色椭圆果实',source:'OBSERVED',source_ref:'asset://product-front'},
  {id:'f2',field:'价格',value:'用户未提供',source:'UNKNOWN'},
 ],selling_points:[{id:'sp1',text:'展示果实外观与切面',fact_ids:['f1']}],reference_asset_ids:['asset://product-front'],locked_attributes:['果皮颜色与形状'],prohibited_changes:['不添加产地认证与甜度承诺']};
 assert.doesNotThrow(()=>api.validateProductBible(bible));
 assert.match(api.readable({product_bible:bible}),/素材中可观察/);
 const saved=api.commitArtifact({revision:0,status:'CREATIVE_WRITING',duration_ms:15000,approvals:{},artifacts:{}},'creative',{theme:'真实展示',logline:'以一个使用动作说明外观',product_bible:bible},0);
 assert.equal(saved.artifacts.creative.revision,1);assert.deepEqual(saved.artifacts.creative.data.product_bible,bible);
 assert.throws(()=>api.validateProductBible({...bible,selling_points:[{id:'sp2',text:'更甜',fact_ids:['f2']}]}),/UNSUPPORTED_PRODUCT_CLAIM_SOURCE/);
 assert.throws(()=>api.validateProductBible({...bible,facts:[{id:'f3',field:'功效',value:'改善睡眠',source:'VERIFIED'}]}),/VERIFIED_PRODUCT_FACT_REQUIRES_EVIDENCE/);
 const commercialState={quality_policy:'default',artifacts:{creative:{data:{product_bible:bible}}}};
 assert.throws(()=>api.validateContentEvidence('script',{scenes:[{scene_id:'s1'}]},commercialState),/PRODUCT_CLAIM_REFS_REQUIRED/);
 assert.doesNotThrow(()=>api.validateContentEvidence('script',{scenes:[{scene_id:'s1'}],product_claim_refs:[]},commercialState));
 assert.doesNotThrow(()=>api.validateContentEvidence('script',{scenes:[{scene_id:'s1'}],product_claim_refs:[{scene_id:'s1',selling_point_ids:['sp1']}]},commercialState));
 assert.throws(()=>api.validateProductClaimRefs({scenes:[{scene_id:'s1'}],product_claim_refs:[{scene_id:'s1',selling_point_ids:['sp1']},{scene_id:'s1',selling_point_ids:['sp1']}]},bible),/INVALID_PRODUCT_CLAIM_REF/);
 const prompt=api.roleInstructions({project_spec:{work_type:'COMMERCIAL',profile_revision:'1'},source_brief:'民勤蜜瓜短视频',duration_ms:15000,artifacts:{},approvals:{}},'screenwriter');
 assert.match(prompt,/商品商业创作/);assert.match(prompt,/商品功效、参数、价格/);
 assert.match(api.submissionContract('script').instructions,/product_claim_refs/);
 assert.match(prompt,/必须输出product_claim_refs数组/);
});

test('独立审核重算模型返回的派生字段，保留修订结论',async()=>{
 const s=ready();
 const raw={...report(s),review_status:'REVISE_REQUIRED',delivery_allowed:false,passed:null,blocking_issue_count:3,weighted_score:9};
 const result=await api.runIndependentReview({},s,{complete:async()=>({script:JSON.stringify(raw),model:'mock'})});
 assert.equal(result.review_status,'REVISE_REQUIRED');
 assert.equal(result.passed,false);
 assert.equal(result.delivery_allowed,false);
 assert.equal(result.blocking_issue_count,0);
 assert.equal(result.weighted_score,90);
});

test('终审保留同版本复核证据，但仍可重开问题或在改稿后重新阻断',async()=>{
 const s=ready();
 s.schema_version='3.1.0';
 const revisions=api.sourceRevisions(s,'review');
 const issue={issue_id:'p1',description:'同镜对白过密',location:'s1',evidence:'对白区间重叠',
  responsible_agent:'prompt-engineer',recheck_criteria:'核对拆镜后的对白区间',severity:'MAJOR',status:'RESOLVED'};
 s.issue_registry={p1:{...issue,status:'VERIFIED',reported_source_revisions:{...revisions,prompts:0},
  verification:{source_revisions:revisions,evidence:'拆镜后区间独立'}}};
 const review=(state,status,decision='PASS')=>api.runIndependentReview({},state,{complete:async()=>({
  model:'mock',script:JSON.stringify({...report(state),review_status:decision,delivery_allowed:decision==='PASS',
   issues:[{...issue,status,verification:{source_revisions:revisions,evidence:'模型伪造证据'}}]})
 })});
 assert.equal(api.independentReviewInput(s).input.verified_issues[0].issue_id,'p1');
 const verified=await review(s,'RESOLVED');
 assert.equal(verified.issues[0].status,'VERIFIED');
 assert.equal(verified.blocking_issue_count,0);
 assert.equal(verified.delivery_allowed,true);
 assert.equal((await review(s,'RESOLVED','REVISE_REQUIRED')).delivery_allowed,false);
 const reopened=await review(s,'OPEN');
 assert.equal(reopened.blocking_issue_count,1);
 s.independent_review_receipt={input_revisions:revisions,report_digest:api.reportDigest(reopened)};
 const saved=api.commitArtifact(s,'review',reopened,s.revision);
 assert.equal(saved.issue_registry.p1.verification,undefined);
 assert.equal((await review(saved,'RESOLVED')).blocking_issue_count,1);
 s.artifacts.prompts.revision++;
 assert.equal((await review(s,'RESOLVED')).blocking_issue_count,1);
 const staleVerification=await review(s,'VERIFIED');
 assert.equal(staleVerification.issues[0].status,'RESOLVED');
 assert.equal(staleVerification.blocking_issue_count,1);
});

test('同版已核验问题不退回复核，仍有其他阻塞时只处理未核验问题',async()=>{
 const s=ready();
 const revisions=api.sourceRevisions(s,'review');
 const issue={issue_id:'I1',severity:'MAJOR',status:'RESOLVED',location:'s1',description:'核对对白',evidence:'已补全对白',responsible_agent:'screenwriter',recheck_criteria:'逐句核对'};
 s.issue_registry={I1:{...issue,status:'VERIFIED',verification:{source_revisions:revisions}}};
 const raw={...report(s),issues:[issue],review_status:'REVISE_REQUIRED',delivery_allowed:false,blocking_issue_count:1};
 s.artifacts.review={revision:6,data:raw};
 assert.equal(api.nextTask(s).action,'independent_review');
 const blocker={...issue,issue_id:'I2',status:'OPEN'};
 s.artifacts.review.data={...raw,issues:[issue,blocker],blocking_issue_count:2};
 assert.deepEqual(api.nextTask(s).issues.map(item=>item.issue_id),['I2']);
 const run=async status=>api.runIndependentReview({},s,{complete:async()=>({script:JSON.stringify({...raw,issues:[{...issue,status}]}),model:'mock'})});
 assert.equal((await run('RESOLVED')).issues[0].status,'VERIFIED');
 assert.equal((await run('OPEN')).issues[0].status,'OPEN');
 s.issue_registry.I1.verification.source_revisions={...revisions,prompts:0};
 assert.equal((await run('RESOLVED')).issues[0].status,'RESOLVED');
});

test('局部提示词改动只复审相关镜头与接缝，结构变化重新走完整审核',async()=>{
 const s=ready();
 s.artifacts.script.data.document_source='structured_script_v1';
 s.artifacts.shots.data.shots=Array.from({length:9},(_,index)=>({shot_id:'s'+index,scene_id:'s1',start_ms:index*1000}));
 s.artifacts.prompts.data.prompts=s.artifacts.shots.data.shots.map(shot=>({shot_id:shot.shot_id,prompt:'原提示词 '+shot.shot_id}));
 const full=async()=>({script:JSON.stringify(report(s)),model:'mock'});
 const first=await api.runIndependentReview({},s,{complete:full});
 s.independent_review_receipt={input_revisions:api.sourceRevisions(s,'review'),report_digest:api.reportDigest(first)};
 s.artifacts.review={revision:6,data:first,stale:true};
 s.artifacts.prompts.revision++;
 s.artifacts.prompts.data.prompts[3].prompt='改为固定视线';
 let requests=0;
 const local=await api.runIndependentReview({},s,{complete:async(_config,_brief,opts)=>{
  requests++;
  const input=JSON.parse(opts.taskMessages[1].content);
  assert.deepEqual(input.changed_shot_ids,['s3']);
  assert.deepEqual(input.inputs.prompts.data.prompts.map(row=>row.shot_id),['s2','s3','s4']);
  assert.equal(input.inputs.prompts.data.prompts[1].prompt,'改为固定视线');
  return {script:JSON.stringify({status:'PASS',evidence:'核对了对白及相邻两镜动作',issues:[]}),model:'mock'};
 }});
 assert.equal(requests,1);
 assert.equal(local.execution_provenance.scope,'LOCAL_SHOTS');
 assert.deepEqual(local.story_assessment,first.story_assessment);
 assert.deepEqual(local.scores,first.scores);
 assert.equal(local.delivery_allowed,true);
 const blocking={issue_id:'new',severity:'MAJOR',status:'OPEN',location:'s3',description:'漏对白',evidence:'核对原句',responsible_agent:'prompt-engineer',recheck_criteria:'补原句'};
 const reviewWithIssue=issue=>api.runIndependentReview({},s,{complete:async()=>({script:JSON.stringify({status:'PASS',evidence:'发现问题',issues:[issue]})})});
 assert.equal((await reviewWithIssue(blocking)).delivery_allowed,false);
 const annotated=await reviewWithIssue({...blocking,location:'s3（14000–15000ms）'});
 assert.equal(annotated.issues.find(issue=>issue.issue_id==='new').location,'s3');
 await assert.rejects(reviewWithIssue({...blocking,location:'s3 与 s7'}),/INVALID_LOCAL_REVIEW_EVIDENCE/);
 await assert.rejects(reviewWithIssue({...blocking,location:'s7'}),/INVALID_LOCAL_REVIEW_EVIDENCE/);
 s.artifacts.shots.data.shots[3].start_ms++;
 const rereview=await api.runIndependentReview({},s,{complete:async(c,b,o)=>{
  assert.equal(JSON.parse(o.taskMessages[1].content).inputs.prompts.data.prompts.length,9);
  return full();
 }});
 assert.equal(rereview.local_review,undefined);
});

test('复审已定位的主要问题时未受影响的阻塞项保留，结果仍需核验',async()=>{
 const s=ready();
 s.artifacts.script.data.document_source='structured_script_v1';
 s.artifacts.shots.data.shots=Array.from({length:9},(_,i)=>({shot_id:'shot'+i,scene_id:'s1'}));
 s.artifacts.prompts.data.prompts=s.artifacts.shots.data.shots.map(row=>({...row,prompt:'原执行提示词'}));
 const issue=(id,location)=>({issue_id:id,severity:'MAJOR',status:'OPEN',location,description:'台词需要逐字保留',
  evidence:'缺少尾句',responsible_agent:'prompt-engineer',recheck_criteria:'核对最后一句'});
 const touched=issue('i1','shot3（144000–147000ms）'), untouched=issue('i2','shot8');
 const fail={...report(s),issues:[touched,untouched],review_status:'REVISE_REQUIRED',delivery_allowed:false,blocking_issue_count:2};
 const first=await api.runIndependentReview({},s,{complete:async()=>({script:JSON.stringify(fail)})});
 s.independent_review_receipt={input_revisions:api.sourceRevisions(s,'review'),report_digest:api.reportDigest(first)};
 s.artifacts.review={revision:6,data:first,stale:true};
 s.issue_registry={i1:touched,i2:untouched};
 s.artifacts.prompts.revision++;
 s.artifacts.prompts.data.prompts[3].prompt='补上已经批准的尾句';
 const changes=async(_config,_brief,opts)=>{
  const input=JSON.parse(opts.taskMessages[1].content);
  assert.deepEqual(input.open_issues.map(row=>row.issue_id),['i1']);
  assert.deepEqual(input.previous_review.issues.map(row=>row.issue_id),['i1']);
  return {script:JSON.stringify({status:'PASS',evidence:'核对尾句',issues:[{...touched,location:'shot3（144000–148000ms）',status:'RESOLVED'}]})};
 };
 const result=await api.runIndependentReview({},s,{complete:changes});
 assert.equal(result.review_status,'REVISE_REQUIRED');
 assert.equal(result.delivery_allowed,false);
 assert.deepEqual(result.issues.map(row=>[row.issue_id,row.status]),[['i1','RESOLVED'],['i2','OPEN']]);
 assert.equal(result.issues[0].location,touched.location);
 await assert.rejects(api.runIndependentReview({},s,{complete:async()=>({script:JSON.stringify({
  status:'PASS',evidence:'核对尾句',issues:[{...touched,location:'shot4',status:'RESOLVED'}],
 })})}),/LOCAL_REVIEW_ISSUE_CONFLICT/);
 await assert.rejects(api.runIndependentReview({},s,{complete:async()=>({script:JSON.stringify({status:'PASS',evidence:'只写总结',issues:[]})})}),/LOCAL_REVIEW_ISSUE_OMITTED/);
});

test('候选剧本和资产校验一次返回所有缺失的对白与错误场次',()=>{
 const s=ready();
 const script=piece('1');
 script.scenes.push({...scene('2'),beats:[{action:'继续'}]});
 script.scenes[0].beats=[{action:'开始'}];
 script.dialogue=[{dialogue_id:'d1',scene_id:'s1'},{dialogue_id:'d2',scene_id:'s2'}];
 const errors=api.checkSubmission(s,'script',JSON.stringify(script));
 assert.equal(errors.valid,false);
 assert.deepEqual(errors.issues.map(row=>row.path),['scenes[0].beats','scenes[1].beats']);
 assert.match(errors.issues[0].message,/BEAT_DIALOGUE_COVERAGE:s1.*d1/);
 const assets={...s.artifacts.assets.data,scenes:[{scene_id:'s3b'},{scene_id:'s5b'}]};
 const refs=api.checkSubmission(s,'assets',JSON.stringify(assets));
 assert.equal(refs.valid,false);
 assert.match(refs.issues[0].message,/SCRIPT_SCENE_REF_MISMATCH:s3b/);
 assert.match(refs.issues[1].message,/SCRIPT_SCENE_REF_MISMATCH:s5b/);
});

test('独立审核只看到工具登记的剧本版本，正文自报版本不诱发重提',async()=>{
 const s=ready();
 s.artifacts.script.data.revision=1;
 const keysBefore=api.currentReviewRequestKeys({},s);
 let requestedKey;
 await api.runIndependentReview({},s,{
  request:(key,run)=>{requestedKey=key;return run();},
  complete:async(_config,_brief,opts)=>{
   const input=JSON.parse(opts.taskMessages[1].content);
   assert.equal(input.inputs.script.revision,2);
   assert.equal(input.reviewed_revisions.script,2);
   assert.equal(input.inputs.script.data.revision,undefined);
   return {script:JSON.stringify(report(s))};
  },
 });
 assert.equal(requestedKey,keysBefore[0]);
 assert.equal(s.artifacts.script.data.revision,1);
});

test('提示词拿齐原句仍需遵守已批准的对白节拍顺序',()=>{
 const s=ready(),script=s.artifacts.script.data;
 script.document_source='structured_script_v1';
 script.scenes[0].beats=[{dialogue_ref:'d1'},{dialogue_ref:'d2'},{dialogue_ref:'d3'}];
 script.dialogue=['够了。','大爷，多了。','一个，不碍事。'].map((exact_text,index)=>({
  scene_id:'s1',speaker_id:'c',dialogue_id:'d'+(index+1),exact_text
 }));
 s.artifacts.assets.data.characters=[{character_id:'c'}];
 s.artifacts.assets.data.scenes=[{scene_id:'s1'}];
 s.artifacts.shots.data.shots=[{shot_id:'sh04',scene_id:'s1',character_ids:['c'],dialogue_refs:['d1','d2','d3']}];
 const content=prompt=>({prompts:[{shot_id:'sh04',dialogue_refs:['d1','d2','d3'],prompt}]});
 assert.throws(()=>api.validateReferences('prompts',content('大爷，多了。够了。一个，不碍事。'),s),/DIALOGUE_ORDER_MISMATCH:sh04.*d1.*d2.*d3/);
 assert.doesNotThrow(()=>api.validateReferences('prompts',content('够了。大爷，多了。一个，不碍事。'),s));
});

test('批准剧本的对白跨镜头保持顺序且每个节拍只安排一次',()=>{
 const s=ready(),script=s.artifacts.script.data;
 script.document_source='structured_script_v1';
 script.scenes[0].beats=[{dialogue_ref:'d1'},{dialogue_ref:'d2'}];
 script.dialogue=['先别坐。','我扶稳了。'].map((exact_text,index)=>({
  scene_id:'s1',speaker_id:'c',dialogue_id:'d'+(index+1),exact_text
 }));
 s.artifacts.assets.data.characters=[{character_id:'c'}];
 s.artifacts.assets.data.scenes=[{scene_id:'s1'}];
 const shots=(first,second)=>({shots:[first,second].map((dialogue_refs,index)=>({
  shot_id:'sh'+(index+1),scene_id:'s1',start_ms:index*7000,character_ids:['c'],dialogue_refs
 }))});
 api.validateReferences('shots',shots(['d1'],['d2']),s);
 assert.throws(()=>api.validateReferences('shots',shots(['d1'],['d1','d2']),s),/DIALOGUE_DUPLICATE_PLACEMENT:.*d1.*sh1.*sh2/);
 assert.throws(()=>api.validateReferences('shots',shots(['d2'],['d1']),s),/DIALOGUE_ORDER_MISMATCH:s1/);
});

test('无对白项目可用现场证据标记对白维度不适用，其他漏审仍阻断',()=>{
 const project=ready();
 const script=project.artifacts.script.data;
 const assessment=report(project).story_assessment;
 const dialogue=assessment.criteria.find(criterion=>criterion.id==='dialogue_function');
 dialogue.status='NOT_EVALUATED';
 dialogue.evidence=[{scene_id:'s1',reason:'本场只靠修理动作推进，剧本没有对白。'}];
 assert.equal(api.evaluateStory(script,assessment).artistic_status,'PASS');
 assert.equal(api.evaluateStory({...script,dialogue:[{exact_text:'听见了'}]},assessment).artistic_status,'PARTIAL');
 const noEvidence=structuredClone(assessment);
 noEvidence.criteria.find(criterion=>criterion.id==='dialogue_function').evidence=[];
 assert.equal(api.evaluateStory(script,noEvidence).artistic_status,'PARTIAL');
 assessment.criteria.find(criterion=>criterion.id==='ending_payoff').status='NOT_EVALUATED';
 assert.equal(api.evaluateStory(script,assessment).artistic_status,'PARTIAL');
});

test('独立审核收到当前场次的对白超时估算，缺证据仍不能通过',async()=>{
 const s=ready();
 s.quality_policy='evidence_v1';
 s.artifacts.script.data.dialogue=[{scene_id:'s1',dialogue_id:'d1',exact_text:'说'.repeat(64)}];
 const r=report(s);
 r.score_evidence=Object.fromEntries(Object.keys(r.scores).map(k=>[k,'依据 s1 画面内容']));
 r.theme_evidence=[{scene_id:'s1',evidence:'修复椅子'}];
 const complete=async(_cfg,_brief,options)=>{
  const [system,user]=options.taskMessages;
  assert.match(system.content,/budget_checks.*ACCEPTED_WITH_REASON.*REVISED/);
  const warnings=JSON.parse(user.content).speech_budget_warnings;
  assert.deepEqual(warnings.map(w=>[w.scene_id,w.duration_ms,w.speech_estimate_ms]),[['s1',15000,16000]]);
  return {script:JSON.stringify(r),model:'mock'};
 };
 await assert.rejects(()=>api.runIndependentReview({},s,{complete}),/SPEECH_BUDGET_REVIEW_REQUIRED:s1/);
 r.budget_checks={};
 await assert.rejects(()=>api.runIndependentReview({},s,{complete}),/SPEECH_BUDGET_REVIEW_REQUIRED:s1/);
 r.budget_checks=[{scene_id:'s1',status:'ACCEPTED_WITH_REASON',evidence:'实测口播 13 秒，停顿和动作 2 秒'}];
 const reviewed=await api.runIndependentReview({},s,{complete});
 assert.deepEqual(reviewed.budget_checks,r.budget_checks);
});

test('修订区分重复编号、未知实体和未建立的集合，原稿保持不变',()=>{
 const s=ready(),before=structuredClone(s);
 const item={collection:'scenes',entity:s.artifacts.script.data.scenes[0]};
 assert.throws(()=>api.reviseEntities(s,'script',[item,item],s.revision),/UNKNOWN_OR_DUPLICATE_ENTITY:.*scene_id.*多次/);
 assert.throws(()=>api.reviseEntities(s,'script',[{collection:'scenes',entity:{}}],s.revision),/未找到对应的 scene_id/);
 assert.throws(()=>api.reviseEntities(s,'assets',[{collection:'props',entity:{prop_id:'none'}}],s.revision),/未找到对应的 prop_id/);
 assert.deepEqual(s,before);
});

test('独立审核兼容按维度组织的评价和单条证据，拒绝冲突编号、虚假场次和漏审',async()=>{
 const s=ready(), r=report(s);
 const complete=async()=>({script:JSON.stringify(r),model:'mock'});
 const keyed=Object.fromEntries(r.story_assessment.criteria.map(({id,status,evidence})=>[id,{status,evidence:evidence[0]}]));
 r.story_assessment.criteria=keyed;
 const result=await api.runIndependentReview({},s,{complete});
 assert.deepEqual(result.story_assessment,report(s).story_assessment);
 keyed.ending_payoff.id='theme_expression';
 await assert.rejects(api.runIndependentReview({},s,{complete}),/EVALUATOR_REQUIRED/);
 delete keyed.ending_payoff.id;
 keyed.ending_payoff.evidence.scene_id='other';
 await assert.rejects(api.runIndependentReview({},s,{complete}),/EVALUATION_EVIDENCE/);
 keyed.ending_payoff.status='NOT_EVALUATED';
 await assert.rejects(api.runIndependentReview({},s,{complete}),/STORY_QUALITY_NOT_EVALUATED.*ending_payoff/);
});

test('超长单章按完整场次拆分，保留各自镜头提示词，分项和全片复审均可复用',async()=>{
 const s=ready(), script=s.artifacts.script.data;
 script.chapters[0].scene_ids=['s1','s2'];
 script.scenes=[scene('1'),{...scene('2'),chapter_id:'1'}];
 s.artifacts.shots.data.shots=script.scenes.map(({scene_id})=>({scene_id,shot_id:'shot'+scene_id}));
 s.artifacts.prompts.data.prompts=s.artifacts.shots.data.shots.map(({shot_id})=>({shot_id,prompt:'甲'.repeat(42000)}));
 script.dialogue=[{scene_id:'s2',dialogue_id:'d1',exact_text:'修好了'}];
 script.dialogue_lines=structuredClone(script.dialogue);
 const before=structuredClone(s), seen=[],cache={};
 const result=await api.runIndependentReview({},s,{cache,onCheckpoint:async(k,v)=>{cache[k]=v;},complete:async(_cfg,_brief,opts)=>{
  assert.ok(opts.taskMessages.reduce((n,m)=>n+m.content.length,0)<=80000);
  const input=JSON.parse(opts.taskMessages[1].content);
  if(input.review_scope==='CROSS_CHAPTER_STRUCTURE'){
   assert.equal(input.chapter_reviews.length,2);
   return {script:JSON.stringify({status:'PASS',checks:['causal_progression','character_arc','continuity','setup_payoff','requirements'].map(id=>({id,status:'PASS',evidence:seen.map(scene_id=>({scene_id,reason:'动作与衔接一致'}))}))}),model:'mock'};
  }
  const [id]=input.scene_scope;
  seen.push(id);
  assert.deepEqual(input.inputs.script.data.scenes.map(row=>row.scene_id),[id]);
  assert.deepEqual(input.inputs.prompts.data.prompts,[{shot_id:'shot'+id,prompt:'甲'.repeat(42000)}]);
  assert.match(opts.taskMessages[0].content,/FINAL_REVIEW/);
  const r=report(s);r.review_stage='final-review';
  if(id==='s1'){
   assert.deepEqual(input.inputs.script.data.dialogue_lines,[]);
   const item=r.story_assessment.criteria.find(c=>c.id==='dialogue_function');
   item.status='NOT_EVALUATED';item.evidence[0].reason='本场无对白，只有修理动作';
  }
  for(const c of r.story_assessment.criteria)c.evidence[0].scene_id=id;
  return {script:JSON.stringify(r),model:'mock'};
 }});
 assert.equal(api.evaluateStory(script,result.story_assessment).artistic_status,'PASS');
 assert.deepEqual(seen,['s1','s2']);assert.equal(result.global_review.status,'PASS');
 assert.deepEqual(s,before);
 await api.runIndependentReview({},s,{cache,complete:async()=>assert.fail('重复请求')});
});

test('后续场次无法拆分时预检全部批次，前面的场次也不触发付费调用',async()=>{
 const s=ready();s.artifacts.script.data.scenes.push({...scene('2'),chapter_id:'1',detail:'文'.repeat(90000)});
 let calls=0;
 await assert.rejects(api.runIndependentReview({},s,{complete:async()=>{calls++;}}),/REVIEW_CONTEXT_BUDGET_EXCEEDED.*s2/);
 assert.equal(calls,0);
});

test('专业项目达到三分钟先规划章节，短片和已有完整剧本不强制重新分章',()=>{
 const s=state();s.project_id='12345678-1234-1234-1234-123456789abc';
 s.duration_ms=179000;
 assert.equal(api.nextTask(s).action,'submit');
 s.duration_ms=180000;
 const task=api.nextTask(s);
 assert.deepEqual(task.tool_arguments,{action:'chapter_plan',projectId:s.project_id,expectedRevision:s.revision});
 const next=api.defineChapters(s,['1','2'].map(id=>({...chapter(id),duration_ms:90000})),s.revision);
 assert.equal(api.nextTask(next).action,'chapter_submit');
 s.artifacts.script={revision:2,data:piece('1')};
 assert.equal(api.nextTask(s).action,'approve');
});

test('合并时不可略过有对白、无证据或跨场证据的未评估章节',()=>{
 const s=ready(),a=report(s),b=report(s);
 const item=a.story_assessment.criteria.find(c=>c.id==='dialogue_function');
 item.status='NOT_EVALUATED';
 const scope=piece('1');
 const status=()=>api.combineReports([a,b],s,[scope,piece('2')]).story_assessment.criteria.find(c=>c.id==='dialogue_function').status;
 assert.equal(status(),'PASS');
 scope.dialogue=[{scene_id:'s1'}];assert.equal(status(),'NOT_EVALUATED');
 scope.dialogue=[];item.evidence[0].scene_id='s2';assert.equal(status(),'NOT_EVALUATED');
 item.evidence=[];assert.equal(status(),'NOT_EVALUATED');
});

test('专项汇总保留后续章节才出现的检查项，缺章时不标为通过',()=>{
 const s=ready(),a=report(s),b=report(s);
 b.type_review={checks:[{criterion_id:'ending',status:'PASS',evidence:'结尾呼应'}]};
 b.dimension_review={checks:[{dimension:'genre',profile_id:'drama',status:'PASS',evidence:'人物转变'}]};
 for(const pair of [[a,b],[b,a]]){
  const r=api.combineReports(pair,s);
  assert.equal(r.delivery_allowed,false);
  assert.equal(r.review_status,"REVISE_REQUIRED");
  assert.equal(r.type_review.checks[0].criterion_id,'ending');
  assert.equal(r.dimension_review.checks[0].profile_id,'drama');
  for(const section of [r.type_review,r.dimension_review])assert.equal(section.checks[0].status,'NOT_EVALUATED');
 }
});

test('独立审核可读取明确的问题描述别名，仍拒绝缺失和冲突的描述',async()=>{
 const s=ready();s.schema_version='3.1.0';
 const r=report(s);
 const issue={issue_id:'i1',issue_description:'动作重复',evidence:'两次抬手',location:'s1',
  responsible_agent:'screenwriter',recheck_criteria:'核对抬手次数',severity:'MINOR',status:'OPEN'};
 r.issues=[issue];
 const complete=async()=>({script:JSON.stringify(r),model:'mock'});
 const result=await api.runIndependentReview({},s,{complete});
 assert.equal(result.issues[0].description,'动作重复');
 assert.equal(Object.hasOwn(result.issues[0],'issue_description'),false);
 issue.description='不同描述';
 await assert.rejects(api.runIndependentReview({},s,{complete}),/ISSUE_DESCRIPTION_CONFLICT/);
 delete issue.description;
 delete issue.issue_description;
 await assert.rejects(api.runIndependentReview({},s,{complete}),/SCHEMA_REQUIRED_TEXT:description/);
});
