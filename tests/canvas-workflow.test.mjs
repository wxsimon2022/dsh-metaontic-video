// node --experimental-strip-types --test tests/canvas-workflow.test.mjs
import { registerHooks } from 'node:module';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';

const hooks = registerHooks({
  resolve(specifier,context,next) {
    if (specifier.startsWith('.') && context.parentURL?.includes('/businesses/canvas/')) {
      return next(specifier.replace(/\.js$/,'.ts'),context);
    }
    return next(specifier,context);
  },
});
after(()=>hooks.deregister());
const base = '../src/businesses/canvas/';
const { starter, shotsFor, moveShot, scriptFor, generationConfig, arrange } = await import(base+'workflow.ts');
const { replaceImageReference, removeImageLinks, connectionError } = await import(base+'image-connections.ts');
const { restoreGraph } = await import(base+'graph-history.ts');
const { saveCanvas, loadCanvas } = await import(base+'canvas-store.ts');

function example() {
  const blank = {id:'A', name:'demo', nodes:[],edges:[],viewport:{x:0,y:0,zoom:1}};
  const project = starter(blank,'model',{x:0,y:0});
  const [prompt,board,one,two,three] = project.nodes;
  return {blank,project,prompt,board,one,two,three};
}

test('template is offline, fans out to three prompts and snapshots the approved input',()=>{
  const {project,prompt,board,one,two,three} = example();
  assert.equal(project.edges.length,6);
  assert.equal(project.nodes.some(n=>n.data.pending),false);
  const saved = generationConfig(project,one.id);
  prompt.data.text='updated';
  for (const node of [one,two,three]) {
    assert.equal(generationConfig(project,node.id).prompt,'updated\n\n'+node.data.config.prompt);
  }
  assert.ok(!saved.prompt.includes('updated'));
  assert.equal(shotsFor(project,board.id).length,3);
  assert.match(scriptFor('demo',shotsFor(project,board.id)),/总时长 15 秒/);
});

test('text wires and image references can be changed independently',()=>{
  const {project,one,prompt} = example();
  const ref={name:'ref',url:'https://example.invalid/ref'};
  const linked = replaceImageReference(project,one.id,ref,{id:'ref',source:'asset',target:one.id,targetHandle:'reference'});
  const text = linked.edges.find(e=>e.source===prompt.id && e.target===one.id);
  const withoutText = removeImageLinks(linked,[text]);
  assert.equal(generationConfig(withoutText,one.id).reference,ref);
  assert.equal(generationConfig(withoutText,one.id).prompt,one.data.config.prompt);
  const withoutImage = replaceImageReference(linked,one.id);
  assert.equal(generationConfig(withoutImage,one.id).reference,undefined);
  assert.equal(generationConfig(withoutImage,one.id).prompt,generationConfig(project,one.id).prompt);
});

test('rejects incompatible links and cycles, allows a pending shot in a new storyboard',()=>{
  const {project,one,two,prompt,board} = example();
  const check = (source,target,targetHandle)=>connectionError(project,{source:source.id,target:target.id,targetHandle},['model']);
  assert.ok(check(prompt,board,'shot'));
  assert.ok(check(one,two,'prompt'));
  assert.ok(check(one,board,'shot'));
  assert.ok(check(one,one,'reference'));
  project.edges = [];
  assert.equal(check(one,board,'shot'),'');
  assert.ok(check(one,two,'reference'));
  one.data.results=[{image:{url:'one'}}];
  two.data.results=[{image:{url:'two'}}];
  project.edges.push({source:two.id,target:one.id,targetHandle:'reference'});
  assert.match(check(one,two,'reference'),/循环/);
});

test('shot order, duration and notes round trip without leaking signed URLs in script',t=>{
  const {project,one,board} = example();
  one.data.results=[{image:{name:'photo',url:'https://mock.invalid/?token=private'},config:one.data.config}];
  const first = project.edges.find(e=>e.target===board.id);
  first.data={seconds:9,note:'推镜'};
  const moved = moveShot(project,first.id,1);
  const store=new Map();
  const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>store.get(key),setItem:(key,v)=>store.set(key,v)}});
  t.after(()=>{ if (previous) Object.defineProperty(globalThis,'localStorage',previous); else delete globalThis.localStorage; });
  saveCanvas(moved,'A');
  const shots=shotsFor(loadCanvas('A'),board.id);
  assert.equal(shots[1].id,first.id);
  assert.equal(shots[1].note,'推镜');
  const script=scriptFor('demo',shots);
  assert.match(script,/总时长 19 秒/);
  assert.doesNotMatch(script,/token=private/);
  assert.equal(shotsFor(restoreGraph(moved,moved,project),board.id)[0].id,first.id);
});

test('layout and undo keep live results and later quality edits, and protect running tasks',()=>{
  const {blank,project,one,board} = example();
  const arranged=arrange(project);
  assert.equal(new Set(arranged.nodes.map(n=>JSON.stringify(n.position))).size,5);
  assert.ok(arranged.nodes.find(n=>n.id===board.id).position.x>arranged.nodes.find(n=>n.id===one.id).position.x);
  const live=structuredClone(arranged);
  const data=live.nodes.find(n=>n.id===one.id).data;
  data.config.ratio='3:4';
  data.config.quality='high';
  data.results=[{id:'latest'}];
  data.pending={id:'busy'};
  assert.equal(restoreGraph(live,project,blank),null);
  const restored=restoreGraph(live,arranged,project).nodes.find(n=>n.id===one.id);
  assert.equal(restored.data.config.ratio,'3:4');
  assert.equal(restored.data.config.quality,'high');
  assert.equal(restored.data.results[0].id,'latest');
});

const { batchJobs, activities, openPosition }=await import(base+'workbench.ts');

test('batch snapshots shared prompts and ignores non-generators, blocks dependencies and pending tasks',()=>{
  const {project,one,two}=example();
  for (const n of project.nodes) n.selected=true;
  const jobs=batchJobs(project);
  assert.equal(jobs.length,3);
  assert.equal(jobs[0].config.prompt,generationConfig(project,one.id).prompt);
  one.data.pending={id:'running',config:jobs[0].config};
  assert.throws(()=>batchJobs(project),/未结束/);
  assert.equal(activities(project)[0].state,'running');
  one.data.pending.run={state:'unknown'};
  assert.equal(activities(project)[0].state,'unknown');
  one.data.pending.run.state='failed';
  assert.equal(batchJobs(project).length,3);
  project.edges.push({source:one.id,target:two.id});
  assert.throws(()=>batchJobs(project),/依赖/);
});

test('batch includes independent video, limits size and tracks latest result per node',()=>{
  const {project,one}=example();
  const video={model:'doubao-seedance-2-0-mini-260615',duration:5,prompt:'推镜头',resolution:'720p',ratio:'16:9',generateAudio:true};
  const clip={id:'v',type:'video-generation',data:{video},selected:true};
  one.selected=true;
  project.nodes.push(clip);
  assert.deepEqual(batchJobs(project).map(j=>j.kind),['image','video']);
  clip.data.clips=[{config:video}];
  assert.equal(activities(project)[0].state,'complete');
  clip.data.videoPending={config:video,run:{state:'failed',message:'失败'}};
  assert.equal(activities(project)[0].state,'failed');
  for (let i=0;i<5;i++) project.nodes.push({...clip,id:'v'+i});
  assert.throws(()=>batchJobs(project),/1–6/);
});

test('measured widths, heights and quick insert avoid overlap without changing graph order',()=>{
  const {project,prompt,one}=example();
  prompt.measured={width:610,height:200};
  one.measured={width:500,height:920};
  const next=arrange(project);
  assert.deepEqual(next.nodes.map(n=>n.id),project.nodes.map(n=>n.id));
  assert.ok(next.nodes[2].position.x>610);
  assert.ok(next.nodes[3].position.y>920);
  assert.ok(next.nodes[0].position.y>0);
  const point=openPosition(next,{x:next.nodes[2].position.x+180,y:220});
  assert.ok(point.y>next.nodes[4].position.y);
  assert.deepEqual(arrange(next),next);
});
