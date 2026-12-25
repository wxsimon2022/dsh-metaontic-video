// node --experimental-strip-types --test tests/canvas-templates.test.mjs
import { registerHooks } from 'node:module';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
const hooks=registerHooks({resolve(s,c,next){
  return next(s.startsWith('.') && c.parentURL?.includes('/businesses/canvas/')?s.replace(/\.js$/,'.ts'):s,c);
}});
after(()=>hooks.deregister());
const base='../src/businesses/canvas/';
const {templates,insertTemplate}=await import(base+'templates.ts');
const {planExecution,nextAction,recordAttempt,currentStep}=await import(base+'execution.ts');
const {restoreGraph}=await import(base+'graph-history.ts');
const {connectionError}=await import(base+'image-connections.ts');
const {shotsFor}=await import(base+'workflow.ts');
const videoModel='doubao-seedance-2-0-mini-260615';
const asset={name:'商品',assetId:'ref',url:'https://mock.invalid/photo'};
const blank={id:'canvas',nodes:[],edges:[]};
const insert=(project,id,image)=>insertTemplate(project,{id,subject:'民勤白兰瓜',ratio:'9:16',asset:image},'image-model',videoModel);

for (const [id,source,order] of [
  ['image',undefined,['image']],
  ['animate',asset,['video']],
  ['product',asset,['video','video','video','export']],
  ['product',undefined,['image','video','video','video','export']],
  ['story',undefined,['image','video','image','video','image','video','export']],
]) test(id+' '+(source?'with asset':'from text')+' resolves every template step and preserves shot order',()=>{
  const project=insert(blank,id,source);
  const seen=[];
  for (const edge of project.edges) {
    assert.equal(connectionError({...project,edges:seen},edge,['image-model']),'');
    seen.push(edge);
  }
  assert.equal(new Set(project.nodes.map(n=>n.data.group.id)).size,1);
  assert.equal(new Set(project.nodes.map(n=>JSON.stringify(n.position))).size,project.nodes.length);
  project.execution=planExecution(project,true);
  assert.deepEqual(project.execution.steps.map(s=>s.kind),order);
  const videos=[];
  let image=source;
  for (const [index,kind] of order.entries()) {
    const action=nextAction(project,project.execution);
    const data=project.nodes.find(n=>n.id===action.node).data;
    const attempt='run-'+index;
    project.execution=recordAttempt(project,action.node,attempt);
    if (kind==='export') {
      assert.deepEqual(action.clips,videos);
      data.exports=[{id:attempt,state:'complete'}];
      continue;
    }
    assert.equal(action.config.ratio,'9:16');
    assert.ok(action.config.prompt.startsWith('民勤白兰瓜'));
    if (kind==='image') {
      image={runId:attempt,url:'https://mock.invalid/'+attempt};
      data.results=[{id:attempt,image,config:action.config}];
    } else {
      if (id==='product' && videos.length) assert.equal(action.config.previousId,videos.at(-1));
      else assert.deepEqual(action.config.images,[{role:'first',image}]);
      assert.equal(action.config.duration,5);
      videos.push(attempt);
      data.clips=[{id:attempt,config:action.config}];
    }
  }
  assert.equal(currentStep(project,project.execution),undefined);
  if (id==='story') {
    const board=project.nodes.find(n=>n.type==='storyboard');
    assert.deepEqual(shotsFor(project,board.id).map(shot=>shot.image.runId),['run-0','run-2','run-4']);
  }
});

test('append twice without overlap, isolate selection and undo in one step',()=>{
  const original=insert(blank,'image');
  const old=structuredClone(original);
  const next=insert(original,'story');
  assert.deepEqual(original,old);
  assert.deepEqual(next.nodes.slice(0,old.nodes.length).map(n=>n.position),old.nodes.map(n=>n.position));
  assert.equal(planExecution(next,true).steps.some(s=>original.nodes.some(n=>n.id===s.node)),false);
  assert.ok(Math.min(...next.nodes.filter(n=>n.selected).map(n=>n.position.x))>
    Math.max(...original.nodes.map(n=>n.position.x+360)));
  const restored=restoreGraph(next,next,original);
  assert.deepEqual(restored.nodes.map(n=>n.id),original.nodes.map(n=>n.id));
  assert.deepEqual(restored.edges.map(e=>e.id),original.edges.map(e=>e.id));
  assert.equal(restoreGraph(restored,original,next).nodes.length,next.nodes.length);
});

test('missing first frame or blank subject cannot create a broken plan',()=>{
  assert.equal(templates.length,4);
  assert.throws(()=>insert(blank,'animate'),/首帧/);
  assert.throws(()=>insertTemplate(blank,{id:'image',subject:' ',ratio:'16:9'},'',''),/描述/);
  assert.deepEqual(blank.nodes,[]);
});
