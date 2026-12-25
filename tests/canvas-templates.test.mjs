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

const {captureTemplate,parseTemplate,applyCustomTemplate,listTemplates,saveTemplate}=await import(base+'custom-templates.ts');

test('custom templates round trip structure, prompts, notes and shot timing without live state',()=>{
  const project=insert(blank,'story');
  const shot=project.edges.find(e=>e.targetHandle==='shot');
  shot.data={seconds:9,note:'镜头描述',clipId:'PRIVATE'};
  for (const node of project.nodes) {
    Object.assign(node.data,{pending:{id:'PRIVATE'},results:[{image:{url:'https://private.invalid'}}],
      clips:[{url:'PRIVATE'}],exportRun:{localPath:'/PRIVATE'},selectedClip:'PRIVATE'});
  }
  const raw=JSON.stringify(captureTemplate(project,'我的分镜',true));
  assert.doesNotMatch(raw,/PRIVATE|private.invalid|selectedClip|pending|localPath/);
  const template=parseTemplate(raw);
  const inserted=applyCustomTemplate(project,{template,images:[]});
  const fresh=inserted.nodes.filter(n=>n.selected);
  assert.ok(fresh.every(n=>!project.nodes.some(old=>old.id===n.id)));
  assert.equal(fresh.length,project.nodes.length);
  const board=fresh.find(n=>n.type==='storyboard');
  const first=shotsFor(inserted,board.id)[0];
  assert.equal(first.seconds,9);
  assert.equal(first.note,'镜头描述');
  assert.equal(planExecution(inserted,true).steps.length,7);
  assert.equal(restoreGraph(inserted,inserted,project).nodes.length,project.nodes.length);
});

test('asset slots and inspector references must be rebound and never reuse saved links',()=>{
  for (const id of ['image','animate']) {
    const project=insert(blank,id,asset);
    if (id==='image') project.nodes[1].data.config.reference=asset;
    const template=captureTemplate(project,'带图',false);
    assert.ok(!JSON.stringify(template).includes(asset.url));
    assert.throws(()=>applyCustomTemplate(blank,{template,images:[]}),/素材/);
    const image={url:'https://mock.invalid/new',name:'new',runId:'new'};
    const next=applyCustomTemplate(blank,{template,images:[image]});
    const action=nextAction(next,planExecution(next));
    assert.equal(id==='image'?action.config.reference:action.config.images[0].image,image);
  }
});

test('partial selections never silently copy unselected upstream prompts',()=>{
  const project=insert(blank,'product');
  project.nodes[0].selected=false;
  assert.throws(()=>captureTemplate(project,'部分',true),/上游/);
  assert.ok(captureTemplate(project,'全部',false));
});

test('untrusted templates reject invalid versions, incompatible ports, duplicate inputs, cycles and oversize files',()=>{
  const base=captureTemplate(insert(blank,'image'),'demo',false);
  const read=changes=>parseTemplate(JSON.stringify({...base,...changes}));
  assert.throws(()=>read({version:99}),/版本/);
  assert.throws(()=>read({edges:[{from:0,to:1,port:'constructor'}]}),/端口/);
  assert.throws(()=>read({edges:[{from:0,to:50,port:'prompt'}]}),/无效/);
  assert.throws(()=>read({edges:[...base.edges,...base.edges]}),/重复/);
  assert.throws(()=>read({nodes:[base.nodes[1],base.nodes[1]],edges:[
    {from:0,to:1,port:'reference'},{from:1,to:0,port:'reference'}]}),/循环/);
  assert.throws(()=>parseTemplate(' '.repeat(1048577)),/1 MB/);
  const forged=read({nodes:base.nodes.map(n=>({...n,data:{...n.data,asset:{url:'PRIVATE'},results:['PRIVATE']}}))});
  assert.doesNotMatch(JSON.stringify(forged),/PRIVATE/);
});

test('same-name saves use distinct keys and damaged entries do not hide intact templates',()=>{
  const map=new Map();
  const storage={get length(){return map.size;},key:i=>[...map.keys()][i],getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)};
  const template=captureTemplate(insert(blank,'product'),'同名',true);
  const first=saveTemplate(template,storage);
  const second=saveTemplate(template,storage);
  assert.notEqual(first,second);
  assert.equal(listTemplates(storage).length,2);
  storage.setItem(first,'bad json');
  assert.equal(listTemplates(storage)[0].key,second);
});

const {readPlan}=await import(base+'ai-plan.ts');
const {compilePlan}=await import(base+'ai-graph.ts');
for (const [mode,count,images] of [['image',1,1],['story',1,1],['story',6,6],['continuous',3,1]]) {
  test('AI '+mode+' '+count+' shots compile locally into an isolated executable group',()=>{
    const shots=Array.from({length:count},(_,i)=>({frame:'画面'+i,motion:'运动'+i}));
    const plan={mode,title:'瓜田',style:'晨光',ratio:'16:9',shots};
    const original=insert(blank,'image');
    const project=applyCustomTemplate(original,compilePlan(plan,'image-model',videoModel));
    project.execution=planExecution(project,true);
    const seen=[];
    for (const e of project.edges) {
      assert.equal(connectionError({...project,edges:seen},e,['image-model']),'');
      seen.push(e);
    }
    const steps=project.execution.steps;
    assert.equal(steps.filter(s=>s.kind==='image').length,images);
    assert.equal(steps.filter(s=>s.kind==='video').length,mode==='image'?0:count);
    assert.equal(steps.filter(s=>s.kind==='export').length,count>1?1:0);
    const clips=[];
    while (currentStep(project,project.execution)) {
      const action=nextAction(project,project.execution);
      const data=project.nodes.find(n=>n.id===action.node).data;
      const attempt='id-'+action.node;
      project.execution=recordAttempt(project,action.node,attempt);
      if (action.kind==='image') data.results=[{id:attempt,image:{runId:attempt,url:'mock'}}];
      if (action.kind==='video') {
        assert.equal(action.config.prompt,'晨光\n\n运动'+clips.length);
        if (mode==='continuous' && clips.length) assert.equal(action.config.previousId,clips.at(-1));
        else assert.equal(action.config.images.length,1);
        data.clips=[{id:attempt,config:action.config}];clips.push(attempt);
      }
      if (action.kind==='export') {
        assert.deepEqual(action.clips,clips);
        data.exports=[{id:attempt,state:'complete'}];
      }
    }
    assert.equal(original.nodes.length,2);
  });
}
test('AI rejects empty edits, unexpected shot counts and missing motion',()=>{
  const draft={title:'片名',style:'统一风格',mode:'story',ratio:'16:9',shots:[{frame:'天空',motion:'推近'}]};
  assert.throws(()=>readPlan({...draft,title:' '}));
  assert.throws(()=>readPlan({...draft,shots:[{frame:'a'}]}));
  assert.throws(()=>readPlan(draft,{mode:'auto',count:2,ratio:'auto'}));
});
