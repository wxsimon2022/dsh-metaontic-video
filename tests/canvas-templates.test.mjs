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
const {captureTemplate,parseTemplate,applyCustomTemplate,listTemplates,saveTemplate}=await import(base+'custom-templates.ts');
const {readPlan}=await import(base+'ai-plan.ts');
const {compilePlan}=await import(base+'ai-graph.ts');
const {stageStoryboard,bindPlanActor,updateShotDraft,syncCutOrder}=await import(base+'story-video.ts');
const {starter,moveShot}=await import(base+'workflow.ts');
const {newCharacter,addCharacterImage}=await import(base+'characters.ts');
const {diagramEdges,diagramLayout}=await import(base+'diagram.ts');
const {insertOnWire}=await import(base+'insert-node.ts');
const {durationRange,shotNumbers,shotTitle,preferredCut}=await import(base+'shot-guide.ts');
const {shotList}=await import(base+'production.ts');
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


test('storyboard stages edited order, motion, duration and missing frames without running',()=>{
  const p=starter(blank,'image-model',{x:0,y:0});
  const board=p.nodes.find(n=>n.type==='storyboard').id;
  p.edges.reverse();
  const shots=p.edges.filter(e=>e.target===board);
  shots.forEach((e,i)=>e.data={seconds:4+i,note:'推近'+i});
  const snapshot=structuredClone(p);
  const next=stageStoryboard(p,board,videoModel,'9:16');
  assert.deepEqual(p,snapshot);
  assert.equal(next.execution,undefined);
  const videos=next.nodes.filter(n=>n.data.video);
  assert.deepEqual(videos.map(n=>n.data.video.duration),[4,5,6]);
  assert.deepEqual(videos.map(n=>n.data.video.prompt),['推近0','推近1','推近2']);
  assert.deepEqual(next.edges.filter(e=>e.targetHandle==='first').map(e=>e.source),shots.map(e=>e.source));
  assert.deepEqual(next.edges.filter(e=>e.targetHandle==='clip').map(e=>e.source),videos.map(n=>n.id));
  assert.deepEqual(planExecution(next,true).steps.map(s=>s.kind),['image','video','image','video','image','video','export']);
  shots[0].data.seconds=3;
  assert.throws(()=>stageStoryboard(p,board,videoModel,'9:16'),/镜头 1.*4 秒/);
  assert.throws(()=>stageStoryboard({...p,execution:{}},board,videoModel,'9:16'),/结束/);
});

test('single asset goes directly to a video draft with no merge or duplicate image job',()=>{
  const p={nodes:[{id:'a',type:'image-asset',data:{asset},position:{x:0,y:0}},
    {id:'b',type:'storyboard',data:{},position:{x:500,y:0}}],
    edges:[{id:'s',source:'a',target:'b',sourceHandle:'image',targetHandle:'shot',data:{note:'缓慢拉远'}}]};
  const next=stageStoryboard(p,'b',videoModel,'16:9');
  const run=planExecution(next,true);
  assert.deepEqual(run.steps.map(s=>s.kind),['video']);
  assert.equal(nextAction(next,run).config.images[0].image.assetId,asset.assetId);
});

test('actor plans and subsequent storyboard edits use compatible reference ports',()=>{
  const character=newCharacter();
  character.profile.name='小林';
  const original={...blank,nodes:[{id:'lead',type:'character',position:{x:0,y:0},data:{character}}]};
  const lead=original.nodes[0].data;
  Object.assign(lead,addCharacterImage(lead,asset));
  const plan={mode:'story',title:'瓜田',ratio:'16:9',style:'清晨',shots:[{frame:'瓜田',motion:'拉远'},{frame:'村口',motion:'推近'}]};
  const next=bindPlanActor(original,applyCustomTemplate(original,compilePlan(plan,'image-model',videoModel)),'lead');
  const board=next.nodes.find(n=>n.type==='storyboard').id;
  const revised=stageStoryboard(next,board,videoModel,'16:9');
  const seen=[];
  for(const edge of revised.edges) {
    assert.equal(connectionError({...revised,edges:seen},edge,['image-model']),'');
    seen.push(edge);
  }
  assert.equal(seen.filter(e=>e.source==='lead').length,4);
  assert.equal(seen.filter(e=>e.targetHandle==='first').length,0);
  assert.equal(seen.filter(e=>e.targetHandle==='references').length,2);
  const frame=revised.nodes.find(n=>n.data.config);
  frame.data.results=[{id:'existing',image:{runId:'existing',url:'mock'}}];
  const run=planExecution(revised,true);
  assert.equal(run.steps.filter(s=>s.kind==='video').length,2);
  assert.equal(run.steps[0].reused,true);
  const action=nextAction(revised,run);
  assert.deepEqual(action.config.images.map(i=>i.role),['references','references']);
  assert.equal(action.config.images[1].image.assetId,asset.assetId);
});

for (const count of [1,3]) test('review '+count+' frames before video while retaining motion and shared style',()=>{
  const plan={mode:'story',title:'街角',style:'老电影',ratio:'9:16',
    shots:Array.from({length:count},(_,i)=>({frame:'街道'+i,motion:'摇镜'+i}))};
  const p=applyCustomTemplate(blank,compilePlan(plan,'image-model',videoModel,true));
  const board=p.nodes.find(n=>n.type==='storyboard');
  assert.deepEqual(planExecution(p,true).steps.map(s=>s.kind),Array(count).fill('image'));
  assert.deepEqual(shotsFor(p,board.id).map(s=>s.note),plan.shots.map(s=>s.motion));
  for (const frame of p.nodes.filter(n=>n.data.config))
    frame.data.results=[{id:frame.id,image:{runId:frame.id,url:'mock'}}];
  const next=stageStoryboard(p,board.id,videoModel,plan.ratio);
  const run=planExecution(next,true);
  assert.equal(run.steps.filter(s=>s.reused).length,count);
  assert.equal(run.steps.filter(s=>s.kind==='export').length,count>1?1:0);
  assert.equal(nextAction(next,run).config.prompt,'老电影\n\n摇镜0');
  assert.deepEqual(restoreGraph(next,next,p).edges,p.edges);
});

test('picked shots follow cut order and only a completed frame plan can hand off',()=>{
  const p=starter(blank,'image-model',{x:0,y:0});
  const board=p.nodes.find(n=>n.type==='storyboard').id;
  const shots=shotsFor(p,board);
  const stage=ids=>stageStoryboard(p,board,videoModel,'16:9',ids);
  p.execution=planExecution(p);
  assert.throws(()=>stage([shots[0].id]),/完成出图/);
  for(const step of p.execution.steps){
    const node=p.nodes.find(n=>n.id===step.node);
    p.execution=recordAttempt(p,node.id,node.id);
    node.data.results=[{id:node.id,image:{runId:node.id,url:'mock'}}];
  }
  assert.throws(()=>stage([]),/选择/);
  assert.throws(()=>stage(['deleted']),/选择/);
  const next=stage([shots[2].id,shots[0].id]);
  assert.equal(next.execution,undefined);
  assert.deepEqual(next.nodes.filter(n=>n.data.video).map(n=>n.data.title),['镜头 01','镜头 03']);
  assert.equal(planExecution(next,true).steps.filter(s=>s.reused).length,2);
  assert.ok(p.execution);
});

test('shared frames do not carry the cast or mentions of an unrelated board',()=>{
  const p=starter(blank,'image-model',{x:0,y:0});
  const frame=p.nodes[2],board=p.nodes[1];
  const original=p.edges.find(e=>e.source===frame.id);
  const character=newCharacter();character.profile.name='夏天';
  p.nodes.push({...board,id:'other'},{id:'actor',type:'character',position:{x:0,y:0},data:{character}});
  p.edges.push({...original,id:'again',target:'other',data:{note:'@夏天 回头'}},
    {id:'cast',source:'actor',target:'other',sourceHandle:'cast',targetHandle:'cast'});
  const a=stageStoryboard(p,board.id,videoModel,'16:9',[original.id]);
  const b=stageStoryboard(p,'other',videoModel,'16:9');
  assert.deepEqual(shotsFor(p,board.id)[0].cast,[]);
  assert.deepEqual(shotsFor(p,'other')[0].cast,['夏天']);
  assert.equal(a.edges.filter(e=>e.source==='actor').length,1);
  assert.equal(b.edges.filter(e=>e.source==='actor').length,2);
});

test('repeated staging preserves drafts and pinned clips, follows order, undo and explicit fork',()=>{
  const p=starter(blank,'image-model',{x:0,y:0});
  const board=p.nodes[1].id;
  const stage=(p,fork=false)=>stageStoryboard(p,board,videoModel,'9:16',undefined,fork);
  const once=stage(p);
  const shot=shotsFor(once,board)[0];
  const first=once.nodes.find(n=>n.data.shotLink?.edge===shot.id);
  const clip=once.edges.find(e=>e.source===first.id);
  clip.data={clipId:'keep'};
  const twice=stage(once);
  assert.equal(twice.nodes.length,once.nodes.length);
  assert.deepEqual(twice.edges,once.edges);
  const changed=updateShotDraft(twice,shot.id,{note:'缓推',seconds:7});
  const draft=changed.nodes.find(n=>n.id===first.id);
  assert.equal(draft.data.video.prompt,'缓推');
  assert.equal(draft.data.video.duration,7);
  const moved=syncCutOrder(moveShot(changed,shot.id,1),shot.id);
  assert.equal(moved.edges.filter(e=>e.targetHandle==='clip')[1].data.clipId,'keep');
  assert.equal(stage(moved).nodes.length,once.nodes.length);
  assert.equal(stage(moved,true).nodes.length,once.nodes.length+4);
  const undo=restoreGraph(changed,changed,twice);
  assert.equal(undo.nodes.find(n=>n.id===first.id).data.video.prompt,shot.note);
  draft.data.video.prompt='手动改稿';
  assert.throws(()=>stage(changed),/单独编辑/);
  assert.equal(stage(changed,true).nodes.find(n=>n.id===first.id).data.video.prompt,'手动改稿');
});

test('continuation reuses completed shots and can selectively refresh stale frames',()=>{
  const p=starter(blank,'image-model',{x:0,y:0});
  const board=p.nodes[1].id,frame=p.nodes[2];
  const shot=shotsFor(p,board)[0];
  frame.data.results=[{id:'old',image:{runId:'old',url:'mock'},config:{...frame.data.config}}];
  frame.data.config.prompt='新镜头';
  const q=stageStoryboard(p,board,videoModel,'16:9',[shot.id]);
  assert.equal(planExecution(q,true,false,true).steps[0].reused,true);
  assert.equal(planExecution(q,true,false,true,new Set([frame.id])).steps[0].reused,undefined);
  q.nodes.at(-1).data.clips=[{id:'existing'}];
  assert.equal(planExecution(q,true,false,true).steps[0].reused,true);
  assert.equal(planExecution(q,true).steps.at(-1).reused,undefined);
});

test('diagram fans out three shots without rewriting inputs, billing order or existing positions',()=>{
  const p=starter(blank,'image-model',{x:0,y:0});
  const board=p.nodes.find(n=>n.type==='storyboard').id;
  p.edges.filter(e=>e.target===board).forEach((e,i)=>e.data={note:'画面'+i});
  const draft=stageStoryboard(p,board,videoModel,'16:9');
  const before=structuredClone(draft);
  const view=diagramLayout(draft);
  const wires=diagramEdges(view.edges);
  assert.equal(wires.length,10);
  assert.equal(wires.find(e=>e.targetHandle==='style').deletable,false);
  assert.deepEqual(wires.filter(e=>e.source===board).map(e=>e.sourceHandle),['scene-0','scene-1','scene-2']);
  assert.deepEqual(wires.filter(e=>e.targetHandle.startsWith('cut-')).map(e=>e.targetHandle),['cut-0','cut-1','cut-2']);
  const byId=new Map(view.nodes.map(n=>[n.id,n.position]));
  for(const edge of wires){
    assert.ok(byId.get(edge.source).x<byId.get(edge.target).x);
    if(edge.targetHandle==='first')assert.equal(byId.get(edge.source).y,byId.get(edge.target).y);
  }
  assert.deepEqual(view.edges,before.edges);
  assert.deepEqual(draft,before);
  assert.deepEqual(planExecution(view,false).steps.map(s=>s.kind),planExecution(before,false).steps.map(s=>s.kind));
  assert.deepEqual(diagramLayout(draft,p.nodes.length).nodes.slice(0,p.nodes.length),draft.nodes.slice(0,p.nodes.length));
});

test('diagram retains individual prompt connections for mixed storyboard inputs',()=>{
  const p=starter(blank,'image-model',{x:0,y:0});
  const edges=p.edges.slice(1);
  assert.deepEqual(diagramEdges(edges).filter(e=>e.targetHandle==='prompt'),edges.filter(e=>e.targetHandle==='prompt'));
  assert.ok(!diagramEdges(edges).some(e=>e.targetHandle==='style'));
});

test('inserting a continuation retains the adopted version and follows shot sorting',()=>{
  const p=starter(blank,'image-model',{x:0,y:0});
  const board=p.nodes.find(n=>n.type==='storyboard').id;
  const draft=diagramLayout(stageStoryboard(p,board,videoModel,'16:9'));
  const clips=draft.edges.filter(e=>e.targetHandle==='clip');
  const first=draft.nodes.find(n=>n.id===clips[0].source);
  first.data.clips=['new','pinned'].map(id=>({id,config:{...first.data.video,images:[]}}));
  clips[0].data={clipId:'pinned'};
  const snap=structuredClone(draft);
  const next=insertOnWire(draft,clips[0].id,[],'extra');
  assert.deepEqual(draft,snap);
  assert.equal(next.nodes.at(-1).type,'video-extend');
  assert.equal(next.edges.find(e=>e.target==='extra').data.clipId,'pinned');
  const order=p=>p.edges.filter(e=>e.targetHandle==='clip').map(e=>e.source);
  const [a,b,c]=clips.map(e=>e.source);
  assert.deepEqual(order(next),[a,'extra',b,c]);
  const shot=next.edges.find(e=>e.targetHandle==='shot');
  assert.deepEqual(order(syncCutOrder(moveShot(next,shot.id,1),shot.id)),[b,a,'extra',c]);
  const busy={...draft,execution:{}};
  assert.equal(insertOnWire(busy,clips[0].id,[]),busy);
  first.data.videoPending={run:{state:'unknown'}};
  assert.equal(insertOnWire(draft,clips[0].id,[]),draft);
});

test('image insertion requires an available reference and leaves managed storyboard links alone',()=>{
  const p=insert(blank,'animate',asset);
  const edge=p.edges.find(e=>e.targetHandle==='first');
  assert.equal(insertOnWire(p,edge.id,[]),p);
  const next=insertOnWire(p,edge.id,['model'],'added');
  assert.equal(next.nodes.at(-1).data.config.reference.url,asset.url);
  assert.equal(next.edges.find(e=>e.target==='added').targetHandle,'reference');
  assert.equal(next.edges.find(e=>e.source==='added').targetHandle,'first');
  p.nodes.find(n=>n.id===edge.target).data.shotLink={edge:'shot'};
  assert.equal(insertOnWire(p,edge.id,['model']),p);
});


test('legacy short shots stay visible and longer shots follow the actual video model',()=>{
  const p=starter(blank,'image-model',{x:0,y:0});
  const board=p.nodes[1].id,edge=p.edges.find(e=>e.target===board);
  edge.data={seconds:2};
  assert.equal(shotsFor(p,board)[0].seconds,2);
  assert.throws(()=>stageStoryboard(p,board,videoModel,'16:9'),/4 秒/);
  edge.data.seconds=30;
  assert.throws(()=>stageStoryboard(p,board,videoModel,'16:9'),/15 秒/);
  const omni='doubao-seedance-2-5-260615';
  const draft=stageStoryboard(p,board,omni,'16:9');
  const first=draft.nodes.find(n=>n.data.video);
  assert.equal(first.data.video.duration,30);
  assert.deepEqual(durationRange(omni),{min:4,max:30});
  assert.equal(updateShotDraft(draft,edge.id,{seconds:3}).nodes.find(n=>n.id===first.id).data.video.duration,30);
});

test('explicit storyboard sync can be undone, and cannot overwrite an in-flight video',()=>{
  const p=starter(blank,'image-model',{x:0,y:0});
  const draft=stageStoryboard(p,p.nodes[1].id,videoModel,'16:9');
  const first=draft.nodes.find(n=>n.data.video);
  const id=first.data.shotLink.edge;
  first.data.video.prompt='独立设计';
  const changed=updateShotDraft(draft,id,{note:'缓慢推近'});
  const read=p=>p.nodes.find(n=>n.id===first.id).data.video.prompt;
  assert.equal(read(changed),'独立设计');
  const applied=updateShotDraft(changed,id,{note:'缓慢推近',seconds:6},true);
  assert.equal(read(applied),'缓慢推近');
  assert.equal(read(restoreGraph(applied,applied,changed)),'独立设计');
  first.data.videoPending={run:{state:'unknown'}};
  assert.equal(read(updateShotDraft(changed,id,{note:'推近'},true)),'独立设计');
});

test('review follows reordered cut with original clip versions and multi-reference shot numbers',()=>{
  const p=starter(blank,'image-model',{x:0,y:0});
  const draft=stageStoryboard(p,p.nodes[1].id,videoModel,'16:9');
  const first=draft.nodes.find(n=>n.data.video);
  draft.edges.find(e=>e.target===first.id&&e.targetHandle==='first').targetHandle='references';
  const id=first.data.shotLink.edge;
  const moved=syncCutOrder(moveShot(draft,id,1),id);
  const order=shotNumbers(moved);
  assert.equal(shotTitle(first,order.get(first.id)),'镜头 02');
  const cut=preferredCut(moved);
  assert.equal(shotList(moved,cut)[1].node.id,first.id);
  assert.equal(shotList(moved)[0].node.id,first.id);
  assert.equal(preferredCut(p),'');
});

test('long boards share an overflow port without losing edge ids or order',()=>{
  const edges=Array.from({length:9},(_,i)=>({id:'s'+i,source:'img'+i,target:'board',targetHandle:'shot'}));
  const folded=diagramEdges(edges);
  assert.equal(new Set(folded.map(e=>e.sourceHandle)).size,4);
  const full=diagramEdges(edges,new Set(['board']));
  assert.equal(new Set(full.map(e=>e.sourceHandle)).size,9);
  assert.deepEqual(full.map(e=>e.id),edges.map(e=>e.id));
});

test('preflight identifies the actual invalid node before any task starts',()=>{
  const p=starter(blank,'image-model',{x:0,y:0});
  p.nodes[3].data.config.model='';
  assert.throws(()=>planExecution(p),e=>e.node===p.nodes[3].id);
});

test('plan summary separates cached, resumed and chargeable work',async()=>{
  const {executionSummary}=await import(base+'execution.ts');
  const p=starter(blank,'image-model',{x:0,y:0});
  const draft=stageStoryboard(p,p.nodes[1].id,videoModel,'16:9');
  const plan=planExecution(draft);
  const all=executionSummary(draft,plan);
  assert.deepEqual([all.images,all.videos,all.quotes.length,all.merges],[3,3,3,1]);
  assert.equal(all.seconds,all.quotes.reduce((n,q)=>n+q.duration,0));
  const videos=plan.steps.filter(s=>s.kind==='video');
  videos[0].reused=true;
  videos[1].attempt='running';
  draft.nodes.find(n=>n.id===videos[2].node).type='video-extend';
  const next=executionSummary(draft,plan);
  assert.deepEqual([next.videos,next.quotes.length,next.resuming,next.reused],[1,0,1,1]);
});

test('dragging across two shots preserves intermediate order and replacing one occurrence keeps other pins',async()=>{
  const {replaceCutClip,cameraTags}=await import(base+'production.ts');
  assert.equal(cameraTags('中近景，缓慢推近人物'),'中近景 · 缓慢推近');
  const p=starter(blank,'image-model',{x:0,y:0});
  const draft=stageStoryboard(p,p.nodes[1].id,videoModel,'16:9');
  const cut=preferredCut(draft);
  const [a,b,c]=shotList(draft,cut);
  const id=a.node.data.shotLink.edge;
  const moved=syncCutOrder(moveShot(draft,id,2),id);
  assert.deepEqual(shotList(moved,cut).map(s=>s.key),[b.key,c.key,a.key]);
  a.node.data.clips=['new','old'].map(id=>({id,config:a.node.data.video}));
  const edge=moved.edges.find(e=>e.id===a.key);
  edge.data={clipId:'old'};
  moved.edges.push({...edge,id:'another'});
  const next=replaceCutClip(moved,cut,a.key,'new');
  const pins=p=>p.edges.filter(e=>e.source===a.node.id&&e.target===cut).map(e=>e.data.clipId);
  assert.deepEqual(pins(next),['new','old']);
  assert.deepEqual(pins(restoreGraph(next,next,moved)),['old','old']);
  assert.equal(next.nodes,moved.nodes);
  assert.equal(replaceCutClip(next,cut,a.key,'missing'),next);
  const locked={...next,execution:{steps:[]}};
  assert.equal(replaceCutClip(locked,cut,a.key,'old'),locked);
});

test('undo a reshoot prompt preserves clips and subsequent edits',()=>{
  const make=(prompt,clips=[])=>({nodes:[{id:'shot',position:{x:0,y:0},data:{video:{prompt},clips}}],edges:[]});
  const original=make('原要求'),saved=make('原要求，保持视线一致');
  const live=make('新的修改');
  saved.nodes[0].data.clips.push({id:'kept'});
  const restored=restoreGraph(saved,saved,original).nodes[0].data;
  assert.equal(restored.video.prompt,'原要求');
  assert.equal(restored.clips[0].id,'kept');
  assert.equal(restoreGraph(live,saved,original).nodes[0].data.video.prompt,'新的修改');
});
