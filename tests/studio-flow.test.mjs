import { registerHooks } from 'node:module';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const hooks = registerHooks({ resolve(s, ctx, next) {
  return next(s.startsWith('.') && ctx.parentURL?.includes('/src/') ? s.replace(/\.js$/, '.ts') : s, ctx);
}});
after(() => hooks.deregister());
const studio = await import('../src/businesses/video-generation/client/studio-state.ts');
const roles = await import('../src/businesses/canvas/characters.ts');
const { loadCanvas } = await import('../src/businesses/canvas/canvas-store.ts');
const { readOutcome, recordOutcome } = await import('../src/businesses/video-generation/workflow/studio-outcome.ts');

function storage() {
  const items = new Map();
  return {
    get length() { return items.size; },
    key: i => [...items.keys()][i],
    getItem: k => items.get(k) ?? null,
    setItem: (k,v) => items.set(k,v),
  };
}
function actor(name) {
  const character = roles.newCharacter();
  character.profile.name = name;
  return { data:{ character } };
}

test('切换模板保留手写内容，重名片段按最长角色名匹配', () => {
  const replace = s => studio.replaceTemplate(s,['剧情','商品'],'商品');
  assert.equal(replace(replace('剧情\n我的剧情')), '我的剧情\n商品');
  const actors = [actor('林'), actor('林夕')];
  assert.deepEqual(studio.mentioned('@林夕 推门，@林夕 回头',actors),[actors[1]]);
});

test('工作区未匹配时不回退到其他会话目录', () => {
  const session = {id:'a',cwd:'/a'};
  assert.equal(studio.workspaceTarget([], 'b', session),'');
  assert.equal(studio.workspaceTarget([{workspaceId:'b',path:'/b'}], 'b', session),'/b');
  assert.equal(studio.workspaceTarget([], null, session),'');
});

test('创意生成画布时连接角色与素材，副本不继承执行任务', t => {
  const old = Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:storage()});
  t.after(() => old ? Object.defineProperty(globalThis,'localStorage',old) : delete globalThis.localStorage);
  const id = studio.newBoard('/A','初稿',undefined,'@林夕 回头',{
    spec:{ratio:'9:16',duration:10,quality:'720P'},roles:[actor('林夕')],refs:[{id:'asset'}],
  });
  const board = loadCanvas(id);
  assert.equal(board.nodes[0].data.video.duration,10);
  assert.deepEqual(board.edges.map(e=>e.targetHandle),['cast','references']);
  assert.ok(board.edges.every(e=>e.target===board.nodes[0].id && board.nodes.some(n=>n.id===e.source)));
  board.execution = {id:'exec'};
  board.nodes[0].data.videoPending = {id:'pending'};
  const copy = loadCanvas(studio.newBoard('/A','副本',board));
  assert.notEqual(copy.id,board.id);
  assert.equal(copy.execution,undefined);
  assert.equal(copy.nodes[0].data.videoPending,undefined);
  assert.equal(studio.independentCanvases('/A').length,2);
  assert.equal(studio.independentCanvases('/B').length,0);
});

test('角色生成保留锁定形象，重复回调和过期任务不覆盖档案', () => {
  const db = storage();
  const {data} = actor('林夕');
  Object.assign(data,roles.addCharacterImage(data,{url:'https://example.org/old.png'}));
  data.character.lockedId = data.displayVersion;
  data.character.view = 'turnaround';
  const config = roles.characterConfig(data,['seedream-5-5']);
  assert.equal(config.ratio,'16:9');
  const entry = roles.beginLibraryImage(data,'task',config,db);
  assert.throws(()=>roles.saveCharacter(entry.data,false,db));
  const run = {id:'task',state:'complete',image:{url:'https://example.org/new.png'}};
  assert.equal(roles.finishLibraryImage(entry,{...run,id:'other'},db),undefined);
  const done = roles.finishLibraryImage(entry,run,db);
  assert.equal(roles.characterCover(done.data).image.url,config.reference.url);
  assert.equal(roles.finishLibraryImage(entry,run,db),undefined);
  assert.equal(roles.listCharacters(db)[0].data.results.length,2);
});

test('只有同一所有者和审核版本的本地成片可交付', async t => {
  const root = await mkdtemp(join(tmpdir(),'studio-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const project = {id:randomUUID(),owner:'a'};
  const videoPath = join(root,'video.mp4');
  await writeFile(videoPath,'fixture');
  const read = () => readOutcome(root,project,'p');
  await recordOutcome(root,project,'p',{status:'succeeded',videoPath});
  assert.equal((await read()).status,'completed');
  assert.equal(await readOutcome(root,{...project,owner:'b'},'p'),null);
  assert.equal(await readOutcome(root,project,'q'),null);
  await rm(videoPath);
  assert.equal(await read(),null);
  await recordOutcome(root,project,'p',{status:'failed'});
  assert.equal((await read()).status,'failed');
});

test('历史项目与独立画布不因更新重新显示，原数据保留', t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:storage()});
  t.after(() => previous ? Object.defineProperty(globalThis,'localStorage',previous) : delete globalThis.localStorage);
  const legacy = studio.newBoard('/A','旧画布');
  const key = localStorage.key(0);
  const old = loadCanvas(legacy);
  delete old.canvasEligible;
  old.updatedAt = Date.now()+10000;
  localStorage.setItem(key, JSON.stringify(old));
  const current = studio.newBoard('/A','新画布');
  assert.deepEqual(studio.independentCanvases('/A').map(row=>row.id),[current]);
  assert.equal(loadCanvas(legacy).name,'旧画布');
  assert.equal(studio.supportsProjectCanvas({projectId:'old'}),false);
  assert.equal(studio.supportsProjectCanvas({canvasEligible:true}),false);
  assert.equal(studio.supportsProjectCanvas({projectId:'new',canvasEligible:true}),true);
});

test('工作台仅保留同审核方案可验证的历史文件，文件被覆盖后移出对比', async t=>{
  const root=await mkdtemp(join(tmpdir(),'成片对比 '));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const project={id:randomUUID(),owner:'a'};
  const files=['a','b','c'].map(id=>join(root,id+'.mp4'));
  for (const file of files) await writeFile(file,'clip');
  const save=(videoPath,plan='approved')=>recordOutcome(root,project,plan,{status:'succeeded',videoPath});
  await save(files[0]);
  await save(files[1]);
  assert.deepEqual((await readOutcome(root,project,'approved')).versions,[files[0]]);
  await writeFile(files[0],'replacement');
  assert.equal((await readOutcome(root,project,'approved')).versions,undefined);
  await save(files[2],'new');
  assert.equal((await readOutcome(root,project,'new')).versions,undefined);
});

test('工作台费用只统计对应的已成功任务，去重并区分未结算与零元', async t=>{
  const root=await mkdtemp(join(tmpdir(),'工作台 费用 '));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const project={id:randomUUID(),owner:'a',planning:{steps:[{},{},{},{}]}};
  const segments=['one','one','two'].map(taskId=>({taskId,status:'succeeded',videoUrl:'https://example.invalid'}));
  const save=tasks=>recordOutcome(root,project,'p',{paused:true,remainingSeconds:10,segments,
    actualCost:{source:'relay_settlement',currency:'CNY',tasks}});
  const read=()=>readOutcome(root,project,'p');
  await save([{taskId:'one',status:'settled',quota:12,amount:0.12},{taskId:'foreign',status:'settled',quota:400,amount:4}]);
  const result=await read();
  assert.equal(result.total,4);
  assert.equal(result.billed.cny,0.12);
  assert.equal(result.billed.pending,1);
  assert.equal(result.billed.lines.length,2);
  assert.equal(result.billed.lines[1].cny,null);
  await save([]);
  assert.equal((await read()).billed.cny,null);
  await save([{taskId:'one',status:'settled',quota:0,amount:0}]);
  assert.equal((await read()).billed.cny,0);
});
