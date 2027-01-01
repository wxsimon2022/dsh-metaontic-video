import './no-network-analytics.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { api } from './module-test-api.mjs';

const baseConfig = {
  connectionMode: 'metaontic',
  metaonticApiKey: 'test-secret',
  baseUrl: 'https://mock.invalid',
  model: 'doubao-seedance-2-0-mini-260615',
};

async function withHome(run) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'metaontic-planning-'));
  const previous = process.env.DSH_HOME;
  process.env.DSH_HOME = dir;
  try {
    await run(dir);
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previous;
    await rm(dir, { recursive: true, force: true });
  }
}

function projectFixture(dir, config = baseConfig) {
  const exec = { callId: 'planning-test', agent: { session: { id: `planning-${Date.now()}`, header: { cwd: dir } } } };
  const ctx = { get() { return undefined; } };
  const tool = api.projectTool(config, ctx, {}, {}, {});
  return { exec, tool };
}

function scriptTable(rows) {
  return `# 测试片\n\n## 分镜表\n\n| 镜号 | 画面 | 时长 |\n| --- | --- | --- |\n${rows}`;
}

test('真实制作计划按模型单段上限拆段', () => {
  const mini = api.buildProjectPlanning(baseConfig, { duration: 45, ratio: '16:9', resolution: '480p' });
  assert.deepEqual(mini.steps, [
    { kind: 'generate', seconds: 15 },
    { kind: 'extend', seconds: 15 },
    { kind: 'extend', seconds: 15 },
  ]);
  assert.equal(mini.segmentSeconds, 15);

  const omniConfig = { ...baseConfig, model: 'doubao-seedance-2-5' };
  const omni = api.buildProjectPlanning(omniConfig, { duration: 45, ratio: '9:16', resolution: '720p' });
  assert.deepEqual(omni.steps, [
    { kind: 'generate', seconds: 30 },
    { kind: 'extend', seconds: 15 },
  ]);
  assert.equal(omni.ratio, '9:16');
  assert.equal(omni.resolution, '720p');

  const single = api.buildProjectPlanning(baseConfig, { duration: 15, ratio: '横屏', resolution: '480P' });
  assert.deepEqual(single.steps, [{ kind: 'generate', seconds: 15 }]);
  assert.equal(single.ratio, '16:9');
});

test('制作计划对非法时长、画幅和清晰度给出稳定错误码', () => {
  assert.throws(() => api.buildProjectPlanning(baseConfig, { duration: 3, ratio: '16:9', resolution: '480p' }), { code: 'INVALID_DURATION', diagnosticField: 'duration' });
  assert.throws(() => api.buildProjectPlanning(baseConfig, { duration: 181, ratio: '16:9', resolution: '480p' }), { code: 'INVALID_DURATION', diagnosticField: 'duration' });
  assert.throws(() => api.buildProjectPlanning(baseConfig, { duration: 15, ratio: '1:1', resolution: '480p' }), { code: 'INVALID_RATIO', diagnosticField: 'ratio' });
  assert.throws(() => api.buildProjectPlanning(baseConfig, { duration: 15, ratio: '16:9', resolution: '1080p' }), { code: 'INVALID_RESOLUTION', diagnosticField: 'resolution' });
});

test('计划变更会清掉旧审核和分镜，规格相同则保留', () => {
  const previous = api.buildProjectPlanning(baseConfig, { duration: 15, ratio: '16:9', resolution: '480p' });
  const project = { planning: previous, approved: { scriptHash: 'old' }, storyboard: { path: 'old.svg' } };
  assert.equal(api.replaceProjectPlanning(project, { ...previous, createdAt: 'later' }), false);
  assert.deepEqual(project.approved, { scriptHash: 'old' });
  assert.deepEqual(project.storyboard, { path: 'old.svg' });

  assert.equal(api.replaceProjectPlanning(project, { ...previous, ratio: '9:16' }), true);
  assert.equal(project.approved, null);
  assert.equal(project.storyboard, null);
});

test('普通项目分镜表必须逐行对应生成计划并闭合总时长', () => {
  const plan = [{ kind: 'generate', seconds: 15 }, { kind: 'extend', seconds: 15 }];
  const valid = scriptTable('| 1 | 清晨的湖面 | 15秒 |\n| 2 | 岸边的人物 | 15秒 |');
  const numbered = '|分镜编号|画面|时长|\n|---|---|---|\n|1|湖面|15秒|\n|2|岸边|15秒|';
  assert.equal(api.validateStoryboardPlan(numbered, plan, 30).totalSeconds, 30);
  assert.equal(api.validateStoryboardPlan(valid, plan, 30).totalSeconds, 30);
  assert.throws(()=>api.validateStoryboardPlan(valid,[{seconds:10},{seconds:20}],30),
    {code:'STORYBOARD_PLAN_INVALID',expectedRows:2,actualRows:2,diagnosticReason:'ROW_DURATION'});
  assert.throws(()=>api.validateStoryboardPlan(valid,plan,31),{diagnosticReason:'TOTAL_DURATION'});

  assert.throws(() => api.validateStoryboardPlan(scriptTable('| 1 | 清晨的湖面 | 15秒 |'), plan, 30), /需要2行/);
  assert.throws(() => api.validateStoryboardPlan(scriptTable('| 1 | 清晨的湖面 | 10秒 |\n| 2 | 岸边的人物 | 20秒 |'), plan, 30), /第1行是10秒/);
  assert.throws(() => api.validateStoryboardPlan(scriptTable('| 1 |  | 15秒 |\n| 2 | 岸边的人物 | 15秒 |'), plan, 30), /缺少画面描述/);
  assert.throws(() => api.validateStoryboardPlan(valid, plan, 31), /合计30秒，计划合计31秒/);
});

test('脚本入口统一片名、移除包装并补齐待确认事项', () => {
  assert.equal(api.normalizeScriptContract('**清晨的湖面**\n\n正文'), '# 清晨的湖面\n\n正文');
  assert.equal(api.normalizeScriptContract('片名：夜路\n正文'), '# 夜路\n正文');
  assert.equal(api.normalizeScriptContract('---\ntitle: 旧稿\n---\n# 新稿\n正文'), '# 新稿\n正文');
  assert.equal(api.normalizeScriptContract('```markdown\n# 围栏稿\n正文\n```'), '# 围栏稿\n正文');
  assert.match(api.normalizeScriptContract('# 新稿\n正文', { ensurePendingSection: true }), /## 待确认事项\n无$/);
});

test('prepare 持久化画幅与清晰度，分镜使用项目画幅而不是脚本或默认值', () => withHome(async (dir) => {
  const { exec, tool } = projectFixture(dir);
  const prepared = await tool.execute({ action: 'prepare', subjectType: 'scenery', duration: 10, ratio: '9:16', resolution: '480p' }, exec);
  assert.equal(prepared.ratio, '9:16');
  assert.equal(prepared.resolution, '480p');
  assert.deepEqual(prepared.planning.steps, [{ kind: 'generate', seconds: 10 }]);

  const status = await tool.execute({ action: 'status', projectId: prepared.projectId }, exec);
  assert.equal(status.planning.ratio, '9:16');
  assert.equal(status.planning.resolution, '480p');

  const scriptPath = path.join(dir, 'script.md');
  await writeFile(scriptPath, scriptTable('| 1 | 夜色里的街道 | 10秒 |'));
  const storyboard = await tool.execute({ action: 'storyboard', projectId: prepared.projectId, scriptPath }, exec);
  assert.equal(storyboard.planning.ratio, '9:16');
  const svg = await readFile(storyboard.path, 'utf8');
  assert.match(svg, /9:16/);
  assert.match(svg, /全片约 10 秒/);
}));

test('重建普通项目 prepare 会清除旧作品类型标识，脚本工具不再暴露该参数', () => withHome(async (dir) => {
  const { exec, tool } = projectFixture(dir);
  const prepared = await tool.execute({ action:'prepare',subjectType:'scenery',duration:10,ratio:'9:16',resolution:'480p' },exec);
  const project=await api.readProject(prepared.projectId,exec);
  project.planning.workType='UNRECOGNIZED_PROJECT_TYPE';
  project.approved={scriptHash:'old'};
  project.storyboard={path:'old.svg'};
  await api.writeProject(project);

  assert.equal(tool.parameters.properties.workType,undefined);
  const scriptProperties=api.scriptTool(baseConfig).parameters.properties;
  assert.equal(scriptProperties.workType,undefined);
  assert.deepEqual([...scriptProperties.styleProfile.enum].sort(),api.availableDimensions().style_profile.map(item=>item.id).sort());
  const validProfilePrompt=api.scriptPrompt({idea:'一段生活喜剧',totalSeconds:10,creative_profile:{genres:['comedy'],styles:['cinematic']}});
  assert.match(validProfilePrompt,/生活喜剧|类型 comedy/u);
  const rebuilt=await tool.execute({action:'prepare',projectId:prepared.projectId,duration:10,ratio:'9:16',resolution:'480p'},exec);
  const saved=await api.readProject(prepared.projectId,exec);
  assert.equal(rebuilt.status,'prepared');
  assert.equal(Object.hasOwn(saved.planning,'workType'),false);
  assert.equal(saved.approved,null);
  assert.equal(saved.storyboard,null);
}));

test('普通创作跨过60秒仍保留原项目，180秒按12段制作，181秒拒绝', () => withHome(async (dir) => {
  const { exec, tool } = projectFixture(dir);
  const prepare = (duration, projectId) => tool.execute({ action:'prepare', projectId, subjectType:'scenery', duration, ratio:'16:9', resolution:'480p' }, exec);
  const first = await prepare(61);
  assert.equal(first.planning.steps.reduce((sum, step) => sum + step.seconds, 0), 61);
  const full = await prepare(180, first.projectId);
  assert.equal(full.projectId, first.projectId);
  assert.equal(full.planning.steps.length, 12);
  assert.ok(full.planning.steps.every(step => step.seconds === 15));
  await assert.rejects(() => prepare(181, first.projectId), {code:'INVALID_DURATION', diagnosticField:'duration'});
  const status = await tool.execute({action:'status', projectId:first.projectId}, exec);
  assert.deepEqual(status.planning.steps, full.planning.steps);
}));

test('video_script 按实际接入模式提示缺失的密钥', async () => {
  for (const [config, message, missingField] of [
    [{}, /MetaOntic AI API密钥/, 'metaonticApiKey'],
    [{ imageUseVideoKey: false, metaonticApiKey: 'unused' }, /文本模型 API密钥/, 'textApiKey'],
    [{ connectionMode: 'volcengine', textApiKey: 'unused' }, /火山引擎 API密钥/, 'volcengineApiKey'],
  ]) {
    await assert.rejects(() => api.scriptTool(config).execute({}, {}), { code: 'CONFIG_MISSING', message, missingField });
  }
});

test('video_script 使用项目计划并在上游截断时拒绝交付半截脚本', async () => withHome(async (dir) => {
  const config = { ...baseConfig, textModel: 'mock-text' };
  const { exec, tool } = projectFixture(dir, config);
  const prepared = await tool.execute({ action: 'prepare', subjectType: 'scenery', duration: 10, ratio: '9:16', resolution: '480p' }, exec);
  const oldFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json({
      model: 'mock-text',
      choices: [{ message: { content: scriptTable('| 1 | 夜色里的街道 | 10秒 |') }, finish_reason: 'length' }],
    });
    await assert.rejects(() => api.scriptTool(config).execute({ projectId: prepared.projectId, idea: '夜色里的街道' }, exec), {
      code: 'SCRIPT_OUTPUT_TRUNCATED', message: /截断/,
    });
  } finally {
    globalThis.fetch = oldFetch;
  }
}));

test('video_script 按项目 9:16 计划生成并通过分镜契约', () => withHome(async (dir) => {
  const config = { ...baseConfig, textModel: 'mock-text' };
  const { exec, tool } = projectFixture(dir, config);
  const prepared = await tool.execute({ action: 'prepare', subjectType: 'scenery', duration: 10, ratio: '9:16', resolution: '480p' }, exec);
  const project = await api.readProject(prepared.projectId,exec);
  const feedback = '夜色里的街道只拍路灯，不要行人。';
  project.reviewFeedback = {scriptHash:'previous',text:feedback};
  project.characterFeedback='过期的角色设定';
  project.clarifications=[{status:'ANSWERED',question:'什么时间？',answer:'凌晨两点'}];
  await api.writeProject(project);
  const oldFetch = globalThis.fetch;
  let request;
  try {
    globalThis.fetch = async (_url, options) => {
      request = JSON.parse(options.body);
      return Response.json({
        model: 'mock-text',
        choices: [{ message: { content: scriptTable('| 1 | 夜色里的街道 | 10秒 |') }, finish_reason: 'stop' }],
      });
    };
    const result = await api.scriptTool(config).execute({ projectId: prepared.projectId, idea: '夜色里的街道' }, exec);
    assert.equal(result.scriptPath, path.join(dir,'metaontic-video',prepared.projectId,'script.md'));
    const rendered = api.scriptTool(config).output.render({},result)[0].text;
    assert.match(rendered, /scriptPath 是待保存路径.*storyboard 成功前不要查找目录、读取文件/);
    assert.ok(rendered.includes(JSON.stringify(result.storyboardArguments)));
    await assert.rejects(readFile(result.scriptPath), {code:'ENOENT'});
    const boardTool = api.projectTool(config, {}, {visibleText:()=>result.script}, {}, {});
    const board = await boardTool.execute(result.storyboardArguments, exec);
    assert.ok(request.messages.some(message=>message.content.includes(feedback)));
    assert.equal((await api.readProject(prepared.projectId,exec)).reviewFeedback.text,feedback);
    assert.match(request.messages[1].content,/画面不安排人物或角色/);
    assert.doesNotMatch(request.messages[1].content,/过期的角色设定/);
    assert.match(request.messages[1].content,/什么时间？ → 凌晨两点/);
    assert.equal(board.shots,1);
    assert.equal(board.scriptPath,result.scriptPath);
    assert.equal((await readFile(board.scriptPath,'utf8')).trim(),result.script);
    assert.equal(result.ratio, '9:16');
    assert.equal(result.resolution, '480p');
    assert.deepEqual(result.plan, [{ kind: 'generate', seconds: 10 }]);
    assert.equal(result.truncated, false);
    assert.match(result.script, /## 待确认事项\n无$/);
    assert.match(request.messages[1].content, /9:16/);
    assert.match(request.messages[1].content, /10秒/);
  } finally {
    globalThis.fetch = oldFetch;
  }
}));

test('video_script ignores a legacy unrecognized project workType instead of forwarding it to prompt resolution', () => withHome(async (dir) => {
  const config={...baseConfig,textModel:'mock-text'};
  const {exec,tool}=projectFixture(dir,config);
  const prepared=await tool.execute({action:'prepare',subjectType:'scenery',duration:10,ratio:'9:16',resolution:'480p'},exec);
  const project=await api.readProject(prepared.projectId,exec);
  project.planning.workType='UNRECOGNIZED_PROJECT_TYPE';
  await api.writeProject(project);
  const originalFetch=globalThis.fetch;
  let request;
  try {
    globalThis.fetch=async(_url,options)=>{
      request=JSON.parse(options.body);
      return Response.json({model:'mock-text',choices:[{message:{content:scriptTable('| 1 | 河岸水波 | 10秒 |')},finish_reason:'stop'}]});
    };
    const result=await api.scriptTool(config).execute({projectId:prepared.projectId,idea:'只观察河岸水波'},exec);
    assert.equal(result.truncated,false);
    assert.doesNotMatch(JSON.stringify(request.messages),/UNRECOGNIZED_PROJECT_TYPE/);
    assert.doesNotMatch(JSON.stringify(request.messages),/【作品类型 UNRECOGNIZED_PROJECT_TYPE】/);
  } finally { globalThis.fetch=originalFetch; }
}));

test('prepare 缺少主体或清晰度时等待补齐，沿用确认过的画幅和时长',()=>withHome(async dir=>{
  const {tool,exec}=projectFixture(dir);
  const first=await tool.execute({action:'prepare'},exec);
  assert.equal(first.status,'pending');
  assert.deepEqual(first.missingFields,['subjectType']);
  assert.equal(first.projectId,undefined);
  const partial=await tool.execute({action:'prepare',subjectType:'scenery',duration:12,ratio:'9:16'},exec);
  assert.equal(partial.status,'pending');
  assert.deepEqual(partial.missingFields,['resolution']);
  const prepared=await tool.execute({...partial.nextArguments,resolution:'720p'},exec);
  assert.equal(prepared.projectId,partial.projectId);
  assert.equal(prepared.status,'prepared');
  assert.equal(prepared.duration,12);
  assert.equal(prepared.ratio,'9:16');
  assert.equal(prepared.resolution,'720p');
}));

test('按生成段组织分镜仍须逐行匹配原计划，行数不符提供完整秒数',()=>{
 const script=scriptTable('| 1 | 清晨 | 10秒 |\n| 2 | 入夜 | 5秒 |').replace('镜号','生成段').replace('画面','分镜内容');
 assert.equal(api.validateStoryboardPlan(script,[{seconds:10},{seconds:5}],15).totalSeconds,15);
 assert.throws(()=>api.validateStoryboardPlan(script,[{seconds:15}],15),/需要1行.*15 秒.*保留原动作与对白/);
});

test('项目准备拒绝无效操作、错误主体和无编号审核，给出可操作的对应提示',()=>withHome(async dir=>{
 const {tool,exec}=projectFixture(dir);
 await assert.rejects(()=>tool.execute({action:'create'},exec),{code:'INVALID_PROJECT_ACTION',message:/prepare.*film_project/});
 await assert.rejects(()=>tool.execute({action:'prepare',subjectType:'other'},exec),{code:'INVALID_SUBJECT_TYPE',diagnosticField:'subjectType'});
 await assert.rejects(()=>tool.execute({action:'review'},exec),{code:'INVALID_PROJECT_ID',diagnosticField:'projectId'});
}));

test('分镜优先取时长列，时间范围不混用秒、分钟或帧',()=>{
 const check=(value,header='时长')=>api.validateStoryboardPlan(
  '| 镜号 | 时间点 | '+header+' | 画面 |\n| --- | --- | --- | --- |\n| 1 | 00:00 | '+value+' | 晨光 |',[{seconds:5}],5);
 for(const value of ['5秒','0-5秒','0s–5s','00:58–01:03','0.2-5.2秒'])assert.equal(check(value).totalSeconds,5);
 for(const value of ['0-5分钟','0-5毫秒','0-5帧','00:00-00:60','0-5秒后','5-0秒'])assert.throws(()=>check(value),/秒数|合计/);
 assert.throws(()=>check('0-5','时长（分钟）'),/秒数/);
});

test('需求合并提问，部分答复跨轮保留，改创意后清除旧稿绑定',()=>withHome(async dir=>{
  const {exec}=projectFixture(dir);
  const rounds=[];
  const service={async ask({questions}){
    rounds.push(questions.map(q=>q.id));
    return {answers:rounds.length===1?[{id:'video_ratio',selected:['9:16']},{id:'video_duration',selected:['15 秒']}]
      :[{id:'video_resolution',selected:['720p']}]};
  }};
  const tool=api.projectTool(baseConfig,{get:()=>service},{},{},{});
  const first=await tool.execute({action:'prepare',subjectType:'scenery',idea:'瓜田日落'},exec);
  assert.deepEqual(first.missingFields,['resolution']);
  const args={action:'prepare',projectId:first.projectId};
  const next=await tool.execute(args,exec);
  assert.equal(next.direction.mode,'quick');
  assert.equal(next.brief.idea,'瓜田日落');
  assert.equal(next.ratio,'9:16');
  assert.equal(next.duration,15);
  const project=await api.readProject(next.projectId,exec);
  project.approved={name:'old'};
  project.storyboard={path:'old'};
  await api.writeProject(project);
  const changed=await tool.execute({...args,idea:'多场景故事',creationMode:'standard'},exec);
  assert.equal(changed.direction.recommended,'deep');
  assert.equal(changed.direction.mode,'standard');
  const stored=await api.readProject(next.projectId,exec);
  assert.ok(!stored.approved&&!stored.storyboard);
  assert.deepEqual(rounds,[['video_duration','video_ratio','video_resolution'],['video_resolution']]);
}));

test('无提问能力时保留已知规格，不默认时长，专业路线不创建普通项目',()=>withHome(async dir=>{
  const {exec,tool}=projectFixture(dir);
  const partial=await tool.execute({action:'prepare',subjectType:'scenery',resolution:'480p'},exec);
  assert.deepEqual(partial.missingFields,['duration','ratio']);
  const ready=await tool.execute({action:'prepare',projectId:partial.projectId,ratio:'16:9',duration:30},exec);
  assert.equal(ready.resolution,'480p');
  assert.equal(ready.direction.mode,'standard');
  const professional=await tool.execute({action:'prepare',creationMode:'professional',duration:30,idea:'群像'},exec);
  assert.equal(professional.nextTool,'film_project');
  assert.equal(professional.projectId,undefined);
  assert.equal((await tool.execute({action:'prepare',creationMode:'professional',duration:8},exec)).status,'pending');
}));

test('审前提醒覆盖密集切镜、读音及超时，不修改原稿',()=>{
  const row={visual:'镜头1：推近；镜头2：推近；镜头3：推近',duration:2,camera:'近景',dialogue:[{line:'民勤的白兰瓜成熟了，欢迎来品尝。'}]};
  const before=structuredClone(row);
  const check=api.qualityCheck([row]);
  assert.equal(check.shots,3);
  assert.match(check.warnings.join(' '),/不足一秒/);
  assert.match(check.dictionNotes.join(' '),/mín qín/);
  assert.match(check.dictionNotes.join(' '),/勿抢读/);
  assert.deepEqual(row,before);
});

test('status 只读恢复同一审核版本的任务、交付、审片和本地成片',()=>withHome(async dir=>{
  const {exec,tool}=projectFixture(dir);
  const spec={duration:30,ratio:'16:9',resolution:'720p',prompt:'瓜田'};
  const {projectId}=await tool.execute({action:'prepare',subjectType:'scenery',...spec},exec);
  const project=await api.readProject(projectId,exec);
  const scriptPath=path.join(dir,'script.md');
  await writeFile(scriptPath,'稿件');
  const scriptHash=await api.scriptDigest(scriptPath);
  project.storyboard={path:scriptPath,imageHash:scriptHash,scriptHash,scriptPath,projectId};
  project.approved={name:'video_generate',specification:spec,scriptHash,scriptPath,reviewedAt:'1',
    fingerprint:api.productionFingerprint(baseConfig,'video_generate',spec)};
  await api.writeProject(project);
  const status=async()=> (await tool.execute({action:'status',projectId},exec)).production;
  const save=value=>api.recordOutcome(path.join(dir,'metaontic-video'),project,api.approvedPlanReference(project),value);
  const pause={plugin:'metaontic-video',toolName:'video_generate',options:{projectId},plan:project.planning.steps,done:0,steps:[]};
  const write=changes=>writeFile(path.join(dir,'paused-plan.json'),JSON.stringify({...pause,...changes}));
  await save({status:'timeout',pendingTaskId:'task',resumeDir:dir});
  await write({pendingTask:{taskId:'task'}});
  assert.equal((await status()).phase,'task_pending');
  assert.deepEqual((await status()).nextArguments,{resume:dir});
  await write({options:{projectId:'wrong'},pendingTask:{taskId:'task'}});
  assert.equal((await status()).phase,'recovery_required');
  const step={done:1,steps:[{index:1,kind:'generate',taskId:'task',videoUrl:'https://mock.invalid/one'}]};
  await write({...step,deliveryPending:true});
  assert.equal((await status()).phase,'delivery_pending');
  await write(step);
  assert.equal((await status()).nextArguments.action,'review_segment');
  const videoPath=path.join(dir,'final.mp4');
  await writeFile(videoPath,'fixture');
  await save({status:'succeeded',videoPath,segments:[{status:'succeeded',localPath:videoPath}]});
  assert.equal((await status()).video,videoPath);
  project.approved.reviewedAt='2';
  await api.writeProject(project);
  assert.equal((await status()).phase,'approved');
  await assert.rejects(()=>tool.execute({action:'status',projectId},{agent:{session:{id:'other'}}}),{code:'INVALID_PROJECT_ID'});
}));

test('智能入口按内容选择脚本深度，摄影要求、台词和片长不会单独触发专业项目',()=>withHome(async dir=>{
  const {exec,tool}=projectFixture(dir);
  for (const [idea,duration,mode] of [
    ['民勤金红宝蜜瓜，专业摄影，拍一条广告大片',10,'quick'],
    ['两人咖啡厅对白，女方说：“我要独立终审”',15,'standard'],
    ['民勤宣传片，拍水库、瓜田和集市',60,'deep'],
    ['多角色多场景短剧',12,'deep'],
    ['专业模式，双人对话，一镜到底',15,'deep'],
    ['短剧，从街口转场到瓜田',12,'deep'],
    ['不要专业模式，多场景群像剧情',60,'deep'],
    ['固定机位，观察日落',180,'standard'],
  ]) {
    const result=await tool.execute({action:'prepare',idea,duration,ratio:'16:9',resolution:'720p',subjectType:'provided_images'},exec);
    assert.equal(result.status,'prepared',idea);
    assert.equal(result.direction.mode,mode,idea);
    assert.equal(result.brief.idea,idea);
    assert.equal(result.planning.steps.reduce((n,s)=>n+s.seconds,0),duration);
  }
  const prompt=api.scriptPrompt({idea:'民勤宣传片',creationMode:'deep',totalSeconds:60,segments:4});
  assert.match(prompt,/核对各角色外观.*交稿前内部自检/);
  const scenery=api.scriptPrompt({idea:'纯风景',subjectType:'scenery',creationMode:'deep',totalSeconds:60,segments:4});
  assert.match(scenery,/明确空间方向.*交稿前内部自检/);
  assert.doesNotMatch(scenery,/核对各角色外观|镜头、表演、摄影/);
  assert.match(prompt,/深度创作.*主光.*空间关系.*不虚构地标/);
}));

test('复杂短剧统一制作，仅明确分阶段审核的新项目转交',()=>withHome(async dir=>{
  const {exec,tool}=projectFixture(dir);
  const args={action:'prepare',idea:'多角色跨场景短剧',subjectType:'provided_images',duration:180,ratio:'9:16',resolution:'720p'};
  assert.equal(tool.parameters.properties.creationMode,undefined);
  const ordinary=await tool.execute(args,exec);
  assert.equal(ordinary.status,'prepared');
  assert.equal(ordinary.direction.mode,'deep');
  const resumed=await tool.execute({...args,projectId:ordinary.projectId,stagedReview:true},exec);
  assert.equal(resumed.projectId,ordinary.projectId);
  const route=await tool.execute({...args,stagedReview:true},exec);
  assert.equal(route.nextTool,'film_project');
  assert.equal(route.projectId,undefined);
  assert.equal(route.durationSeconds,180);
  assert.equal(route.sourceBrief,args.idea);
  assert.equal(route.ratio,args.ratio);
  assert.equal(route.resolution,args.resolution);
  await assert.rejects(()=>tool.execute({...args,stagedReview:true,duration:181},exec),{code:'INVALID_DURATION'});
  assert.equal((await tool.execute({...args,stagedReview:true,duration:10},exec)).status,'pending');
}));

test('百秒宣传片沿用真实分段，独立镜头需明确选择并同步估价',()=>withHome(async dir=>{
  const {tool,exec}=projectFixture(dir);
  const args={action:'prepare',subjectType:'scenery',duration:100,ratio:'16:9',resolution:'480p'};
  const result=await tool.execute(args,exec);
  assert.match(result.planSummary,/15 \+ 15 \+ 14 \+ 14 \+ 14 \+ 14 \+ 14 = 100秒/);
  const independent={...args,duration:15,shotDurations:[7,8],productionStrategy:'independent_shots'};
  const prepared=await tool.execute(independent,exec);
  assert.deepEqual(prepared.planning.steps,[{kind:'generate',seconds:7},{kind:'generate',seconds:8}]);
  assert.deepEqual(prepared.estimateArguments.shotDurations,[7,8]);
  assert.equal(prepared.estimateArguments.productionStrategy,'independent_shots');
  assert.throws(()=>api.buildProjectPlanning(baseConfig,{...args,shotDurations:[7,8]}),/明确选择/);
}));

test('宣传片能分镜安排固定与航拍，尊重全片机位锁定并复核提案',()=>{
  const brief={idea:'民勤宣传片，历史地理文化特产',totalSeconds:100,segments:7,
    creative_profile:{cinematography:['aerial','fixed'],narrative:['montage']}};
  const prompt=api.scriptPrompt(brief);
  assert.match(prompt,/不同镜头/);
  assert.match(prompt,/历史25秒、地理25秒、文化25秒、特产25秒/);
  assert.throws(()=>api.scriptPrompt({...brief,idea:'全片固定机位'}),/CREATIVE_PROFILE_CONFLICT/);
});

test('主体和画幅的明确别名统一保存，互相矛盾的画幅仍拒绝',()=>withHome(async dir=>{
  const {tool,exec}=projectFixture(dir);
  const args={action:'prepare',duration:15,resolution:'480p',subjectType:'风景',ratio:'横屏 16：9'};
  const project=await tool.execute(args,exec);
  assert.equal(project.estimateArguments.ratio,'16:9');
  const next=await tool.execute({...args,projectId:project.projectId,subjectType:' SCENERY '},exec);
  assert.equal(next.choice,'not_needed');
  await assert.rejects(tool.execute({...args,ratio:'竖屏16:9'},exec),{code:'INVALID_RATIO'});
}));

test('四个明确标号的镜头可精确归入一个生成段，不能跨段拆镜', () => {
  for (const title of ['镜头编号', '分镜号', '镜次', 'Shot No.', '镜号']) {
    const script = ['| '+title+' | 画面 | 时长 |','|---|---|---|',
      ...[1.1,2.2,3.3,3.4].map((s,i)=>'| '+(i+1)+' | 画面'+i+' | '+s+'秒 |')].join('\n');
    const {rows} = api.validateStoryboardPlan(script,[{seconds:10}]);
    assert.equal(rows.length,1);
    assert.match(rows[0].visual,/画面0.*画面1.*画面2.*画面3/);
    assert.throws(()=>api.validateStoryboardPlan(script,[{seconds:5},{seconds:5}]),{diagnosticReason:'ROW_COUNT'});
    assert.throws(()=>api.validateStoryboardPlan(script.replace(title,'生成段'),[{seconds:10}]),{diagnosticReason:'ROW_COUNT'});
  }
});

test('项目自定义时长、画幅和估价采用一致的全角输入规则',()=>withHome(async dir=>{
  const {tool,exec}=projectFixture(dir);
  assert.equal(api.parseVideoDuration('１５秒'),15);
  for(const bad of ['１５.５秒','１８１秒','１５或３０秒','３秒'])assert.equal(api.parseVideoDuration(bad),null);
  for(const value of ['竖版（9:16）','9:16(竖版)','横版（16:9）','16:9(横版)']){
    assert.ok(tool.parameters.properties.ratio.enum.includes(value));
    const result=await tool.execute({action:'prepare',subjectType:'scenery',duration:15,ratio:value,resolution:'７２０Ｐ'},exec);
    assert.equal(result.planning.ratio,value.includes('横')?'16:9':'9:16');
    assert.equal(result.planning.resolution,'720p');
  }
  assert.ok(tool.parameters.properties.resolution.enum.includes('７２０Ｐ'));
  await assert.rejects(tool.execute({action:'prepare',subjectType:'scenery',duration:15,ratio:'横版（9:16）',resolution:'720p'},exec),{code:'INVALID_RATIO'});
}));

test('状态查询兼容复制的带反引号项目编号，不能用数组、路径或跨会话查询',()=>withHome(async dir=>{
  const {tool,exec}=projectFixture(dir);
  const {projectId}=await tool.execute({action:'prepare',subjectType:'scenery',duration:15,ratio:'16:9',resolution:'720p'},exec);
  const status=(id,owner=exec)=>tool.execute({action:'status',projectId:id},owner);
  await assert.rejects(tool.execute({action:'prepare',subjectType:'scenery',projectId:'   '},exec),{code:'INVALID_PROJECT_ID'});
  assert.equal((await status('`'+projectId+'`')).projectId,projectId);
  for(const bad of [[projectId],'../'+projectId,'`'+projectId,projectId+' '+projectId])await assert.rejects(status(bad),{code:'INVALID_PROJECT_ID'});
  await assert.rejects(status('`'+projectId+'`',{agent:{session:{id:'another'}}}),{code:'INVALID_PROJECT_ID'});
}));

test('审核前拦截错误参考图结构，明确指出字段且不写入审批',()=>withHome(async dir=>{
  const {exec}=projectFixture(dir);
  const tool=api.projectTool(baseConfig,{}, {},{prompt:{},duration:{},ratio:{},resolution:{},characterReferenceImages:{},referenceImages:{}},{});
  const {projectId}=await tool.execute({action:'prepare',subjectType:'provided_images',duration:15,ratio:'16:9',resolution:'720p'},exec);
  for(const field of ['characterReferenceImages','referenceImages']){
    for(const value of [{url:'private'},['valid',' '],[{}]]){
      const specification={prompt:'test',duration:15,ratio:'16:9',resolution:'720p',[field]:value};
      await assert.rejects(tool.execute({action:'review',projectId,specification,scriptPath:path.join(dir,'script.md')},exec),
        err=>err.code==='TOOL_INPUT_INVALID' && err.diagnosticField===field && !err.message.includes('private'));
    }
  }
  assert.ok(!(await api.readProject(projectId,exec)).approved);
}));
