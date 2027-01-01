import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:`
  export {registerWorkbenchReader} from './src/app/workbench/project-reader.ts';
  export {saveImageVersion,trackImageTask} from './src/businesses/image-generation/history.ts';
  export {prepareImageTool} from './src/businesses/image-generation/tools/prepare-image.ts';
  export {studioPages} from './src/businesses/video-generation/client/studio-pages.ts';
  export {imageActivities} from './src/businesses/video-generation/client/image-activities.ts';
`},bundle:true,platform:'node',format:'esm',write:false});
const api=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const exec=id=>({agent:{session:{id}}});
const record=(taskId,extra={})=>({taskId,operation:'create_image',prompt:'private',imageUrl:'https://mock.invalid/p.png?secret',
  model:'m',ratio:'16:9',quality:'preview',createdAt:'2027-01-01T00:00:00Z',...extra});
const config={connectionMode:'metaontic',metaonticApiKey:'mock',baseUrl:'https://mock.invalid',pollIntervalMs:1};
async function setup(t) {
  const dir=await mkdtemp(path.join(tmpdir(),'图片 任务-'));
  const old=process.env.DSH_HOME,fetch=globalThis.fetch;
  process.env.DSH_HOME=dir;
  t.after(async()=>{
    globalThis.fetch=fetch;
    if(old===undefined)delete process.env.DSH_HOME;else process.env.DSH_HOME=old;
    await rm(dir,{recursive:true,force:true});
  });
  const route=api.registerWorkbenchReader({get:()=>({fetch:{register:r=>r}})},config);
  const call=async body=>(await route.fetch(new Request('http://localhost/workbench',{method:'POST',body:JSON.stringify(body)}))).json();
  return {dir,call,list:(...sessionIds)=>call({action:'chatImages',sessionIds})};
}

test('仅统计指定会话，重复任务不重计，隔离损坏的索引，列表不联网或返回签名链接',async t=>{
  const {dir,list}=await setup(t);
  let requests=0;globalThis.fetch=async()=>{requests++;throw Error()};
  const localPath=path.join(dir,'原图.png');
  await writeFile(localPath,'image');
  await api.saveImageVersion(exec('one'),record('done',{localPath}));
  await api.saveImageVersion(exec('one'),record('lost',{localPath:path.join(dir,'missing.png')}));
  await api.saveImageVersion(exec('one'),record('waiting',{imageUrl:''}));
  await api.saveImageVersion(exec('two'),record('done'));
  await api.saveImageVersion(exec('other'),record('hidden'));
  const key=createHash('sha256').update('broken').digest('hex');
  await writeFile(path.join(dir,'state','metaontic-video','image-sessions',key+'.json'),'{');
  const stop=api.trackImageTask(exec('one'),'waiting');
  const rows=await list('one','two','one','broken');
  stop();
  assert.equal(rows.partial,true);
  assert.deepEqual(Object.fromEntries(rows.items.map(r=>[r.taskId,r.status])),{done:'completed',lost:'recoverable',waiting:'running'});
  assert.equal(rows.items.length,3);
  assert.doesNotMatch(JSON.stringify(rows),/private|secret|hidden/);
  assert.equal((await list('one')).items.find(i=>i.taskId==='waiting').status,'recoverable');
  assert.equal(requests,0);
});

test('按原会话取件只发 GET，拒绝越权、接入变化及未知任务，恢复后重复点击复用本地文件',async t=>{
  const {call,list}=await setup(t);
  const retrieve=(sessionId,taskId)=>call({action:'restoreImage',sessionId,taskId,prompt:'ignored'});
  await api.saveImageVersion(exec('one'),record('known'));
  await api.saveImageVersion(exec('one'),record('changed',{connection:'different'}));
  const requests=[];
  globalThis.fetch=async (url,opts)=>{
    requests.push(opts.method || 'GET');
    if(String(url).endsWith('/artifacts'))return Response.json({artifacts:[{type:'image',content_url:'https://mock.invalid/a.png'}]});
    if(String(url).endsWith('.png'))return new Response(Buffer.from('89504e470d0a1a0a','hex'));
    return Response.json({status:'SUCCESS'});
  };
  for (const args of [['other','known'],['one','changed'],['one','missing'],['one','../x']])
    assert.equal((await retrieve(...args)).ok,false);
  assert.equal(requests.length,0);
  assert.equal((await retrieve('one','known')).ok,true);
  assert.equal((await retrieve('one','known')).ok,true);
  const row=(await list('one')).items.find(i=>i.taskId==='known');
  assert.equal(row.status,'completed');
  assert.equal((await readFile(row.localPath)).length,8);
  assert.deepEqual(requests,['GET','GET','GET']);
});

test('仅明确的上游终态失败标记为失败',async t=>{
  const {list}=await setup(t);
  globalThis.fetch=async(url,options)=>options.method==='POST'?Response.json({task_id:'terminal'}):Response.json({status:'FAILED'});
  await assert.rejects(api.prepareImageTool(config).execute({operation:'create_image',prompt:'海报',ratio:'16:9'},exec('one')));
  assert.equal((await list('one')).items[0].status,'failed');
});

test('同一角色多个生成版本分别计数，聊天与画布重复引用不重计，跳过手动导入',()=>{
  const results=['A','B','C'].map(taskId=>({taskId,image:{url:'https://mock.invalid/'+taskId},billing:'channel'}));
  const rows=api.imageActivities([{sessionId:'one',taskId:'A',quality:'high',operation:'edit_image',localPath:'C:\\图片 目录\\图.png'}],
    [{data:{character:{profile:{name:'角色'}},results:[...results,{image:{url:'import'}}]}}],
    [{id:'board',project:{name:'作品',nodes:[{data:{results}}]}}],s=>s,'https://host.invalid/');
  assert.deepEqual(rows.map(r=>r.taskId),['A','B','C']);
  assert.match(rows[0].detail,/2K/);
  assert.equal(new URL(rows[0].src).searchParams.get('path'),'C:\\图片 目录\\图.png');
});

test('任务中心显示本地缩略图和下载入口，返回正确会话，恢复按钮只传原任务编号与会话',async t=>{
  const previous=globalThis.document;
  globalThis.document={baseURI:'https://host.invalid/'};
  t.after(()=>{if(previous)globalThis.document=previous;else delete globalThis.document;});
  const h=(type,props,...children)=>({type,props:props||{},children:children.flat(Infinity)});
  const state=[];
  let index=0,loaded=false;
  const React={
    useState(initial){
      const i=index++;
      if (!(i in state)) state[i]=initial;
      return [state[i],v=>{state[i]=typeof v==='function'?v(state[i]):v;}];
    },
    useEffect(fn){if(!loaded){loaded=true;fn();}}
  };
  const {Tasks}=api.studioPages({h,React,t:key=>key});
  const calls=[];
  const items=[{taskId:'a',operation:'edit_image',localPath:'/输出/样图.png',sessionId:'one',status:'completed'},
    {taskId:'b',operation:'create_image',sessionId:'two',status:'recoverable'}];
  const props={scope:'[["one"],["two"]]',sessionSnapshot:{phase:'ready',byId:{one:{},two:{}}},
    rows:[],canvases:[],roles:[],openWorkbenchSession:id=>calls.push(id),refresh:()=>calls.push('refresh'),
    requestWorkbench:async input=>{calls.push(input);return input.action==='chatImages'?{items}:{ok:true};}};
  function render(){
    index=0;
    const nodes=[];
    function visit(node){if(node?.type){nodes.push(node);node.children.forEach(visit);}}
    visit(Tasks(props));
    return nodes;
  }
  render();
  await Promise.resolve();
  const nodes=render();
  const links=nodes.filter(n=>n.type==='a');
  assert.equal(links.length,2);
  assert.equal(links[0].props.href,links[1].props.href);
  assert.equal(links[1].props.download,'');
  assert.equal(nodes.filter(n=>n.type==='article').length,2);
  nodes.find(n=>n.type==='button'&&n.children.includes('stReturnChat')).props.onClick();
  await nodes.find(n=>n.type==='button'&&n.children.includes('stRetrieve')).props.onClick();
  assert.deepEqual(calls,[{action:'chatImages',sessionIds:['one','two']},'two',
    {action:'restoreImage',sessionId:'two',taskId:'b'},'refresh']);
});
