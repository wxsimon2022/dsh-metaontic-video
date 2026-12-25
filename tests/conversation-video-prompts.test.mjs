// node --test tests/conversation-video-prompts.test.mjs
import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { randomUUID } from 'node:crypto';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir=await mkdtemp(join(tmpdir(),'conversation-video-'));
const home=process.env.DSH_HOME;
process.env.DSH_HOME=dir;
after(async()=>{
  if (home===undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME=home;
  await rm(dir,{recursive:true,force:true});
});
const outfile=join(dir,'conversation.mjs');
await build({
  stdin:{resolveDir:process.cwd(),contents:`
    export { scriptTool } from './src/businesses/video-generation/tools/video-script.ts';
    export { scriptPrompt } from './src/businesses/video-generation/providers/text.ts';
    export { sessionOwner,writeProject } from './src/businesses/video-generation/workflow/project.repository.ts';
    export { scriptInputMode } from './src/businesses/video-generation/prompts/script-generation.ts';
    export { buildPromptGuidance } from './src/businesses/video-generation/prompts/guidance.ts';
  `},
  bundle:true,platform:'node',format:'esm',outfile,
  plugins:[{name:'mock-host',setup(b){
    b.onResolve({filter:/^@deepseek-ai\/schemastery$/},()=>({path:'schema',namespace:'mock'}));
    b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'const z=new Proxy(()=>z,{get:()=>z});export default z;'}));
  }}],
});
const {scriptTool,scriptPrompt,sessionOwner,writeProject,scriptInputMode,buildPromptGuidance}=await import(pathToFileURL(outfile));
const settings={metaonticApiKey:'fixture',baseUrl:'https://mock.invalid',connectionMode:'metaontic'};
const exec={agent:{session:{id:'fixture',header:{cwd:dir}}}};
const planning={version:1,ratio:'9:16',resolution:'720p',duration:20,segmentSeconds:15,
  steps:[{kind:'generate',seconds:15},{kind:'extend',seconds:5}]};

test('text-only delivery precedes production, professional review and resume gates remain',()=>{
  for (const scope of ['production','creation']) {
    const prompt=buildPromptGuidance(settings,scope);
    assert.ok(prompt.includes('直接交付可复制的文字'));
    assert.match(prompt,/independent_review/);
    assert.match(prompt,/review_segment/);
    assert.match(prompt,/不能把它当成费用批准/);
  }
});

test('match examples and camera instructions to the actual production route',()=>{
  for(const brief of [{subjectType:'provided_images'},{subjectType:'product'},{choice:'generate_first'}])
    assert.equal(scriptInputMode(brief),'image-to-video');
  for(const brief of [{subjectType:'scenery'},{choice:'text_only'},{choice:'no_characters'}])
    assert.equal(scriptInputMode(brief),'text-to-video');
  const scenic=scriptPrompt({idea:'清晨的青土湖',subjectType:'scenery',ratio:'16:9',segments:1});
  assert.match(scenic,/无出镜人物/);
  assert.match(scenic,/横屏按左右关系/);
  assert.doesNotMatch(scenic,/项目使用参考图|第1段续拍/);
  const product=scriptPrompt({idea:'瓜礼盒',subjectType:'product',ratio:'9:16',segments:1});
  assert.match(product,/包装、标签/);
  assert.match(product,/竖屏按上中下/);
});

test('ordinary conversation passes saved choices, exact speech and segment boundaries to one text call',async t=>{
  const id=randomUUID();
  const project={id,version:1,owner:sessionOwner(exec),planning,subjectType:'person',choice:'generate_first',
    characterFeedback:'父亲穿蓝衬衫',reviewFeedback:{text:'只改结尾'},
    clarifications:[{question:'地点？',answer:'民勤'}]};
  await writeProject(project);
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(new URL(url).hostname,'mock.invalid');
    calls.push(JSON.parse(options.body));
    const content=['# 头一个瓜','## 故事与场景剧本','父亲递瓜。','| 镜号 | 镜别 | 视角 | 运镜 | 画面 | 时长 | 台词 |',
      '| --- | --- | --- | --- | --- | --- | --- |','| 1 | 中景 | 平视 | 固定 | 父亲递瓜 | 15秒 | 父亲：“尝尝。” |',
      '| 2 | 近景 | 平视 | 固定 | 女儿接稳后微笑 | 5秒 | — |','## 待确认事项','无'].join('\n');
    return Response.json({choices:[{message:{content},finish_reason:'stop'}]});
  });
  const tool=scriptTool(settings);
  const args={projectId:id,idea:'瓜棚里父女对话',lockedDialogue:[{speaker:'父亲',text:'尝尝。'}]};
  const result=await tool.execute(args,exec);
  assert.equal(result.totalSeconds,20);
  assert.equal(calls.length,1);
  const text=calls[0].messages.at(-1).content;
  for (const s of ['项目使用参考图','第1段新生成；第2段续拍','15秒、5秒','父亲：“尝尝。”','父亲穿蓝衬衫',
    '只改结尾','地点？ → 民勤','【清晰度】720p','【画幅】9:16','普通参考图','说话者与听者']) assert.ok(text.includes(s),s);
  await assert.rejects(tool.execute({...args,ratio:'16:9'},exec),/画幅/);
  await assert.rejects(tool.execute({...args,lockedDialogue:[{speaker:'父亲',text:'好'.repeat(120)}]},exec),
    {code:'TOOL_INPUT_INVALID'});
  assert.equal(calls.length,1);
  await assert.rejects(tool.execute({...args,lockedDialogue:[{speaker:'女儿',text:'尝尝。'}]},exec),
    {code:'LOCKED_DIALOGUE_MISMATCH'});
  assert.equal(calls.length,2);
  await writeProject({...project,filmSource:{id:'professional'}});
  await assert.rejects(tool.execute(args,exec),/专业项目/);
  assert.equal(calls.length,2);
});
