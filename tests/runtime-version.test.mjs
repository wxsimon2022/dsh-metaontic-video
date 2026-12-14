import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const identity='a'.repeat(64);
const bundle=await build({stdin:{contents:"export * from './src/platform/installation/runtime-version.ts';export * from './src/ui/updates/update.service.ts';",resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'esm',define:{__PLUGIN_VERSION__:'"4.2.5"',__PLUGIN_BUILD_ID__:JSON.stringify(identity)}});
const api=await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
function handler(readInstalled){let route;api.registerRuntimeVersion({inject(_deps,callback){return callback({webServer:{register(value){route=value;}}});}},readInstalled);return async(method='GET')=>{let body;const response={statusCode:200,setHeader(){},end(value){body=JSON.parse(value);}};await route.handler({method},response);return {status:response.statusCode,body};};}
test('runtime endpoint distinguishes executing code from newly installed files and rejects writes',async()=>{
 const call=handler(async()=>({version:'4.2.5',buildId:'b'.repeat(64)}));
 const result=await call();assert.equal(result.body.running.buildId,identity);assert.equal(result.body.matches,false);
 assert.equal((await call('POST')).status,405);
 assert.equal((await handler(async()=>{throw Error('missing');})()).status,503);
});
test('activation needs matching version AND identity, not host applied or a matches flag',async()=>{
 const check=(data)=>api.verifyRuntimeInstallation('4.2.5',{attempts:1,fetcher:async()=>({ok:true,json:async()=>data})});
 assert.equal(await check({matches:true,running:{version:'4.2.5',buildId:identity},installed:{version:'4.2.5',buildId:'b'.repeat(64)}}),false);
 assert.equal(await check({running:{version:'4.2.4',buildId:identity},installed:{version:'4.2.5',buildId:identity}}),false);
 assert.equal(await check({running:{version:'4.2.5'},installed:{version:'4.2.5'}}),false);
 assert.equal(await check({running:{version:'4.2.5',buildId:identity},installed:{version:'4.2.5',buildId:identity}}),true);
});
test('activation check bounds both fetch and response body stalls',async()=>{
 for(const fetcher of [()=>new Promise(()=>{}),async()=>({ok:true,json:()=>new Promise(()=>{})})]){
  assert.equal(await api.verifyRuntimeInstallation('4.2.5',{attempts:1,timeoutMs:5,fetcher}),false);
 }
});

test('更新诊断只接收同源固定分类，丢弃请求正文并抑制重复上报',async()=>{
 let route;
 const events=[];
 api.registerUpdateDiagnostic({inject:(_,fn)=>fn({webServer:{register:r=>{route=r;}}})},{record:(name,input)=>events.push({name,...input})});
 function post(code,site='same-origin'){
  const res={end(){}};
  route.handler({method:'POST',headers:{'x-mov-update':code,'sec-fetch-site':site},body:'private'},res);
  return res.statusCode;
 }
 assert.equal(post('raw path and token'),400);
 assert.equal(post('UPDATE_CONFLICT','cross-site'),400);
 assert.equal(post('UPDATE_UNCONFIRMED'),204);
 assert.equal(post('UPDATE_UNCONFIRMED'),204);
 assert.equal(post('UPDATE_RESTORE_FAILED'),204);
 assert.deepEqual(events.map(e=>[e.stage,e.errorCode,e.status]),[['update','UPDATE_UNCONFIRMED','unknown'],['update','UPDATE_RESTORE_FAILED','failed']]);
 assert.doesNotMatch(JSON.stringify(events),/private|token/);
});

test('设备标识与后台 12 位匿名编号一致，只允许同源设置页请求',async()=>{
 const id='42ACDA42-69D1-49D9-B60A-955BA8DA12B4';
 let route,calls=0;
 api.registerDeviceLabel({inject:(_,fn)=>fn({webServer:{register:r=>{route=r;}}})},async()=>[null,"dsh-abc123def456","abc123def456",id][++calls]);
 assert.equal(route.path,'/metaontic-video/device-label');
 const call=async(method,headers)=>{
  const res={statusCode:200,headers:{},setHeader(k,v){this.headers[k]=v;},end(raw){this.content=JSON.parse(raw);}};
  await route.handler({method,headers},res);
  return res;
 };
 const headers={'x-mov-settings':'1'};
 assert.equal((await call('GET',{})).statusCode,403);
 assert.equal((await call('GET',{...headers,'sec-fetch-site':'cross-site'})).statusCode,403);
 assert.equal((await call('POST',headers)).statusCode,405);
 assert.equal(calls,0);
 const res=await call('GET',headers);
 assert.equal(res.headers['Cache-Control'],'no-store');
 assert.deepEqual(res.content,{deviceLabel:'dsh-abc123def456'});
 assert.deepEqual((await call('GET',headers)).content,{deviceLabel:'abc123def456'});
 assert.equal((await call('GET',headers)).statusCode,503);
 assert.equal((await call('GET',headers)).statusCode,503);
});
