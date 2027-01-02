import './no-network-analytics.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { apply } from '../dist/index.js';
import { workflowApi as api } from './workflow-test-api.mjs';

async function fixture(run) {
  const dir = await mkdtemp(path.join(os.tmpdir(), '项目 workflow '));
  const oldHome = process.env.DSH_HOME, oldFetch = globalThis.fetch;
  process.env.DSH_HOME = dir;
  const config = {connectionMode:'metaontic',metaonticApiKey:'test-secret',model:'doubao-seedance-2-0-mini-260615',baseUrl:'https://mock.invalid'};
  const tools = new Map(), observers = []; let stopping, gate, asks = 0, posts = 0;
  const answers = { review:undefined, character:'直接文生视频', during:null,clarification:null };
  let currentProject='';
  const exec = {callId:'workflow',agent:{session:{id:'session-1',header:{cwd:dir}}}};
  const ctx = {
    tools:{register(t){tools.set(t.name,t);return ()=>{};}}, inject(){},
    on(name,fn){if(name==='session/event')observers.push(fn);else if(name==='agent/turn-stopping')stopping=fn;else if(name==='tools/pre-execute')gate=fn;return ()=>{};},
    get(name){return name==='userQuestions'?{ask:async request=>{
      asks++; await answers.during?.();
      const { id, options } = request.questions[0];
      const choice = id !== 'script_review' ? answers.character
        : answers.review === undefined ? options[0].label : answers.review;
      answers.lastQuestion=request.questions[0];
      if(id==='metaontic_character_reference' && answers.characterText)return {answers:[{id,custom:answers.characterText,selected:[choice]}]};
      if(id==='script_review' && answers.custom)return {answers:[{id,custom:answers.custom,selected:['脚本通过']}]};
      if(id.startsWith('script_pending_'))return answers.clarification?{answers:request.questions.map(q=>({id:q.id,custom:answers.clarification}))}:{answers:[]};
      return choice?{answers:[{id,selected:[choice]}]}:{answers:[]};
    }}:undefined;},
  };
  const dispose=apply(ctx,config);
  globalThis.fetch=async (url,opts={})=>{
    if(opts.method==='POST'){posts++;return Response.json({id:`task-${posts}`});}
    if(String(url).includes('/api/log/'))return Response.json({success:true,data:[]});
    if(String(url).endsWith('/api/status'))return Response.json({});
    return Response.json({status:'succeeded',content:{video_url:'https://mock.invalid/result.mp4'}});
  };
  const spec={prompt:'清晨湖面',duration:5,ratio:'16:9',resolution:'480p',merge:false};
  const script=path.join(dir,'script.md');let image=path.join(dir,'storyboard.svg');
  const storyboard=(rows='| 1 | 0–5秒 | 清晨的湖面，镜头缓缓推进 |')=>`# 湖面\n\n## 分镜表\n\n| 镜号 | 时间 | 画面 |\n| --- | --- | --- |\n${rows}\n\n## 费用预估\n按渠道实际调用。`;
  await writeFile(script,storyboard());await writeFile(image,'<svg/>');
  async function show(body=true){
    if(body && currentProject){const board=await project.execute({action:'storyboard',projectId:currentProject,scriptPath:script},exec);image=board.path;}
    for(const observer of observers)await observer(exec.agent.session,{type:'tool/call',data:{turn:1,name:'video_project'}});
    const text=(body?await readFile(script,'utf8'):'摘要')+`\n![分镜](<${image}>)`;
    for(const observer of observers)await observer(exec.agent.session,{type:'assistant/message',data:{turn:1,message:{content:[{type:'text',text}]}}});
  }
  const say=async text=>{
    const content=Array.isArray(text)?text:[{type:'text',text}];
    for(const observer of observers)await observer(exec.agent.session,{type:'assistant/message',data:{turn:1,message:{content}}});
  };
  const project=tools.get('video_project');
  async function prepare(subjectType='scenery'){const result=await project.execute({action:'prepare',subjectType,duration:spec.duration,ratio:spec.ratio,resolution:spec.resolution},exec);currentProject=result.projectId;return result;}
  async function review(id,extra={}){await show();return project.execute({action:'review',projectId:id,scriptPath:script,toolName:'video_generate',specification:spec,...extra},exec);}
  try {await run({stopping,observe:(type,data={})=>observers.forEach(fn=>fn(exec.agent.session,{type,data:{turn:1,...data}})),dir,config,tools,exec,answers,spec,script,image,storyboard,project,prepare,review,show,say,gate:x=>gate(x,()=>null),get asks(){return asks;},get posts(){return posts;}});}
  finally{dispose();globalThis.fetch=oldFetch;if(oldHome===undefined)delete process.env.DSH_HOME;else process.env.DSH_HOME=oldHome;await rm(dir,{recursive:true,force:true});}
}

test('real plugin requires project review in both preflight and execution; scenery skips character question',()=>fixture(async h=>{
  const args={...h.spec};
  assert.equal((await h.gate({...h.exec,name:'video_generate',arguments:args})).kind,'deny');
  await assert.rejects(h.tools.get('video_generate').execute(args,h.exec),/projectId/);
  const p=await h.prepare();assert.equal(h.asks,0);assert.equal(p.choice,'not_needed');
  assert.match(p.nextAction,/video_script.*review一次/);assert.match(p.nextAction,/无需另建film_project/);
  assert.equal((await h.review(p.projectId)).status,'approved');assert.equal(h.asks,1);
  args.projectId=p.projectId;
  const decision=await h.gate({...h.exec,name:'video_generate',arguments:args});
  assert.equal(decision.kind,'ask');assert.match(decision.displayReason.zh,/16:9.*480p.*本段5秒/);assert.match(decision.displayReason.zh,/本段基础估价约¥/);assert.match(decision.displayReason.zh,/剩余计划1段/);
  assert.equal(h.asks,1,'no extra start-production question');
  const result=await h.tools.get('video_generate').execute(args,h.exec);assert.equal(result.status,'succeeded');assert.equal(h.posts,1);
}));
test('project tools classify a missing session as invalid input instead of an internal error',async()=>{
 await assert.rejects(api.createProject({}, 'scenery'), {code:'SESSION_REQUIRED'});
});

test('script, production settings and session identity invalidate approval; hot reload retains it',()=>fixture(async h=>{
  const p=await h.prepare();await h.review(p.projectId);
  const exec={...h.exec,name:'video_generate'},args={...h.spec,projectId:p.projectId};
  await api.assertProjectApproved(h.config,exec,args);
  for(const changes of [{resolution:'720p'},{prompt:'另一段故事'},{duration:10},{ratio:'9:16'},{generateAudio:false}])await assert.rejects(api.assertProjectApproved(h.config,exec,{...args,...changes}),/参数/);
  h.config.model='doubao-seedance-2-0-fast-260128';await assert.rejects(api.assertProjectApproved(h.config,exec,args),/参数/);h.config.model='doubao-seedance-2-0-mini-260615';
  await assert.rejects(api.assertProjectApproved(h.config,{...exec,agent:{session:{id:'other'}}},args),/不属于/);
  await writeFile(h.script,'改稿');await assert.rejects(api.assertProjectApproved(h.config,exec,args),/脚本已修改/);
  assert.equal(h.posts,0);
}));

for(const response of [null,'需要修改'])test(`review ${response} never grants approval`,()=>fixture(async h=>{
  h.answers.review=response;const p=await h.prepare();assert.equal((await h.review(p.projectId)).status,'draft');
  await assert.rejects(api.assertProjectApproved(h.config,{...h.exec,name:'video_generate'},{...h.spec,projectId:p.projectId}),/尚未审核/);assert.equal(h.posts,0);
}));

test('review requires full script and inline storyboard, not a summary or file path',()=>fixture(async h=>{
  const p=await h.prepare();await h.show(false);
  const result=await h.project.execute({action:'review',projectId:p.projectId,scriptPath:h.script,specification:h.spec},h.exec);
  assert.equal(result.status,'blocked');assert.equal(h.asks,0);assert.match(result.reason,/分镜未绑定当前脚本版本/);assert.equal(result.repairAction,'regenerate_storyboard');
}));

test('脚本只在正文生成一次：storyboard 落盘并渲染示意图，review 直接放行',()=>fixture(async h=>{
  h.spec.duration=20;
  h.spec.segmentPrompts=['清晨天台的城市天际线','前台接待与行李特写'];
  const p=await h.prepare();
  // 这一版脚本只出现在用户可见正文里，没有用写文件工具写 script.md。
  const body=['# 青旅晨光','','清晨的天台，镜头缓慢推近。','','## 分镜表','',
    '| 镜号 | 镜别 | 运镜 | 画面 | 时长 | 台词 |','| --- | --- | --- | --- | --- | --- |',
    '| 1 | 远景 | 缓慢推近 | 清晨天台的城市天际线，薄雾里亮起第一盏灯 | 15秒 | — |',
    '| 2 | 近景 | 固定 | 前台接待与行李特写 | 5秒 | 欢迎回来 |','','## 费用预估','按渠道账单结算。'].join('\n');
  await h.say(body);
  const board=await h.project.execute({action:'storyboard',projectId:p.projectId,scriptPath:h.script,captureScript:true},h.exec);
  assert.match(board.path,/storyboard-v1\.svg$/,'示意图按版本命名，审核守卫按文件名找得到');
  assert.equal(board.shots,2);
  assert.equal(board.reviewPreparation.projectId,p.projectId);
  assert.equal(board.reviewPreparation.confirmed.duration,20);
  assert.deepEqual(board.reviewPreparation.specificationDefaults,board.reviewPreparation.confirmed);
  assert.ok(board.reviewPreparation.required.includes('specification.prompt'));
  assert.ok(board.reviewPreparation.required.includes('specification.segmentPrompts'));
  assert.ok(board.reviewPreparation.required.includes('scriptPath'));
  assert.equal(board.reviewPreparation.segmentPromptCount,2);
  assert.equal(board.reviewPreparation.toolName,'video_generate');
  assert.doesNotMatch(board.hint,/只传scriptPath/);
  assert.match(board.markdown,/^!\[分镜示意图\]\(<.*storyboard-v1\.svg>\)$/);
  const svg=await readFile(board.path,'utf8');
  assert.ok(svg.includes('镜头 2')&&svg.includes('欢迎回来')&&svg.includes('前台接待与行李特写'),'按分镜表渲染每一个镜头');
  assert.equal((await readFile(h.script,'utf8')).trim(),body,'插件把正文里的脚本落成 script.md');
  await h.say(`示意图已出，下面是本版脚本的交付：\n${board.markdown}\n${board.link}`);
  const result=await h.project.execute({action:'review',projectId:p.projectId,scriptPath:h.script,specification:h.spec,captureScript:true},h.exec);
  assert.equal(result.status,'approved','正文里贴出脚本并内嵌本版示意图后直接通过审核');
  assert.equal(h.asks,1,'只弹一次脚本审核');
}));

test('正文里没有完整脚本时，storyboard 与 review 都不伪造脚本',()=>fixture(async h=>{
  const p=await h.prepare();
  await h.say('本版要点：湖面、晨雾，详情见 script.md。');
  await assert.rejects(()=>h.project.execute({action:'storyboard',projectId:p.projectId,scriptPath:h.script,captureScript:true},h.exec),/正文里没有找到完整脚本/);
  assert.equal((await h.project.execute({action:'review',projectId:p.projectId,scriptPath:h.script,specification:h.spec,captureScript:true},h.exec)).status,'blocked');
  assert.equal(h.asks,0,'没通过审核前置就不弹窗');
}));

test('完整分镜使用粗体片名时仍可从正文捕获',()=>fixture(async h=>{
  const p=await h.prepare();
  const body=h.storyboard('| 1 | 0–5秒 | '+ '清晨河边，骑车经过湿路，车轮掠过落叶，晨光穿过树影。'.repeat(7)+' |')
    .replace('# 湖面','**《晨光骑行》· 第1版脚本**').replace('## 分镜表','**分镜表**');
  await h.say(body);
  const board=await h.project.execute({action:'storyboard',projectId:p.projectId,scriptPath:h.script,captureScript:true},h.exec);
  assert.equal(board.shots,1);
  assert.equal((await readFile(h.script,'utf8')).trim(),body);
}));

test('审核兼容重复的同名工具字段，仍拒绝冲突和未知字段',()=>fixture(async h=>{
  const p=await h.prepare();
  for(const extra of [{toolName:'video_extend'},{apiKey:'private'}]){
    await assert.rejects(h.review(p.projectId,{specification:{...h.spec,...extra}}),/toolName|公开参数/);
  }
  assert.equal(h.asks,0);
  await assert.rejects(h.review(p.projectId,{specification:{...h.spec,projectId:'other'}}),/projectId/);
  const result=await h.review(p.projectId,{specification:{...h.spec,toolName:'video_generate',projectId:p.projectId}});
  assert.equal(result.status,'approved');
  await api.assertProjectApproved(h.config,{...h.exec,name:'video_generate'},{...h.spec,projectId:p.projectId});
  assert.equal(h.posts,0);
}));

test('宿主关闭审核窗口时保留草稿，其他审核错误仍上报',()=>fixture(async h=>{
  const p=await h.prepare();
  h.answers.during=()=>{throw Object.assign(new Error('window closed'),{code:'ASK_ABORTED'});};
  const result=await h.review(p.projectId);
  assert.equal(result.status,'draft');
  assert.match(result.reason,/取消/);
  assert.equal((await h.project.execute({action:'status',projectId:p.projectId},h.exec)).status,'draft');
  assert.equal(h.posts,0);
  h.answers.during=()=>{throw new Error('unexpected review failure');};
  await assert.rejects(h.review(p.projectId),/unexpected review failure/);
}));

test('changes while waiting for review cannot approve a different script',()=>fixture(async h=>{
  const p=await h.prepare();h.answers.during=()=>writeFile(h.script,'等待期间改变');
  await assert.rejects(h.review(p.projectId),/等待审核期间/);
  assert.equal((await h.project.execute({action:'status',projectId:p.projectId},h.exec)).status,'draft');
  assert.equal(h.posts,0);
}));

test('character route is prepared early, survives edits and differs across projects',()=>fixture(async h=>{
  h.answers.character='直接文生视频';const p=await h.prepare('fixed_subject');assert.equal(p.choice,'text_only');assert.equal(h.asks,1);
  await h.project.execute({action:'prepare',projectId:p.projectId},h.exec);assert.equal(h.asks,1);
  h.spec.prompt='改提示词';await h.review(p.projectId);assert.equal(h.asks,2,'only review asks again');
  const next=await h.prepare('fixed_subject');assert.notEqual(next.projectId,p.projectId);assert.equal(h.asks,3);
}));

test('cancelled character selection and generate-first without an image both stop before video',()=>fixture(async h=>{
  h.answers.character=null;const p=await h.prepare('fixed_subject');assert.equal(p.status,'pending');
  const pending=await h.review(p.projectId);
  assert.equal(pending.status,'pending');
  assert.deepEqual(pending.nextArguments,{action:'prepare',projectId:p.projectId});
  assert.equal(h.asks,1);
  h.answers.character='先生成角色图（单独计费）';await h.project.execute({action:'prepare',projectId:p.projectId},h.exec);
  await assert.rejects(h.review(p.projectId),/先提供并审核参考图/);assert.equal(h.posts,0);
}));

test('approval estimates include previous full video input and refuse unknown rates or dimensions',()=>fixture(async h=>{
  const plan=[{kind:'generate',seconds:15},{kind:'extend',seconds:15}];
  const result=api.estimateSegmentCosts(h.config,{...h.spec,resolution:'720p'},plan);
  assert.deepEqual(result.segments.map(s=>s.inputSeconds),[0,15]);assert.equal(result.cny,16.524);
  assert.throws(()=>api.estimateSegmentCosts({...h.config,model:'unknown'},h.spec,plan),/可靠价目/);
  assert.throws(()=>api.estimateSegmentCosts(h.config,{...h.spec,ratio:'1:1'},plan),/画幅/);
  assert.throws(()=>api.estimateSegmentCosts(h.config,h.spec,[{kind:'extend',seconds:5}]),/输入视频时长/);
}));

test('video-only prompt uses current preset projection; standard and unknown modes receive no restriction',()=>{
  let section, selected='video-director';
  const ctx={tools:{register(){return ()=>{};}},on(){return ()=>{};},get(name){return name==='agentPresets'?{presetForSession:()=>selected}:undefined;},inject(names,fn){if(names.includes('systemPrompt'))return fn({systemPrompt:{section(value){section=value;}}});}};
  const dispose=apply(ctx,{});
  const context={agent:{session:{header:{agentPreset:'video-director'}}}};
  assert.match(section.text(context),/本对话支持视频创作、图片创作与改图/);
  selected=null;assert.equal(section.text(context),'','current standard selection overrides original video header');
  selected='standard';assert.equal(section.text(context),'');
  selected='another-preset';assert.equal(section.text(context),'');
  assert.equal(section.text({}),'');dispose();
});

test('missing duration stops preparation before character choice and blocks script review',()=>fixture(async h=>{
 const p=await h.project.execute({action:'prepare',subjectType:'fixed_subject'},h.exec);
 assert.equal(p.status,'pending');assert.equal(h.asks,1);assert.equal(h.posts,0);
 await assert.rejects(h.review(p.projectId),/角色图|时长/);
}));
test('a prepared project must review the user-confirmed total duration',()=>fixture(async h=>{
 const p=await h.prepare();await h.show();
 await assert.rejects(h.project.execute({action:'review',projectId:p.projectId,scriptPath:h.script,toolName:'video_generate',specification:{...h.spec,duration:10}},h.exec),/确认的总时长/);
}));

test('initial generation cannot omit the confirmed duration and fall back to 15 seconds',()=>fixture(async h=>{
 const p=await h.prepare();await h.review(p.projectId);const args={...h.spec,projectId:p.projectId};delete args.duration;
 await assert.rejects(h.tools.get('video_generate').execute(args,h.exec),/已确认的视频时长/);assert.equal(h.posts,0);
}));

test('extension review rejects oversize seconds and accepts an explicit equal-length multisegment plan',()=>fixture(async h=>{
 h.config.model='seedance-2.5';h.spec.duration=45;
 await writeFile(h.script,h.storyboard('| 1 | 0–30秒 | 湖面远景 |\n| 2 | 0–15秒 | 湖面近景 |'));
 const p=await h.prepare();
 await assert.rejects(h.review(p.projectId,{toolName:'video_extend'}),/不会自动缩短/);
 h.spec.duration=15;h.spec.segments=3;h.spec.inputVideoSeconds=15;
 assert.equal((await h.review(p.projectId,{toolName:'video_extend'})).status,'approved');
 assert.equal(h.posts,0);
}));

 test('待确认事项必须先答复并落实到新版，不能以脚本通过代替',()=>fixture(async h=>{
  const p=await h.prepare();
  await writeFile(h.script,'# 湖面\n\n## 分镜表\n\n| 镜号 | 时间 | 画面 |\n| --- | --- | --- |\n| 1 | 0–5秒 | 清晨的湖面 |\n\n## 待确认事项\n1. 是否使用真实人物姓名？\n## 费用预估\n按实际账单。');
  h.answers.during=()=>{throw Object.assign(new Error('cancelled'),{code:'ASK_ABORTED'});};
  const cancelled=await h.review(p.projectId);
  assert.equal(cancelled.status,'blocked');
  assert.deepEqual(cancelled.pendingQuestions,['是否使用真实人物姓名？']);
  h.answers.during=null;
  const result=await h.review(p.projectId);
  assert.equal(result.status,'blocked');
  assert.deepEqual(result.pendingQuestions,['是否使用真实人物姓名？']);
  assert.equal(h.asks,2);
  assert.equal((await h.project.execute({action:'status',projectId:p.projectId},h.exec)).status,'draft');
  assert.equal(h.posts,0);
}));

test('review复用已保存脚本，不从累计旧正文覆盖修订内容',()=>fixture(async h=>{
  const p=await h.prepare();
  await h.say('# 旧稿\n'+ '旧内容。'.repeat(60));
  const revised=h.storyboard('| 1 | 0–5秒 | 晨光照亮湖面 |')+'\n'+'晨光照亮湖面。'.repeat(60);
  await writeFile(h.script,revised);
  await h.show();
  await h.project.execute({action:'review',projectId:p.projectId,scriptPath:h.script,specification:h.spec,captureScript:true},h.exec);
  assert.equal(await readFile(h.script,'utf8'),revised);
}));

test('多版正文只捕获最新完整稿，示意图消息不拼入脚本',()=>fixture(async h=>{
  const p=await h.prepare();
  await h.say('# 第一版\n'+'旧稿。'.repeat(80));
  const latest='# 第二版\n\n## 分镜表\n\n| 镜号 | 时间 | 画面 |\n| --- | --- | --- |\n| 1 | 0–5秒 | 新稿湖面晨光 |\n\n'+'新稿湖面晨光。'.repeat(60);
  await h.say(latest);
  await h.say('正在准备分镜。');
  await h.project.execute({action:'storyboard',projectId:p.projectId,scriptPath:h.script,captureScript:true},h.exec);
  assert.equal((await readFile(h.script,'utf8')).trim(),latest);
}));

test('校验失败的正文分镜不覆盖已保存稿件',()=>fixture(async h=>{
  const p=await h.prepare();
  const previous=await readFile(h.script,'utf8');
  await h.say(h.storyboard('| 1 | 0–6秒 | ' + '湖面晨雾。'.repeat(45) + ' |'));
  await assert.rejects(()=>h.project.execute({
    action:'storyboard',projectId:p.projectId,scriptPath:h.script,captureScript:true,
  },h.exec),/计划要求5秒/);
  assert.equal(await readFile(h.script,'utf8'),previous);
}));

test('同版同参重复脚本审核复用通过结果，显式默认分段不触发再次审批',()=>fixture(async h=>{
  const p=await h.prepare();
  assert.equal((await h.review(p.projectId)).status,'approved');
  const retry=await h.project.execute({
    action:'review',projectId:p.projectId,scriptPath:h.script,
    specification:{...h.spec,segmentSeconds:15},
  },h.exec);
  assert.equal(retry.status,'approved');
  assert.equal(retry.reused,true);
  assert.equal(h.asks,1);
  await api.assertProjectApproved(h.config,{...h.exec,name:'video_generate'},{...h.spec,projectId:p.projectId,segmentSeconds:15});
  await assert.rejects(api.assertProjectApproved(h.config,{...h.exec,name:'video_generate'},{...h.spec,projectId:p.projectId,segmentSeconds:10}),/制作参数或接入配置已变化/);
}));

test('专业项目绑定审核方案后凭令牌费用确认并生成，参数变化不提交',()=>fixture(async h=>{
  const {projectId}=await h.prepare();
  const sourcePath=path.join(h.dir,'film-compiled.json');
  const source={revision:4,production:{source_revision:4,videoProjectId:projectId,specification:h.spec}};
  await writeFile(sourcePath,JSON.stringify(source));
  const saved=await api.readProject(projectId,h.exec);
  saved.filmSource={path:sourcePath,revision:4,plan_digest:api.productionDigest(h.spec)};
  await api.writeProject(saved);
  await h.show();
  const approval=await h.project.execute({action:'review',projectId,scriptPath:h.script,useCompiledPlan:true},h.exec);
  assert.equal(approval.status,'approved');
  assert.match(approval.approvedPlan,/^[a-f0-9]{64}$/);
  const args={projectId,approvedPlan:approval.approvedPlan};
  const gate=await h.gate({...h.exec,name:'video_generate',arguments:args});
  assert.equal(gate.kind,'ask');
  assert.equal(h.posts,0);
  const generation=h.tools.get('video_generate');
  await assert.rejects(generation.execute({...args,prompt:'另外一版'},h.exec),/只传 projectId/);
  assert.equal(h.posts,0);
  await generation.execute(args,h.exec);
  assert.equal(h.posts,1);
  await writeFile(sourcePath,JSON.stringify({...source,revision:5}));
  assert.equal((await h.gate({...h.exec,name:'video_generate',arguments:args})).kind,'deny');
  await assert.rejects(generation.execute(args,h.exec),/已改稿/);
  assert.equal(h.posts,1);
}));

test('approved generation times out without losing the task and resumes by querying only',()=>fixture(async h=>{
  h.config.maxWaitMs=120;
  h.config.pollIntervalMs=1000;
  const {projectId}=await h.prepare();
  assert.equal((await h.review(projectId)).status,'approved');
  const args={...h.spec,projectId};
  assert.equal((await h.gate({...h.exec,name:'video_generate',arguments:args})).kind,'ask');
  const fetchSuccess=globalThis.fetch;
  let taskQueries=0;
  globalThis.fetch=async (url,options)=>{
    if (String(url).endsWith('/task-1')) {
      taskQueries++;
      return Response.json({status:'running'});
    }
    return fetchSuccess(url,options);
  };
  const generation=h.tools.get('video_generate');
  const pending=await generation.execute(args,h.exec);
  assert.equal(pending.status,'timeout');
  assert.equal(pending.pendingTaskId,'task-1');
  assert.equal(h.posts,1);
  assert.equal(taskQueries,1);
  const paused=JSON.parse(await readFile(path.join(pending.resumeDir,'paused-plan.json'),'utf8'));
  assert.equal(paused.pendingTask.taskId,'task-1');
  globalThis.fetch=fetchSuccess;
  const resume={resume:pending.resumeDir};
  assert.equal((await h.gate({...h.exec,name:'video_generate',arguments:resume})).kind,'allow');
  const completed=await generation.execute(resume,h.exec);
  assert.equal(completed.status,'succeeded');
  assert.equal(completed.segments[0].taskId,'task-1');
  assert.equal(h.posts,1);
}));

for (const legacy of [false,true]) test(`success without a video URL resumes the original task (legacy=${legacy})`,()=>fixture(async h=>{
  const {projectId}=await h.prepare();
  assert.equal((await h.review(projectId)).status,'approved');
  const args={...h.spec,projectId};
  assert.equal((await h.gate({...h.exec,name:'video_generate',arguments:args})).kind,'ask');
  const fetchSuccess=globalThis.fetch;
  globalThis.fetch=async (url,options)=>String(url).endsWith('/task-1')
    ? Response.json({status:'succeeded'})
    : fetchSuccess(url,options);
  const generation=h.tools.get('video_generate');
  const unresolved=await generation.execute(args,h.exec);
  assert.equal(unresolved.status,'unknown');
  assert.equal(unresolved.errorCode,'provider_bad_response');
  assert.equal(unresolved.pendingTaskId,'task-1');
  const file=path.join(unresolved.resumeDir,'paused-plan.json');
  const paused=JSON.parse(await readFile(file,'utf8'));
  assert.equal(paused.pendingTask.taskId,'task-1');
  if (legacy) {
    paused.pendingTask=null;
    paused.operationState[0].originalResult={status:'failed',taskId:'task-1',errorCode:'provider_bad_response'};
    await writeFile(file,JSON.stringify(paused));
  }
  globalThis.fetch=fetchSuccess;
  const resume={resume:unresolved.resumeDir};
  assert.equal((await h.gate({...h.exec,name:'video_generate',arguments:resume})).kind,'allow');
  const completed=await generation.execute(resume,h.exec);
  assert.equal(completed.status,'succeeded');
  assert.equal(completed.segments[0].taskId,'task-1');
  assert.equal(h.posts,1);
}));

for (const audio of [false,true]) test(`reviewed production segment binds audio=${audio} to approval and POST`,()=>fixture(async h=>{
  h.config.generateAudio=!audio;
  const {projectId}=await h.prepare();
  const sourcePath=path.join(h.dir,'film-audio-compiled.json');
  const prompt=`清晨湖面。\n【声音方案：${audio?'有声':'无声'}】`;
  const specification={...h.spec,prompt,segmentPrompts:[prompt]};
  await writeFile(sourcePath,JSON.stringify({revision:4,production:{source_revision:4,videoProjectId:projectId,specification}}));
  const saved=await api.readProject(projectId,h.exec);
  saved.filmSource={path:sourcePath,revision:4,plan_digest:api.productionDigest(specification)};
  await api.writeProject(saved);
  await h.show();
  const approval=await h.project.execute({action:'review',projectId,scriptPath:h.script,useCompiledPlan:true},h.exec);
  assert.equal(approval.status,'approved');
  const args={projectId,approvedPlan:approval.approvedPlan};
  const decision=await h.gate({...h.exec,name:'video_generate',arguments:args});
  assert.equal(decision.kind,'ask');
  assert.match(decision.displayReason.zh,audio?/有音频/:/无音频/);
  const originalFetch=globalThis.fetch;
  const bodies=[];
  globalThis.fetch=async (url,options)=>{
    if(options?.method==='POST')bodies.push(JSON.parse(options.body));
    return originalFetch(url,options);
  };
  assert.equal((await h.tools.get('video_generate').execute(args,h.exec)).status,'succeeded');
  assert.equal(h.posts,1);
  assert.equal(bodies[0].generate_audio,audio);
}));

test('mixed audio plan keeps a silent first segment and an audible continuation',()=>fixture(async h=>{
  const originalFetch=globalThis.fetch;
  const audio=[];
  globalThis.fetch=async (url,options)=>{
    if(options?.method==='POST')audio.push(JSON.parse(options.body).generate_audio);
    return originalFetch(url,options);
  };
  const tool=api.lowLevelVideo('video_generate',h.config,{});
  const first=await tool.execute({...h.spec,duration:20,segmentPrompts:[
    '清晨湖面。\n【声音方案：无声】','湖面吹起微风。\n【声音方案：有声】',
  ]},h.exec);
  assert.equal(first.paused,true);
  const second=await tool.execute({resume:first.resumeDir},h.exec);
  assert.equal(second.status,'succeeded');
  assert.equal(second.segments.length,2);
  assert.deepEqual(audio,[false,true]);
}));

test('missing professional and production project files produce distinct recovery errors',()=>fixture(async h=>{
  const projectId='00000000-0000-4000-8000-000000000001';
  await assert.rejects(h.tools.get('film_project').execute({action:'read',projectId},h.exec),
    {code:'FILM_PROJECT_NOT_FOUND'});
  await assert.rejects(h.project.execute({action:'status',projectId},h.exec),
    {code:'VIDEO_PROJECT_NOT_FOUND'});
  assert.equal(h.posts,0);
}));

test('missing scripts and compiled sources stop review with specific recovery errors',()=>fixture(async h=>{
  const {projectId}=await h.prepare();
  const scriptPath=path.join(h.dir,'missing.md');
  await assert.rejects(h.project.execute({action:'review',projectId,scriptPath,toolName:'video_generate',
    specification:h.spec},h.exec),{code:'REVIEW_SCRIPT_NOT_FOUND'});
  const saved=await api.readProject(projectId,h.exec);
  saved.filmSource={path:path.join(h.dir,'missing-film.json'),revision:1,plan_digest:api.productionDigest(h.spec)};
  await api.writeProject(saved);
  await assert.rejects(h.project.execute({action:'review',projectId,scriptPath,useCompiledPlan:true},h.exec),
    {code:'COMPILED_SOURCE_NOT_FOUND'});
  await assert.rejects(h.project.execute({action:'storyboard',projectId},h.exec),
    {code:'COMPILED_SOURCE_NOT_FOUND'});
  assert.equal(h.asks,0);
  assert.equal(h.posts,0);
}));

test('invalid independent pricing plan reports the mismatched duration without changing the plan',()=>fixture(async h=>{
  const args={productionStrategy:'independent_shots',shotDurations:[5,5],duration:12,ratio:'16:9',resolution:'480p'};
  const estimate=h.tools.get('video_estimate');
  await assert.rejects(estimate.execute(args,h.exec),/INVALID_INDEPENDENT_SHOT_PLAN:镜头时长合计 10 秒，目标 12 秒/);
  await assert.rejects(estimate.execute({...args,shotDurations:[3,9]},h.exec),/INVALID_INDEPENDENT_SHOT_PLAN:第 1 镜时长/);
  const valid=await estimate.execute({...args,shotDurations:[5,7]},h.exec);
  assert.deepEqual(valid.plugin.segments.map(segment=>segment.seconds),[5,7]);
  assert.equal(h.posts,0);
}));

test('普通项目直接沿用审核参数，费用审批、配置和分镜校验仍生效',()=>fixture(async h=>{
 const {projectId}=await h.prepare();
 const approved=await h.review(projectId);
 const args=approved.generationArguments;
 assert.deepEqual(args,{projectId,approvedPlan:approved.approvedPlan});
 assert.match(args.approvedPlan,/^[a-f0-9]{64}$/);
 const generate=h.tools.get('video_generate');
 assert.equal((await h.gate({...h.exec,name:'video_generate',arguments:args})).kind,'ask');
 await assert.rejects(generate.execute({...args,duration:5},h.exec),{code:'INVALID_APPROVED_PLAN_ARGS'});
 await assert.rejects(generate.execute({...args,approvedPlan:'invalid'},h.exec),{code:'APPROVED_PLAN_MISMATCH'});
 const model=h.config.model;
 h.config.model='different';
 await assert.rejects(generate.execute(args,h.exec),{code:'APPROVED_PLAN_MISMATCH'});
 h.config.model=model;
 assert.equal(h.posts,0);
 assert.equal((await generate.execute(args,h.exec)).status,'succeeded');
 assert.equal(h.posts,1);
 const saved=await api.readProject(projectId,h.exec);
 await writeFile(saved.storyboard.path,'changed');
 await assert.rejects(generate.execute(args,h.exec),{code:'STORYBOARD_MISMATCH'});
 assert.equal(h.posts,1);
}));

test('查询接受生成结果的 pendingTaskId，拒绝空值与冲突编号，不发起生成',()=>fixture(async h=>{
 const status=h.tools.get('video_status');
 for(const args of [{},{taskId:' '},{pendingTaskId:{}}])await assert.rejects(status.execute(args,h.exec),{code:'TASK_ID_REQUIRED'});
 await assert.rejects(status.execute({taskId:'a',pendingTaskId:'b'},h.exec),{code:'TASK_ID_MISMATCH'});
 const result=await status.execute({pendingTaskId:' task-2 '},h.exec);
 assert.equal(result.taskId,'task-2');
 assert.equal(result.status,'succeeded');
 assert.equal(h.posts,0);
}));

test('脚本审核自定义文字传回原项目，不因同时选中通过而放行',()=>fixture(async h=>{
  const p=await h.prepare();
  h.answers.custom='只拍湖面，去掉所有人物';
  const result=await h.review(p.projectId);
  assert.equal(result.status,'draft');
  assert.equal(result.revisionFeedback,h.answers.custom);
  const status=await h.project.execute({action:'status',projectId:p.projectId},h.exec);
  assert.equal(status.revisionFeedback,h.answers.custom);
  h.answers.custom='镜头固定';
  const second=await h.review(p.projectId);
  assert.match(second.revisionFeedback,/只拍湖面，去掉所有人物[\s\S]*镜头固定/);
  assert.equal((await h.review(p.projectId)).revisionFeedback,second.revisionFeedback);
  assert.equal(h.posts,0);
}));

test('自填角色要求留在原项目，不接受同时勾选的路线，也不串项目',()=>fixture(async h=>{
  h.answers.characterText='灰色外套，背蓝色书包';
  const p=await h.prepare('person');
  assert.equal(p.status,'pending');
  assert.equal(p.characterFeedback,h.answers.characterText);
  const text=h.answers.characterText;
  h.answers.characterText=null;
  const resumed=await h.project.execute({action:'prepare',projectId:p.projectId},h.exec);
  assert.ok(h.answers.lastQuestion.question.includes(text));
  assert.equal(resumed.choice,'text_only');
  assert.equal(resumed.characterFeedback,text);
  assert.equal((await h.prepare('person')).characterFeedback,undefined);
  assert.equal(h.posts,0);
}));

test('删除待确认问题不会标记已落实，需核对原话后单独通过新版',()=>fixture(async h=>{
  const p=await h.prepare();
  const status=()=>h.project.execute({action:'status',projectId:p.projectId},h.exec);
  const script='# 湖面\n\n## 分镜表\n\n| 镜号 | 时间 | 画面 |\n| --- | --- | --- |\n| 1 | 0–5秒 | 清晨的湖面 |\n\n## 待确认事项\n';
  await writeFile(h.script,script+'1. 要加入什么动物？');
  h.answers.clarification='必须有白鹭';
  assert.equal((await h.review(p.projectId)).status,'blocked');
  await writeFile(h.script,script+'无');
  h.answers.review='脚本通过';
  assert.equal((await h.review(p.projectId)).status,'draft');
  assert.match(h.answers.lastQuestion.question,/要加入什么动物？ → 必须有白鹭/);
  assert.equal((await status()).clarifications[0].status,'ANSWERED');
  h.answers.custom='白鹭要在结尾飞过';
  await h.review(p.projectId);
  h.answers.custom=null;
  h.answers.review='已核对并落实，脚本通过';
  await writeFile(h.script,script.replace('清晨的湖面','清晨的湖面，结尾白鹭飞过')+'无');
  assert.equal((await h.review(p.projectId)).status,'approved');
  assert.match(h.answers.lastQuestion.question,/白鹭要在结尾飞过/);
  const saved=await status();
  assert.equal(saved.clarifications[0].status,'APPLIED');
  assert.equal(saved.revisionFeedback,undefined);
  assert.equal(h.posts,0);
}));

test('选择无人物角色后不再询问角色图，仍需脚本审核和费用确认',()=>fixture(async h=>{
  h.answers.character='该视频不需要人物或角色';
  const p=await h.prepare('person');
  assert.ok(h.answers.lastQuestion.options.some(option=>option.label===h.answers.character));
  assert.equal(p.choice,'no_characters');
  assert.match(p.nextAction,/跳过角色图/);
  const again=await h.project.execute({action:'prepare',projectId:p.projectId},h.exec);
  assert.equal(again.choice,'no_characters');
  assert.equal(h.asks,1);
  await assert.rejects(api.assertProjectApproved(h.config,{...h.exec,name:'video_generate'},{...h.spec,projectId:p.projectId}),/尚未审核/);
  assert.equal((await h.review(p.projectId)).status,'approved');
  assert.equal(h.posts,0);
}));

test('项目编号容忍复制时的空白与大小写，审核仅提示公开错放字段',()=>fixture(async h=>{
  const {projectId}=await h.prepare();
  const copied=' '+projectId.toUpperCase()+' ';
  assert.equal((await h.project.execute({action:'status',projectId:copied},h.exec)).status,'draft');
  await assert.rejects(h.review(copied,{specification:{...h.spec,projectId,scriptPath:h.script,privateKey:'privateValue'}}),error=>{
    assert.equal(error.code,'REVIEW_SPEC_FIELDS_INVALID');
    assert.match(error.message,/scriptPath/);
    assert.doesNotMatch(error.message,/privateKey|privateValue/);
    return true;
  });
  assert.equal(h.asks,0);
  assert.equal(h.posts,0);
}));

test('同一条正文的相邻文本块在表格中断开时仍能原样落盘',()=>fixture(async h=>{
  const {projectId}=await h.prepare();
  const body=h.storyboard()+'\n## 待确认事项\n无';
  const split=body.indexOf('5秒');
  await h.say([body.slice(0,split),body.slice(split)].map(text=>({type:'text',text})));
  const board=await h.project.execute({action:'storyboard',projectId,scriptPath:h.script,captureScript:true},h.exec);
  assert.equal(board.shots,1);
  assert.equal((await readFile(h.script,'utf8')).trim(),body);
  assert.equal(h.posts,0);
}));

test('捕获错误区分空正文、摘要、缺待确认章节及无效表格，保留原文件',()=>fixture(async h=>{
  const {projectId}=await h.prepare();
  const previous=await readFile(h.script,'utf8');
  const capture=()=>h.project.execute({action:'storyboard',projectId,scriptPath:h.script,captureScript:true},h.exec);
  for(const [text,diagnosticReason,hint] of [
    [[{type:'reasoning',text:h.storyboard()}],'NO_SCRIPT_TEXT',/独立消息/],
    ['仅有摘要','NO_SCRIPT_TITLE',/片名/],
    [h.storyboard(),'MISSING_PENDING_SECTION',/待确认事项/],
    ['# 晨光\n## 待确认事项\n无','STORYBOARD_TABLE_MISSING',/分镜表/],
    [h.storyboard().replace('0–5秒','')+'\n## 待确认事项\n无','STORYBOARD_TABLE_INVALID',/时长/],
  ]){
    await h.say(text);
    await assert.rejects(capture(),{code:'SCRIPT_CAPTURE_MISSING',diagnosticReason,message:hint});
  }
  assert.equal(await readFile(h.script,'utf8'),previous);
  assert.equal(h.asks,0);
  assert.equal(h.posts,0);
}));

test('新稿缺待确认事项时不回退到同一轮旧稿',()=>fixture(async h=>{
  const {projectId}=await h.prepare();
  await h.say(h.storyboard()+'\n## 待确认事项\n无');
  await h.say(h.storyboard().replace('湖面','河边'));
  await h.say('准备分镜。');
  await assert.rejects(h.project.execute({action:'storyboard',projectId,scriptPath:h.script,captureScript:true},h.exec),
    {code:'SCRIPT_CAPTURE_MISSING',diagnosticReason:'MISSING_PENDING_SECTION'});
}));

test('未知项目操作提示与公开操作列表一致，不代替用户确认',()=>fixture(async h=>{
  const {projectId}=await h.prepare();
  const status=await h.project.execute({action:' STATUS ',projectId},h.exec);
  assert.equal(status.projectId,projectId);
  await assert.rejects(h.project.execute({action:'approve'},h.exec),error=>{
    assert.equal(error.code,'INVALID_PROJECT_ACTION');
    for(const action of h.project.parameters.properties.action.enum) assert.ok(error.message.includes(action));
    assert.match(error.message,/不能用 approve/);
    return true;
  });
  assert.equal(h.asks,0);
  assert.equal(h.posts,0);
}));

test('分镜读取目录时保留文件系统错误，不能误报未写脚本',()=>fixture(async h=>{
 const {projectId}=await h.prepare();
 const folder=path.join(h.dir,'folder.md');
 await mkdir(folder);
 await assert.rejects(h.project.execute({action:'storyboard',projectId,scriptPath:folder},h.exec),
   error=>['EISDIR','EPERM','EACCES'].includes(error.code));
 assert.equal(h.posts,0);
}));

test('director proposal and compiled preview do not approve or submit a video',()=>fixture(async h=>{
  const call=args=>h.project.execute(args,h.exec);
  const p=await call({action:'prepare',subjectType:'scenery',idea:'湖面空镜',duration:5,ratio:'16:9',resolution:'480p'});
  assert.equal(p.directorPlan.version,3);
  const {projectId}=p;
  await writeFile(h.script,h.storyboard('| 1 | 0–5秒 | 水静→落雨→涟漪散开→倒影破碎 |'));
  const board=await call({action:'storyboard',projectId,scriptPath:h.script});
  assert.equal(board.directorBoard.preview.status,'not_requested');
  assert.equal(board.directorBoard.preview.frames.length,3);
  const specification={...h.spec,...board.directorBoard.draft};
  const preview=await call({action:'preview_prompt',projectId,specification});
  assert.equal(preview.status,'preview_only');
  assert.match(preview.segments[0].prompt,/可见反馈：涟漪散开/);
  assert.equal((await h.gate({...h.exec,name:'video_generate',arguments:{projectId,...specification}})).kind,'deny');
  assert.equal(h.posts,0);
  assert.equal(h.asks,0);
}));

test('read-only preview respects generation boundaries and the continuation prompt',()=>fixture(async h=>{
  h.spec.duration=30;
  const {projectId}=await h.prepare();
  const preview=specification=>h.project.execute({action:'preview_prompt',projectId,specification},h.exec);
  const spec={...h.spec,segmentPrompts:['云从山口升起','山谷亮了']};
  const result=await preview(spec);
  assert.deepEqual(result.segments.map(s=>[s.kind,s.start,s.end]),[['generate',0,15],['extend',15,30]]);
  assert.match(result.segments[1].prompt,/山谷亮了/);
  assert.doesNotMatch(result.segments[1].prompt,/云从山口升起/);
  await assert.rejects(()=>preview({...spec,segmentSeconds:10}),/分段/);
  assert.equal(h.posts,0);
}));

for (const [text,reason] of [['','NO_SCRIPT_TEXT'],['以下是摘要','NO_SCRIPT_TITLE']])
test(`分镜 ${reason} 只补发一次同项目稿件，展示前不写入、不重复请求`,()=>fixture(async h=>{
  h.exec.agent.session.header.agentPreset='standard';
  const call=name=>h.observe('tool/call',{name});
  const spec={...h.spec,duration:30,prompt:'民勤沙丘与绿洲',segmentPrompts:['民勤沙丘','绿洲']};
  const project=await h.project.execute({action:'prepare',subjectType:'scenery',duration:30,ratio:spec.ratio,resolution:spec.resolution},h.exec);
  const script=h.storyboard('| 1 | 0–15秒 | 民勤沙丘 |\n| 2 | 0–15秒 | 绿洲 |')+'\n\n## 待确认事项\n无';
  let requests=0;
  globalThis.fetch=async()=>{requests++;return Response.json({model:'mock-text',choices:[{message:{content:script},finish_reason:'stop'}]});};
  call('video_script');
  const draft=await h.tools.get('video_script').execute({projectId:project.projectId,idea:'民勤宣传片'},h.exec);
  if (text) await h.say(text);
  call('video_project');
  const pending=await h.project.execute(draft.storyboardArguments,h.exec);
  assert.equal(pending.status,'pending');
  assert.equal(pending.reason,reason);
  assert.equal(pending.scriptForDisplay,draft.script);
  await assert.rejects(readFile(draft.scriptPath),{code:'ENOENT'});
  await assert.rejects(h.project.execute(pending.nextArguments,h.exec),{code:'SCRIPT_CAPTURE_MISSING'});
  await h.say(pending.scriptForDisplay);
  const board=await h.project.execute(pending.nextArguments,h.exec);
  assert.equal(board.shots,2);
  assert.equal(requests,1);
  assert.equal(h.asks,0);
  assert.equal(h.posts,0);
}));

test('民勤 30 秒：脚本或分镜展示后提前停止时各续接一次，审核取消后不重复弹窗',()=>fixture(async h=>{
  const {agent}=h.exec, reminders=[];
  agent.session.header.agentPreset='standard';
  agent.steer=message=>reminders.push(message.content[0].text);
  const stop=()=>h.stopping({agent,turn:1,signal:new AbortController().signal});
  const call=name=>h.observe('tool/call',{name});
  const spec={...h.spec,duration:30,prompt:'民勤沙丘与绿洲',segmentPrompts:['民勤沙丘','绿洲']};
  const project=await h.project.execute({action:'prepare',subjectType:'scenery',duration:30,ratio:spec.ratio,resolution:spec.resolution},h.exec);
  const script=h.storyboard('| 1 | 0–15秒 | 民勤沙丘 |\n| 2 | 0–15秒 | 绿洲 |')+'\n\n## 待确认事项\n无';
  let requests=0;
  globalThis.fetch=async()=>{requests++;return Response.json({model:'mock-text',choices:[{message:{content:script},finish_reason:'stop'}]});};
  call('video_script');
  const draft=await h.tools.get('video_script').execute({projectId:project.projectId,idea:'民勤宣传片'},h.exec);
  await h.say([{type:'reasoning',text:script}]);
  stop();assert.equal(reminders.length,0);
  await h.say(script.replace('事项\n无','事项\n请确认配音？'));
  stop();assert.equal(reminders.length,0);
  call('video_estimate');
  await h.say(draft.script);
  h.stopping({agent,turn:2});
  h.stopping({agent,turn:1,signal:{aborted:true}});
  assert.equal(reminders.length,0);
  stop();stop();
  assert.equal(reminders.length,1);assert.match(reminders[0],/action:storyboard/);
  call('video_project');
  const board=await h.project.execute(draft.storyboardArguments,h.exec);
  await h.say('![旧图](<storyboard-old.svg>)');
  stop();assert.equal(reminders.length,1);
  await h.say(board.markdown+'\n'+board.link);
  call('compress');
  stop();stop();
  assert.equal(reminders.length,2);assert.match(reminders[1],/action:review/);
  call('video_project');h.answers.review=null;
  const result=await h.project.execute({action:'review',projectId:project.projectId,scriptPath:board.scriptPath,toolName:'video_generate',specification:spec},h.exec);
  assert.notEqual(result.status,'approved');
  stop();assert.equal(h.asks,1);assert.equal(reminders.length,2);assert.equal(requests,1);
}));

test('a session preview can become an opening frame but cannot override references or approval',()=>fixture(async h=>{
  const {projectId}=await h.prepare();
  const image={operation:'create_image',imageUrl:'https://mock.invalid/frame.png',ratio:'16:9',quality:'preview',prompt:'湖',model:'test',createdAt:new Date().toISOString(),taskId:'lake'};
  await api.saveImageVersion(h.exec,image);
  const preview=(specification,openingTaskId='lake')=>h.project.execute({action:'preview_prompt',projectId,specification,openingTaskId},h.exec);
  assert.equal((await preview(h.spec)).status,'preview_only');
  await assert.rejects(()=>preview(h.spec,'other'),/会话/);
  await assert.rejects(()=>preview({...h.spec,referenceImages:[image.imageUrl]}),/覆盖/);
  await api.saveImageVersion(h.exec,{...image,taskId:'portrait',ratio:'9:16'});
  await assert.rejects(()=>preview(h.spec,'portrait'),/画幅/);
  assert.equal((await api.readProject(projectId,h.exec)).approved,null);
  assert.equal(h.posts,0);
}));

test('独立镜头沿用已确认时长进入分镜、审核和制作校验',()=>fixture(async h=>{
  const strategy={productionStrategy:'independent_shots',shotDurations:[7,8]};
  const {projectId}=await h.project.execute({action:'prepare',subjectType:'scenery',duration:15,ratio:'16:9',resolution:'480p',...strategy},h.exec);
  const body=h.storyboard('| 1 | 0–7秒 | 清晨湖面的露珠 |\n| 2 | 7–15秒 | 沙丘的余晖 |');
  await writeFile(h.script,body);
  await h.say(body);
  const args={projectId,scriptPath:h.script};
  const board=await h.project.execute({...args,action:'storyboard'},h.exec);
  assert.deepEqual(board.reviewPreparation.confirmed.shotDurations,[7,8]);
  await h.say(board.markdown+'\n'+board.link);
  const specification={...h.spec,...board.reviewPreparation.confirmed,segmentPrompts:['清晨湖面的露珠','沙丘的余晖']};
  const result=await h.project.execute({...args,action:'review',specification},h.exec);
  assert.equal(result.status,'approved');
  assert.match(h.answers.lastQuestion.question,/独立镜头.*7 \+ 8 = 15秒/);
  assert.notEqual((await h.gate({...h.exec,name:'video_generate',arguments:{...specification,projectId}}))?.kind,'deny');
  assert.equal(h.posts,0);
}));

test('主体冲突保留原项目，缺稿时按原路径继续且不自动写入',()=>fixture(async h=>{
  const {projectId}=await h.prepare();
  const call=args=>h.project.execute(args,h.exec);
  const conflict=await call({action:'prepare',projectId,subjectType:'person'});
  assert.equal(conflict.status,'blocked');
  assert.equal(conflict.subjectType,'scenery');
  assert.equal((await call({action:'prepare',projectId})).choice,'not_needed');
  const scriptPath=path.join(h.dir,'新稿.md');
  const args={action:'storyboard',projectId,scriptPath};
  const pending=await call(args);
  assert.equal(pending.status,'pending');
  assert.deepEqual(pending.nextArguments,{...args,captureScript:true});
  await assert.rejects(readFile(scriptPath),{code:'ENOENT'});
  await h.say(h.storyboard()+'\n## 待确认事项\n无');
  assert.equal((await call(pending.nextArguments)).shots,1);
  assert.equal(h.posts,0);
  assert.equal(h.asks,0);
}));

test('附图准备仅本地验证，剧本不带路径，审核保留原图',()=>fixture(async h=>{
  const file=path.join(h.dir,'蜜瓜 1.png');
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQAAAABJRU5ErkJggg==','base64');
  await writeFile(file,png);
  const prepare=file=>h.project.execute({action:'prepare',subjectType:'provided_images',duration:5,ratio:'16:9',resolution:'480p',referencePaths:[file],idea:'民勤蜜瓜，参考图：'+file+'。保留晨光。'},h.exec);
  const p=await prepare(file);
  assert.equal(p.referenceChecks[0].bytes,png.length);
  assert.equal(p.referenceChecks[0].format,'image/png');
  assert.equal(p.brief.idea,'民勤蜜瓜，参考图：[参考图]。保留晨光。');
  assert.ok(!JSON.stringify(p).includes('base64'));
  const board=await h.project.execute({action:'storyboard',projectId:p.projectId,scriptPath:h.script},h.exec);
  assert.deepEqual(board.reviewPreparation.referencePaths,[file]);
  await assert.rejects(prepare(h.script));
  await assert.rejects(prepare('relative.png'));
  assert.equal(h.posts+h.asks,0);
}));
