import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {sourceOf} from './source.mjs';
import {hostUpdateResult} from './update-host-fixture.mjs';
function setup(options={}) {
 const state={calls:[],status:'',message:'',reads:0};
 const row={name:'dsh-metaontic-video',installed:true,source:'dsh-metaontic-video@4.4.0',version:'4.4.0',...options.row};
 const manager={
  listBundles:async opts=>{state.reads++;if(options.list)return options.list(state.reads,opts);return [row];},
  updateBundle:async(...args)=>{state.calls.push(args);return options.update?options.update():hostUpdateResult({application:'applied',version:'4.4.1'});},
  installBundle:()=>assert.fail('Existing package must never use installBundle'),
  removeBundle:()=>assert.fail('Client must never remove a bundle'),
 };
 if(options.unsupported) delete manager.updateBundle;
 const sandbox=vm.createContext({setTimeout,clearTimeout,window:{localStorage:{removeItem(){}}}});
 vm.runInContext(sourceOf('platform/migration/bundle-inventory','ui/updates/update.service'),sandbox);
 const context={PLUGIN_PACKAGE:'dsh-metaontic-video',PLUGIN_VERSION:'4.4.0',updateLatest:'4.4.1',updateConfirm:true,availableVersions:['4.4.1'],manager:()=>({manager,tried:['native']}),isNewerVersion:(a,b)=>a.localeCompare(b,undefined,{numeric:true})>0,verifyRuntime:async()=>options.live!==false,setUpdateConfirm(){},setUpdateLatest(){},setUpdateStatus:v=>state.status=v,setUpdateMessage:v=>state.message=v,t:(key,args)=>key+(args?.message?':'+args.message:''),...options.context};
 return {state,run:()=>sandbox.createUpdateActions(context).runOnlineUpdate(),actions:sandbox.createUpdateActions(context)};
}
test('已安装npm包只调用原生updateBundle，固定包名和版本，不调用新增安装或卸载',async()=>{
 const h=setup();await h.run();assert.equal(h.state.status,'applied');assert.equal(h.state.calls.length,1);assert.equal(h.state.calls[0][0],'dsh-metaontic-video');assert.equal(h.state.calls[0][1],'4.4.1');assert.equal(h.state.calls[0][2].registry,'https://registry.npmmirror.com');assert.match(h.state.calls[0][2].requestId,/dsh-metaontic-video-update-/);
});
for(const source of ['link:D:\\software\\package','D:\\software\\package','file:D:/software/package','file:///D:/software/package','\\\\server\\share\\package','/Users/name/package','link:/tmp/test.tgz','dsh-metaontic-video@file:D:\\software\\package']){
 test(`目录链接保留原状: ${source}`,async()=>{const h=setup({row:{source}});await h.run();assert.equal(h.state.calls.length,0);assert.equal(h.state.status,'failed');assert.match(h.state.message,/本地目录链接/);});
}
for(const source of ['file:D:\\软件 路径\\plugin.tgz','C:\\Downloads\\plugin.tar.gz','file:/tmp/中文 空格/plugin.tgz','https://example.com/plugin.tgz','git+https://gitee.com/hackloop/dsh-metaontic-video.git']){
 test(`旧成品来源不误走新增安装，给出迁移指引: ${source}`,async()=>{const h=setup({row:{source}});await h.run();assert.equal(h.state.calls.length,0);assert.match(h.state.message,/尚未迁移为npm包/);assert.match(h.state.message,/不要先卸载/);});
}
for(const row of [{source:''},{error:'ENOENT'},{meta:{error:'unreadable'}}]){
 test('无法核实安装来源时不执行替换',async()=>{const h=setup({row});await h.run();assert.equal(h.state.calls.length,0);assert.match(h.state.message,/无法核实/);});
}
test('旧宿主缺少更新接口时停止，不回退新增安装',async()=>{const h=setup({unsupported:true});await h.run();assert.equal(h.state.calls.length,0);assert.equal(h.state.status,'failed');});
for(const live of [true,false]){
 test(`目标已安装，只核对运行状态 live=${live}`,async()=>{const h=setup({row:{version:'4.4.1'},live});await h.run();assert.equal(h.state.calls.length,0);assert.equal(h.state.status,live?'applied':'pending');});
}
test('已安装更高版本不降级',async()=>{const h=setup({row:{version:'4.4.2'}});await h.run();assert.equal(h.state.calls.length,0);assert.match(h.state.message,/不高于/);});
test('already-installed竞态重新核实目标版本，不能仅凭错误当作成功',async()=>{
 for(const installed of ['4.4.0','4.4.1']){
  const h=setup({update:()=>({ok:false,error:{code:'already-installed'}}),list:n=>[{name:'dsh-metaontic-video',installed:true,source:'dsh-metaontic-video@4.4.0',version:n>1?installed:'4.4.0'}]});
  await h.run();assert.equal(h.state.calls.length,1);assert.equal(h.state.status,installed==='4.4.1'?'applied':'failed');
 }
});
test('更新通信结果不明不自动重放',async()=>{const h=setup({update:()=>{throw Error('network timeout');}});await h.run();assert.equal(h.state.calls.length,1);assert.match(h.state.message,/通信结果未确认/);});
test('原生更新失败和回滚失败均不报告成功，缺integrity返回针对性说明',async()=>{
 for(const failedRestore of [false,true]){
  const h=setup({update:()=>hostUpdateResult({application:'failed',error:{code:'operation-error',diagnostic:'ERR_PNPM_MISSING_TARBALL_INTEGRITY'}},{restore:{application:failedRestore?'failed':'applied'}})});
  await h.run();assert.equal(h.state.calls.length,1);assert.equal(h.state.status,'failed');assert.match(h.state.message,/versionUpdateLockfile/);assert.equal(h.state.message.includes('原版本恢复未完成'),failedRestore);
 }
});
test('宿主返回错误版本或只完成移除阶段，均不得报告更新成功',async()=>{
 for(const result of [hostUpdateResult({application:'applied',version:'4.4.0'}),hostUpdateResult({application:'applied',version:'4.4.1'},{step:'remove'})]){
  const h=setup({update:()=>result});await h.run();assert.equal(h.state.status,'failed');
 }
});

test('在线更新只查询中国镜像源，只提示可安装的正式包', async () => {
 const sandbox=vm.createContext({AbortSignal});
 vm.runInContext(sourceOf('platform/migration/bundle-inventory','ui/updates/update.service','platform/installation/update-registry','shared/updates/policy'),sandbox);
 const manifest={name:'dsh-metaontic-video',version:'4.4.7',releaseNotes:{version:'4.4.7',prerelease:false},dist:{integrity:'sha512-exact'},
  updatePolicy:{schema_version:1,package_name:'dsh-metaontic-video',revision:2,minimum_version:'4.4.2'}};
 const urls=[];
 const release=await sandbox.readInstallableRelease(async url=>{urls.push(url);return {ok:true,json:async()=>manifest};});
 assert.equal(release.status,'ready');
 assert.equal(release.policy.minimum_version,'4.4.2');
 assert.deepEqual(urls,['https://registry.npmmirror.com/dsh-metaontic-video/latest']);
 urls.length=0;
 const updates=sandbox.createUpdates({npmUpdates:true,fetchSource:async url=>{
   assert.equal(url,'/api/metaontic-video/update-version');
   return {json:()=>sandbox.readInstallableRelease(async url=>{
     urls.push(url);
     return {ok:true,json:async()=>manifest};
   })};
 }});
 assert.equal(await updates.fetchLatestVersion(),'4.4.7');
 assert.deepEqual(urls,['https://registry.npmmirror.com/dsh-metaontic-video/latest']);
 manifest.releaseNotes={version:'4.4.7',prerelease:true};
 await assert.rejects(updates.fetchLatestVersion(),/中国镜像源尚未提供/);
});

test('版本检测模块不得出现中国镜像以外的版本来源', async () => {
 const {readFileSync}=await import('node:fs');
 const forbidden=/registry\.npmjs\.org|api\.github\.com|gitee\.com\/api|raw\.githubusercontent\.com|releases\?per_page/;
 for(const file of ['src/shared/updates/policy.ts','src/platform/installation/update-registry.ts','src/ui/updates/update-policy.ts','src/ui/updates/update.service.ts']){
  const source=readFileSync(new URL(`../${file}`,import.meta.url),'utf8');
  assert.doesNotMatch(source,forbidden,`${file} 仍包含其他版本来源`);
 }
 const constants=readFileSync(new URL('../src/shared/constants/plugin.ts',import.meta.url),'utf8');
 assert.match(constants,/registry\.npmmirror\.com/);
});

test('同一客户端自动与手动更新并发时只向宿主提交一次',async()=>{
 const h=setup();
 await Promise.all([h.actions.requestUpdateConfirmation('4.4.1'),h.run()]);
 assert.equal(h.state.calls.length,1);
 assert.equal(h.state.status,'applied');
});
test('通信中断和同版预检拒绝只读复核，运行状态未切换时保持待确认',async()=>{
 for(const live of [true,false]) for(const lost of [true,false]){
  const h=setup({live,list:n=>[{name:'dsh-metaontic-video',installed:true,source:'dsh-metaontic-video@4.4.0',version:n===1?'4.4.0':'4.4.1'}],
   update:()=>{if(lost)throw Error('lost');return hostUpdateResult({application:'failed',error:{code:'invalid-spec'}},{step:'check'});}});
  await h.run();
  assert.equal(h.state.reads,2); assert.equal(h.state.calls.length,1);
  assert.equal(h.state.status,live?'applied':'pending');
 }
});
test('通信中断后仍是旧版，保留未确认状态且不重放',async()=>{
 const h=setup({update:()=>{throw Error('lost');}});
 await h.run();
 assert.equal(h.state.status,'pending'); assert.equal(h.state.reads,2); assert.equal(h.state.calls.length,1);
});

test('更新前和回包丢失后的复核均按 Harness 远程接口传入选项对象',async()=>{
 const h=setup({list:(n,opts)=>{
  if(!opts || typeof opts!=='object' || Object.keys(opts).length) throw Error('options required');
  return {ok:true,value:[{name:'dsh-metaontic-video',installed:true,source:'dsh-metaontic-video@4.4.0',version:n===1?'4.4.0':'4.4.1'}]};
 },update:()=>{throw Error('lost');}});
 await h.run();
 assert.equal(h.state.calls.length,1);
 assert.equal(h.state.reads,2);
 assert.equal(h.state.status,'applied');
});

test('热替换期间通信断开且安装记录短暂消失，只读等待回填并核实运行版本',async()=>{
 for(const live of [true,false]){
  const h=setup({live,update:()=>{throw Error('disconnected');},context:{waitForReplacement:async()=>{}},
   list:n=>n>1&&n<5?[]:[{name:'dsh-metaontic-video',installed:true,source:'dsh-metaontic-video',version:n===1?'4.4.0':'4.4.1'}]});
  await h.run();
  assert.equal(h.state.status,live?'applied':'pending');
  assert.equal(h.state.calls.length,1);
  assert.equal(h.state.reads,5);
 }
});

test('替换未恢复时有界等待，不重复安装',async()=>{
 const h=setup({update:()=>{throw Error('disconnected');},context:{waitForReplacement:async()=>{}},
  list:n=>n===1?[{name:'dsh-metaontic-video',installed:true,source:'dsh-metaontic-video',version:'4.4.0'}]:[]});
 await h.run();
 assert.equal(h.state.status,'pending');
 assert.equal(h.state.calls.length,1);
 assert.equal(h.state.reads,12);
});

test('进度提示独立于设置页挂载，结束后移除，长时间无响应不误报成功',()=>{
 const timers=new Map();
 const nodes=[];
 const sandbox=vm.createContext({
  document:{body:{appendChild(node){nodes.push(node);}},createElement:()=>({style:{},setAttribute(){},remove(){nodes.pop();}})},
  setTimeout:(fn,ms)=>{timers.set(ms,fn);return ms;},clearTimeout:id=>timers.delete(id),
 });
 vm.runInContext(sourceOf('platform/migration/bundle-inventory','ui/updates/update.service'),sandbox);
 const finish=sandbox.showReplacementStatus('更新中','结果未确认');
 assert.equal(nodes[0].textContent,'更新中');
 timers.get(120000)();
 assert.equal(nodes[0].textContent,'结果未确认');
 finish('已验证运行版本');
 assert.equal(nodes[0].textContent,'已验证运行版本');
 timers.get(10000)();
 assert.equal(nodes.length,0);
});
