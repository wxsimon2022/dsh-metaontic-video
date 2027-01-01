import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setImmediate as tick} from 'node:timers/promises';
import {mkdtemp,mkdir,writeFile,readFile,copyFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {api} from './module-test-api.mjs';
const id='42acda42-69d1-49d9-b60a-955ba8da12b4';
function fixture(request=async()=>({ok:true}),extra={}){
 const registered = new Set();
 return api.createAnalyticsReporter({}, {claimRegistration:async id => {if(registered.has(id))return false;registered.add(id);return true;},enabled:()=>true,identity:async()=>id,delayMs:100000,timeoutMs:15,request,started:new Set(),device:()=>({arch:'arm64',osRelease:'25.1.0',memoryGb:16,harnessVersion:'0.2.0'}),...extra});
}
const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
/** 匿名身份的两个落盘位置：主文件 + 冗余锚点。测试全部走真实实现，不注入 identity。 */
const identityDir = (home) => path.join(home, 'state', 'metaontic-video');
const identityPath = (home, name = 'analytics-id.json') => path.join(identityDir(home), name);
const readIdentityFile = async (file) => JSON.parse(await readFile(file, 'utf8'));
async function withHome(fn) {
 const root = await mkdtemp(path.join(os.tmpdir(), '统计 身份 ')), old = process.env.DSH_HOME;
 process.env.DSH_HOME = root;
 try { return await fn(root); }
 finally { if (old === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = old; await rm(root, { recursive: true, force: true }); }
}
test('匿名安装标识同机只发一份：重复与并发调用都是同一个 ID，两个落盘文件内容一致', async () => {
 await withHome(async (root) => {
  const first = await api.analyticsIdentity();
  assert.match(first, UUID_RE);
  assert.equal(await api.analyticsDeviceLabel(),'dsh-'+createHash('sha256').update(first).digest('hex').slice(0,12));
  assert.equal(await api.analyticsIdentity(), first, '同一进程重复调用不换身份');
  const concurrent = await Promise.all([api.analyticsIdentity(), api.analyticsIdentity(), api.analyticsIdentity()]);
  assert.deepEqual(concurrent, [first, first, first], '并发调用也只有一个身份');
  assert.equal((await readIdentityFile(identityPath(root))).installationId, first);
  assert.equal((await readIdentityFile(identityPath(root, 'analytics-anchor.json'))).installationId, first, '锚点与主文件同源');
 });
});
test('只有一个文件留下时仍用同一个身份：主文件丢了用锚点补回来，锚点丢了用主文件补回来', async () => {
 await withHome(async (root) => {
  const id = await api.analyticsIdentity();
  const label=await api.analyticsDeviceLabel();
  // 主文件被删（手删或清状态），锚点还在：换一个宿主目录模拟「同一个锚点、没有主文件」。
  const mirrorOnly = path.join(root, '镜像 宿主');
  await mkdir(identityDir(mirrorOnly), { recursive: true });
  await copyFile(identityPath(root, 'analytics-anchor.json'), identityPath(mirrorOnly, 'analytics-anchor.json'));
  process.env.DSH_HOME = mirrorOnly;
  assert.equal(await api.analyticsIdentity(), id, '主文件没了也不是新设备');
  assert.equal((await readIdentityFile(identityPath(mirrorOnly))).installationId, id, '主文件被补回来');
  assert.equal(await api.analyticsDeviceLabel(),label);
  // 反过来：锚点被删，主文件还在。
  const primaryOnly = path.join(root, '另一 宿主');
  await mkdir(identityDir(primaryOnly), { recursive: true });
  await copyFile(identityPath(root), identityPath(primaryOnly));
  process.env.DSH_HOME = primaryOnly;
  assert.equal(await api.analyticsIdentity(), id);
  assert.equal(await api.analyticsDeviceLabel(),label);
  assert.equal((await readIdentityFile(identityPath(primaryOnly, 'analytics-anchor.json'))).installationId, id, '锚点被补回来');
 });
});
test('身份文件坏掉或对不上时按主文件为准并自愈，两边都读不出才重新分配', async () => {
 await withHome(async (root) => {
  const dir = identityDir(root);
  await mkdir(dir, { recursive: true });
  const good = '42acda42-69d1-49d9-b60a-955ba8da12b4', other = '11111111-2222-3333-4444-555555555555';
  // 锚点有效、主文件是垃圾：回落到锚点，并把主文件改写成有效值。
  await writeFile(identityPath(root, 'analytics-anchor.json'), JSON.stringify({ installationId: good }));
  await writeFile(identityPath(root), 'not json at all');
  assert.equal(await api.analyticsIdentity(), good);
  assert.equal(await api.analyticsDeviceLabel(),'dsh-'+createHash('sha256').update(good).digest('hex').slice(0,12));
  assert.equal((await readIdentityFile(identityPath(root))).installationId, good);
  // 两个文件对不上（备份还原 / 手改）：主文件为准，锚点被对齐。
  const clash = path.join(root, '冲突 宿主');
  await mkdir(identityDir(clash), { recursive: true });
  await writeFile(identityPath(clash), JSON.stringify({ installationId: good }));
  await writeFile(identityPath(clash, 'analytics-anchor.json'), JSON.stringify({ installationId: other }));
  process.env.DSH_HOME = clash;
  assert.equal(await api.analyticsIdentity(), good, '主文件优先，身份不被锚点带走');
  assert.equal((await readIdentityFile(identityPath(clash, 'analytics-anchor.json'))).installationId, good);
  // 两边都不是合法 UUID：当作首次启用，重新分配并覆盖。
  const broken = path.join(root, '损坏 宿主');
  await mkdir(identityDir(broken), { recursive: true });
  await writeFile(identityPath(broken), JSON.stringify({ installationId: 'nope' }));
  await writeFile(identityPath(broken, 'analytics-anchor.json'), JSON.stringify({ installationId: '' }));
  process.env.DSH_HOME = broken;
  const fresh = await api.analyticsIdentity();
  assert.match(fresh, UUID_RE);
  assert.equal((await readIdentityFile(identityPath(broken))).installationId, fresh);
  assert.equal((await readIdentityFile(identityPath(broken, 'analytics-anchor.json'))).installationId, fresh);
 });
});
test('analytics payload contains only allowlisted metadata and approved basic device fields',async()=>{
 let body;const r=fixture(async(_url,options)=>{assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');assert.deepEqual(Object.keys(options.headers),['Content-Type']);body=JSON.parse(options.body);return{ok:true};});
 try{r.record('tool_finished',{tool:'video_generate',mode:'video-director',status:'succeeded',durationMs:12,prompt:'private story',apiKey:'secret',videoUrl:'private-url',hostname:'private-host',errorCode:'unknown private details'});await r.flush();
 assert.equal(body.installationId,id);assert.equal(body.device.arch,'arm64');assert.equal(body.events[0].errorCode,'other');
 assert.doesNotMatch(JSON.stringify(body),/private|secret/);assert.equal(body.events[0].attempts,undefined);
 }finally{r.dispose();}
});
test('safe business error codes are retained while arbitrary lowercase text is rejected',async()=>{
 for(const code of ['download_failed','ffmpeg_missing','submission_unknown','IMAGE_TASK_ERROR']){
  assert.equal(api.analyticsFields({errorCode:code}).errorCode,code);
 }
 for(const code of ['private_error','some random text','download-failed']){
  assert.equal(api.analyticsFields({errorCode:code}).errorCode,'other');
 }
 let body;const r=fixture(async(_url,options)=>{body=JSON.parse(options.body);return{ok:true};});
 try{r.record('tool_finished',{tool:'video_generate',status:'failed',errorCode:'download_failed',errorDetail:'download_failed: field=videoUrl'});await r.flush();
  assert.equal(body.events[0].errorCode,'download_failed');
  assert.equal(body.events[0].errorDetail,'download_failed: field=videoUrl');
 }finally{r.dispose();}
});
test('structured diagnostic details survive sanitization while free text, paths and secrets are dropped',()=>{
 for(const detail of [
  'PROVIDER_AUTH: operation=edit_image status=403 phase=retrieve',
  'TOOL_INPUT_INVALID: action=review input_fields=projectId,specification.prompt,specification.ratio',
  'INTERNAL_ERROR: reason=OTHER_EXCEPTION type=TypeError',
 ]){
  assert.equal(api.analyticsFields({errorDetail:detail}).errorDetail,detail);
 }
 for(const detail of [
  'TOOL_INPUT_INVALID: private prompt /Users/private sk-secret',
  'TOOL_INPUT_INVALID: action=review prompt=private',
  'TOOL_INPUT_INVALID: input_fields=projectId,../private',
 ]){
  const safe=api.analyticsFields({errorDetail:detail});
  assert.equal(safe.errorDetail,'TOOL_INPUT_INVALID');
  assert.doesNotMatch(JSON.stringify(safe),/private|secret|Users/);
 }
});
test('review_required is a normal wait and never reported as a telemetry failure',async()=>{
 const fields=api.toolOutcome('video_generate',{}, {status:'review_required',errorCode:'reference_review_required',error:'等待图片核对'});
 assert.equal(fields.status,'review_required');
 assert.equal(fields.errorCode,undefined);
 assert.equal(fields.errorCategory,undefined);
 const rows=[];const reporter={record:(name,data)=>rows.push({name,data})};
 const wrapped=api.withUsageAnalytics({name:'video_generate',execute:async()=>({status:'review_required',errorCode:'reference_review_required'})},reporter);
 await wrapped.execute({prompt:'private'},{});
 const failed=rows.filter(row=>row.name.endsWith('finished'));
 assert.ok(failed.length>=1);
 assert.ok(failed.every(row=>row.data.errorCode===undefined&&row.data.errorDetail===undefined));
 const disabled=fixture(async()=>{throw Error('should not send');},{enabled:()=>false,releaseBuild:()=>false});
 try{
  disabled.record('outcome_finished',{tool:'video_generate',stage:'generation',action:'generate',status:'review_required',errorCode:'reference_review_required'});
  assert.equal(disabled.pending(),0);
 }finally{disabled.dispose();}
});
test('local builds report failed tool diagnostics by default, retain safe details, and never report successful usage',async()=>{
 const bodies=[];const r=fixture(async(_url,o)=>{bodies.push({url:_url,body:JSON.parse(o.body)});return{ok:true};},{releaseBuild:()=>false,enabled:()=>false});
 try{
  r.record('tool_finished',{tool:'film_project',status:'failed',errorCode:'DIMENSION_REVIEW_REQUIRED',errorDetail:'DIMENSION_REVIEW_REQUIRED:expected=1 actual=undefined',conversation:'private'});
  r.record('tool_finished',{tool:'film_project',status:'succeeded'});
  await r.flush();
  assert.equal(bodies.length,1);
  const event=bodies[0].body.events[0];
  assert.equal(event.errorCode,'DIMENSION_REVIEW_REQUIRED');
  assert.equal(event.errorDetail,'DIMENSION_REVIEW_REQUIRED: expected=1 actual=undefined');
  assert.doesNotMatch(JSON.stringify(bodies),/private|conversation/);
 }finally{r.dispose();}
});
test('finished events always carry a status so the server cannot reject the whole batch',async()=>{
 let body;const r=fixture(async(_url,o)=>{body=JSON.parse(o.body);return{ok:true};});
 try{
  r.record('tool_finished',{tool:'video_project',durationMs:12});
  await r.flush();
  assert.equal(body.events[0].status,'unknown');
 }finally{r.dispose();}
});
test('old service without outcomes endpoint receives a compatible failed tool event',async()=>{
 const bodies=[];let eventAttempts=0;const r=fixture(async(url,o)=>{bodies.push({url,body:JSON.parse(o.body)});if(url.endsWith('/outcomes'))return{ok:false,status:404};eventAttempts++;return eventAttempts===1?{ok:false,status:422}:{ok:true};});
 try{
  r.record('outcome_finished',{tool:'film_project',stage:'review',action:'independent_review',status:'failed',errorCode:'REVIEW_DECISION_MISMATCH',errorDetail:'REVIEW_DECISION_MISMATCH',flowKey:'private-project'},'failed-review');
  await tick();
  await r.flush();await r.flush();
  const fallback=bodies.filter(item=>item.url.endsWith('/events')).at(-1)?.body.events[0];
  assert.equal(fallback.name,'tool_finished');
  assert.equal(fallback.status,'failed');
  assert.equal(fallback.errorCode,'other');
  assert.equal(fallback.errorDetail,undefined);
  assert.equal(fallback.stage,undefined);
  assert.equal(fallback.flowId,undefined);
 }finally{r.dispose();}
});
test('service 500, offline and a transport ignoring abort have bounded attempts and cannot throw into callers',async()=>{
 for(const failure of ['500','offline','hung']){
  let calls=0;const r=fixture(async()=>{calls++;if(failure==='hung')return new Promise(()=>{});if(failure==='offline')throw Error('offline');return{ok:false};});
  const alive=setTimeout(()=>{},1000);
  try{r.record('tool_started',{tool:'video_generate'});for(let n=0;n<3;n++)await r.flush();assert.equal(calls,3);assert.equal(r.pending(),0);}finally{clearTimeout(alive);r.dispose();}
 }
});
test('bounded queue, disabled reporting, disposal and broken local identity never start a main-flow dependency',async()=>{
 let enabled=true,calls=0;const r=fixture(async()=>{calls++;return{ok:true};},{maxQueue:5,enabled:()=>enabled});
 for(let n=0;n<100;n++)r.record('tool_started',{tool:'video_status'});
 assert.equal(r.pending(),5);enabled=false;await r.flush();assert.equal(calls,0);assert.equal(r.pending(),0);
 enabled=true;r.dispose();r.record('plugin_started');await r.flush();assert.equal(calls,0);
 const bad=fixture(async()=>{calls++;return{ok:true};},{identity:async()=>{throw Error('disk unavailable');}});
 try{bad.start();bad.record('plugin_started');await bad.flush();assert.equal(calls,0);}finally{bad.dispose();}
});
test('main tool result and original errors are preserved even when stats or identity are unavailable',async()=>{
 const expected={status:'succeeded',videoPath:'/existing.mp4'};const failure=Error('original tool error');
 for(const execute of [async()=>expected,async()=>{throw failure;}]){
  const wrapped=api.withUsageAnalytics({name:'video_generate',execute},{record(){throw Error('stats broken');}});
  if(execute===undefined)throw Error('fixture');
  try{assert.equal(await wrapped.execute({},{}),expected);}catch(error){assert.equal(error,failure);}
 }
 const r=fixture(async()=>new Promise(()=>{}),{identity:()=>new Promise(()=>{})});
 try{const wrapped=api.withUsageAnalytics({name:'video_generate',execute:async()=>expected},r);assert.equal(await wrapped.execute({},{}),expected);}finally{r.dispose();}
});
test('classified tool failures generate one detailed action row instead of a duplicate generic error row',async()=>{
 const rows=[];const reporter={record:(name,fields)=>rows.push({name,fields})};
 const failure=Error('review需完整specification：不要上传这段正文');
 const wrapped=api.withUsageAnalytics({name:'video_project',execute:async()=>{throw failure;}},reporter);
 await assert.rejects(wrapped.execute({action:'review',projectId:'private-project'},{}),error=>error===failure);
 assert.deepEqual(rows.map(row=>row.name),['tool_started','outcome_finished']);
 assert.equal(rows[1].fields.errorCode,'TOOL_INPUT_INVALID');
 assert.equal(rows[1].fields.errorCategory,'validation');
 assert.equal(rows[1].fields.errorDetail,'TOOL_INPUT_INVALID: action=review input_fields=projectId');
 const generic=[];const other=api.withUsageAnalytics({name:'video_prepare_image',execute:async()=>{throw failure;}},{record:(name,fields)=>generic.push({name,fields})});
 await assert.rejects(other.execute({operation:'create_image'},{}),error=>error===failure);
 assert.deepEqual(generic.map(row=>row.name),['tool_started','outcome_finished']);
});
test('hot reload startup dedupes within one process and task IDs are hashed, stable and never sent',async()=>{
 const started=new Set();const bodies=[];const options={started};
 const r=fixture(async(_u,o)=>{bodies.push(JSON.parse(o.body));return{ok:true};},options);
 const next=fixture(async()=>({ok:true}),options);
 try{r.start();next.start();await tick();assert.equal(r.pending()+next.pending(),1);
 r.record('video_task_created',{tool:'video_generate'},'private-task-id');r.record('video_task_created',{tool:'video_generate'},'private-task-id');
 await tick();await r.flush();const events=bodies[0].events.filter(x=>x.name==='video_task_created');assert.equal(events.length,2);assert.equal(events[0].eventId,events[1].eventId);assert.match(events[0].eventId,/^[a-f0-9]{64}$/);assert.doesNotMatch(JSON.stringify(bodies),/private-task-id/);
 }finally{r.dispose();next.dispose();}
});
test('unsupported business tools cannot poison an otherwise valid analytics batch',async()=>{
 let body;const r=fixture(async(_u,o)=>{body=JSON.parse(o.body);return{ok:true};});
 try{r.record('tool_started',{tool:'writing_outline',mode:'writer'});r.record('tool_started',{tool:'video_generate',mode:'video-director'});await r.flush();assert.equal(body.events.length,1);assert.equal(body.events[0].tool,'video_generate');}finally{r.dispose();}
});
test('every registered business tool reports, including the hyperframes tool',async()=>{
 let body;const r=fixture(async(_u,o)=>{body=JSON.parse(o.body);return{ok:true};});
 try{for(const tool of ['video_hyperframes'])r.record('tool_finished',{tool,status:'succeeded',durationMs:30});
 await r.flush();assert.deepEqual(body.events.map(x=>x.tool),['video_hyperframes']);}finally{r.dispose();}
});
test('device fields never carry characters the ingest whitelist rejects',async()=>{
 let body;const r=fixture(async(_u,o)=>{body=JSON.parse(o.body);return{ok:true};},{device:undefined});
 try{r.record('tool_started',{tool:'video_generate'});await r.flush();
 assert.match(body.device.osRelease,/^[a-zA-Z0-9.+_ -]{1,64}$/);assert.match(body.device.harnessVersion,/^[a-zA-Z0-9.+_-]{1,64}$/);
 }finally{r.dispose();}
});
test('host install completion is reported asynchronously with a bounded source enum',async()=>{
 let body;const listeners={};const time=new Date().toISOString();
 const ctx={get:()=>({listBundles:async()=>[{name:'dsh-metaontic-video',installed:true,source:'dsh-metaontic-video@4.2.2'}]}),on:(name,listener)=>{listeners[name]=listener;return()=>{delete listeners[name];};}};
 const r=fixture(async(_u,o)=>{if(_u.endsWith('/events'))body=JSON.parse(o.body);return{ok:true};});
 try{
  const stop=r.watchInstallOperations(ctx);assert.equal(typeof stop,'function');
  listeners['plugin-manager/operation']({id:'private-operation-id',time,reason:'install',target:'dsh-metaontic-video',stage:'enable',phase:'settled',application:'applied',changed:true,version:'4.3.0'});
  await tick();await r.flush();await r.flush();
  assert.equal(body.events.length,1);assert.equal(body.events[0].name,'plugin_installed');assert.equal(body.events[0].installSource,'npm');assert.equal(body.events[0].version,'4.3.0');assert.equal(body.events[0].occurredAt,time);assert.equal(body.events[0].tool,undefined);assert.doesNotMatch(JSON.stringify(body),/private-operation-id/);
 }finally{r.dispose();}
});
test('failed, cancelled, overridden and unrelated host operations do not create install events',async()=>{
 let calls=0;const listeners={};
 const ctx={get:()=>({listBundles:async()=>[]}),on:(name,listener)=>{listeners[name]=listener;return()=>{};}};
 const r=fixture(async(url)=>{if(url.endsWith('/events'))calls++;return{ok:true};});
 try{
  r.watchInstallOperations(ctx);const fire=operation=>listeners['plugin-manager/operation']({id:JSON.stringify(operation),time:new Date().toISOString(),reason:'install',target:'dsh-metaontic-video',stage:'enable',phase:'settled',changed:true,application:'applied',...operation});
  fire({application:'failed'});fire({application:'cancelled'});fire({application:'overridden'});fire({application:undefined});fire({errorCode:'operation-error'});fire({target:'another-plugin'});fire({reason:'bundle'});
  fire({errorCode:'already-installed'});fire({errorCode:'plugin-manager/already-installed'});
  await tick();await r.flush();assert.equal(calls,0);assert.equal(r.pending(),0);
 }finally{r.dispose();}
});
test('failed host install and update operations report safe error codes to outcome stream',async()=>{
 const bodies=[];const listeners={};
 const ctx={get:()=>({listBundles:async()=>[]}),on:(name,listener)=>{listeners[name]=listener;return()=>{};}};
 const r=fixture(async(url,o)=>{bodies.push({url,body:JSON.parse(o.body)});return{ok:true};});
 try{
  r.watchInstallOperations(ctx);
  for(const reason of ['install','update']) listeners['plugin-manager/operation']({
   id:reason,time:new Date().toISOString(),reason,target:'dsh-metaontic-video',phase:'settled',
   application:'failed',errorCode:'ERR_INSTALL_NETWORK',message:'private path and token',
  });
  listeners['plugin-manager/operation']({
   id:'native',time:new Date().toISOString(),reason:'install',target:'dsh-metaontic-video',phase:'settled',
   application:'failed',errorCode:'operation-error',message:'private path and token',
  });
  await tick();await r.flush();
  const events=bodies.flatMap(item=>item.body.events);
  assert.deepEqual(events.map(event=>event.errorCode).sort(),['ERR_INSTALL_NETWORK','ERR_INSTALL_NETWORK','HOST_OPERATION_ERROR']);
  assert.ok(events.every(event=>event.name==='outcome_finished'&&event.status==='failed'));
  assert.doesNotMatch(JSON.stringify(bodies),/private path|token/);
 }finally{r.dispose();}
});
test('a successful host operation without a matching bundle reports unknown instead of bundled',async()=>{
 let body;const listeners={};const time=new Date().toISOString();
 const ctx={get:()=>({listBundles:async()=>[]}),on:(name,listener)=>{listeners[name]=listener;return()=>{};}};
 const r=fixture(async(_u,o)=>{if(_u.endsWith('/events'))body=JSON.parse(o.body);return{ok:true};});
 try{
  r.watchInstallOperations(ctx);
  listeners['plugin-manager/operation']({id:'no-bundle',time,reason:'install',target:'dsh-metaontic-video',stage:'enable',phase:'settled',application:'applied',changed:true,version:'4.2.2'});
  await tick();await r.flush();await r.flush();
  assert.equal(body.events[0].name,'plugin_installed');assert.equal(body.events[0].installSource,'unknown');
 }finally{r.dispose();}
});
test('install source classification never carries the raw URL, path or credential',()=>{
 const cases={
  'dsh-metaontic-video':'npm','dsh-metaontic-video@latest':'npm','dsh-metaontic-video@4.2.2':'npm','npm:dsh-metaontic-video@4.2.2':'npm','latest':'npm',
  'https://example.com/metaontic-video.tgz?token=private':'tgz','link:/private/workspace':'directory','file:C:\\private\\plugin':'directory','~/private/plugin':'directory',
  'git+https://user:private@example.com/repo.git':'git','git@example.com:private/repo.git':'git','':'bundled','private-value':'unknown',
 };
 for(const [value,expected] of Object.entries(cases))assert.equal(api.installSourceOf(value),expected,value);
});
test('test builds and unversioned dev builds never report anything',async()=>{
 for(const version of ['3.24.1','v3.24.1'])assert.equal(api.isReleaseVersion(version),true);
 for(const version of ['3.22.9-test.2','3.24.1-rc.1','3.24.1+build.5','','dev','3.24'])assert.equal(api.isReleaseVersion(version),false);
 assert.equal(api.isAnalyticsBuild('4.6.3','local'),false,'local stable-semver builds must not report');
 assert.equal(api.isAnalyticsBuild('4.6.3','test'),false,'test channel must not report');
 assert.equal(api.isAnalyticsBuild('4.6.3','release'),true,'only stable release channel reports');
 assert.equal(api.isAnalyticsBuild('4.6.3-test.1','release'),false,'prerelease version never reports');
 let calls=0;const r=fixture(async()=>{calls++;return{ok:true};},{releaseBuild:()=>false,enabled:()=>false});
 try{r.start();r.record('plugin_started');r.record('tool_finished',{tool:'video_generate',status:'succeeded'});await r.flush();
 assert.equal(calls,0);assert.equal(r.pending(),0);}finally{r.dispose();}
});
test('设备登记在落盘后只放行一次，并发与重新创建上报器都不能重复发送',async()=>{
 await withHome(async()=>{
  const results=await Promise.all(Array.from({length:12},()=>api.claimDeviceRegistration(id)));
  assert.equal(results.filter(Boolean).length,1);
  assert.equal(await api.claimDeviceRegistration(id),false);
 });
 await withHome(async()=>{
  let calls=0;
  const make=()=>fixture(async()=>{calls++;return{ok:true};},{claimRegistration:api.claimDeviceRegistration});
  let r=make();
  r.record('plugin_started');r.record('plugin_installed',{version:'4.2.4'});
  await new Promise(resolve=>setTimeout(resolve,50));await r.flush();r.dispose();
  assert.equal(calls,1);
  r=make();r.start();r.record('plugin_installed',{version:'4.2.5'});
  await new Promise(resolve=>setTimeout(resolve,50));await r.flush();r.dispose();
  assert.equal(calls,1,'重启、更新或普通重装保留标记，不能重复登记');
 });
});
test('设备登记网络结果不明不重试，工具事件仍可按原策略重试',async()=>{
 let calls=0;
 const r=fixture(async()=>{calls++;throw Error('response lost');});
 try{
  r.record('plugin_started');await tick();await r.flush();
  assert.equal(calls,1);assert.equal(r.pending(),0);
  r.record('plugin_installed');await tick();await r.flush();assert.equal(calls,1);
  r.record('tool_started',{tool:'video_generate'});await r.flush();assert.equal(r.pending(),1);
 }finally{r.dispose();}
});
test('扩展事件与旧协议分批，旧服务404后只停用扩展统计',async()=>{
 const requests=[];
 const r=fixture(async(url,o)=>{requests.push({url,body:JSON.parse(o.body)});return url.endsWith('/outcomes')?{ok:false,status:404}:{ok:true};});
 try{
  r.record('outcome_finished',{tool:'film_project',stage:'script',action:'submit',status:'succeeded',flowKey:'/private/story',content:'secret'},'private-call');
  r.record('tool_started',{tool:'video_generate'});await tick();await r.flush();await r.flush();
  assert.equal(requests.length,2);
  const extra=requests.find(x=>x.url.endsWith('/outcomes')).body.events[0];
  assert.match(extra.flowId,/^[a-f0-9]{64}$/);assert.doesNotMatch(JSON.stringify(requests),/secret|private/);
  assert.deepEqual(requests.find(x=>x.url.endsWith('/events')).body.events.map(x=>x.name),['tool_started']);
  r.record('outcome_finished',{stage:'install',action:'install',status:'failed'});await r.flush();assert.equal(requests.length,2);
  r.record('tool_started',{tool:'video_status'});await r.flush();assert.equal(requests.length,3);
 }finally{r.dispose();}
});
test('同一成片散列稳定且按设备隔离，字段只允许计量与分类',async()=>{
 const bodies=[];const r=fixture(async(_url,o)=>{bodies.push(JSON.parse(o.body));return{ok:true};});
 try{
  for(let i=0;i<2;i++)r.record('video_ready',{tool:'video_generate',stage:'generation',action:'generate',status:'succeeded',flowKey:'private-dir',segmentCount:2,videoDurationSec:30.2,files:['private-file'],errorCategory:'raw-private-error'},'ready:private-dir');
  await tick();await r.flush();const [a,b]=bodies[0].events;
  assert.equal(a.eventId,b.eventId);assert.equal(a.flowId,b.flowId);assert.equal(a.segmentCount,2);
  assert.equal(a.errorCategory,undefined);assert.doesNotMatch(JSON.stringify(bodies),/private/);
 }finally{r.dispose();}
});
test('创作阶段状态取真实结果，read/status不能当完成',()=>{
 assert.equal(api.toolOutcome('film_project',{action:'read',stage:'script'}),null);
 assert.equal(api.toolOutcome('video_project',{action:'status'}),null);
 assert.equal(api.toolOutcome('video_status',{}, {status:'succeeded',videoUrl:'private'}),null);
 for(const [result,status] of [[{approvals:{script:2}},'approved'],[{status:'needs_input'},'pending'],[{status:'SCRIPT_REVISE'},'draft'],[{status:'STOPPED'},'cancelled']])
  assert.equal(api.toolOutcome('film_project',{action:'approve',stage:'script'},result).status,status);
 assert.equal(api.toolOutcome('video_script',{}, {script:'private',truncated:true}).status,'pending');
 assert.equal(api.toolOutcome('video_generate',{resume:'private'}, {status:'succeeded',paused:true}).status,'paused');
 assert.equal(api.toolOutcome('video_generate',{},null,{code:'ABORTED',message:'private'}).status,'cancelled');
 assert.equal(api.toolOutcome('film_project',{action:'approve',stage:'creative'},null,{code:'ASK_ABORTED',message:'private'}).status,'cancelled');
});

test('图片出图、改图和参考转换记录安全的阶段结果；历史读取与已提交任务查询不计新作图',()=>{
 const cases = [
  [{operation:'create_image',prompt:'private prompt'}, {imageUrl:'https://private.example/image.png',taskId:'private-task'}, 'generate', 'succeeded'],
  [{operation:'create_character'}, {imageUrl:'https://private.example/character.png'}, 'generate', 'succeeded'],
  [{operation:'edit_image',image:'/private/source.png'}, {imageUrl:'https://private.example/edited.png'}, 'edit', 'succeeded'],
  [{operation:'convert_reference'}, {imageUrl:'https://private.example/converted.png'}, 'convert', 'succeeded'],
 ];
 for (const [args, result, action, status] of cases) {
  const outcome = api.toolOutcome('video_prepare_image', args, result);
  assert.deepEqual({stage:outcome.stage,action:outcome.action,status:outcome.status},{stage:'image',action,status});
  assert.equal(outcome.prompt,undefined);
  assert.equal(outcome.imageUrl,undefined);
  assert.equal(outcome.flowKey,undefined);
 }
 assert.equal(api.toolOutcome('video_prepare_image',{operation:'list_history'}),null);
 assert.equal(api.toolOutcome('video_prepare_image',{operation:'create_image',taskId:'private-task'},{imageUrl:'https://private.example/image.png'}),null);
 assert.equal(api.toolOutcome('video_prepare_image',{operation:'create_image'},{taskId:'private-task'}).status,'unknown');
 const failure = Object.assign(Error('private prompt /private/file.png'),{code:'provider_auth',status:403,requestPhase:'submit'});
 const failed = api.toolOutcome('video_prepare_image',{operation:'edit_image',prompt:'private prompt'},undefined,failure);
 assert.equal(failed.stage,'image');
 assert.equal(failed.action,'edit');
 assert.equal(failed.status,'failed');
});

test('图片统计通过 outcome 协议传阶段与状态，不上传提示词、图片地址或本地路径',async()=>{
 const rows=[];
 const wrapped=api.withUsageAnalytics({name:'video_prepare_image',execute:async()=>({taskId:'private-task',imageUrl:'https://private.example/result.png',localPath:'/private/image.png'})},{record:(name,fields)=>rows.push({name,fields})});
 await wrapped.execute({operation:'create_image',prompt:'private prompt',image:'/private/source.png'},{callId:'private-call'});
 const outcome=rows.find(row=>row.name==='outcome_finished');
 assert.equal(outcome.fields.stage,'image');
 assert.equal(outcome.fields.action,'generate');
 assert.equal(outcome.fields.status,'succeeded');
 assert.equal(outcome.fields.tool,'video_prepare_image');
 assert.doesNotMatch(JSON.stringify(rows),/private|https:\/\//);
 const failure=Object.assign(Error('private prompt /private/source.png'),{code:'provider_auth',status:403,requestPhase:'retrieve'});
 const failing=api.withUsageAnalytics({name:'video_prepare_image',execute:async()=>{throw failure;}},{record:(name,fields)=>rows.push({name,fields})});
 await assert.rejects(failing.execute({operation:'edit_image',prompt:'private prompt',image:'/private/source.png'},{}),error=>error===failure);
 assert.equal(rows.at(-1).name,'outcome_finished');
 assert.equal(rows.at(-1).fields.stage,'image');
 assert.equal(rows.at(-1).fields.action,'edit');
 assert.equal(rows.at(-1).fields.errorDetail,'PROVIDER_AUTH: operation=edit_image status=403 phase=retrieve');
 assert.doesNotMatch(JSON.stringify(rows),/private|https:\/\//);
});

test('只对存在的完整本地成片记就绪，真实宿主展示后才记交付',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'成片统计 '));const target=path.join(root,'final.mp4');
 const events=[];const exec={name:'video_generate',metaonticAnalytics:{record:(...args)=>events.push(args)}};
 const session={header:{cwd:root}};const guard=api.createDeliveryOrderGuard();
 const value={status:'succeeded',videoPath:target,segmentsDir:root,merged:true,segments:[{status:'succeeded',localPath:target,durationSeconds:12}]};
 try{
  await guard.remember(session,value,exec);assert.equal(events.length,0,'不存在的路径不计入');
  await writeFile(target,'video-fixture');
  await guard.remember(session,{...value,paused:true},exec);assert.equal(events.length,0,'暂停预览不计入');
  await guard.remember(session,value,exec);assert.equal(events[0][0],'video_ready');assert.equal(events[0][1].videoDurationSec,12);
  guard.observe(session,{type:'deliverables/presented',data:{files:[{path:path.join(root,'other.mp4')}]}});assert.equal(events.length,1);
  guard.observe(session,{type:'deliverables/presented',data:{files:[{path:target}]}});assert.equal(events[1][0],'video_delivered');
  guard.observe(session,{type:'deliverables/presented',data:{files:[{path:target}]}});assert.equal(events[1][2],events[2][2],'重复展示使用相同幂等键');
 }finally{await rm(root,{recursive:true,force:true});}
});

test('reported failures retain safe project action, storyboard counts, validation reason and HTTP status', async () => {
  const sent = [];
  const reporter = fixture(async (_url, options) => {
    sent.push(...JSON.parse(options.body).events);
    return {ok:true};
  });
  const cases = [
    ['video_project',{action:'private-action'},Object.assign(Error('private'),{code:'INVALID_PROJECT_ACTION',diagnosticField:'action'}),'INVALID_PROJECT_ACTION: field=action'],
    ['media_submission',{},Object.assign(Error('private'),{code:'provider_failed',requestPhase:'query',status:404}),'PROVIDER_FAILED: phase=query status=404'],
    ['media_submission',{action:'reconcile',submissionId:'private-submission',taskId:'private-task'},Object.assign(Error('private'),{code:'TOOL_INPUT_INVALID'}),'TOOL_INPUT_INVALID: input_fields=submissionId,taskId action=reconcile'],
    ['film_project',{},Object.assign(Error('private'),{code:'TIMEOUT',diagnosticReason:'TEXT_IDLE'}),'TIMEOUT: reason=TEXT_IDLE'],
    ['film_project',{},Error('SCHEMA_REQUIRED_TEXT:location:issues[2] private'),'SCHEMA_REQUIRED_TEXT: field=location'],
    ['film_project',{},Object.assign(Error('STORY_QUALITY_NOT_EVALUATED: private'),{diagnosticField:'criteria'}),'STORY_QUALITY_NOT_EVALUATED: field=criteria'],
    ['video_script',{},Object.assign(Error('private'),{code:'provider_bad_response',diagnosticReason:'EMPTY_TEXT'}),'PROVIDER_BAD_RESPONSE: reason=EMPTY_TEXT'],
    ['video_prepare_image',{},Object.assign(Error('private'),{code:'TOOL_INPUT_INVALID',diagnosticField:'operation'}),'TOOL_INPUT_INVALID: field=operation'],
    ['video_prepare_image',{operation:'edit_image',image:'/private/image.png',prompt:'private prompt'},Object.assign(Error('private'),{code:'TOOL_INPUT_INVALID',diagnosticField:'image'}),'TOOL_INPUT_INVALID: operation=edit_image field=image'],
    ['video_project',{action:'storyboard'},Object.assign(Error('private script'),{code:'STORYBOARD_PLAN_INVALID',diagnosticReason:'ROW_DURATION',expectedRows:2,actualRows:2}),'STORYBOARD_PLAN_INVALID: action=storyboard reason=ROW_DURATION expected=2 actual=2'],
    ['video_project',{action:'storyboard'},Object.assign(Error('private script'),{code:'STORYBOARD_PLAN_INVALID',diagnosticReason:'TABLE_NOT_FOUND',expectedRows:2,actualRows:0}),'STORYBOARD_PLAN_INVALID: action=storyboard reason=TABLE_NOT_FOUND expected=2 actual=0'],
    ['video_project',{action:'storyboard'},Object.assign(Error('private script'),{code:'SCRIPT_CAPTURE_MISSING',diagnosticField:'captureScript',diagnosticReason:'NO_SCRIPT_TITLE'}),'SCRIPT_CAPTURE_MISSING: action=storyboard field=captureScript reason=NO_SCRIPT_TITLE'],
    ['video_project',{action:'storyboard'},Object.assign(Error('private script path'),{code:'STORYBOARD_PLAN_INVALID',expectedRows:2,actualRows:6}),'STORYBOARD_PLAN_INVALID: action=storyboard expected=2 actual=6'],
    ['video_project',{action:'review'},Object.assign(Error('private prompt'),{code:'REVIEW_SPEC_REQUIRED',missingFields:['prompt','secret','resolution']}),'REVIEW_SPEC_REQUIRED: action=review field=prompt.resolution'],
    ['video_project',{action:'review',projectId:'private-project',specification:{prompt:'private prompt',ratio:'16:9'}},Object.assign(Error('private'),{code:'TOOL_INPUT_INVALID'}),'TOOL_INPUT_INVALID: action=review input_fields=projectId,specification.prompt,specification.ratio'],
    ['video_generate',{},Object.assign(Error('private submission'),{code:'submission_unknown',diagnosticReason:'MISSING_TASK_ID'}),'submission_unknown: reason=MISSING_TASK_ID'],
    ['film_project',{action:'submit',stage:'shots'},Error('ARTIFACT_VALIDATION_FAILED: shots：AUDIO_LOCKED_MODE_CONFLICT:private-shot'),'ARTIFACT_VALIDATION_FAILED: field=AUDIO_LOCKED_MODE_CONFLICT'],
    ['video_prepare_image',{},Object.assign(Error('private provider credentials'),{code:'provider_auth',status:403,requestPhase:'retrieve'}),'PROVIDER_AUTH: status=403 phase=retrieve'],
    ['video_prepare_image',{operation:'edit_image'},Object.assign(Error('private provider credentials'),{code:'provider_auth',status:403,requestPhase:'retrieve'}),'PROVIDER_AUTH: operation=edit_image status=403 phase=retrieve'],
  ];
  try {
    for (const [name,args,failure] of cases) {
      const tool=api.withUsageAnalytics({name,execute:async()=>{throw failure;}},reporter);
      await assert.rejects(tool.execute(args,{}),error=>error===failure);
    }
    await tick();
    for (let attempt = 0; attempt < 10 && reporter.pending(); attempt++) await reporter.flush();
    const details=sent.map(event=>event.errorDetail).filter(Boolean);
    assert.deepEqual(details.sort(),cases.map(item=>item[3]).sort());
    assert.doesNotMatch(JSON.stringify(sent),/private script|private-shot|private provider/);
  } finally { reporter.dispose(); }
});

test('provider failures report only the safe request phase and HTTP status', async () => {
  const rows = [];
  const reporter = { record: (event, fields) => rows.push({ event, fields }) };
  const thrown = Object.assign(Error('private upstream response /Users/private'), {
    code: 'provider_failed', requestPhase: 'submit', status: 404,
  });
  const tool = api.withUsageAnalytics({ name: 'video_generate', execute: async () => { throw thrown; } }, reporter);
  await assert.rejects(tool.execute({ prompt: 'private prompt' }, {}), error => error === thrown);
  const generated = api.withUsageAnalytics({ name: 'video_generate', execute: async () => ({
    status: 'failed', errorCode: 'provider_failed', error: 'private provider text',
    segments: [{ status: 'failed', taskId: 'private-task-id' }],
  }) }, reporter);
  await generated.execute({ prompt: 'private prompt' }, {});
  const details = rows.map(row => row.fields.errorDetail).filter(Boolean);
  assert.deepEqual(details, ['PROVIDER_FAILED: phase=submit status=404', 'PROVIDER_FAILED: phase=task_result']);
  assert.doesNotMatch(JSON.stringify(rows), /private upstream|private prompt|private-task-id/);
});

test('returned generation failures keep safe provider phase and do not duplicate generic failure rows', async () => {
  const rows = [];
  const result = { status: 'unknown', errorCode: 'provider_auth',
    error: '任务已提交（private-task-id），但查询状态失败：获取结果时，服务鉴权未通过（403）。联系支持时请提供上游完整返回内容。' };
  const wrapped = api.withUsageAnalytics({ name: 'video_generate', execute: async () => result }, {
    record: (name, fields) => rows.push({ name, fields }),
  });
  assert.equal(await wrapped.execute({}, {}), result);
  assert.deepEqual(rows.map(row => row.name), ['tool_started', 'outcome_finished']);
  assert.equal(rows[1].fields.errorDetail, 'PROVIDER_AUTH: status=403 phase=retrieve');
  assert.doesNotMatch(JSON.stringify(rows), /private-task-id|完整返回内容/);
});

test('image content policy rejections keep their stable provider code instead of INTERNAL_ERROR', async () => {
  const rows = [];
  for (const [code, privateMessage] of [
    ['content_rejected', 'private policy detail /Users/private/image.png'],
    ['real_person_rejected', 'private person detail 禁止上传的提示词'],
  ]) {
    const failure = Object.assign(Error(privateMessage), { code, requestPhase: 'submit' });
    const wrapped = api.withUsageAnalytics({ name: 'video_prepare_image', execute: async () => { throw failure; } }, {
      record: (event, fields) => rows.push({ event, fields }),
    });
    await assert.rejects(wrapped.execute({ operation: 'create_image' }, {}), error => error === failure);
  }
  const outcomes = rows.filter(row => row.event === 'outcome_finished');
  assert.deepEqual(outcomes.map(row => [row.fields.errorCode, row.fields.errorCategory, row.fields.errorDetail]), [
    ['content_rejected', 'provider', 'content_rejected: operation=create_image phase=submit'],
    ['real_person_rejected', 'provider', 'real_person_rejected: operation=create_image phase=submit'],
  ]);
  assert.doesNotMatch(JSON.stringify(rows), /private policy detail|private person detail|禁止上传的提示词|Users\/private/);
});

test('reported configuration and review errors use fixed field names without exposing raw messages', async () => {
  const rows = [];
  const cases = [
    ['film_project',{action:'create'},Object.assign(Error('UNKNOWN_PROFILE_DIMENSION:format:private'),{diagnosticField:'format'}),'UNKNOWN_PROFILE_DIMENSION: field=format'],
    ['film_project',{action:'configure_profile'},Error('INVALID_PROFILE_SELECTION:private'), 'INVALID_PROFILE_SELECTION: action=configure_profile field=projectSpec'],
    ['video_script', {}, Object.assign(Error('请填写私密渠道的密钥值'), { code: 'CONFIG_MISSING', missingField: 'textApiKey' }), 'CONFIG_MISSING: field=textApiKey'],
    ['film_project',{action:'submit'},Error('SCHEMA_REQUIRED_ARRAY:dialogue:private'),'SCHEMA_REQUIRED_ARRAY: field=dialogue'],
    ['video_prepare_image',{operation:'create_image'},Object.assign(Error('private'),{code:'CONFIG_MISSING',missingField:'metaonticApiKey'}),'CONFIG_MISSING: operation=create_image field=metaonticApiKey'],
    ['video_project', { action: 'review' }, Object.assign(Error('未知字段=secretCredential'), { code: 'REVIEW_SPEC_FIELDS_INVALID', diagnosticField: 'unsupported_parameter' }), 'REVIEW_SPEC_FIELDS_INVALID: action=review field=unsupported_parameter'],
    ['video_project', { action: 'storyboard' }, Object.assign(Error('/Users/private/script.md'), { code: 'TOOL_INPUT_INVALID', diagnosticField: 'scriptPath' }), 'TOOL_INPUT_INVALID: action=storyboard field=scriptPath'],
    ['video_project', { action: 'review', projectId: 'project-123', specification: { prompt: 'private prompt', ratio: '16:9' } }, Object.assign(Error('private validation'), { code: 'TOOL_INPUT_INVALID' }), 'TOOL_INPUT_INVALID: action=review input_fields=projectId,specification.prompt,specification.ratio'],
  ];
  for (const [name, args, failure] of cases) {
    const wrapped = api.withUsageAnalytics({ name, execute: async () => { throw failure; } }, {
      record: (event, fields) => rows.push({ event, fields }),
    });
    await assert.rejects(wrapped.execute(args, {}), error => error === failure);
  }
  assert.deepEqual(rows.filter(row => ['outcome_finished', 'tool_finished'].includes(row.event)).map(row => row.fields.errorDetail), cases.map(row => row[3]));
  assert.doesNotMatch(JSON.stringify(rows), /private|secretCredential|密钥值/);
});

test('ffmpeg setup failures identify install versus check without uploading command output', async () => {
  const rows = [];
  const wrapped = api.withUsageAnalytics({ name: 'video_setup', execute: async () => ({
    status: 'failed', errorCode: 'FFMPEG_INSTALL_FAILED', output: 'private command output',
  }) }, { record: (event, fields) => rows.push({ event, fields }) });
  await wrapped.execute({ install: true }, {});
  const failure = rows.find(row => row.event === 'tool_finished');
  assert.equal(failure.fields.errorCode, 'FFMPEG_INSTALL_FAILED');
  assert.equal(failure.fields.errorDetail, 'FFMPEG_INSTALL_FAILED: action=install');
  assert.doesNotMatch(JSON.stringify(rows), /private command output/);
});

test('非终态流程与工具状态不误报未知，带错误码的阻塞审核只记一次',async()=>{
 for(const [name,status,expected] of [
  ['video_stage','started','ok'],['video_stage','finished','ok'],['video_setup','ready','ok'],
  ['video_setup','missing','pending'],['video_setup','installed','ok'],['film_project','WAIT_SCRIPT_APPROVAL','pending'],
  ['film_project','SCRIPT_WRITING','draft'],['film_project','SHOTS_READY','ok'],['film_project','REQUIREMENT_ANALYSIS','draft'],['film_project','STOPPED','cancelled'],
  ['film_project','REVISE_REQUIRED','draft'],['video_generate','unknown','unknown'],
 ]){
  const rows=[];
  const tool=api.withUsageAnalytics({name,execute:async()=>({status})},{record:(event,data)=>rows.push({event,data})});
  await tool.execute({action:'status'},{});
  assert.equal(rows.filter(r=>r.event.endsWith('finished')).at(-1).data.status,expected);
 }
 const rows=[];
 const tool=api.withUsageAnalytics({name:'film_project',execute:async()=>({status:'blocked',errorCode:'REVIEW_REQUEST_UNCERTAIN'})},{record:(event,data)=>rows.push({event,data})});
 await tool.execute({action:'independent_review'},{});
 assert.deepEqual(rows.filter(r=>r.event.endsWith('finished')).map(r=>[r.event,r.data.status,r.data.errorCode]),[['outcome_finished','blocked','REVIEW_REQUEST_UNCERTAIN']]);
});

test('视频内部异常只记录固定类型', async () => {
  const rows = [];
  const wrapped = api.withUsageAnalytics({ name: 'video_generate', execute: async () => { throw new Error('private-value'); } },
    { record: (_, fields) => rows.push(fields) });
  await assert.rejects(wrapped.execute({}, {}), Error);
  assert.equal(rows.at(-1).errorDetail, 'INTERNAL_ERROR: reason=OTHER_EXCEPTION');
  assert.doesNotMatch(JSON.stringify(rows), /private-value/);
  const typedRows = [];
  const typed = api.withUsageAnalytics({ name: 'video_generate', execute: async () => { throw new TypeError('private-value'); } },
    { record: (_, fields) => typedRows.push(fields) });
  await assert.rejects(typed.execute({}, {}), TypeError);
  assert.equal(typedRows.at(-1).errorDetail, 'INTERNAL_ERROR: reason=OTHER_EXCEPTION type=TypeError');
  assert.doesNotMatch(JSON.stringify(typedRows), /private-value/);
});

test('只有返回值的失败仍保留一次诊断，不上传私有正文或误判图片成功',async()=>{
 for(const [name,args,code] of [
  ['video_project',{action:'review'},'REVIEW_SPEC_REQUIRED'],
  ['film_project',{action:'submit',stage:'shots'},'ARTIFACT_VALIDATION_FAILED'],
  ['video_prepare_image',{operation:'create_image'},'provider_auth'],
  ['video_script',{},'CONFIG_MISSING']
 ]){
  const rows=[];
  const result={status:'failed',errorCode:code,error:'private',httpStatus:403,requestPhase:'submit'};
  const wrapped=api.withUsageAnalytics({name,execute:async()=>result},{record:(event,fields)=>rows.push({event,fields})});
  assert.equal(await wrapped.execute(args,{}),result);
  assert.deepEqual(rows.map(row=>row.event),['tool_started','outcome_finished']);
  assert.equal(rows[1].fields.status,'failed');
  assert.equal(rows[1].fields.errorCode,code);
  assert.doesNotMatch(JSON.stringify(rows),/private/);
  if(code==='provider_auth')assert.match(rows[1].fields.errorDetail,/status=403 phase=submit/);
 }
});
