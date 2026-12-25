// node --experimental-strip-types --test tests/canvas-execution.test.mjs
import { test, after } from 'node:test';
import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';

const hooks=registerHooks({resolve(specifier,context,next){
  if (specifier.startsWith('.') && context.parentURL?.includes('/businesses/canvas/'))
    return next(specifier.replace(/\.js$/,'.ts'),context);
  return next(specifier,context);
}});
after(()=>hooks.deregister());
const {planExecution,currentStep,stepStatus,nextAction,recordAttempt}=await import('../src/businesses/canvas/execution.ts');
const {videoEdges}=await import('../src/businesses/canvas/video-flow.ts');

function fixture() {
  const video={model:'doubao-seedance-2-0-mini-260615',duration:5,prompt:'推镜头',resolution:'720p',ratio:'16:9',generateAudio:true};
  const image={id:'image',type:'image-generation',data:{config:{model:'mock',prompt:'山景'}}};
  const shot={id:'shot',type:'video-generation',data:{video}};
  const extend={id:'extend',type:'video-extend',data:{video}};
  const cut={id:'cut',type:'video-merge',data:{},selected:true};
  const graph={nodes:[cut,extend,shot,image],edges:[{id:'i',source:'image',target:'shot',targetHandle:'first'}]};
  graph.edges.push(...videoEdges(graph,'shot','extend',false));
  graph.edges.push(...videoEdges(graph,'extend','cut',true));
  return {graph,image,shot,extend,cut};
}

test('plan a prewired cut, resolve exact attempts after reload and preserve cut order',()=>{
  const {graph,image,shot,extend,cut}=fixture();
  graph.execution=planExecution(graph,true);
  assert.deepEqual(graph.execution.steps.map(s=>s.node),['image','shot','extend','cut']);
  const record=(node,id)=>{graph.execution=recordAttempt(graph,node,id);};
  record('image','i1');
  image.data.results=[{id:'other',image:{url:'old'}},{id:'i1',image:{url:'new'}}];
  const restored=JSON.parse(JSON.stringify(graph));
  assert.equal(nextAction(restored,restored.execution).config.images[0].image.url,'new');
  record('shot','s1');
  shot.data.clips=[{id:'old'},{id:'s1'}];
  assert.equal(nextAction(graph,graph.execution).config.previousId,'s1');
  record('extend','e1');
  extend.data.clips=[{id:'e1'}];
  assert.deepEqual(nextAction(graph,graph.execution).clips,['s1','e1']);
  record('cut','c1');
  cut.data.exports=[{id:'c1',state:'complete'}];
  assert.equal(currentStep(graph,graph.execution),undefined);
  assert.throws(()=>nextAction(graph,graph.execution));
});

test('adopt pending tasks, block duplicate or uncertain submissions and retry only a failed step',()=>{
  const {graph,image}=fixture();
  image.data.pending={id:'first'};
  graph.execution=planExecution(graph,true);
  const first=currentStep(graph,graph.execution);
  assert.equal(stepStatus(graph,first),'running');
  assert.throws(()=>recordAttempt(graph,'image','replay'));
  image.data.pending.run={state:'unknown'};
  assert.equal(stepStatus(graph,first),'unknown');
  assert.throws(()=>nextAction(graph,graph.execution));
  image.data.pending.run.state='failed';
  assert.equal(nextAction(graph,graph.execution).node,'image');
  assert.throws(()=>recordAttempt(graph,'shot','bad'));
  graph.execution=recordAttempt(graph,'image','second');
  assert.equal(stepStatus(graph,currentStep(graph,graph.execution)),'missing');
  image.data.pending={id:'second'};
  assert.equal(stepStatus(graph,currentStep(graph,graph.execution)),'running');
});

test('reuse pinned versions by default, rerun only selected tasks, reject stale wiring',()=>{
  const {graph,shot,extend}=fixture();
  shot.data.clips=[{id:'new'},{id:'pinned'}];
  extend.data.clips=[{id:'extended'}];
  graph.edges.find(e=>e.target==='cut' && e.source==='shot').data={clipId:'pinned'};
  const run=planExecution(graph,true);
  assert.deepEqual(nextAction(graph,run).clips,['pinned','extended']);
  extend.selected=true;
  const redo=planExecution(graph,true);
  assert.equal(currentStep(graph,redo).node,'extend');
  graph.edges.reverse();
  assert.throws(()=>currentStep(graph,redo),/变化/);
});

test('refuse cycles, incomplete cuts and disconnected upstream nodes before billing',()=>{
  const {graph}=fixture();
  graph.edges.push({source:'extend',target:'image',targetHandle:'reference'});
  assert.throws(()=>planExecution(graph),/循环/);
  graph.edges.pop();
  graph.edges[0].source='gone';
  assert.throws(()=>planExecution(graph),/上游/);
  graph.edges.pop();
  assert.throws(()=>planExecution(graph),/合并/);
});

test('reject blank downstream descriptions before asking to pay for upstream generation',()=>{
  const {graph,extend}=fixture();
  extend.data.video={...extend.data.video,prompt:'  '};
  assert.throws(()=>planExecution(graph,true),/模型和描述/);
  graph.nodes.push({type:'prompt',id:'text',data:{text:'共享镜头描述'}});
  graph.edges.push({source:'text',target:'extend',targetHandle:'prompt'});
  assert.equal(planExecution(graph,true).steps.length,4);
});

test('image references use the approved attempt rather than a later preview selection',()=>{
  const {graph,image}=fixture();
  const child={id:'child',selected:true,type:'image-generation',data:{config:{prompt:'换背景',model:'mock',reference:{url:'stale'}}}};
  graph.nodes=[child,image];
  graph.edges=[{id:'ref',source:image.id,target:child.id,targetHandle:'reference'}];
  graph.execution=planExecution(graph,true);
  graph.execution=recordAttempt(graph,image.id,'source-run');
  image.data.results=[{id:'other',image:{url:'other'}},{id:'source-run',image:{url:'original'}}];
  assert.equal(nextAction(graph,graph.execution).config.reference.url,'original');
  assert.equal(child.data.config.reference.url,'stale');
});

test('a deep workflow can be planned without recursive calls or changing dependency order',()=>{
  const nodes=[],edges=[];
  for (let i=0;i<12000;i++) {
    nodes.push({id:String(i),type:'image-generation',data:{config:{model:'mock',prompt:'镜头'}}});
    if (i) edges.push({id:String(i),source:String(i-1),target:String(i),targetHandle:'reference'});
  }
  const project={nodes:nodes.reverse(),edges};
  const plan=planExecution(project);
  assert.equal(plan.steps.length,nodes.length);
  assert.ok(plan.steps.every((s,i)=>s.node===String(i)));
  assert.equal(currentStep(project,plan).node,'0');
});
