import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({stdin:{contents:`
  export * from './src/businesses/canvas/image-connections.ts';
  export * from './src/businesses/canvas/graph-history.ts';
  export * from './src/businesses/canvas/canvas-store.ts';
`,resolveDir:process.cwd()}, bundle:true, write:false, platform:'node', format:'esm'});
const {connectionError, outputImage, replaceImageReference, removeImageLinks, restoreGraph, loadCanvas, saveCanvas} =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

const model = 'doubao-seedream-5-5-261028';
const image = {name:'first',url:'https://fixture.invalid/first.png',runId:'first'};
const config = {prompt:'Original',model};
const node = id => ({id,type:'image-generation',position:{x:0,y:0},data:{config,results:[{image,config}]}});
const baseline = () => ({id:'graph',name:'Graph',nodes:['a','b','c'].map(node),edges:[],
  viewport:{x:0,y:0,zoom:1},createdAt:1,updatedAt:1});
const edge = (source,target) => ({id:source+target,source,target});

test('rejects self links, duplicates, cycles and targets with unavailable models', () => {
  const initial = baseline();
  assert.match(connectionError(initial,edge('a','a'),[model]),/节点不能连接自身/);
  assert.match(connectionError(initial,edge('a','b'),[]),/模型/);
  const first = replaceImageReference(initial,'b',image,edge('a','b'));
  assert.match(connectionError(first,edge('a','b'),[model]),/已经/);
  const second = replaceImageReference(first,'c',image,edge('b','c'));
  assert.match(connectionError(second,edge('c','a'),[model]),/循环/);
  assert.equal(connectionError(second,edge('a','c'),[model]),'');
});

test('pins linked images to the chosen result and removes references without removing outputs', () => {
  const initial = baseline();
  const linked = replaceImageReference(initial,'b',image,edge('a','b'));
  const newer = {...image,runId:'second',url:'https://fixture.invalid/second.png'};
  linked.nodes[0] = {...linked.nodes[0],data:{...linked.nodes[0].data,results:[{image:newer,config},...linked.nodes[0].data.results]}};
  assert.equal(outputImage(linked,'a'),newer);
  assert.equal(linked.nodes[1].data.config.reference,image);
  const unlinked = removeImageLinks(linked,linked.edges);
  assert.equal(unlinked.nodes[1].data.config.reference,undefined);
  assert.equal(outputImage(unlinked,'a'),newer);
  assert.equal(linked.edges.length,1);
});

test('graph undo preserves live task data and blocks removing a pending node', () => {
  const initial = baseline();
  const linked = replaceImageReference(initial,'b',image,edge('a','b'));
  const pending = {id:'task',config};
  const live = {...linked,nodes:linked.nodes.map(item => item.id === 'b'
    ? {...item,data:{...item.data,pending,config:{...item.data.config,prompt:'Edited after link'}}} : item)};
  const undone = restoreGraph(live,linked,initial);
  assert.equal(undone.nodes[1].data.pending,pending);
  assert.equal(undone.nodes[1].data.config.prompt,'Edited after link');
  assert.equal(undone.nodes[1].data.config.reference,undefined);
  assert.equal(restoreGraph(live,linked,{...initial,nodes:[initial.nodes[0]]}),null);
});

test('legacy project restores with no links and round-trips history and pinned edges', () => {
  const globalStorage = globalThis.localStorage;
  const {edges:_, ...old} = baseline();
  let json = JSON.stringify(old);
  globalThis.localStorage = {getItem:()=>json,setItem:(_key,value)=>{json=value;}};
  try {
    const migrated = loadCanvas();
    assert.deepEqual(migrated.edges,[]);
    const linked = replaceImageReference(migrated,'b',image,edge('a','b'));
    saveCanvas(linked);
    assert.deepEqual(loadCanvas().edges,linked.edges);
    assert.equal(loadCanvas().nodes[1].data.config.reference.runId,'first');
  } finally {
    if (globalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = globalStorage;
  }
});
