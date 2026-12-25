// node --experimental-strip-types --test tests/canvas-characters.test.mjs
import { registerHooks } from 'node:module';
import { test,after } from 'node:test';
import assert from 'node:assert/strict';
const hooks=registerHooks({resolve(s,c,next){
  return next(s.startsWith('.') && c.parentURL?.includes('/businesses/canvas/')?s.replace(/\.js$/,'.ts'):s,c);
}});
after(()=>hooks.deregister());
const base='../src/businesses/canvas/';
const {newCharacter,characterConfig,characterCover,addCharacterImage,saveCharacter,listCharacters,removeCharacter,views}=await import(base+'characters.ts');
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

test('seven character views prefer Seedream 5.5 and include visual traits only',()=>{
  const data=role();
  assert.equal(Object.keys(views).length,7);
  for (const [view,[label,ratio]] of Object.entries(views)) {
    data.character.view=view;
    const c=characterConfig(data,models);
    assert.ok(c.prompt.includes(label));
    assert.match(c.prompt,/米白色西装/);
    assert.doesNotMatch(c.prompt,/温柔低沉/);
    assert.equal(c.ratio,ratio);
    assert.equal(c.model,models[1]);
    assert.equal(c.reference,undefined);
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
