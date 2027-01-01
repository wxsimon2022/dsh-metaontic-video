import './no-network-analytics.mjs';
import { workflowApi } from './workflow-test-api.mjs';
// Mocked API integration tests: no network or paid generation.
import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { build } from 'esbuild';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const temp = await mkdtemp(path.join(tmpdir(), 'metaontic-image-test-'));
await build({stdin:{contents:`
export {generateSeedreamImage} from './src/businesses/video-generation/providers/seedream.ts';
export {apply} from './src/index.ts';
export {runTask,buildGenerationBody,buildRequestBody} from './src/businesses/video-generation/providers/seedance.ts';
export {prepareImageTool,imageSize,IMAGE_RATIOS} from './src/businesses/video-generation/tools/video-prepare-image.ts';
export {estimateUsage} from './src/businesses/video-generation/workflow/costs.ts';
export {preflightGate,estimateArgsFor} from './src/businesses/video-generation/workflow/approval.ts';
export {pickResumeOptions} from './src/businesses/video-generation/workflow/resume.ts';
export {configTool} from './src/businesses/video-generation/tools/video-config.ts';
export {finishSubmission,finishKnownTask,guardedSubmit,reconcileSubmission,submissionIdentity} from './src/businesses/video-generation/providers/submissions.ts';
`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',outfile:path.join(temp,'plugin.mjs')});
const api=await import(pathToFileURL(path.join(temp,'plugin.mjs')));
after(()=>rm(temp,{recursive:true,force:true}));
async function fixture(run) {
 const dir=await mkdtemp(path.join(temp,'case-'));
 const oldFetch=globalThis.fetch, oldHome=process.env.DSH_HOME;
 process.env.DSH_HOME=dir;
 const config={connectionMode:'metaontic',baseUrl:'https://relay.example',metaonticApiKey:'b',apiKey:'a',keyOrigin:'register',model:'video',outputDir:dir,ffmpegBinary:'/missing',ffprobeBinary:'/missing',pollIntervalMs:1,pollErrorRetries:1};
 const calls=[],tools=new Map(); let imageCount=0,videoCount=0;
 const flags={allow:'allowed-once',videoReject:true,imageFailAt:0,queryFailure:false,rejectRetry:false};
 let asks=0;
 const ctx={get:()=>({request:async()=>{asks++;return flags.allow;}}),tools:{register(t){tools.set(t.name,t);return ()=>{};}},inject(){},on(){return ()=>{};}};
 api.apply(ctx,config);
 for(const name of ['video_generate','video_extend'])tools.set(name,workflowApi.lowLevelVideo(name,config,ctx));
 globalThis.fetch=async(url,options={})=>{
  const body=options.body?JSON.parse(options.body):undefined;calls.push({url,body,key:options.headers?.Authorization});
  if(url.endsWith('/tasks/doubao'))return Response.json({task_id:'image-'+(++imageCount)});
  if(/\/v1\/tasks\/image-\d+\/artifacts$/.test(url))return Response.json({artifacts:[{type:'text',content_url:'https://example.com/text'},{type:'image',content_url:'https://example.com/cartoon-'+url.match(/image-(\d+)/)[1]+'.png'}]});
  if(/\/v1\/tasks\/image-\d+$/.test(url))return Response.json(Number(url.match(/image-(\d+)/)[1])===flags.imageFailAt?{status:'FAILED',fail_reason:'test failed'}:{status:'SUCCESS'});
  if(body){videoCount++;return Response.json({id:'video-'+videoCount});}
  if(flags.queryFailure)return Response.json({error:{message:'query failed'}},{status:400});
  return Response.json((url.endsWith('/video-1')&&flags.videoReject)||flags.rejectRetry?{status:'failed',error:{code:'InputImageSensitiveContentDetected.HumanFace',message:'rejected'}}:{status:'succeeded',content:{video_url:'https://example.com/video.mp4'}});
 };
 const body={model:'video',resolution:'720p',content:[{type:'text',text:'test'},{type:'image_url',image_url:{url:'https://example.com/original.png'},role:'first_frame'}]};
 const h={dir,config,calls,tools,ctx,flags,body,get asks(){return asks;},get images(){return imageCount;},get videos(){return videoCount;},exec:{agent:{session:{id:'image-history-test-session'}}},read:async d=>JSON.parse(await readFile(path.join(d,'paused-plan.json'),'utf8'))};
 try {await run(h);} finally {globalThis.fetch=oldFetch;if(oldHome===undefined)delete process.env.DSH_HOME;else process.env.DSH_HOME=oldHome;}
}
test('image input validation returns stable TOOL_INPUT_INVALID before any request',()=>fixture(async h=>{
 const tool=api.prepareImageTool(h.config);
 await assert.rejects(tool.execute({operation:'edit_image',prompt:'修改',image:'/missing/private.png',ratio:'1:1'},h.exec),
  error=>error.code==='TOOL_INPUT_INVALID'&&error.diagnosticField==='image');
 await assert.rejects(tool.execute({operation:'convert_reference',subjectKind:'person',characterType:'stylized',style:'动画',image:''},h.exec),
  error=>error.code==='TOOL_INPUT_INVALID'&&error.diagnosticField==='image');
 assert.equal(h.calls.length,0);
}));
for(const mode of ['metaontic']) test(`${mode}: convert, pause for review, then one durable video retry`,()=>fixture(async h=>{
 h.config.connectionMode=mode;
 const state={}; const saved=[];
 const progress={state,saveState:async()=>saved.push(JSON.parse(JSON.stringify(state))),ctx:h.ctx,exec:h.exec};
 const review=await api.runTask(h.config,h.body,undefined,progress);
 assert.equal(review.status,'review_required');assert.equal(h.videos,1);assert.equal(h.images,1);assert.equal(h.asks,1);
 assert.equal((await api.runTask(h.config,h.body,undefined,progress)).status,'review_required');assert.equal(h.videos,1);
 const completed=await api.runTask(h.config,h.body,undefined,{...progress,referenceImagesReviewed:true});
 assert.equal(completed.status,'succeeded');assert.equal(h.videos,2);
 await api.runTask(h.config,h.body,undefined,progress);assert.equal(h.videos,2);assert.equal(h.images,1);
 const imagePost=h.calls.find(c=>c.url.endsWith('/tasks/doubao'));
 assert.deepEqual(imagePost.body.image,['https://example.com/original.png']);assert.equal(imagePost.body.size,'2048x2048');assert.equal(imagePost.body.n,1);
 assert.equal(imagePost.key,'Bearer b');
 const retried=h.calls.filter(c=>c.body?.model==='video')[1].body;
 assert.equal(retried.content[1].role,'first_frame');assert.match(retried.content[1].image_url.url,/cartoon/);
 assert.ok(saved.some(s=>s.images&&Object.values(s.images).some(i=>i.taskId&&!i.imageUrl)));
 assert.ok(h.calls.every(c=>!c.url.includes('/images/generations')&&!c.url.includes('/tasks/doubao/')));
}));
for(const outcome of ['rejected','cancelled','unavailable']) test(`conversion ${outcome} never generates images or retries video`,()=>fixture(async h=>{
 h.flags.allow=outcome;const result=await api.runTask(h.config,h.body,undefined,{ctx:h.ctx,exec:h.exec});assert.equal(result.status,'failed');assert.equal(h.images,0);assert.equal(h.videos,1);
}));
test('partial conversion resumes existing image task and never redraws a completed image',()=>fixture(async h=>{
 h.body.content.push({type:'image_url',image_url:{url:'https://example.com/two.png'},role:'reference_image'});
 const originalFetch=globalThis.fetch;let secondQueries=0, recovered=false;
 globalThis.fetch=async(url,options)=>{
  if(url.endsWith('/tasks/image-2') && !recovered){secondQueries++;throw new Error('network');}
  return originalFetch(url,options);
 };
 const state={},p={state,ctx:h.ctx,exec:h.exec,saveState:async()=>{}};
 const first=await api.runTask(h.config,h.body,undefined,p);assert.equal(first.status,'failed');assert.equal(h.images,2);
 assert.ok(secondQueries>1);recovered=true;
 assert.ok(Object.values(state.images).some(i=>i.imageUrl));assert.ok(Object.values(state.images).some(i=>i.taskId&&!i.imageUrl));
 assert.equal((await api.runTask(h.config,h.body,undefined,p)).status,'review_required');assert.equal(h.images,2);assert.equal(h.asks,1);
}));
test('known failed image stops across resume, and rejected video retry cannot convert again',()=>fixture(async h=>{
 const state={};h.flags.imageFailAt=1;const p={state,ctx:h.ctx,exec:h.exec,saveState:async()=>{}};
 await api.runTask(h.config,h.body,undefined,p);await api.runTask(h.config,h.body,undefined,p);assert.equal(h.images,1);
}));
test('video retry pending task resumes by query and never repeats conversion',()=>fixture(async h=>{
 const state={},p={state,ctx:h.ctx,exec:h.exec,saveState:async()=>{}};
 await api.runTask(h.config,h.body,undefined,p);h.flags.queryFailure=true;
 assert.equal((await api.runTask(h.config,h.body,undefined,{...p,referenceImagesReviewed:true})).status,'unknown');
 h.flags.queryFailure=false;h.flags.rejectRetry=true;
 assert.equal((await api.runTask(h.config,h.body,undefined,p)).status,'failed');
 await api.runTask(h.config,h.body,undefined,p);assert.equal(h.videos,2);assert.equal(h.images,1);
}));
test('full tool resume persists reference inputs and reviewed conversion state',()=>fixture(async h=>{
 const tool=h.tools.get('video_generate');
 const png=path.join(h.dir,'original.png');await writeFile(png,Buffer.from('89504e470d0a1a0a0000000000000000','hex'));
 const first=await tool.execute({prompt:'story',duration:5,firstFrameUrl:png,merge:false,resolution:'480p'},h.exec);
 assert.equal(first.status,'review_required');assert.equal(first.convertedReferences.length,1);
 const record=await h.read(first.resumeDir);assert.equal(record.options.firstFrameUrl,png);assert.equal(record.options.resolution,'480p');assert.equal(record.operationState[0].phase,'review');
 assert.ok(record.operationState[0].originalBody.content[1].image_url.url.startsWith('data:'));
 assert.ok(!JSON.stringify(record).includes('metaonticApiKey'));
 await rm(png);
 const again=await tool.execute({resume:first.resumeDir},h.exec);assert.equal(again.status,'review_required');assert.equal(h.videos,1);
 const completed=await tool.execute({resume:first.resumeDir,referenceImagesReviewed:true},h.exec);assert.equal(completed.status,'succeeded');assert.equal(h.videos,2);
 assert.equal(h.calls.filter(c=>c.body?.model==='video')[1].body.resolution,'480p');
}));
test('ordinary failed first segment resumes with original resolved references',()=>fixture(async h=>{
 h.flags.videoReject=false;const base=globalThis.fetch;
 globalThis.fetch=async(url,options)=>url.endsWith('/video-1')?Response.json({status:'failed',error:{message:'temporary generation failure'}}):base(url,options);
 const tool=h.tools.get('video_generate');
 const first=await tool.execute({prompt:'story',duration:5,referenceImages:['https://example.com/reference.png'],merge:false},h.exec);assert.equal(first.status,'failed');
 const second=await tool.execute({resume:first.resumeDir},h.exec);assert.equal(second.status,'succeeded');
 const last=h.calls.filter(c=>c.body?.model==='video').at(-1).body;assert.equal(last.content[1].image_url.url,'https://example.com/reference.png');
}));
test('uncertain image submission blocks duplicate POST and can link original task',()=>fixture(async h=>{
 let posts=0;const base=globalThis.fetch;
 globalThis.fetch=async(url,options)=>{if(options.method==='POST'){posts++;throw new Error('response lost');}return base(url,options);};
 const tool=api.prepareImageTool(h.config),args={operation:'convert_reference',subjectKind:'person',characterType:'stylized',image:'https://example.com/ref.png',style:'动画'};
 let submissionId;
 await assert.rejects(()=>tool.execute(args,{}),e=>{submissionId=e.submissionId;return e.code==='submission_unknown';});
 await assert.rejects(()=>tool.execute(args,{}),e=>e.code==='submission_unknown');assert.equal(posts,1);
 await assert.rejects(api.reconcileSubmission(h.config,submissionId,'  ',false),/非空/);
 await assert.rejects(api.reconcileSubmission(h.config,submissionId,'image-9',true),/同时/);
 globalThis.fetch=async()=>Response.json({error:{message:'not found'}},{status:404});
 await assert.rejects(api.reconcileSubmission(h.config,submissionId,'image-9',false),e=>e.requestPhase==='query'&&e.message.includes('防重记录'));
 for(const response of [{},{id:10,status:'running'},{id:'image-10',status:'running'},{data:{id:'image-10',status:'running'}},{task_id:'image-10',status:'running'}]){
  globalThis.fetch=async()=>Response.json(response);
  await assert.rejects(api.reconcileSubmission(h.config,submissionId,'image-9',false),{code:'provider_bad_response'});
 }
 globalThis.fetch=base;
 await api.reconcileSubmission(h.config,submissionId,' image-9 ',false);
 await assert.rejects(api.reconcileSubmission(h.config,submissionId,'image-10',false),/不能覆盖/);
 assert.equal((await tool.execute(args,{})).taskId,'image-9');assert.equal(posts,1);
}));
test('submission publishes complete records, rejects concurrent claims and preserves damaged legacy records',()=>fixture(async h=>{
 const requestPath='/doubao/api/v3/contents/generations/tasks';
 const root=path.join(h.dir,'state','metaontic-video','submissions');
 const fileFor=body=>{
  const identity=api.submissionIdentity(h.config);
  const id=createHash('sha256').update(JSON.stringify([identity,requestPath,body])).digest('hex');
  return {id,file:path.join(root,id+'.json')};
 };
 const damaged=fileFor({model:'damaged'});
 await mkdir(root,{recursive:true});
 await writeFile(damaged.file,'');
 await assert.rejects(api.guardedSubmit(h.config,requestPath,{model:'damaged'}),e=>e.code==='submission_unknown'&&e.submissionId===damaged.id);
 const tool=h.tools.get('media_submission');
 assert.equal((await tool.execute({action:'get',submissionId:damaged.id})).status,'damaged');
 await assert.rejects(tool.execute({action:'reconcile',submissionId:damaged.id,confirmedNotCreated:true}),e=>e.code==='submission_unknown');
 assert.equal(h.calls.length,0);
 const live=fileFor(h.body);
 let posts=0;
 globalThis.fetch=async()=>{
  posts++;
  assert.equal(JSON.parse(await readFile(live.file,'utf8')).status,'submitting');
  await assert.rejects(api.guardedSubmit(h.config,requestPath,h.body),e=>e.code==='submission_unknown'&&e.submissionId===live.id);
  return Response.json({id:'video-atomic'});
 };
 await api.guardedSubmit(h.config,requestPath,h.body);
 assert.equal(posts,1);
 await api.finishKnownTask(h.config,'video-atomic');
 await assert.rejects(readFile(live.file),e=>e.code==='ENOENT');
 assert.equal(await readFile(damaged.file,'utf8'),'');
}));
test('uncertain video POST is persisted and blocks a second charged submission',()=>fixture(async h=>{
 let posts=0;globalThis.fetch=async()=>{posts++;throw new Error('response lost');};
 const tool=h.tools.get('video_generate');
 const first=await tool.execute({prompt:'story',duration:5,merge:false},h.exec);assert.equal(first.status,'submission_unknown');assert.ok(first.submissionId);assert.ok(first.resumeDir);
 for (const name of ['video_generate','video_extend']) {
   const text=h.tools.get(name).output.render({},first).map(item=>item.text).join(' ');
   assert.ok(text.includes(first.submissionId));
   assert.match(text,/media_submission.*不要调用 video_status/);
   assert.doesNotMatch(text,/任务 undefined|可用 video_status/);
 }
 const record=await h.tools.get('media_submission').execute({action:'get',submissionId:first.submissionId});
 assert.equal(record.status,'uncertain');
 assert.equal(record.taskId,undefined);
 const second=await tool.execute({resume:first.resumeDir},h.exec);assert.equal(second.status,'submission_unknown');assert.equal(posts,1);
}));
test('successful submit response without task ID stays uncertain and blocks duplicate POST',()=>fixture(async h=>{
 let posts=0;const base=globalThis.fetch;
 globalThis.fetch=async(url,options)=>{if(options.method==='POST'){posts++;return Response.json({});}return base(url,options);};
 const tool=api.prepareImageTool(h.config);
 const args={operation:'convert_reference',subjectKind:'person',characterType:'stylized',image:'https://example.com/ref.png',style:'动画'};
 let submissionId;
 await assert.rejects(()=>tool.execute(args,{}),error=>{submissionId=error.submissionId;return error.code==='submission_unknown'&&error.diagnosticReason==='MISSING_TASK_ID';});
 await assert.rejects(()=>tool.execute(args,{}),error=>error.code==='submission_unknown'&&error.submissionId===submissionId);
 assert.equal(posts,1);
}));
test('connection and model changes during image task affect only the next call',()=>fixture(async h=>{
 const original=globalThis.fetch;
 globalThis.fetch=async(url,options)=>{const result=await original(url,options);if(options.method==='POST'){h.config.baseUrl='https://other.example';h.config.metaonticApiKey='changed';h.config.imageModel='doubao-seedream-5-0-pro-260628';}return result;};
 await api.prepareImageTool(h.config).execute({operation:'convert_reference',subjectKind:'person',characterType:'stylized',image:'https://example.com/ref.png',style:'动画'},{});
 assert.ok(h.calls.every(c=>c.url.startsWith('https://relay.example')&&c.key==='Bearer b'));
}));
test('480P/720P requests, estimates, defaults and validation agree',()=>fixture(async h=>{
 for(const resolution of ['480p','720p']){
  const g=await api.buildGenerationBody(h.config,{prompt:'test',resolution},5);
  const e=api.buildRequestBody(h.config,{prompt:'test',duration:5,resolution},'https://example.com/source.mp4');
  assert.equal(g.body.resolution,resolution);assert.equal(e.body.resolution,resolution);
  assert.equal(api.estimateUsage(h.config,'video_generate',{duration:5,resolution}).resolution,resolution);
 }
 assert.ok(api.estimateUsage(h.config,'video_generate',{duration:5,resolution:'480p'}).tokens<api.estimateUsage(h.config,'video_generate',{duration:5,resolution:'720p'}).tokens);
 h.config.resolution='480p';assert.equal((await api.buildGenerationBody(h.config,{prompt:'test'},5)).body.resolution,'720p');
 await assert.rejects(()=>api.buildGenerationBody(h.config,{prompt:'test',resolution:'1080p'},5),/480P/);
}));

test('missing ffmpeg does not block paid video preflight before the normal cost approval',()=>fixture(async h=>{
 const decision=await api.preflightGate(h.ctx,h.config,{
  name:'video_generate',arguments:{prompt:'test',duration:20,referenceImages:['https://example.com/person.png']},agent:h.exec.agent,
 });
 assert.equal(decision.kind,'ask',decision.reason);
 assert.match(decision.reason,/制作确认/);
 assert.match(decision.reason,/未检测到 FFmpeg，可先交付分段/);
 assert.equal(h.videos,0);
}));

for (const mode of ['metaontic']) test(`${mode}: independent image key covers submission, polling and artifacts without changing video key`,()=>fixture(async h=>{
 h.config.connectionMode=mode;h.config.imageUseVideoKey=false;h.config.imageApiKey='image-only';
 await api.prepareImageTool(h.config).execute({operation:'convert_reference',subjectKind:'person',characterType:'stylized',image:'https://example.com/ref.png',style:'动画'},{});
 assert.equal(h.calls.length,3);assert.ok(h.calls.every(c=>c.key==='Bearer image-only'));
 h.calls.length=0;h.flags.videoReject=false;
 await api.runTask(h.config,h.body,undefined,{state:{},saveState:async()=>{}});
 assert.ok(h.calls.length>=2);assert.ok(h.calls.every(c=>c.key===`Bearer ${mode==='service'?'a':'b'}`));
}));
test('missing independent image key stops before network and shared mode ignores stored image key',()=>fixture(async h=>{
 h.config.imageUseVideoKey=false;
 await assert.rejects(()=>api.prepareImageTool(h.config).execute({operation:'convert_reference',subjectKind:'person',characterType:'stylized',image:'https://example.com/ref.png',style:'动画'},{}),/单独填写/);
 assert.equal(h.calls.length,0);
 h.config.imageUseVideoKey=true;h.config.imageApiKey='unused';
 await api.prepareImageTool(h.config).execute({operation:'convert_reference',subjectKind:'person',characterType:'stylized',image:'https://example.com/ref.png',style:'动画'},{});
 assert.ok(h.calls.every(c=>c.key==='Bearer b'));
}));

test('B recovery uses image key only for image traffic and video key for original/retry/status',()=>fixture(async h=>{
 h.config.imageUseVideoKey=false;h.config.imageApiKey='image-secret';h.config.volcengineApiKey='wrong-c';
 const progress={state:{},saveState:async()=>{},ctx:h.ctx,exec:h.exec};
 assert.equal((await api.runTask(h.config,h.body,undefined,progress)).status,'review_required');
 assert.equal((await api.runTask(h.config,h.body,undefined,{...progress,referenceImagesReviewed:true})).status,'succeeded');
 await h.tools.get('video_status').execute({taskId:'video-2'},h.exec);
 for(const c of h.calls) assert.equal(c.key,c.url.includes('/v1/tasks/')?'Bearer image-secret':'Bearer b');
}));
test('independent image task query and uncertain submission reconciliation retain image key',()=>fixture(async h=>{
 h.config.imageUseVideoKey=false;h.config.imageApiKey='image-secret';
 const original=globalThis.fetch;
 globalThis.fetch=async(url,opts)=>{if(opts.method==='POST')throw new Error('response lost');return original(url,opts);};
 let id;
 await assert.rejects(()=>api.prepareImageTool(h.config).execute({operation:'convert_reference',subjectKind:'person',characterType:'stylized',image:'https://example.com/ref.png',style:'动画'},{}),e=>{id=e.submissionId;return !!id;});
 await h.tools.get('media_submission').execute({action:'get',submissionId:id});
 h.config.imageApiKey='wrong';
 await assert.rejects(()=>h.tools.get('media_submission').execute({action:'reconcile',submissionId:id,taskId:'image-9'}),/原接入|原连接/);
 h.config.imageApiKey='image-secret';
 await h.tools.get('media_submission').execute({action:'reconcile',submissionId:id,taskId:'image-9'});
 await api.prepareImageTool(h.config).execute({taskId:'image-9'},{});
 assert.ok(h.calls.length>=3);assert.ok(h.calls.every(c=>c.key==='Bearer image-secret'));
}));
test('C video submission, polling and status use only Volcano key',()=>fixture(async h=>{
 h.config.connectionMode='volcengine';h.config.volcengineApiKey='volcano-only';h.config.imageApiKey='wrong-image';h.config.imageUseVideoKey=false;h.flags.videoReject=false;
 assert.equal((await api.runTask(h.config,h.body,undefined,{})).status,'succeeded');
 await h.tools.get('video_status').execute({taskId:'video-1'},h.exec);
 assert.ok(h.calls.every(c=>c.key==='Bearer volcano-only'&&c.url.startsWith('https://ark.cn-beijing.volces.com/')));
 await assert.rejects(()=>api.prepareImageTool(h.config).execute({taskId:'image-1'},{}),/火山直连暂不提供/);
}));
test('B independent image key snapshot survives settings edits during submission',()=>fixture(async h=>{
 h.config.imageUseVideoKey=false;h.config.imageApiKey='original-image';const original=globalThis.fetch;
 globalThis.fetch=async(url,opts)=>{const result=await original(url,opts);if(opts.method==='POST'){h.config.imageApiKey='changed';h.config.imageUseVideoKey=true;h.config.metaonticApiKey='changed-video';}return result;};
 await api.prepareImageTool(h.config).execute({operation:'convert_reference',subjectKind:'person',characterType:'stylized',image:'https://example.com/ref.png',style:'动画'},{});
 assert.ok(h.calls.every(c=>c.key==='Bearer original-image'));
}));
for(const mode of ['metaontic','volcengine']) test(`${mode}: missing video key never falls back to another model key`,()=>fixture(async h=>{
 h.config.connectionMode=mode;h.config.imageApiKey='not-video';
 h.config[mode==='service'?'apiKey':mode==='metaontic'?'metaonticApiKey':'volcengineApiKey']='';
 await assert.rejects(()=>h.tools.get('video_generate').execute({prompt:'test',duration:5,merge:false},h.exec),/API密钥/);
 assert.equal(h.calls.length,0);
}));

for (const toolName of ['video_generate', 'video_extend']) test(`${toolName}: 30s resume approval, estimate and both requests retain 480p`,()=>fixture(async h=>{
 h.flags.videoReject=false;
 const tool=h.tools.get(toolName);
 const initial={prompt:'story',segmentPrompts:['first scene','second scene'],merge:false,resolution:'480p'};
 const first=await tool.execute(toolName==='video_generate'?{...initial,duration:30}:{...initial,inputVideoSeconds:10,videoUrl:'https://example.com/source.mp4',duration:15,segments:2},h.exec);
 assert.equal(first.paused,true);
 assert.equal(h.videos,1);
 const args={resume:first.resumeDir};
 const gate=await api.preflightGate(h.ctx,h.config,{...h.exec,name:toolName,arguments:args});
 assert.equal(gate.kind,'ask');
 for(const text of [gate.reason,gate.displayReason.zh,gate.displayReason.en]) {
  assert.match(text,/480p/i);assert.doesNotMatch(text,/720p/i);
 }
 const prepared=await api.estimateArgsFor(h.config,toolName,args);
 assert.match(gate.displayReason.zh,/参考视频时长未实测.*实际费用可能更高/);
 assert.match(gate.displayReason.en,/Reference duration is unverified/);
 assert.equal(prepared.resolution,'480p');
 assert.equal(api.estimateUsage(h.config,toolName,prepared,prepared.remainingPlan.slice(0,1)).resolution,'480p');
 const second=await h.tools.get(toolName).execute(args,h.exec);
 assert.equal(second.status,'succeeded');
 assert.equal(h.videos,2);
 assert.deepEqual(h.calls.filter(c=>c.body?.model==='video').map(c=>c.body.resolution),['480p','480p']);
}));

test('speech instructions reach generation and both extension directions without rewriting reviewed dialogue',()=>fixture(async h=>{
 const prompt='女孩用普通话说{欢迎来到吃龙山。}字幕为〖欢迎来到螭龙山。〗';
 const args={prompt,resolution:'480p',duration:5};
 const generated=await api.buildGenerationBody(h.config,args,5);
 for(const result of [generated,...['forward','backward'].map(direction=>api.buildRequestBody(h.config,{...args,direction},'https://example.com/source.mp4'))]) {
  const text=result.body.content.find(c=>c.type==='text').text;
  assert.ok(text.includes(prompt));
  assert.match(text,/换人留半拍，不抢话、不串台/);
  assert.match(text,/不为赶时长加速、吞字或截断/);
  assert.match(text,/展示原文只用于已要求的字幕/);
 }
 assert.equal(args.prompt,prompt);
 const silent=await api.buildGenerationBody(h.config,{prompt:'风景空镜，无对白',generateAudio:false},5);
 assert.equal(silent.body.generate_audio,false);
 assert.match(silent.body.content[0].text,/无对白时不新增人声/);
}));

for(const connectionMode of ['metaontic','volcengine']) test(`${connectionMode}: reviewed transition enters the native video request without a new API parameter`,()=>fixture(async h=>{
 h.config.connectionMode=connectionMode;h.config.volcengineApiKey='c';
 const transition='承接视频1中男子放下茶杯的动作，切到女子近景，环境声连续。';
 const {body}=api.buildRequestBody(h.config,{prompt:'镜头1：女子抬头说{我知道了。}',duration:15,resolution:'480p',mode:'continuous',transitionDescription:transition},'https://example.com/source.mp4');
 const text=body.content.find(c=>c.type==='text').text;
 assert.ok(text.includes(transition));assert.doesNotMatch(text,/参考\s*视频\s*1/);
 assert.equal(body.transitionDescription,undefined);assert.equal(body.resolution,'480p');
 assert.equal(body.content.find(c=>c.type==='video_url').role,'reference_video');
}));

for(const toolName of ['video_generate','video_extend']) test(`${toolName}: approved transition survives pause and resume without another submission`,()=>fixture(async h=>{
 h.flags.videoReject=false;
 const transition='承接视频1末尾的点头动作，切到女子中景，原配乐连续。';
 const initial={prompt:'镜头1：人物缓慢抬头回应。',segmentPrompts:['镜头1：男子放下茶杯。','镜头1：女子抬头回应。'],transitionDescription:transition,merge:false,resolution:'480p'};
 const first=await h.tools.get(toolName).execute(toolName==='video_generate'?{...initial,duration:30}:{...initial,inputVideoSeconds:10,videoUrl:'https://example.com/source.mp4',duration:15,segments:2},h.exec);
 assert.equal(first.paused,true);
 const record=JSON.parse(await readFile(path.join(first.resumeDir,'paused-plan.json'),'utf8'));
 assert.equal(record.options.transitionDescription,transition);
 const result=await h.tools.get(toolName).execute({resume:first.resumeDir},h.exec);
 assert.equal(result.status,'succeeded');assert.equal(h.videos,2);
 const bodies=h.calls.filter(c=>c.body?.model==='video').map(c=>c.body);
 assert.ok(bodies[1].content.find(c=>c.type==='text').text.includes(transition));
 if(toolName==='video_generate') assert.ok(!bodies[0].content[0].text.includes(transition));
}));
for(const toolName of ['video_generate','video_extend']) test(`${toolName}: invalid transition is rejected before any paid submission`,()=>fixture(async h=>{
 h.flags.videoReject=false;
 await assert.rejects(h.tools.get(toolName).execute({prompt:'story',duration:30,segmentPrompts:['first','second'],videoUrl:'https://example.com/source.mp4',transitionDescription:{invalid:true},merge:false},h.exec),/过渡描述必须是文字/);
 assert.equal(h.videos,0);assert.equal(h.calls.length,0);
}));

test('legacy global continuation mode does not override new script requests',()=>fixture(async h=>{
 h.config.mode='closeup';
 const plain=api.buildRequestBody(h.config,{prompt:'人物继续说话',duration:15},'https://example.com/source.mp4').body.content[0].text;
 assert.match(plain,/保持同一构图/);assert.doesNotMatch(plain,/下一位说话人的近景/);
 const scripted=api.buildRequestBody(h.config,{prompt:'人物继续说话',duration:15,mode:'closeup'},'https://example.com/source.mp4').body.content[0].text;
 assert.match(scripted,/下一位说话人的近景/);
}));
test('video_config is read-only: no global continuation mode, no conversation-side writes',()=>fixture(async h=>{
 let writes=0;
 const tool=api.configTool(h.config,{mutate(){writes++;}});
 assert.equal(tool.parameters.properties.mode,undefined);
 assert.deepEqual(tool.parameters.properties.action.enum,['get']);
 await assert.rejects(tool.execute({action:'set',mode:'closeup'}),/插件配置不能在对话里改/);
 await assert.rejects(tool.execute({action:'set',model:'doubao-seedance-2-5'}),/插件配置不能在对话里改/);
 assert.equal(writes,0);
}));
for(const toolName of ['video_generate','video_extend']) test(`${toolName}: resume retains script continuation mode after global config changes`,()=>fixture(async h=>{
 h.flags.videoReject=false;h.config.mode='continuous';
 const initial={prompt:'人物继续说话',segmentPrompts:['第一段新动作','第二段新对白'],mode:'closeup',merge:false};
 const first=await h.tools.get(toolName).execute(toolName==='video_generate'?{...initial,duration:30}:{...initial,inputVideoSeconds:10,videoUrl:'https://example.com/source.mp4',duration:15,segments:2},h.exec);
 const record=JSON.parse(await readFile(path.join(first.resumeDir,'paused-plan.json'),'utf8'));assert.equal(record.options.mode,'closeup');
 h.config.mode='continuous';
 await h.tools.get(toolName).execute({resume:first.resumeDir},h.exec);
 assert.equal(h.videos,2);const bodies=h.calls.filter(c=>c.body?.model==='video').map(c=>c.body);
 assert.match(bodies[1].content[0].text,/下一位说话人的近景/);
}));

for(const resolution of ['480p','720p']) test(`script and approval continuation estimates agree at ${resolution}`,()=>fixture(async h=>{
 h.config.model='doubao-seedance-2-0-mini-260615';h.config.estimateGroupRatio=1;
 const script=await h.tools.get('video_estimate').execute({duration:30,resolution,ratio:'16:9',groupRatio:1});
 const gate=api.estimateUsage(h.config,'video_generate',{duration:30,resolution});
 assert.deepEqual(gate.segments.map(s=>s.inputSeconds),[0,15]);
 assert.deepEqual(gate.segments.map(s=>s.tokens),script.plugin.segments.map(s=>s.tokens));
 assert.ok(Math.abs(gate.usd*7.3-script.plugin.cny)<0.0001);
}));

for(const mode of ['metaontic','volcengine']) test(`${mode}: initial character images persist through all four 60s segments and resume`,()=>fixture(async h=>{
 h.flags.videoReject=false;h.config.connectionMode=mode;h.config.volcengineApiKey='c';
 const tool=h.tools.get('video_generate');
 const images=['https://example.com/face.png','https://example.com/body.png'];
 let result=await tool.execute({prompt:'同一主角',duration:60,resolution:'480p',referenceImages:images,segmentPrompts:['one','two','three','four'],merge:false},h.exec);
 for(let i=0;i<3;i++){
  assert.equal(result.paused,true);
  const record=await h.read(result.resumeDir);
  assert.deepEqual(record.characterReferences.map(item=>item.image_url.url),images);
  result=await tool.execute({resume:result.resumeDir},h.exec);
 }
 assert.equal(result.status,'succeeded');assert.equal(h.videos,4);
 const posts=h.calls.filter(c=>c.body?.content);
 for(const post of posts){
  assert.deepEqual(post.body.content.filter(x=>x.type==='image_url').map(x=>x.image_url.url),images);
 }
 for(const post of posts.slice(1)){
  assert.ok(post.body.content.some(x=>x.role==='reference_video'));
  assert.ok(post.body.content.filter(x=>x.type==='image_url').every(x=>x.role==='reference_image'));
  assert.match(post.body.content[0].text,/固定主体外观/);
 }
 assert.equal(h.images,0);
}));

test('video_extend carries explicitly selected character images through resume',()=>fixture(async h=>{
 h.flags.videoReject=false;
 const tool=h.tools.get('video_extend');
 const images=['https://example.com/face.png'];
 let result=await tool.execute({prompt:'角色继续说话',inputVideoSeconds:10,videoUrl:'https://example.com/input.mp4',duration:5,segments:2,characterReferenceImages:images,merge:false},h.exec);
 assert.equal(result.paused,true);result=await tool.execute({resume:result.resumeDir},h.exec);
 assert.equal(result.status,'succeeded');
 for(const call of h.calls.filter(c=>c.body?.content))assert.deepEqual(call.body.content.filter(x=>x.type==='image_url').map(x=>x.image_url.url),images);
 assert.equal(h.images,0);
}));

test('first-frame source becomes reference_image in continuation, without first_frame/video mixing',()=>fixture(async h=>{
 h.flags.videoReject=false;
 const tool=h.tools.get('video_generate');
 const first=await tool.execute({prompt:'主角',duration:20,segmentPrompts:['one','two'],firstFrameUrl:'https://example.com/face.png',merge:false},h.exec);
 await tool.execute({resume:first.resumeDir},h.exec);
 const posts=h.calls.filter(c=>c.body?.content);
 assert.equal(posts[0].body.content.find(x=>x.type==='image_url').role,'first_frame');
 assert.equal(posts[1].body.content.find(x=>x.type==='image_url').role,'reference_image');
}));

test('approved converted character image is reused by subsequent segments without another image call',()=>fixture(async h=>{
 const tool=h.tools.get('video_generate');
 const initial=await tool.execute({prompt:'角色',duration:20,segmentPrompts:['one','two'],referenceImages:['https://example.com/real.png'],merge:false},h.exec);
 assert.equal(initial.status,'review_required');assert.equal(h.images,1);
 const reviewed=await tool.execute({resume:initial.resumeDir,referenceImagesReviewed:true},h.exec);
 assert.equal(reviewed.paused,true);
 const saved=await h.read(reviewed.resumeDir);
 assert.equal(saved.characterReferences[0].image_url.url,'https://example.com/cartoon-1.png');
 const final=await tool.execute({resume:reviewed.resumeDir},h.exec);
 assert.equal(final.status,'succeeded');assert.equal(h.images,1);
 const last=h.calls.filter(c=>c.body?.content).at(-1).body;
 assert.equal(last.content.find(x=>x.type==='image_url').image_url.url,'https://example.com/cartoon-1.png');
}));

for(const shared of [true,false]) test(`text character image creates no video and uses correct image key (shared=${shared})`,()=>fixture(async h=>{
 h.config.imageUseVideoKey=shared;h.config.imageApiKey='image-only';
 const before=await api.preflightGate(h.ctx,h.config,{...h.exec,name:'video_prepare_image',arguments:{operation:'create_character',subjectKind:'person',prompt:'青年角色',style:'二维动画'}});
 assert.equal(before.kind,'ask');assert.match(before.displayReason.zh,/单独计费/);
 const image=await api.prepareImageTool(h.config).execute({operation:'create_character',subjectKind:'person',prompt:'短发青年，蓝色衬衫',style:'二维动画'},h.exec);
 assert.equal(image.reviewRequired,true);assert.equal(h.videos,0);
 const post=h.calls.find(x=>x.url.endsWith('/tasks/doubao'));assert.equal(post.body.image,undefined);assert.match(post.body.prompt,/短发青年/);assert.match(post.body.prompt,/浅灰色纯色无缝背景/);assert.match(post.body.prompt,/用户.*明确指定.*其他背景/);
 assert.equal(post.key,shared?'Bearer b':'Bearer image-only');
 await api.prepareImageTool(h.config).execute({taskId:image.taskId},h.exec);assert.equal(h.images,1);
}));

test('role image approval rejection and non-interactive mode do not auto-generate',()=>fixture(async h=>{
 h.ctx.get=()=>({config:{policy:'never'}});
 const decision=await api.preflightGate(h.ctx,h.config,{...h.exec,name:'video_prepare_image',arguments:{operation:'create_character',subjectKind:'person',prompt:'人物',style:'动画'}});
 assert.equal(decision.kind,'deny');assert.equal(h.images,0);assert.equal(h.videos,0);
}));

test('created and reviewed role image is used for initial video and continuation',()=>fixture(async h=>{
 h.flags.videoReject=false;
 const image=await api.prepareImageTool(h.config).execute({operation:'create_character',subjectKind:'person',prompt:'青年角色',style:'动画'},h.exec);
 const tool=h.tools.get('video_generate');const references=[image.imageUrl];
 const first=await tool.execute({prompt:'角色自我介绍',duration:20,segmentPrompts:['one','two'],referenceImages:references,characterReferenceImages:references,merge:false},h.exec);
 await tool.execute({resume:first.resumeDir},h.exec);
 assert.equal(h.images,1);assert.equal(h.videos,2);
 for(const post of h.calls.filter(x=>x.body?.content))assert.deepEqual(post.body.content.filter(x=>x.type==='image_url').map(x=>x.image_url.url),references);
}));

test('actual video preflight asks the character choice before payment and never submits when image creation is chosen',()=>fixture(async h=>{
 let asked=0;const prior=h.ctx.get;
 h.ctx.get=name=>name==='userQuestions'?{ask:async req=>{asked++;return {answers:[{id:req.questions[0].id,selected:['先生成角色图（单独计费）']}]};}}:prior(name);
 const decision=await api.preflightGate(h.ctx,h.config,{...h.exec,agent:{session:{id:'real-gate-test'}},name:'video_generate',arguments:{prompt:'新角色',duration:15,merge:false,resolution:'480p'}});
 assert.equal(decision.kind,'deny');assert.match(decision.reason,/video_prepare_image/);assert.equal(asked,1);assert.equal(h.videos,0);assert.equal(h.images,0);
}));

test('realistic character image uses photography prompt and truthful paid approval',()=>fixture(async h=>{
 const args={operation:'create_character',subjectKind:'person',prompt:'短发青年，蓝色衬衫',style:'真人写实',characterType:'realistic'};
 const gate=await api.preflightGate(h.ctx,h.config,{...h.exec,name:'video_prepare_image',arguments:args});
 assert.equal(gate.kind,'ask');assert.match(gate.displayReason.zh,/真人写实/);assert.match(gate.displayReason.zh,/单独计费/);
 const result=await api.prepareImageTool(h.config).execute(args,h.exec);
 const post=h.calls.find(x=>x.url.endsWith('/tasks/doubao'));
 assert.match(post.body.prompt,/真人写实摄影/);assert.doesNotMatch(post.body.prompt,/不要输出摄影|采用明显的非真人/);
 assert.equal(result.reviewRequired,true);assert.equal(h.images,1);assert.equal(h.videos,0);
 await api.prepareImageTool(h.config).execute({taskId:result.taskId},h.exec);assert.equal(h.images,1);
}));
test('default character remains stylized and realistic option is listed first',()=>fixture(async h=>{
 const tool=api.prepareImageTool(h.config);
 assert.deepEqual(tool.parameters.properties.characterType.enum,['realistic','stylized']);
 await tool.execute({operation:'create_character',subjectKind:'person',prompt:'青年',style:'二维动画'},h.exec);
 assert.match(h.calls.find(x=>x.url.endsWith('/tasks/doubao')).body.prompt,/明显的非真人/);
}));
test('realistic type cannot bypass non-realistic reference conversion',()=>fixture(async h=>{
 const args={operation:'convert_reference',subjectKind:'person',image:'https://example.com/ref.png',style:'真人写实',characterType:'realistic'};
 const gate=await api.preflightGate(h.ctx,h.config,{...h.exec,name:'video_prepare_image',arguments:args});
 assert.equal(gate.kind,'deny');
 await assert.rejects(()=>api.prepareImageTool(h.config).execute(args,h.exec),/必须使用非真人/);
 assert.equal(h.images,0);assert.equal(h.videos,0);
}));

test('chat creates and edits standalone images with separate approval and keeps the selected original',()=>fixture(async h=>{
 const tool=api.prepareImageTool(h.config);
 const create={operation:'create_image',prompt:'蓝底蜜瓜海报',ratio:'1:1',quality:'preview'};
 const createGate=await api.preflightGate(h.ctx,h.config,{...h.exec,name:'video_prepare_image',arguments:create});
 assert.equal(createGate.kind,'ask');assert.match(createGate.reason,/单独计费/);assert.match(createGate.reason,/1K低分辨率预览/);
 assert.match(createGate.reason,/蓝底蜜瓜海报/);assert.match(createGate.displayReason.zh,/用户诉求摘要：蓝底蜜瓜海报/);
 const missingBase=await api.preflightGate(h.ctx,h.config,{...h.exec,name:'video_prepare_image',arguments:{operation:'edit_image',prompt:create.prompt,ratio:'1:1',quality:'preview'}});
 assert.equal(missingBase.kind,'deny');assert.match(missingBase.reason,/只能指定一个有效底图/);
 const original=await tool.execute(create,h.exec);
 assert.equal(original.reviewRequired,false);
 const edit={operation:'edit_image',image:original.imageUrl,prompt:'改成浅灰色背景，保留主体',ratio:'1:1',quality:'preview'};
 await assert.rejects(()=>tool.execute({...edit,image:'@newest:2'},h.exec),/文件路径或原图链接/);
 const result=await tool.execute(edit,h.exec);
 const [created,edited]=h.calls.filter(call=>call.url.endsWith('/tasks/doubao'));
 assert.equal(created.body.prompt,create.prompt);
 assert.equal(created.body.image,undefined);
 assert.equal(created.body.size,'1024x1024');
 assert.equal(edited.body.prompt,edit.prompt);
 assert.equal(edited.body.size,'1024x1024');
 assert.deepEqual(edited.body.image,[original.imageUrl]);
 assert.equal(result.reviewRequired,false);
 await tool.execute({operation:edit.operation,taskId:result.taskId},h.exec);
 assert.equal(h.images,2);
 assert.equal(h.videos,0);
}));

test('image fee approval shows a short user-request summary while Seedream receives the full prompt',()=>fixture(async h=>{
 const tool=api.prepareImageTool(h.config);
 const prompt='商业农产品产品图，写实风格。主体为甘肃民勤金红宝甜瓜：完整瓜与切瓣对照，沙色台面右侧留白，暖色侧逆光，无文字。'.repeat(8);
 const approvalSummary='民勤金红宝甜瓜横版商品图，展示整瓜和切面，右侧留白，无文字。';
 const args={operation:'create_image',prompt,approvalSummary,ratio:'16:9',quality:'preview'};
 const gate=await api.preflightGate(h.ctx,h.config,{...h.exec,name:'video_prepare_image',arguments:args});
 assert.equal(gate.kind,'ask');
 assert.match(gate.displayReason.zh,/用户诉求摘要：民勤金红宝甜瓜横版商品图/);
 assert.ok(gate.displayReason.zh.length < 220, 'approval text should stay concise');
 assert.doesNotMatch(gate.displayReason.zh,/细腻网纹|45度俯拍/);
 const summaryLine=gate.displayReason.zh.split('\n').find(line=>line.startsWith('用户诉求摘要：'));
 assert.ok(Array.from(summaryLine.slice('用户诉求摘要：'.length)).length<=60);
 const fallback=await api.preflightGate(h.ctx,h.config,{...h.exec,name:'video_prepare_image',arguments:{operation:'create_image',prompt:'蜜瓜海报，'.repeat(100),ratio:'16:9',quality:'preview'}});
 const fallbackLine=fallback.displayReason.zh.split('\n').find(line=>line.startsWith('用户诉求摘要：'));
 assert.ok(Array.from(fallbackLine.slice('用户诉求摘要：'.length)).length<=60);
 await tool.execute(args,h.exec);
 assert.equal(h.calls.find(call=>call.url.endsWith('/tasks/doubao')).body.prompt,prompt);
 assert.doesNotMatch(h.calls.find(call=>call.url.endsWith('/tasks/doubao')).body.prompt,/用户诉求摘要/);
}));

test('image tool keeps query, history, creation, and edit intents mutually exclusive',()=>fixture(async h=>{
 const tool=api.prepareImageTool(h.config);
 const queryArgs={taskId:'already-submitted',operation:'edit_image',prompt:'new paid prompt'};
 const queryGate=await api.preflightGate(h.ctx,h.config,{...h.exec,name:'video_prepare_image',arguments:queryArgs});
 assert.equal(queryGate.kind,'deny');assert.match(queryGate.reason,/不能同时携带新建、编辑/);
 await assert.rejects(()=>tool.execute(queryArgs,h.exec),/不能同时携带新建、编辑/);
 const mixedHistory={operation:'list_history',prompt:'make a new image'};
 const historyGate=await api.preflightGate(h.ctx,h.config,{...h.exec,name:'video_prepare_image',arguments:mixedHistory});
 assert.equal(historyGate.kind,'deny');assert.match(historyGate.reason,/不能与生成、编辑或任务参数混用/);
 await assert.rejects(()=>tool.execute(mixedHistory,h.exec),/不能同时传入生成、编辑或任务参数/);
 const createWithBase={operation:'create_image',prompt:'new image',image:'https://example.com/base.png',ratio:'1:1'};
 const createGate=await api.preflightGate(h.ctx,h.config,{...h.exec,name:'video_prepare_image',arguments:createWithBase});
 assert.equal(createGate.kind,'deny');assert.match(createGate.reason,/不能携带编辑底图/);
}));

test('same-session image versions persist lineage and an explicitly selected older task remains the edit base',()=>fixture(async h=>{
 const tool=api.prepareImageTool(h.config);
 const first=await tool.execute({operation:'create_image',prompt:'第一版人物，保留红色围巾',ratio:'1:1',quality:'preview'},h.exec);
 const second=await tool.execute({operation:'edit_image',image:first.imageUrl,prompt:'第二版：只把背景换成胡同',ratio:'1:1',quality:'preview'},h.exec);
 assert.equal(second.parentTaskId,first.taskId);
 const selectedArgs={operation:'edit_image',sourceTaskId:first.taskId,prompt:'回到第一版，只改成9:16构图',ratio:'9:16',quality:'preview'};
 const approval=await api.preflightGate(h.ctx,h.config,{...h.exec,name:'video_prepare_image',arguments:selectedArgs});
 assert.equal(approval.kind,'ask');assert.match(approval.displayReason.zh,new RegExp(`修改历史图片版本：taskId=${first.taskId}`));
 const resumedTool=api.prepareImageTool(h.config); // 重建工具实例，验证重启后从本地会话索引恢复历史版本。
 const third=await resumedTool.execute({operation:'edit_image',sourceTaskId:first.taskId,prompt:'回到第一版，只改成9:16构图',ratio:'9:16',quality:'preview'},h.exec);
 assert.equal(third.parentTaskId,first.taskId);
 const posts=h.calls.filter(call=>call.url.endsWith('/tasks/doubao'));
 assert.deepEqual(posts[1].body.image,[first.imageUrl]);
 assert.deepEqual(posts[2].body.image,[first.imageUrl]);
 assert.equal(posts[2].body.size,'800x1424');
 const sessionKey=createHash('sha256').update('image-history-test-session').digest('hex');
 const history=JSON.parse(await readFile(path.join(h.dir,'state','metaontic-video','image-sessions',`${sessionKey}.json`),'utf8'));
 assert.equal(history.version,1);assert.equal(history.images.length,3);
 assert.equal(history.images[1].parentTaskId,first.taskId);
 assert.equal(history.images[2].parentTaskId,first.taskId);
 assert.match(history.images[0].prompt,/保留红色围巾/);
 const count=h.calls.filter(call=>call.url.endsWith('/tasks/doubao')).length;
 const gate=await api.preflightGate(h.ctx,h.config,{...h.exec,name:'video_prepare_image',arguments:{operation:'list_history'}});
 assert.deepEqual(gate,{kind:'allow'});
 const versions=await resumedTool.execute({operation:'list_history'},h.exec);
 assert.equal(versions.versions.length,3);assert.equal(versions.versions[0].taskId,third.taskId);
 assert.equal(versions.versions[2].taskId,first.taskId);
 assert.equal(h.calls.filter(call=>call.url.endsWith('/tasks/doubao')).length,count);
}));

test('historical image selection is session-scoped and cannot use failed or unknown tasks',()=>fixture(async h=>{
 const image=await api.prepareImageTool(h.config).execute({operation:'create_image',prompt:'本会话图',ratio:'1:1',quality:'preview'},h.exec);
 const otherSession={...h.exec,agent:{session:{id:'different-image-history-session'}}};
 const tool=api.prepareImageTool(h.config);
 await assert.rejects(()=>tool.execute({operation:'edit_image',sourceTaskId:image.taskId,prompt:'改背景',ratio:'1:1',quality:'preview'},otherSession),/当前会话找不到/);
 assert.equal(h.calls.filter(call=>call.url.endsWith('/tasks/doubao')).length,1);
}));

test('history indexing failure preserves the successful image result and does not overwrite damaged history',()=>fixture(async h=>{
 const sessionKey=createHash('sha256').update('image-history-test-session').digest('hex');
 const historyPath=path.join(h.dir,'state','metaontic-video','image-sessions',`${sessionKey}.json`);
 await mkdir(path.dirname(historyPath),{recursive:true});
 await writeFile(historyPath,'damaged-history');
 const result=await api.prepareImageTool(h.config).execute({operation:'create_image',prompt:'本次图片仍可交付',ratio:'1:1',quality:'preview'},h.exec);
 assert.equal(h.images,1);assert.match(result.contextWarning,/本次图片已生成/);
 assert.equal(await readFile(historyPath,'utf8'),'damaged-history');
}));

test('generated chat images are saved once under the local output images directory',()=>fixture(async h=>{
 const originalFetch=globalThis.fetch;
 const png=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);
 let imageDownloads=0;
 globalThis.fetch=async(url,options)=>{
  if(String(url).startsWith('https://example.com/cartoon-')) {
   imageDownloads++;
   return new Response(png,{headers:{'content-type':'image/png','content-length':String(png.length)}});
  }
  return originalFetch(url,options);
 };
 try {
  const tool=api.prepareImageTool(h.config,{},async()=>h.dir);
  const result=await tool.execute({operation:'create_image',prompt:'蓝底蜜瓜海报',ratio:'1:1',quality:'preview'},h.exec);
  assert.equal(path.dirname(result.localPath),path.join(h.dir,'images'));
  assert.match(path.basename(result.localPath),/^image-[a-f0-9]{24}\.png$/);
  assert.deepEqual(await readFile(result.localPath),png);
  const queried=await tool.execute({taskId:result.taskId},h.exec);
  assert.equal(queried.localPath,result.localPath);
  assert.equal(imageDownloads,1);
 } finally { globalThis.fetch=originalFetch; }
}));

test('standalone image edits default to 1K preview and approval asks for preview first',()=>fixture(async h=>{
 const tool=api.prepareImageTool(h.config);
 const image='https://example.com/original.png';
 const args={operation:'edit_image',image,prompt:'替换背景并保留主体',ratio:'4:3'};
 const gate=await api.preflightGate(h.ctx,h.config,{...h.exec,name:'video_prepare_image',arguments:args});
 assert.equal(gate.kind,'ask');
 assert.match(gate.reason,/1K低分辨率预览/);
 assert.match(gate.reason,/替换背景并保留主体/);
 assert.match(gate.displayReason.zh,/修改1张图片（约1K预览，4:3）/);
 assert.match(gate.displayReason.zh,/修改原图：图片链接 example.com\/original.png/);
 assert.match(gate.displayReason.zh,/替换背景并保留主体/);
 assert.doesNotMatch(gate.displayReason.zh,/token=/);
 const result=await tool.execute(args,h.exec);
 assert.equal(result.quality,'preview');
 assert.equal(h.calls.find(call=>call.url.endsWith('/tasks/doubao')).body.size,'1152x864');
}));

test('missing image ratio offers common choices and is blocked before submission',()=>fixture(async h=>{
 const tool=api.prepareImageTool(h.config);
 const args={operation:'create_image',prompt:'设计一张简洁的科技品牌Logo',quality:'preview'};
 const gate=await api.preflightGate(h.ctx,h.config,{...h.exec,name:'video_prepare_image',arguments:args});
 assert.equal(gate.kind,'deny');
 assert.match(gate.reason,/1:1（方图）、16:9（横屏）、9:16（竖屏）/);
 assert.equal(h.calls.filter(call=>call.url.endsWith('/tasks/doubao')).length,0);
 await assert.rejects(()=>tool.execute(args,h.exec),/请先选择图片比例/);
 const invalid=await api.preflightGate(h.ctx,h.config,{...h.exec,name:'video_prepare_image',arguments:{...args,ratio:'5:7'}});
 assert.equal(invalid.kind,'deny');
 assert.match(invalid.reason,/图片比例无效/);
}));

test('image creator preview can be upgraded only by a separate explicit high-quality call at the same ratio and seed',()=>fixture(async h=>{
 const tool=api.prepareImageTool(h.config);
 const first=await tool.execute({operation:'create_image',prompt:'日落海岸，金色侧光',ratio:'16:9',quality:'preview'},h.exec);
 const preview=h.calls.find(call=>call.url.endsWith('/tasks/doubao'));
 assert.equal(preview.body.size,'1424x800');assert.equal(first.quality,'preview');assert.equal(first.ratio,'16:9');
 assert.equal(typeof first.seed,'number');
 const gate=await api.preflightGate(h.ctx,h.config,{...h.exec,name:'video_prepare_image',arguments:{operation:'create_image',ratio:'16:9',quality:'high'}});
 assert.equal(gate.kind,'ask');assert.match(gate.reason,/约2K/);
 const high=await tool.execute({operation:'create_image',prompt:'日落海岸，金色侧光',ratio:first.ratio,quality:'high',seed:first.seed},h.exec);
 const posts=h.calls.filter(call=>call.url.endsWith('/tasks/doubao'));
 assert.equal(posts.length,2);assert.equal(posts[1].body.size,'2816x1584');
 assert.equal(posts[1].body.prompt,posts[0].body.prompt);assert.equal(posts[1].body.seed,posts[0].body.seed);
 assert.equal(high.quality,'high');assert.equal(high.seed,first.seed);assert.equal(h.images,2);
}));

test('image ratios map to low and high sizes without changing their shape',()=>{
 assert.deepEqual(api.IMAGE_RATIOS,['1:1','4:3','3:2','16:9','3:4','2:3','9:16']);
 assert.equal(api.imageSize('4:3','preview'),'1152x864');assert.equal(api.imageSize('4:3','high'),'2368x1776');
 assert.equal(api.imageSize('9:16','preview'),'800x1424');assert.equal(api.imageSize('9:16','high'),'1584x2816');
});

test('图片查询鉴权失败保留阶段和状态，区分独立与共用密钥且不重新提交',async()=>fixture(async h=>{
 const methods=[];
 globalThis.fetch=async(_url,opts)=>{methods.push(opts.method || 'GET');return new Response('private-detail',{status:403});};
 for(const shared of [true,false]){
  h.config.imageUseVideoKey=shared;
  h.config.imageApiKey='image-secret';
  await assert.rejects(api.generateSeedreamImage(h.config,null,undefined,'existing'),error=>{
   assert.equal(error.code,'provider_auth');
   assert.equal(error.status,403);
   assert.equal(error.requestPhase,'query');
   assert.equal(error.taskId,'existing');
   assert.match(error.message,shared?/与视频共用/:/图片模型独立/);
   assert.doesNotMatch(error.message,/image-secret|private-detail/);
   return true;
  });
 }
 assert.deepEqual(methods,['GET','GET']);
}));

test('配置诊断区分不可用、独立和共用密钥，不泄露配置值',async()=>{
 const config={connectionMode:'metaontic',metaonticApiKey:'sk-****1234',imageUseVideoKey:false,imageApiKey:'Bearer',textApiKey:'private-text'};
 const tool=api.configTool(config,{});
 const read=()=>tool.execute({action:'get'});
 const view=await read();
 assert.equal(view.effective.apiKeySource,'missing');
 assert.equal(view.effective.imageApiKeySource,'missing');
 assert.equal(view.effective.textApiKeySource,'text');
 const output=tool.output.render({},view)[0].text;
 assert.match(output,/图片.*未配置或格式无效/);
 assert.match(output,/文本.*独立/);
 assert.doesNotMatch(JSON.stringify(view)+output,/private-text|1234|Bearer/);
 config.metaonticApiKey='private-video';
 config.imageUseVideoKey=true;
 const shared=await read();
 assert.equal(shared.effective.imageApiKeySource,'shared');
 assert.equal(shared.effective.textApiKeySource,'shared');
 config.connectionMode='volcengine';
 config.volcengineApiKey='private-direct';
 config.imageUseVideoKey=false;
 const direct=await read();
 assert.equal(direct.effective.textApiKeySource,'shared');
 assert.equal(direct.effective.imageApiKeySource,'unsupported');
});

test('角色图和转换缺风格时不先询问付费，不从角色类型猜测风格',()=>fixture(async h=>{
 const gate=args=>api.preflightGate(h.ctx,h.config,{...h.exec,name:'video_prepare_image',arguments:args});
 for(const operation of ['create_character','convert_reference']){
  const args={operation,subjectKind:'person',characterType:'stylized',prompt:'角色',style:'  '};
  const denied=await gate(args);
  assert.equal(denied.kind,'deny');
  assert.match(denied.reason,/style/);
  await assert.rejects(api.prepareImageTool(h.config).execute(args,h.exec),{diagnosticField:'style'});
 }
 assert.equal((await gate({operation:'create_character',subjectKind:'person',style:'水彩'})).kind,'deny');
 assert.equal(h.calls.length,0);
}));

test('media_submission only unlocks an uncertain record after explicit confirmation with taskId omitted',()=>fixture(async h=>{
 const tool=h.tools.get('media_submission');
 globalThis.fetch=async()=>{throw Error('offline');};
 const err=await api.guardedSubmit(h.config,'/tasks',h.body).catch(e=>e);
 assert.equal(err.code,'submission_unknown');
 const args={action:'reconcile',submissionId:err.submissionId};
 await assert.rejects(tool.execute(args),{code:'TOOL_INPUT_INVALID'});
 await assert.rejects(tool.execute({...args,taskId:'',confirmedNotCreated:true}),{code:'TOOL_INPUT_INVALID'});
 assert.equal((await tool.execute({...args,confirmedNotCreated:true})).status,'unlocked');
}));

test('late completion of a prior task cannot release a newer claim',()=>fixture(async h=>{
 let posts=0;
 globalThis.fetch=async()=>Response.json({task_id:'run-'+(++posts)});
 const args=[h.config,'/tasks',h.body];
 assert.equal((await api.guardedSubmit(...args)).task_id,'run-1');
 await api.finishSubmission(...args,'run-1');
 assert.equal((await api.guardedSubmit(...args)).task_id,'run-2');
 await Promise.all([api.finishSubmission(...args,'run-1'),api.finishKnownTask(h.config,'run-1')]);
 assert.equal((await api.guardedSubmit(...args)).task_id,'run-2');
 assert.equal(posts,2);
}));

test('a pending channel lookup excludes simultaneous unlock and new submissions',()=>fixture(async h=>{
 const args=[h.config,'/tasks',h.body];
 globalThis.fetch=async()=>{throw Error('offline');};
 const {submissionId}=await api.guardedSubmit(...args).catch(e=>e);
 const started=Promise.withResolvers(), response=Promise.withResolvers();
 globalThis.fetch=async()=>{started.resolve();return response.promise;};
 const link=api.reconcileSubmission(h.config,submissionId,'original',false);
 await started.promise;
 try {
  await assert.rejects(api.reconcileSubmission(h.config,submissionId,undefined,true),{code:'submission_unknown'});
  await assert.rejects(api.guardedSubmit(...args),{code:'submission_unknown'});
 } finally {
  response.resolve(Response.json({data:{id:'original',status:'running'}}));
 }
 assert.equal((await link).status,'linked');
 assert.equal((await api.guardedSubmit(...args)).task_id,'original');
}));

test('process exit during POST releases only the dead lock, never the submission claim',()=>fixture(async h=>{
 const args=[h.config,'/tasks',{model:'interrupted'}];
 const child=spawnSync(process.execPath,['--input-type=module','-e',`
   import {guardedSubmit} from ${JSON.stringify(pathToFileURL(path.join(temp,'plugin.mjs')).href)};
   globalThis.fetch=async()=>process.exit(33);
   await guardedSubmit(...${JSON.stringify(args)});
 `],{encoding:'utf8',timeout:10000});
 assert.equal(child.status,33,child.stderr);
 await assert.rejects(api.guardedSubmit(...args),{code:'submission_unknown'});
 assert.equal(h.calls.length,0);
}));

test('a canvas claim cannot be reused by an unscoped tool or another node',()=>fixture(async h=>{
 const args=[h.config,'/tasks',{model:'scoped'},undefined];
 let posts=0;
 globalThis.fetch=async()=>Response.json({task_id:'owned-'+(++posts)});
 await api.guardedSubmit(...args,'canvas-node');
 await assert.rejects(api.guardedSubmit(...args),{code:'submission_unknown'});
 await assert.rejects(api.guardedSubmit(...args,'another-node'),{code:'submission_unknown'});
 assert.equal((await api.guardedSubmit(...args,'canvas-node')).task_id,'owned-1');
 assert.equal(posts,1);
}));

test('reconciliation rejects conflicting explicit IDs while allowing separate request IDs',()=>fixture(async h=>{
 globalThis.fetch=async()=>{throw Error('offline');};
 const {submissionId}=await api.guardedSubmit(h.config,'/tasks',{model:'conflict'}).catch(e=>e);
 const link=()=>api.reconcileSubmission(h.config,submissionId,'paid',false);
 for(const result of [
  {task_id:'paid',data:{taskId:'other'}},
  {id:'paid',data:{task_id:123},status:'running'},
  {result:{task:{id:123}},status:'running'},
 ]) {
  globalThis.fetch=async()=>Response.json(result);
  await assert.rejects(link(),{code:'provider_bad_response'});
 }
 globalThis.fetch=async()=>Response.json({id:'trace',data:{task_id:'paid',status:'running'}});
 assert.equal((await link()).status,'linked');
}));

test('图片下载超时只重试取件，连续超时保留原编号并停止，用户可用原任务恢复',()=>fixture(async h=>{
 const relay=globalThis.fetch;
 let downloads=0;
 const png=Buffer.from('89504e470d0a1a0a00000000','hex');
 globalThis.fetch=async(url,opts)=>{
  if(!String(url).startsWith('https://example.com/cartoon-'))return relay(url,opts);
  downloads++;
  if(downloads<=2)throw new DOMException('private error','TimeoutError');
  return new Response(png);
 };
 const tool=api.prepareImageTool(h.config,{},async()=>h.dir);
 const args={operation:'create_image',prompt:'民勤羊肉海报',ratio:'16:9',quality:'preview'};
 const result=await tool.execute(args,h.exec);
 assert.equal(downloads,2);
 assert.equal(h.images,1);
 assert.equal(result.localPath,undefined);
 const message=tool.output.render(args,result)[0].text;
 assert.match(message,/下载图片超时/);
 assert.ok(message.includes(JSON.stringify({taskId:result.taskId})));
 assert.doesNotMatch(message,/private error|https:|请在正文展示|\[下载图片\]/);
 const query={taskId:result.taskId};
 const restored=await tool.execute(query,h.exec);
 assert.deepEqual(await readFile(restored.localPath),png);
 assert.equal(h.images,1);
 const links=tool.output.render(query,restored)[0].text;
 assert.match(links,/!\[图片预览\]/);
 assert.match(links,/\[下载图片\]/);
 assert.doesNotMatch(links,/https:/);
}));

test('旧图片地址失效只刷新原任务附件，下载成功后复用本地文件',()=>fixture(async h=>{
 const relay=globalThis.fetch;
 let reads=0;
 globalThis.fetch=async(url,opts)=>{
  if(String(url).endsWith('/artifacts') && ++reads===2) {
   assert.equal(opts.method,'GET');
   return Response.json({artifacts:[{type:'image',content_url:'https://example.com/fresh.png'}]});
  }
  if(String(url).includes('/cartoon-'))return new Response(null,{status:404});
  if(String(url).endsWith('/fresh.png'))return new Response(Buffer.from('89504e470d0a1a0a','hex'));
  return relay(url,opts);
 };
 const tool=api.prepareImageTool(h.config,{},async()=>h.dir);
 const result=await tool.execute({operation:'create_image',prompt:'羊肉海报',ratio:'16:9'},h.exec);
 assert.ok(result.localPath,result.localSaveError);
 assert.equal(reads,2);
 assert.equal(h.images,1);
}));

test('取消图片下载不重试、不重复生成、不暴露上游错误',()=>fixture(async h=>{
 const relay=globalThis.fetch;
 const controller=new AbortController();
 let downloads=0;
 globalThis.fetch=async(url,opts)=>{
  if(!String(url).includes('/cartoon-'))return relay(url,opts);
  downloads++;
  controller.abort();
  throw new TypeError('private');
 };
 const tool=api.prepareImageTool(h.config,{},async()=>h.dir);
 const result=await tool.execute({operation:'create_image',prompt:'羊肉海报',ratio:'16:9'},{...h.exec,signal:controller.signal});
 assert.match(result.localSaveError,/取消/);
 assert.equal(downloads,1);
 assert.equal(h.images,1);
}));
