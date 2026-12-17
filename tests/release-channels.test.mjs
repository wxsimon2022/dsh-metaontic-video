import {hostUpdateResult} from './update-host-fixture.mjs';
import { sourceOf } from './source.mjs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {validateRelease} from '../scripts/validate-release.mjs';
import {validateVersionAdvance} from '../scripts/version.mjs';
function setup(result = {status:'ready',version:'3.9.0'}) {
  const requested=[];
  const ctx = vm.createContext({
    setTimeout, clearTimeout, __PLUGIN_VERSION__:'3.9.0', h:()=>null, AbortController,
    window:{setTimeout, clearTimeout},
    fetch:async url=>{requested.push(String(url));return {ok:true,json:async()=>result};},
  });
  vm.runInContext(sourceOf('platform/migration/bundle-inventory','ui/updates/update.service')+'\nObject.assign(globalThis,createUpdates({h}));',ctx);
  ctx.requested=requested;
  return ctx;
}
test('update checks only use the host mirror endpoint; numeric ordering stays strict', async()=>{
 const ctx=setup();
 assert.equal(await ctx.fetchLatestVersion(),'3.9.0');
 assert.deepEqual(ctx.requested,['/api/metaontic-video/update-version']);
 assert.equal(ctx.isNewerVersion('3.10.0-beta.10','3.10.0-beta.2'),true);
 assert.equal(ctx.isNewerVersion('3.10.0','3.10.0-beta.10'),true);
 assert.equal(ctx.isNewerVersion('3.10.0-beta.10','3.10.0'),false);
 assert.equal(ctx.isNewerVersion('bad3.10.0','3.9.0'),false);
});
test('non-ready mirror responses never become an update target', async()=>{
 for(const status of ['unavailable','syncing']){
  const ctx=setup({status});
  await assert.rejects(ctx.fetchLatestVersion(),/中国镜像源尚未提供/);
 }
});
test('old channel response cannot overwrite new selection',async()=>{
 const ctx=setup([]);let complete;const seen=[];
 const state={updateChannel:'prerelease',updateRequest:{current:0},fetchLatestVersion:()=>new Promise(resolve=>{complete=resolve;}),
 setUpdateConfirm(){},setUpdateLatest:x=>seen.push(x),setUpdateAt(){},setUpdateStatus(){},setUpdateMessage(){}};
 const actions=ctx.createUpdateActions(state);
 const pending=actions.checkForUpdate(true);state.updateRequest.current++;state.updateChannel='stable';
 complete('3.10.0-beta.1');assert.equal(await pending,'');assert.deepEqual(seen,[]);
});
test('installation never falls back to master or URLs when a fixed npm version fails to resolve',async()=>{
 const ctx=setup([]);const specs=[];
 const actions=ctx.createUpdateActions({verifyRuntime:async()=>true,updateConfirm:true,updateLatest:'3.10.0',availableVersions:['3.10.0','3.8.2'],
 setUpdateConfirm(){},setUpdateStatus(){},setUpdateMessage(){},t:key=>key,UPDATE_SPEC:'git+https://gitee.com/hackloop/dsh-metaontic-video.git',
 PLUGIN_PACKAGE:'metaontic-video',UPDATE_ATTEMPTS:1,manager:()=>({manager:{
 listBundles: async () => ({ok:true,value:[{name:'metaontic-video',installed:true,source:'metaontic-video@3.0.0'}]}), updateBundle:async (name,version)=>{const spec=`${name}@${version}`;specs.push(spec);return {ok:false,error:{message:'Could not resolve'}};},
 removeBundle:()=>assert.fail('must not uninstall'),}})});
 await actions.runOnlineUpdate();assert.deepEqual(specs,['metaontic-video@3.10.0']);
});
test('release validation prevents mismatched version and prerelease flags',()=>{
 const pkg=(version,prerelease)=>({version,releaseNotes:{version,prerelease}});
 assert.throws(()=>validateRelease(pkg('3.10.0-beta.1',true)));
 assert.doesNotThrow(()=>validateRelease(pkg('3.9.0',false)));
 assert.throws(()=>validateRelease(pkg('3.10.0-beta.1',false)));
 assert.throws(()=>validateRelease(pkg('3.9.0',true)));
 assert.throws(()=>validateRelease(pkg('3.10.0-beta.0',true)));
});
test('版本号第三位满 100、第二位满 10 时立即进位',()=>{
 assert.doesNotThrow(()=>validateVersionAdvance('4.6.99','4.6.98'));
 assert.throws(()=>validateVersionAdvance('4.6.100','4.6.99'),/正式版/);
 assert.throws(()=>validateVersionAdvance('4.10.0','4.9.99'),/正式版/);
 assert.throws(()=>validateVersionAdvance('0.0.0','9.9.99'),/格式上限/);
 assert.doesNotThrow(()=>validateVersionAdvance('4.6.2','4.6.1'));
 assert.throws(()=>validateVersionAdvance('4.6.4','4.6.1'),/第三位/);
 assert.throws(()=>validateVersionAdvance('4.7.0','4.6.1'),/第三位/);
 assert.throws(()=>validateVersionAdvance('5.0.0','4.6.1'),/第三位/);
 assert.doesNotThrow(()=>validateVersionAdvance('4.7.0','4.6.99'));
 assert.throws(()=>validateVersionAdvance('4.6.99','4.6.99'),/第三位/);
 assert.throws(()=>validateVersionAdvance('5.0.0','4.6.99'),/第三位已到 99/);
 assert.doesNotThrow(()=>validateVersionAdvance('5.0.0','4.9.99'));
});
test('cache stores recent stable versions without reusing legacy channel cache',()=>{
 const ctx=setup([]);const cache=new Map();
 ctx.window.localStorage={getItem:key=>cache.get(key),setItem:(key,value)=>cache.set(key,value)};
 const actions=ctx.createUpdateActions({UPDATE_CACHE_KEY:'check.v3',UPDATE_MAX_AGE_MS:10000});
 actions.rememberUpdateCheck('3.10.0',['3.10.0','3.9.0','3.8.2']);
 assert.deepEqual(Array.from(actions.readUpdateCache().versions),['3.10.0','3.9.0','3.8.2']);
});
test('public runtime dependencies exclude build tools and internal rendering', async()=>{
 const {readFileSync}=await import('node:fs');
 const pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
 assert.equal(pkg.dependencies.hyperframes,undefined);assert.equal(pkg.dependencies.esbuild,undefined);
 assert.ok(pkg.devDependencies.hyperframes);
});

test('recent versions only come from the host mirror endpoint',async()=>{
 const ctx=setup({status:'ready',version:'3.11.0'});
 assert.deepEqual(Array.from(await ctx.fetchRecentVersions()),['3.11.0']);
 assert.deepEqual(ctx.requested,['/api/metaontic-video/update-version']);
});
test('older and identical versions cannot install even if the action is called directly',async()=>{
 const ctx=setup([]);
 for(const target of ['3.8.2','3.10.0']) {
  let installs=0;
  const actions=ctx.createUpdateActions({PLUGIN_VERSION:'3.10.0',isNewerVersion:ctx.isNewerVersion,
   updateConfirm:true,updateLatest:target,setUpdateConfirm(){},setUpdateStatus(){},setUpdateMessage(){},t:key=>key,
   manager:()=>({manager:{listBundles: async () => ({ok:true,value:[{name:'metaontic-video',installed:true,source:'metaontic-video@3.0.0'}]}), updateBundle:async()=>{installs++;}}})});
  await actions.runOnlineUpdate();assert.equal(installs,0);
 }
});
test('new check does not default to downgrading an installed newer version',async()=>{
 const ctx=setup([]);let target;let versions;
 const actions=ctx.createUpdateActions({PLUGIN_VERSION:'3.10.0',isNewerVersion:ctx.isNewerVersion,
 fetchRecentVersions:async()=>['3.9.0','3.8.2','3.8.1'],setUpdateConfirm(){},setUpdateLatest:v=>target=v,
 setAvailableVersions:v=>versions=v,setUpdateAt(){},setUpdateStatus(){},setUpdateMessage(){}});
 await actions.checkForUpdate(true);assert.equal(target,'3.9.0');assert.equal(ctx.isNewerVersion(target,'3.10.0'),false);
});
test('higher-version installation reports a successful update',async()=>{
 const ctx=setup([]);const messages=[];
 const actions=ctx.createUpdateActions({verifyRuntime:async()=>true,PLUGIN_VERSION:'3.8.2',isNewerVersion:ctx.isNewerVersion,
 updateConfirm:true,updateLatest:'3.10.0',availableVersions:['3.10.0','3.9.0','3.8.2'],
 setUpdateConfirm(){},setUpdateStatus(){},setUpdateMessage:key=>messages.push(key),setUpdateLatest(){},t:key=>key,
 UPDATE_ATTEMPTS:1,PLUGIN_PACKAGE:'metaontic-video',manager:()=>({manager:{listBundles: async () => ({ok:true,value:[{name:'metaontic-video',installed:true,source:'metaontic-video@3.0.0'}]}), updateBundle:async()=>(hostUpdateResult({application:'applied',version:'3.10.0'}))}})});
 await actions.runOnlineUpdate();assert.equal(messages.at(-1),'versionUpdateDone');
});

test('在线更新缺包时保持npm来源，不回退Gitee或GitHub',async()=>{
 const ctx=setup([]),specs=[];
 const actions=ctx.createUpdateActions({verifyRuntime:async()=>true,updateConfirm:true,updateLatest:'3.10.0',availableVersions:['3.10.0'],
  setUpdateConfirm(){},setUpdateStatus(){},setUpdateLatest(){},setUpdateMessage(){},t:key=>key,
  PLUGIN_PACKAGE:'dsh-metaontic-video',UPDATE_ATTEMPTS:1,
  manager:()=>({manager:{listBundles:async()=>[{name:'dsh-metaontic-video',installed:true,source:'dsh-metaontic-video@3.0.0'}],
   updateBundle:async (name,version)=>{const spec=`${name}@${version}`;specs.push(spec);return specs.length===1?{ok:false,error:{message:'Could not resolve'}}:hostUpdateResult({application:'applied',version:'3.10.0'});},
   removeBundle:()=>assert.fail('must not uninstall')}})});
 await actions.runOnlineUpdate();
 assert.deepEqual(specs,['dsh-metaontic-video@3.10.0']);
});
