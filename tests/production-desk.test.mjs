import {after,test} from 'node:test';
import {registerHooks} from 'node:module';
import assert from 'node:assert/strict';
const hooks=registerHooks({resolve(s,c,next){
  return next(s.startsWith('.') && c.parentURL?.includes('/businesses/canvas/')?s.replace(/\.js$/,'.ts'):s,c);
}});
after(()=>hooks.deregister());
const base='../src/businesses/canvas/';
const {pronunciation,continuity,cameraDraft,shotList,snapshot,restoreCopy}=await import(base+'production.ts');
const {applyVideoRun,videoDefaults}=await import(base+'video-flow.ts');
const {transcriptCheck,sampleReport,frameDistance}=await import(base+'screening.ts');
const {visualNotes,localReviewBase,transcribeClip}=await import(base+'local-review.ts');
const {outfits,voiceDirection,castReferences,newCharacter}=await import(base+'characters.ts');
const {castPrompt}=await import(base+'cast.ts');
const config={...videoDefaults('doubao-seedance-2-0-mini-260615'),prompt:'谈论民勤',images:[]};

test('only relevant pronunciations enter the draft, malformed and ambiguous rows stop it',()=>{
  assert.equal(pronunciation('民勤','银行=yín háng'),'');
  assert.equal(pronunciation('民勤','民勤=mín qín\n重庆=chóng qìng').includes('重庆'),false);
  assert.match(pronunciation('民勤','民勤=mín qín'),/mín qín/);
  for(const s of ['民勤','民勤=','民勤=qin\n民勤=qu','民勤=错{读}','民勤=   '])assert.throws(()=>pronunciation('民勤',s));
});
test('direction honors fixed angles and flags continuity changes without changing the source',()=>{
  assert.match(cameraDraft('固定镜头',0,4),/固定机位/);
  assert.match(cameraDraft('两人对话',0,4),/轴线/);
  assert.match(cameraDraft('美食',1,3),/85mm/);
  assert.equal(continuity('白天左手拿杯','夜晚右手拿杯').length,2);
  assert.deepEqual(continuity('白天','白天'),[]);
});
test('wardrobe binds to one face and voice stays out of stills',()=>{
  const character={...newCharacter(),lockedId:'p',outfitId:'blue',speech:{pace:'舒缓',accent:'普通话'}};
  character.profile.name='夏';
  const face={runId:'face'},portrait={id:'p',image:face,config:{model:'',prompt:''}};
  const full=(id,reference)=>({id,image:{runId:id},config:{model:'m',reference,prompt:'短剧角色设定图 · 正面全身'}});
  const data={character,results:[portrait,full('red',face),full('blue',face),full('other',{runId:'other'})]};
  assert.equal(outfits(data).length,2);
  assert.equal(castReferences(data)[1].runId,'blue');
  assert.match(voiceDirection(character),/普通话/);
  const project={nodes:[{id:'c',data}],edges:[]};
  assert.doesNotMatch(castPrompt(project,'v','@夏 微笑',[]).prompt,/舒缓/);
  assert.match(castPrompt(project,'v','@夏 微笑',[],true).prompt,/舒缓/);
  character.outfitId='other';
  assert.deepEqual(castReferences(data),[face]);
});
test('timeline follows pinned clip order and repeated cuts, keeps old versions distinct',()=>{
  const clip=(id,duration)=>({id,config:{...config,duration}});
  const project={nodes:[{id:'a',data:{video:config,clips:[clip('new',6),clip('old',12)]}}],
    edges:['old','new','old'].map((clipId,i)=>({source:'a',target:'cut',targetHandle:'clip',id:String(i),data:{clipId}}))};
  const rows=shotList(project,'cut');
  assert.deepEqual(rows.map(s=>[s.start,s.end]),[[0,12],[12,18],[18,30]]);
  assert.equal(shotList(project)[0].end,5);
});
test('backup excludes job handles, cannot interrupt active work, restores as a separate project',()=>{
  const project={id:'a',storageRevision:'old',name:'项目',viewport:{zoom:1},edges:[],nodes:[{id:'n',data:{pending:{id:'job'}}}]};
  assert.throws(()=>snapshot(project),/任务/);
  project.nodes[0].data.pending.run={state:'failed'};
  const copy=restoreCopy(project,snapshot(project));
  assert.notEqual(copy.id,project.id);
  assert.equal(copy.storageRevision,undefined);
  assert.equal(copy.nodes[0].data.pending,undefined);
  assert.equal(project.nodes[0].data.pending.id,'job');
});
test('only matching completions keep the approved estimate, duplicate callbacks do not append',()=>{
  const data={videoPending:{id:'x',config,estimateCny:1.2}};
  const run={id:'x',state:'complete',url:'https://mock.invalid/clip',completedAt:'today',taskId:'a'};
  const next=applyVideoRun(data,run);
  assert.equal(next.clips[0].estimateCny,1.2);
  assert.equal(applyVideoRun(next,run),next);
  assert.equal(applyVideoRun(data,{...run,id:'y'}),data);
});
test('sample checks distinguish black frames, freeze, duration and transcript mismatches',()=>{
  const dark=new Uint8ClampedArray(8),bright=new Uint8ClampedArray(8).fill(200);
  assert.equal(frameDistance(dark,bright),200);
  assert.equal(sampleReport([dark,bright,bright,bright],4,6).length,3);
  assert.match(transcriptCheck('民勤你好','民曲你好'),/第 2 字/);
  assert.match(transcriptCheck('民勤，你好。','民勤你好'),/仍需听辨/);
});
test('opt-in local review uses the supplied port only, with no auth, redirects or retries',async t=>{
  for(const value of ['http://other.invalid','1','65536','8000/path','8000@elsewhere']) assert.throws(()=>localReviewBase(value));
  const calls=[];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    calls.push({url,options});return {ok:true,json:async()=>({choices:[{message:{content:'检查手部'}}],text:'民勤'})};
  });
  const options={port:'8080',model:'local',signal:new AbortController().signal};
  await assert.rejects(visualNotes(['https://other.invalid'],options));
  assert.equal(await visualNotes(['data:image/jpeg;base64,AA=='],options),'检查手部');
  assert.equal(await transcribeClip(new File(['mock'],'fixture.mp4'),options),'民勤');
  assert.equal(calls.length,2);
  for(const {url,options} of calls) {
    assert.equal(new URL(url).origin,'http://127.0.0.1:8080');
    assert.equal(options.redirect,'error');
    assert.equal(options.credentials,'omit');
  }
});
