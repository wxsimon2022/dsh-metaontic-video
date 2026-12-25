// node --test tests/canvas-video.test.mjs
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
let interrupt=false;
globalThis.fetch=async (url,options={})=>{
  assert.equal(new URL(url).hostname,'mock.invalid');
  if (options.method==='POST') {
    posts.push(JSON.parse(options.body));
    return Response.json({data:{task_id:'task-'+posts.length}});
  }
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
    export * from './src/businesses/canvas/graph-history.ts';
    export * from './src/businesses/canvas/image-connections.ts';
    export { DATA_DIR, VIDEO_MODEL } from './src/shared/constants/plugin.ts';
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
const { createCanvasVideoService,videoConfig,videoDefaults,connectionError,restoreGraph,
  applyVideoRun,duplicateSelection,DATA_DIR,VIDEO_MODEL }=await import(pathToFileURL(outfile));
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
    assert.equal(body.generate_audio,false);
    assert.deepEqual(body.content.slice(1).map(item=>item.role),roles.map(role=>role==='references'?'reference_image':role+'_frame'));
    assert.deepEqual(body.content.slice(1).map(item=>item.image_url.url),images.map(item=>item.image.url));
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
