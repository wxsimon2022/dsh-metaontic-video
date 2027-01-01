// node --test tests/canvas-video.test.mjs
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

const home=await mkdtemp(join(tmpdir(),'canvas-video-'));
const previousHome=process.env.DSH_HOME;
const originalFetch=globalThis.fetch;
process.env.DSH_HOME=home;
const posts=[];
const frameBytes=url=>Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.from(url)]);
const inlineFrame=ref=>'data:image/png;base64,'+frameBytes(ref.url).toString('base64');
let interrupt=false;
const planningCalls=[];
let planningReply;
globalThis.fetch=async (url,options={})=>{
  assert.equal(new URL(url).hostname,'mock.invalid');
  if (new URL(url).pathname==='/v1/chat/completions') {
    planningCalls.push(JSON.parse(options.body));
    return Response.json({choices:[{message:{content:JSON.stringify(planningReply)},finish_reason:'stop'}]});
  }
  if (options.method==='POST') {
    posts.push(JSON.parse(options.body));
    return Response.json({data:{task_id:'task-'+posts.length}});
  }
  if (new URL(url).pathname.endsWith('/models')) return Response.json({data:[{id:IMAGE_MODEL}]});
  if (new URL(url).pathname.endsWith('/artifacts')) return Response.json({artifacts:[{type:'image',content_url:'https://mock.invalid/result.png'}]});
  if (url.endsWith('.png')) return new Response(frameBytes(url));
  if (new URL(url).pathname==='/video.mp4') return new Response('test-video');
  if (interrupt) return Response.json({error:'not found'},{status:400});
  return Response.json({status:'succeeded',content:{video_url:'https://mock.invalid/video.mp4'}});
};
after(async()=>{
  if (previousHome===undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME=previousHome;
  globalThis.fetch=originalFetch;
  await rm(home,{recursive:true,force:true});
});

// Bundle the actual compiler, estimate, storage, relay and checkpoint code. No credentials or network.
const outfile=join(home,'test.mjs');
await build({
  stdin:{contents:`
    export * from './src/businesses/canvas/video-generation.ts';
    export * from './src/businesses/canvas/video-flow.ts';
    export { moveShot } from './src/businesses/canvas/workflow.ts';
    export * from './src/businesses/canvas/graph-history.ts';
    export * from './src/businesses/canvas/image-connections.ts';
    export { createCanvasImageService } from './src/businesses/canvas/image-generation.ts';
    export { DATA_DIR, VIDEO_MODEL, IMAGE_MODEL } from './src/shared/constants/plugin.ts';
  `,resolveDir:process.cwd()},
  platform:'node',format:'esm',bundle:true,outfile,
  plugins:[{name:'mock-host',setup(b){
    b.onResolve({filter:/^@deepseek-ai\/schemastery$/},()=>({path:'schema',namespace:'mock'}));
    b.onResolve({filter:/\/installation\/update-policy\.js$/},()=>({path:'version',namespace:'mock'}));
    b.onLoad({filter:/.*/,namespace:'mock'},({path})=>({contents:path==='version'
      ? 'export const createVersionGuard=()=>async()=>{};'
      : 'const z=new Proxy(()=>z,{get:()=>z});export default z;'}));
  }}],
});
const { createCanvasImageService,IMAGE_MODEL,createCanvasVideoService,videoConfig,videoDefaults,connectionError,restoreGraph,
  applyVideoRun,duplicateSelection,videoEdges,connectedClips,moveShot,taskLocked,DATA_DIR,VIDEO_MODEL }=await import(pathToFileURL(outfile));
const settings={metaonticApiKey:'test-only',model:VIDEO_MODEL,connectionMode:'metaontic',baseUrl:'https://mock.invalid'};
const input={...videoDefaults(VIDEO_MODEL),prompt:'海浪缓缓拍打岸边，固定镜头。',images:[]};
const service=createCanvasVideoService({},settings);
after(()=>service.dispose());
async function call(action,fields={},api=service) {
  const response=await api.fetch(new Request('https://canvas.invalid/api',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action,...fields})}));
  const result=await response.json();
  assert.ok(!JSON.stringify(result).includes(settings.metaonticApiKey));
  return {...result,status:response.status};
}
async function finish(id,api=service) {
  for(let n=0;n<100;n++) {
    const value=await call('status',{id},api);
    if (value.state!=='running') return value;
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  throw Error('task did not settle');
}
const dir=join(home,'state',DATA_DIR);
async function source() {
  const runId=randomUUID();
  const image={name:'frame',runId,url:'https://mock.invalid/'+runId+'.png'};
  await mkdir(join(dir,'canvas-images'),{recursive:true});
  await writeFile(join(dir,'canvas-images',runId+'.json'),JSON.stringify({state:'complete',image}));
  return image;
}

test('preflight is free, cancellation and replay do not submit, simultaneous confirmations submit once',async()=>{
  const offer=await call('prepare',{config:input});
  assert.equal(offer.status,200,JSON.stringify(offer));
  assert.ok(offer.cny>0);
  assert.equal(posts.length,0);
  await call('cancel',{id:offer.id});
  assert.equal((await call('submit',{id:offer.id,confirmed:true})).status,409);
  const {id}=await call('prepare',{config:input});
  assert.equal((await call('submit',{id})).status,400);
  const responses=await Promise.all([1,2].map(()=>call('submit',{id,confirmed:true})));
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
  const run=await finish(id);
  assert.equal(run.state,'complete',JSON.stringify(run));
  assert.equal(posts.length,1);
  const saved=await call('download',{id,url:'https://ignored.invalid/a.mp4'});
  assert.equal(saved.status,200);
  assert.equal(await readFile(saved.localPath,'utf8'),'test-video');
  assert.equal(posts[0].generate_audio,true);
  assert.equal(posts[0].content.length,1);
  assert.ok(!(await readFile(join(dir,'canvas-videos',id+'.json'),'utf8')).includes(settings.metaonticApiKey));
});

test('first/last and reference ordering survive actual Seedance body compilation',async()=>{
  const a=await source(),b=await source();
  for(const roles of [['first'],['first','last'],['references','references']]) {
    const images=roles.map((role,n)=>({role,image:[a,b][n]}));
    const offer=await call('prepare',{config:{...input,images,generateAudio:false}});
    assert.equal(offer.status,200,JSON.stringify(offer));
    await call('submit',{id:offer.id,confirmed:true});
    assert.equal((await finish(offer.id)).state,'complete');
    const body=posts.at(-1);
    assert.equal(offer.compiledPrompt,body.content[0].text);
    assert.ok(offer.compiledPrompt.includes(input.prompt));
    assert.doesNotMatch(offer.compiledPrompt,/https:/);
    assert.equal(body.generate_audio,false);
    assert.deepEqual(body.content.slice(1).map(item=>item.role),roles.map(role=>role==='references'?'reference_image':role+'_frame'));
    assert.deepEqual(body.content.slice(1).map(item=>item.image_url.url),images.map(item=>inlineFrame(item.image)));
  }
});

test('invalid input, unsupported model and client-supplied file paths never reach submission',async()=>{
  const before=posts.length;
  const image=await source();
  for(const fields of [{duration:99},{resolution:'4k'},{model:'bad'},{images:[{role:'last',image}]},
    {images:[{role:'first',image},{role:'references',image}]},{images:[{role:'first',image:{url:'/tmp/example'}}]},
    {images:[{role:'first',image:{...image,url:'https://mock.invalid/changed'}}]}]) {
    assert.equal((await call('prepare',{config:{...input,...fields}})).status,400);
  }
  assert.equal(posts.length,before);
});

test('interrupted task resumes after restart without another POST',async t=>{
  const before=posts.length;
  interrupt=true;
  t.after(()=>{interrupt=false;});
  const {id}=await call('prepare',{config:{...input,prompt:'轻风吹过草甸。'}});
  await call('submit',{id,confirmed:true});
  const original=await finish(id);
  assert.equal(original.state,'unknown');
  interrupt=false;
  const reopened=createCanvasVideoService({},settings);
  t.after(()=>reopened.dispose());
  await call('resume',{id},reopened);
  const run=await finish(id,reopened);
  assert.equal(run.taskId,original.taskId);
  assert.equal(run.state,'complete');
  assert.equal(posts.length,before+1);
});

test('connected text and images, branch duplication, version isolation and pending undo',()=>{
  const video={id:'video',type:'video-generation',position:{x:500,y:0},selected:true,data:{video:input}};
  const prompt={id:'text',type:'prompt',position:{x:0,y:0},selected:true,data:{text:'日落'}};
  const image={id:'asset',type:'image-asset',data:{asset:{name:'image',url:'image'}}};
  const project={nodes:[prompt,image,video],edges:[
    {id:'a',source:'text',target:'video',targetHandle:'prompt'},{id:'b',source:'asset',target:'video',targetHandle:'first'}]};
  const config=videoConfig(project,'video');
  assert.equal(config.prompt,'日落\n\n'+input.prompt);
  assert.equal(config.images[0].role,'first');
  assert.ok(connectionError(project,{source:'asset',target:'video',targetHandle:'references'},[]));
  video.data.videoPending={id:'v1',config};
  assert.equal(restoreGraph(project,project,{nodes:[],edges:[]}),null);
  const copy=duplicateSelection(project);
  assert.equal(copy.nodes.at(-1).data.videoPending,undefined);
  assert.equal(copy.edges.at(-2).source,copy.nodes.at(-2).id);
  assert.equal(copy.edges.at(-1).source,'asset');
  const done={id:'v1',state:'complete',url:'clip',taskId:'task',completedAt:'date'};
  const data=applyVideoRun(video.data,done);
  assert.equal(data.clips.length,1);
  assert.equal(applyVideoRun(data,done),data);
  assert.equal(applyVideoRun({...data,videoPending:{id:'v2',config}},done).videoPending.id,'v2');
});

test('approval disabled or changed connection cancels the prepared operation',async t=>{
  const live={...settings};
  const policy={policy:'never'};
  const guarded=createCanvasVideoService({get:()=>({config:policy})},live);
  t.after(()=>guarded.dispose());
  const before=posts.length;
  assert.equal((await call('prepare',{config:input},guarded)).status,403);
  policy.policy='ask';
  const {id}=await call('prepare',{config:input},guarded);
  live.metaonticApiKey='different-key';
  const outcome=await call('submit',{id,confirmed:true},guarded);
  assert.equal(outcome.status,409);
  assert.equal(outcome.rejected,true);
  assert.equal(posts.length,before);
});

test('cuts pin accepted versions, follow ancestry, reorder and reject circular extensions',()=>{
  const a={id:randomUUID(),config:input};
  const b={id:randomUUID(),config:{...input,previousId:a.id}};
  const graph={nodes:[
    {id:'a',type:'video-extend',data:{video:input,clips:[a]}},
    {id:'b',type:'video-extend',data:{video:input,clips:[b]}},
  ],edges:[]};
  graph.edges=videoEdges(graph,'a','b',false);
  graph.nodes[0].data.clips.unshift({...a,id:randomUUID()});
  assert.equal(videoConfig(graph,'b').previousId,a.id);
  assert.match(connectionError(graph,{source:'b',target:'a',targetHandle:'previous'},[]),/循环/);
  graph.edges.push(...videoEdges(graph,'b','cut',true));
  const order=g=>connectedClips(g,'cut').map(item=>item.clip.id);
  assert.deepEqual(order(graph),[a.id,b.id]);
  assert.deepEqual(order(moveShot(graph,graph.edges.at(-1).id,-1)),[b.id,a.id]);
  assert.ok(taskLocked({exportRun:{state:'running'}}));
});

test('extension measures input before approval and local export preserves order and mixed audio',async t=>{
  for (const binary of ['ffmpeg','ffprobe']) {
    try { execFileSync(binary,['-version']); } catch { return t.skip(binary+' unavailable'); }
  }
  const folder=join(home,DATA_DIR,'videos');
  await mkdir(folder,{recursive:true});
  async function generate(config,color,size,audio) {
    const offer=await call('prepare',{config});
    assert.equal(offer.status,200,JSON.stringify(offer));
    if (config.previousId) assert.equal(offer.inputSeconds,4);
    const {id}=offer;
    await call('submit',{id,confirmed:true});
    assert.equal((await finish(id)).state,'complete');
    assert.equal(offer.compiledPrompt,posts.at(-1).content[0].text);
    if (config.previousId) assert.match(offer.compiledPrompt,/向后延长视频1/);
    execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color='+color+':s='+size+':r=24',
      ...(audio?['-f','lavfi','-i','anullsrc=r=48000:cl=stereo']:[]),
      '-t','4','-c:v','libx264','-threads','1',join(folder,'canvas-'+id+'.mp4')]);
    return id;
  }
  const first=await generate({...input,prompt:'第一段'},'red','320x180',false);
  const before=posts.length;
  const config={...input,prompt:'镜头继续向前推进',previousId:first};
  assert.equal((await call('prepare',{config:{...config,images:[{role:'first',image:await source()}]}})).status,400);
  assert.equal((await call('prepare',{config:{...config,previousId:randomUUID()}})).status,400);
  const second=await generate(config,'blue','180x320',true);
  assert.ok(posts.at(-1).content.some(part=>part.role==='reference_video'));
  const id=randomUUID();
  assert.equal((await call('export',{id,clips:[first,'../../bad']})).status,400);
  let job=await call('export',{id,clips:[first,second]});
  assert.equal((await call('export',{id,clips:[second,first]})).status,409);
  for(let i=0;i<300 && job.state==='running';i++){
    await new Promise(resolve=>setTimeout(resolve,50));
    job=await call('export-status',{id});
  }
  assert.equal(job.state,'complete',JSON.stringify(job));
  assert.ok(Math.abs(job.seconds-8)<.2);
  const info=JSON.parse(execFileSync('ffprobe',['-v','error','-of','json','-show_streams',job.localPath]));
  assert.ok(info.streams.some(s=>s.codec_type==='audio'));
  const pixel=time=>execFileSync('ffmpeg',['-loglevel','error','-ss',time,'-i',job.localPath,
    '-vf','crop=2:2','-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','-']);
  assert.ok(pixel('1')[0]>200 && pixel('6')[2]>200);
  assert.equal((await call('export',{id,clips:[second,first]})).status,409);
  assert.equal(posts.length,before+1);
});

test('image confirmations bind the approved connection and respect policy changes',async t=>{
  const policy={policy:'ask'};
  const live={...settings,imageModel:IMAGE_MODEL};
  const api=createCanvasImageService({get:()=>({config:policy})},live);
  t.after(()=>api.dispose());
  const config={model:IMAGE_MODEL,prompt:'山野',quality:'preview',ratio:'1:1'};
  const before=posts.length;
  const first=await call('prepare',{config},api);
  assert.equal(first.status,200,JSON.stringify(first));
  live.metaonticApiKey='rotated';
  const changed=await call('submit',{id:first.id,confirmed:true},api);
  assert.equal(changed.status,409);
  assert.equal(changed.rejected,true);
  const next=await call('prepare',{config},api);
  policy.policy='never';
  assert.equal((await call('submit',{id:next.id,confirmed:true},api)).status,403);
  assert.equal((await call('prepare',{config},api)).status,403);
  policy.policy='ask';
  assert.equal((await call('submit',{id:next.id,confirmed:true},api)).status,409);
  assert.equal(posts.length,before);
});

test('concurrent image confirmations and late replays retain the original recovery handle',async t=>{
  const policy={policy:'ask'};
  const api=createCanvasImageService({get:()=>({config:policy})},{...settings,imageModel:IMAGE_MODEL});
  t.after(()=>api.dispose());
  const config={model:IMAGE_MODEL,prompt:'月光下的沙漠',quality:'preview',ratio:'1:1'};
  const before=posts.length;
  const {id}=await call('prepare',{config},api);
  const confirm=()=>call('submit',{id,confirmed:true},api);
  const responses=await Promise.all([confirm(),confirm(),confirm()]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,409,409]);
  assert.ok(responses.every(r=>!r.rejected));
  assert.equal((await finish(id,api)).state,'complete');
  policy.policy='never';
  const replay=await confirm();
  assert.equal(replay.status,409);
  assert.ok(!replay.rejected);
  assert.equal((await call('resume',{id},api)).image.runId,id);
  assert.equal(posts.length,before+1);
});

test('video policy changes reject unused offers but preserve accepted task recovery',async t=>{
  const policy={policy:'ask'};
  const api=createCanvasVideoService({get:()=>({config:policy})},settings);
  t.after(()=>api.dispose());
  const config={...input,prompt:'湖面远景'};
  const {id}=await call('prepare',{config},api);
  const unused=await call('prepare',{config},api);
  const before=posts.length;
  assert.equal((await call('submit',{id,confirmed:true},api)).status,200);
  policy.policy='never';
  const replay=await call('submit',{id,confirmed:true},api);
  assert.equal(replay.status,409);
  assert.ok(!replay.rejected);
  const denied=await call('submit',{id:unused.id,confirmed:true},api);
  assert.equal(denied.status,403);
  assert.equal(denied.rejected,true);
  assert.equal((await finish(id,api)).state,'complete');
  assert.equal(posts.length,before+1);
});

test('AI planning consumes one confirmation, forwards only the brief and never submits media',async()=>{
  const before=posts.length;
  const count=planningCalls.length;
  const {id,model}=await call('plan-info');
  assert.ok(id && model);
  assert.equal(planningCalls.length,count);
  const brief={idea:'民勤白兰瓜',mode:'auto',ratio:'auto',count:0,workspace:'PRIVATE'};
  planningReply={title:'从沙漠到瓜田',style:'纪实',mode:'story',ratio:'16:9',
    shots:[{frame:'瓜田',motion:'俯拍',path:'PRIVATE'}],nodes:['PRIVATE']};
  assert.equal((await call('plan-submit',{id,brief})).status,409);
  const replies=await Promise.all([1,2].map(()=>call('plan-submit',{id,brief,confirmed:true})));
  assert.deepEqual(replies.map(r=>r.status).sort(),[200,409]);
  assert.equal(replies.find(r=>r.plan).plan.shots[0].motion,'俯拍');
  assert.doesNotMatch(JSON.stringify(replies),/PRIVATE/);
  assert.equal(planningCalls.length,count+1);
  assert.equal(planningCalls.at(-1).model,model);
  assert.doesNotMatch(JSON.stringify(planningCalls.at(-1)),/PRIVATE/);
  assert.equal(posts.length,before);
});

test('AI planning refuses changed credentials, blocked policy and invalid or mismatched plans',async t=>{
  const policy={policy:'ask'};
  const live={...settings};
  const api=createCanvasVideoService({get:()=>({config:policy})},live);
  t.after(()=>api.dispose());
  const count=planningCalls.length;
  const brief={idea:'沙漠',mode:'story',ratio:'9:16',count:3};
  const ticket=async()=> (await call('plan-info',{},api)).id;
  const submit=(id,value=brief)=>call('plan-submit',{id,brief:value,confirmed:true},api);
  const old=await ticket();
  live.metaonticApiKey='rotated';
  assert.equal((await submit(old)).status,409);
  const unused=await ticket();
  policy.policy='never';
  assert.equal((await submit(unused)).status,403);
  assert.equal((await call('plan-info',{},api)).status,403);
  policy.policy='ask';
  assert.equal((await submit(await ticket(),{...brief,count:100})).status,400);
  assert.equal(planningCalls.length,count);
  planningReply={title:'荒漠',mode:'story',ratio:'16:9',style:'纪实',shots:[{frame:'沙丘',motion:'横移'}]};
  assert.equal((await submit(await ticket())).status,422);
  planningReply='invalid';
  assert.equal((await submit(await ticket())).status,422);
  assert.equal(planningCalls.length,count+2);
});

test('planner uses the independent text connection and invalidates its approval on key rotation',async t=>{
  const live={...settings,imageUseVideoKey:false,textApiKey:''};
  const api=createCanvasVideoService({},live);
  t.after(()=>api.dispose());
  const before=planningCalls.length;
  assert.equal((await call('plan-info',{},api)).status,400);
  live.textApiKey='text-only';
  const {id}=await call('plan-info',{},api);
  assert.ok(id);
  live.textApiKey='changed';
  const brief={idea:'一张主视觉',mode:'image',ratio:'16:9',count:0};
  assert.equal((await call('plan-submit',{id,brief,confirmed:true},api)).status,409);
  assert.equal(planningCalls.length,before);
});

test('canvas resolves every cast image from trusted records, checks limits and preserves provider order',async t=>{
  const api=createCanvasImageService({get:()=>({config:{policy:'ask'}})},{...settings,imageModel:IMAGE_MODEL});
  t.after(()=>api.dispose());
  const refs=await Promise.all([source(),source(),source()]);
  const config={model:IMAGE_MODEL,prompt:'双人同框',quality:'preview',ratio:'9:16',reference:refs[0],
    castImages:refs.slice(1).map(r=>({...r,url:'https://ignored.invalid/untrusted.png'}))};
  const before=posts.length;
  for (const castImages of [[{url:refs[0].url}],Array(6).fill(refs[0]),'invalid']) {
    assert.equal((await call('prepare',{config:{...config,castImages}},api)).status,400);
  }
  const offer=await call('prepare',{config},api);
  assert.equal(offer.status,200);
  assert.equal(posts.length,before);
  await call('submit',{id:offer.id,confirmed:true},api);
  assert.equal((await finish(offer.id,api)).state,'complete');
  assert.deepEqual(posts.at(-1).image,refs.map(inlineFrame));
});

test('single shot polish scopes approval to one text request and omits workspace, assets and profile',async()=>{
  const before=posts.length;
  const count=planningCalls.length;
  const draft={prompt:'林夏：“等一下。”',mode:'first',duration:5,generateAudio:true,ratio:'9:16'};
  const brief={...draft,images:['PRIVATE'],workspace:'PRIVATE',character:{name:'PRIVATE'}};
  const {id}=await call('polish-info');
  assert.ok(id);
  assert.equal((await call('plan-submit',{id,brief,confirmed:true})).status,409);
  planningReply={prompt:'中景。林夏伸手拦住车门。\n林夏：“等一下。”',nodes:['PRIVATE']};
  const result=await Promise.all([1,2].map(()=>call('polish-submit',{id,brief,confirmed:true})));
  assert.deepEqual(result.map(r=>r.status).sort(),[200,409]);
  assert.equal(result.find(r=>r.prompt).prompt,planningReply.prompt);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
  assert.equal(planningCalls.length,count+1);
  const messages=planningCalls.at(-1).messages;
  assert.deepEqual(JSON.parse(messages.at(-1).content),draft);
  assert.match(messages[0].content,/方向|视线/);
  assert.equal(posts.length,before);
});

test('polish rejects invalid specs, absent confirmation and rewritten or reordered dialogue',async()=>{
  const brief={prompt:'甲：“我回来了。”\n乙：“好。”',mode:'extend',duration:20,generateAudio:true,ratio:'16:9'};
  const count=planningCalls.length;
  const ticket=async()=> (await call('polish-info')).id;
  const submit=async changes=>call('polish-submit',{id:await ticket(),brief,confirmed:true,...changes});
  assert.equal((await submit({confirmed:false})).status,409);
  assert.equal((await submit({brief:{...brief,duration:31}})).status,400);
  assert.equal((await submit({brief:{...brief,mode:'invalid'}})).status,400);
  assert.equal(planningCalls.length,count);
  for (const prompt of ['乙：“我回来了。”\n甲：“好。”','甲：“回来了。”\n乙：“好。”','乙：“好。”\n甲：“我回来了。”','']) {
    planningReply={prompt};
    assert.equal((await submit({})).status,422);
  }
  assert.equal(planningCalls.length,count+4);
});

test('plan pricing returns totals only and rejects unsupported or invalid specs',async()=>{
  const one=await call('plan-estimate',{items:[input]});
  assert.equal(one.status,200);
  assert.ok(one.cny>0&&one.priceDate);
  const two=await call('plan-estimate',{items:[input,input]});
  assert.equal(two.cny,2*one.cny);
  assert.deepEqual(Object.keys(two).sort(),['cny','priceDate','status']);
  for(const item of [{...input,model:'missing'},{...input,duration:-1}]){
    assert.ok((await call('plan-estimate',{items:[item]})).status>=400);
  }
});
