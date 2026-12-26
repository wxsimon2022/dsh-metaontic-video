// node --experimental-strip-types --test tests/canvas-characters.test.mjs
import { registerHooks } from 'node:module';
import { test,after } from 'node:test';
import assert from 'node:assert/strict';
const hooks=registerHooks({resolve(s,c,next){
  return next(s.startsWith('.') && c.parentURL?.includes('/businesses/canvas/')?s.replace(/\.js$/,'.ts'):s,c);
}});
after(()=>hooks.deregister());
const base='../src/businesses/canvas/';
const {castReferences,newCharacter,characterConfig,characterSet,essentials,characterCover,addCharacterImage,saveCharacter,listCharacters,removeCharacter,views}=await import(base+'characters.ts');
const {restoreGraph}=await import(base+'graph-history.ts');
const {duplicateSelection}=await import(base+'video-flow.ts');
const {planExecution}=await import(base+'execution.ts');
const {batchJobs}=await import(base+'workbench.ts');
const {captureTemplate}=await import(base+'custom-templates.ts');
const {saveCanvas,loadCanvas}=await import(base+'canvas-store.ts');
const {quickLinks}=await import(base+'interactions.ts');
const models=['doubao-seedream-5-0-pro-260628','doubao-seedream-5-5-261028'];
function storage(){
  const m=new Map();
  return {get length(){return m.size;},key:i=>[...m.keys()][i],setItem:(k,v)=>m.set(k,v),getItem:k=>m.get(k)??null,removeItem:k=>m.delete(k)};
}
function role() {
  const character=newCharacter();
  Object.assign(character.profile,{name:'林知夏',age:'26 岁',costume:'米白色西装',voice:'温柔低沉'});
  return {character};
}
const first={url:'https://mock.invalid/a',runId:'a',name:'a'};
const second={url:'https://mock.invalid/b',assetId:'b',name:'b'};

test('essential views prefer Seedream 5.5 and include visual traits only',()=>{
  const data=role();
  assert.deepEqual(essentials,['portrait','full']);
  for (const view of essentials) {
    const [label,ratio]=views[view];
    if (view==='full') {
      Object.assign(data,addCharacterImage(data,first));
      data.character.lockedId=data.displayVersion;
    }
    data.character.view=view;
    const c=characterConfig(data,models);
    assert.ok(c.prompt.includes(label));
    if (view==='portrait') {
      assert.doesNotMatch(c.prompt,/米白色西装/);
      assert.match(c.prompt,/表情中性/);
      assert.equal(c.ratio,'1:1');
    } else assert.match(c.prompt,/米白色西装/);
    assert.doesNotMatch(c.prompt,/温柔低沉/);
    assert.equal(c.ratio,ratio);
    assert.equal(c.model,models[1]);
    assert.equal(c.reference,view==='portrait'?undefined:first);
  }
  assert.throws(()=>characterConfig({character:newCharacter()},models),/名称/);
  assert.throws(()=>characterConfig(data,[]),/模型/);
});

test('locked version governs the next reference despite new results and preview changes',()=>{
  const data=role();
  Object.assign(data,addCharacterImage(data,first));
  data.character.lockedId=data.displayVersion;
  Object.assign(data,addCharacterImage(data,second));
  assert.equal(characterConfig(data,models).reference,first);
  assert.equal(characterCover(data).image,first);
  data.character.lockedId=undefined;
  assert.equal(characterConfig(data,models).reference,second);
  data.character.lockedId='missing';
  assert.throws(()=>characterConfig(data,models),/丢失/);
});

test('library records survive canvas changes and do not include active jobs',t=>{
  const store=storage();
  const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:store});
  t.after(()=>{if(previous) Object.defineProperty(globalThis,'localStorage',previous);else delete globalThis.localStorage;});
  const data=role();
  Object.assign(data,addCharacterImage(data,first));
  data.character.lockedId=data.displayVersion;
  data.pending={id:'job',run:{state:'unknown'}};
  assert.throws(()=>saveCharacter(data),/核对/);
  data.pending.run.state='failed';
  const entry=saveCharacter(data);
  assert.ok(!entry.data.pending);
  saveCanvas({nodes:[{id:'n1',type:'character',data:entry.data}],edges:[],viewport:{}},'first');
  const b=loadCanvas('second');
  const loaded=listCharacters()[0];
  b.nodes.push({id:'n2',type:'character',data:loaded.data});
  saveCanvas(b,'second');
  removeCharacter(loaded);
  assert.equal(listCharacters().length,0);
  for(const p of ['first','second']) assert.deepEqual(characterCover(loadCanvas(p).nodes[0].data).image,first);
});

test('stale saves and deletes cannot clobber a newer library snapshot',()=>{
  const store=storage();
  const initial=saveCharacter(role(),false,store);
  const updated=saveCharacter(initial.data,false,store);
  assert.throws(()=>saveCharacter(initial.data,false,store),/更新/);
  assert.throws(()=>removeCharacter(initial,store),/变化/);
  const copy=saveCharacter(initial.data,true,store);
  assert.notEqual(copy.id,updated.id);
  assert.equal(listCharacters(store).length,2);
  removeCharacter(updated,store);
  assert.throws(()=>saveCharacter(updated.data,false,store),/删除/);
});

test('copies have independent library identity and roles stay outside billing and template graphs',()=>{
  const data=saveCharacter(role(),false,storage()).data;
  const node={type:'character',id:'actor',selected:true,position:{x:0,y:0},data};
  const graph={nodes:[node],edges:[]};
  const copy=duplicateSelection(graph).nodes[1];
  assert.equal(copy.data.character.saved,undefined);
  assert.equal(copy.data.character.profile.name,'林知夏');
  assert.throws(()=>batchJobs(graph));
  assert.throws(()=>planExecution(graph));
  graph.nodes.push({id:'prompt',type:'prompt',data:{text:'故事'},position:{x:0,y:0}});
  assert.deepEqual(quickLinks(graph,node,models),[]);
  assert.doesNotMatch(JSON.stringify(captureTemplate(graph,'demo',false)),/林知夏/);
});

const {generationConfig,shotsFor,scriptFor}=await import(base+'workflow.ts');
const {nextAction}=await import(base+'execution.ts');
const {videoConfig,videoDefaults}=await import(base+'video-flow.ts');
const {connectionError,replaceImageReference}=await import(base+'image-connections.ts');
const {imageInputs}=await import(base+'image-inputs.ts');
const edge=(source,target,targetHandle)=>({id:source+'-'+target,source,target,targetHandle});
function scene(){
  const a=role(),b=role();
  b.character.profile.name='林知';
  Object.assign(a,addCharacterImage(a,first));
  a.character.lockedId=a.displayVersion;
  Object.assign(a,addCharacterImage(a,second));
  Object.assign(b,addCharacterImage(b,second));
  return {nodes:[
    {id:'a',type:'character',data:a},{id:'b',type:'character',data:b},
    {id:'i',selected:true,type:'image-generation',data:{config:{prompt:'@林知夏看向@林知',model:models[1]}}},
    {id:'v',type:'video-generation',data:{video:{...videoDefaults('doubao-seedance-2-0-mini-260615'),prompt:'两人说话'}}},
    {id:'board',type:'storyboard',data:{}},
  ],edges:[edge('a','i','cast'),edge('i','board','shot')]};
}

test('multi-cast locks and deduplicates names across manual, batch and workflow snapshots',()=>{
  const g=scene();
  const config=generationConfig(g,'i');
  assert.deepEqual(imageInputs(config),[first,second]);
  assert.match(config.prompt,/林知夏看向林知/);
  assert.match(config.prompt,/林知夏（参考图1）/);
  assert.match(config.prompt,/林知（参考图2）/);
  assert.doesNotMatch(config.prompt,/声线/);
  assert.equal(g.nodes[2].data.config.prompt,'@林知夏看向@林知');
  assert.deepEqual(batchJobs(g)[0].config,config);
  assert.deepEqual(nextAction(g,planExecution(g,true)).config,config);
  const replaced=replaceImageReference(g,'i',second);
  assert.equal(replaced.edges.length,2);
  assert.deepEqual(imageInputs(generationConfig(replaced,'i')),[second,first]);
});

test('board casting applies across shots, shot mentions are scoped and script contains no links',()=>{
  const g=scene();
  g.nodes[2].data.config.prompt='远景';
  g.nodes.push({id:'other',type:'image-generation',data:{config:{model:models[0],prompt:'近景'}}});
  g.edges=[edge('a','board','cast'),edge('i','board','shot'),{...edge('other','board','shot'),data:{note:'与@林知 对话'}}];
  assert.deepEqual(imageInputs(generationConfig(g,'i')),[first]);
  assert.deepEqual(imageInputs(generationConfig(g,'other')),[first,second]);
  const script=scriptFor('第一幕',shotsFor(g,'board'));
  assert.match(script,/出镜角色：林知夏、林知/);
  assert.doesNotMatch(script,/https/);
});

test('video cast uses reference mode and blocks incompatible first frames before billing',()=>{
  const g=scene();
  g.edges.push(edge('a','v','cast'),edge('b','v','cast'));
  const config=videoConfig(g,'v');
  assert.deepEqual(config.images,[first,second].map(image=>({role:'references',image})));
  assert.match(config.prompt,/温柔低沉/);
  g.nodes.push({id:'asset',data:{asset:{url:'third'}}});
  g.edges.push(edge('asset','v','first'));
  assert.throws(()=>videoConfig(g,'v'),/多图参考/);
  assert.throws(()=>planExecution(g),/多图参考/);
});

test('role picker exposes valid destinations, rejects stale, missing or ambiguous roles',()=>{
  const g=scene();
  assert.deepEqual(quickLinks(g,g.nodes[0],models).map(o=>o.link.target),['v','board']);
  assert.ok(connectionError(g,edge('a','i','cast'),models));
  assert.ok(connectionError(g,edge('a','v','first'),models));
  g.nodes[0].data.character.lockedId='gone';
  assert.throws(()=>generationConfig(g,'i'),/丢失/);
  assert.doesNotThrow(()=>shotsFor(g,'board'));
  g.nodes[0].data.character.lockedId=undefined;
  g.nodes[1].data.character.profile.name='林知夏';
  assert.throws(()=>generationConfig(g,'i'),/多个角色/);
  g.nodes[2].data.config.prompt='@未加入 走过';
  assert.throws(()=>planExecution(g),/找不到角色/);
});

test('conversion keeps images and is reversible, reusable templates strip cast edges and profiles',async()=>{
  const {framesAsReferences}=await import(base+'video-flow.ts');

  const g=scene();
  for (const n of g.nodes) n.position={x:1,y:2};
  g.edges.push(edge('a','v','cast'),edge('i','v','first'));
  const converted=framesAsReferences(g,'v');
  assert.equal(converted.edges.at(-1).targetHandle,'references');
  assert.equal(restoreGraph(converted,converted,g).edges.at(-1).targetHandle,'first');
  assert.doesNotMatch(JSON.stringify(captureTemplate(converted,'双人',false)),/米白色西装|温柔低沉|castImages/);
});

test('workflow numbers cast references after the actual upstream frame',()=>{
  const g=scene();
  const background={name:'背景',assetId:'bg',url:'https://mock.invalid/bg'};
  g.nodes.push({id:'bg',type:'image-asset',data:{asset:background}});
  g.edges.push(edge('bg','i','reference'));
  const config=nextAction(g,planExecution(g,true)).config;
  assert.deepEqual(imageInputs(config),[background,first,second]);
  assert.match(config.prompt,/林知夏（参考图2）/);
});

test('a complete set follows the locked portrait, never the last preview',()=>{
  const data=role();
  for (const view of ['full','turnaround']) {
    data.character.view=view;
    assert.throws(()=>characterConfig(data,models),/锁定/);
  }
  data.character.view='portrait';
  data.results=[{id:'p',image:first,config:characterConfig(data,models)}];
  assert.equal(characterSet(data).count,0);
  data.character.lockedId='p';
  for (const view of ['full','turnaround']) {
    assert.equal(characterSet(data).next,view==='full'?'full':undefined);
    data.character.view=view;
    const config=characterConfig(data,models);
    assert.equal(config.reference,first);
    data.results.unshift({id:view,image:{runId:view},config});
  }
  assert.equal(characterSet(data).count,2);
  data.character.lockedId='full';
  assert.equal(characterSet(data).count,0);
  Object.assign(data,addCharacterImage(data,second));
  data.character.lockedId=data.displayVersion;
  assert.equal(characterSet(data).count,1);
  data.character.lockedId='p';
  assert.equal(characterSet(data).count,2);
});

test('collapsed host controls clear the brand without double padding in an expanded slot',async()=>{
  const {headerInset}=await import('../src/ui/host-header.ts');
  assert.equal(headerInset(0,0),88);
  assert.equal(headerInset(48,0),40);
  assert.equal(headerInset(230,0),0);
  assert.equal(headerInset(0,58),0);
});

test('macOS reserves both traffic lights and DSH actions, then releases the space',async()=>{
  const {headerInset,createHostHeaderRef}=await import('../src/ui/host-header.ts');
  assert.equal(headerInset(0,0,true),180);
  assert.equal(headerInset(92,0,true),88);
  assert.equal(headerInset(244,0,true),0);
  assert.equal(headerInset(0,58,true),0);
  const doc=new EventTarget();
  doc.defaultView=Object.assign(new EventTarget(),{navigator:{platform:'MacIntel'}});
  const style=new Map();
  const rect={left:240,top:0,width:1040};
  const ref=createHostHeaderRef();
  ref({ownerDocument:doc,style:{setProperty:(k,v)=>style.set(k,v)},getBoundingClientRect:()=>rect});
  assert.equal(style.get('--mov-host-inset'),'0px');
  rect.left=0;
  doc.dispatchEvent(new Event('transitionend'));
  assert.equal(style.get('--mov-host-inset'),'180px');
  rect.width=420;
  doc.defaultView.dispatchEvent(new Event('resize'));
  assert.equal(style.get('--mov-host-inset'),'0px');
  assert.equal(style.get('--mov-host-offset'),'48px');
  rect.left=244;
  doc.dispatchEvent(new Event('transitioncancel'));
  assert.equal(style.get('--mov-host-offset'),'0px');
  ref(null);
  rect.left=0;
  doc.defaultView.dispatchEvent(new Event('resize'));
  assert.equal(style.get('--mov-host-offset'),'0px');
});

test('paired casting follows the locked face across image and video nodes and excludes design sheets',()=>{
  const g=scene(), data=g.nodes[0].data;
  for (const view of ['full','turnaround']) {
    data.character.view=view;
    data.results.unshift({id:view,config:characterConfig(data,models),image:{runId:view,url:'https://mock.invalid/'+view,name:view}});
  }
  data.displayVersion='turnaround';
  const set=characterSet(data);
  assert.ok(set.images.turnaround);
  const expected=[first,set.images.full.image,second];
  assert.deepEqual(imageInputs(generationConfig(g,'i')),expected);
  g.edges.push(edge('a','v','cast'),edge('b','v','cast'));
  const input=videoConfig(g,'v');
  assert.deepEqual(input.images.map(x=>x.image),expected);
  assert.match(input.prompt,/面部特征参考图片1，身形、服装与配饰参考图片2/);
  assert.match(input.prompt,/林知（参考图3）/);
  data.character.lockedId=data.results.find(r=>r.image===second).id;
  assert.deepEqual(castReferences(data),[second]);
  data.character.lockedId=undefined;
  assert.throws(()=>castReferences(data),/三视图/);
  data.character.view='portrait';
  assert.equal(characterConfig(data,models).reference,undefined);
});

test('existing half-length portraits remain usable',()=>{
  const data=role();
  data.results=[{id:'p',config:{model:models[1],prompt:'短剧角色设定图 · 正面半身\n旧版'},image:first}];
  data.character.lockedId='p';
  assert.deepEqual(castReferences(data),[first]);
  assert.equal(characterSet(data).next,'full');
});

test('dialogue full shot requires an explicit face and a separate request',async()=>{
  const {characterViewError,characterFraming}=await import('../src/businesses/image-generation/character-view.ts');
  const args={operation:'create_character',characterView:'full'};
  for (const image of [undefined,' ','latest']) assert.ok(characterViewError({...args,image}));
  assert.equal(characterViewError({...args,image:first.url}),'');
  assert.ok(characterViewError({...args,operation:'edit_image',image:first.url}));
  assert.ok(characterViewError({...args,characterView:'portrait',image:first.url}));
  assert.equal(characterViewError({operation:'create_character'}),'');
  assert.match(characterFraming(),/正脸/);
  assert.match(characterFraming('full'),/鞋底/);
});

test('workflow counts the same effective references and validates video settings before upstream charges',()=>{
  const g=scene();
  g.nodes=g.nodes.filter(n=>['a','v'].includes(n.id));
  g.edges=[edge('a','v','cast')];
  const input=g.nodes[1].data.video;
  for (let i=0;i<9;i++) {
    const id='asset'+i;
    g.nodes.push({id,type:'image-asset',data:{asset:i?{url:'https://mock.invalid/'+id,runId:id,name:id}:first}});
    g.edges.push(edge(id,'v','references'));
  }
  assert.equal(videoConfig(g,'v').images.length,9);
  assert.deepEqual(nextAction(g,planExecution(g)).config,videoConfig(g,'v'));
  g.edges.shift();
  g.nodes.push({id:'new',type:'image-generation',data:{config:{model:models[0],prompt:'街道'}}});
  g.edges.push(edge('new','v','references'));
  assert.throws(()=>planExecution(g),/上限/);
  g.edges.splice(0,1);
  assert.equal(nextAction(g,planExecution(g)).kind,'image');
  assert.throws(()=>videoConfig(g,'v'),/上游/);
  input.duration=25;
  assert.throws(()=>planExecution(g),/时长/);
  input.duration=5;
  input.resolution='1080p';
  assert.throws(()=>planExecution(g),/分辨率/);
  input.resolution='720p';
  g.edges=[edge('new','v','last')];
  assert.throws(()=>planExecution(g),/首帧/);
  g.edges=[edge('a','v','cast'),edge('asset0','v','first')];
  assert.deepEqual(nextAction(g,planExecution(g)).config,videoConfig(g,'v'));
});

test('planning allows a future clip but submission requires a real version',()=>{
  const g=scene();
  g.nodes=g.nodes.filter(n=>n.id==='v');
  g.nodes.push({id:'extend',type:'video-extend',data:{video:{...g.nodes[0].data.video}}});
  g.edges=[edge('v','extend','previous')];
  assert.deepEqual(planExecution(g).steps.map(s=>s.node),['v','extend']);
  assert.throws(()=>videoConfig(g,'extend'),/已生成/);
});

test('an old canvas tab cannot overwrite a saved revision or restore a deleted board',t=>{
  const store=storage(), previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:store});
  t.after(()=>{if(previous) Object.defineProperty(globalThis,'localStorage',previous);else delete globalThis.localStorage;});
  const id='same',initial=loadCanvas(id);
  saveCanvas(initial,id);
  const left=loadCanvas(id),right=loadCanvas(id);
  const latest=saveCanvas({...left,name:'新版本'},id);
  assert.throws(()=>saveCanvas(right,id),/另一窗口/);
  assert.equal(loadCanvas(id).name,'新版本');
  saveCanvas(latest,id);
  const open=loadCanvas(id);
  store.removeItem(store.key(0));
  assert.throws(()=>saveCanvas(open,id),/删除/);
  assert.equal(store.length,0);
});

test('dragging a node reuses revision analysis while editing inputs invalidates it',async()=>{
  const {createRevisionSelector}=await import(base+'revisions.ts');
  const select=createRevisionSelector(),g=scene(),baseline=select(g);
  const moved={...g,nodes:g.nodes.map(n=>({...n,position:{x:1,y:2},selected:true}))};
  assert.equal(select(moved),baseline);
  assert.notEqual(select({...moved,nodes:moved.nodes.map(n=>({...n,data:{...n.data}}))}),baseline);
  assert.notEqual(select({...g,edges:[]}),baseline);
});
