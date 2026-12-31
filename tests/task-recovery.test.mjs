import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { api } from './module-test-api.mjs';

test('download failures do not include signed URLs or raw transport messages', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'clip-'));
  t.after(() => rm(dir, {recursive:true,force:true}));
  const url = 'https://example.invalid/private?token=secret';
  const fetch = t.mock.method(globalThis, 'fetch');
  for (const response of [new Response(null,{status:403}),new Response(null),null]) {
    fetch.mock.mockImplementation(async () => {
      if (!response) throw Error('transport: '+url);
      return response;
    });
    await assert.rejects(api.downloadFile(url, join(dir,'clip.mp4')), error => {
      assert.equal(error.code, 'download_failed');
      assert.doesNotMatch(error.message, /private|secret|transport|https:/);
      if (response?.status === 403) assert.match(error.message, /403/);
      return true;
    });
  }
});

test('canvas polls only active tasks and releases its timer when stopped', t => {
  const nodes = [
    {id:'v',data:{videoPending:{run:{state:'running'}}}},
    {id:'i',data:{pending:{}}},
    {id:'e',data:{exportRun:{state:'running'}}},
    {id:'u',data:{videoPending:{run:{state:'unknown'}}}},
    {id:'f',data:{pending:{run:{state:'failed'}}}},
  ];
  assert.deepEqual(api.pollingIds(nodes,'image'), ['i']);
  const ids = api.pollingIds(nodes,'video');
  assert.deepEqual(ids,['v','e']);
  assert.equal(api.startPolling([],3500,assert.fail),undefined);
  const calls = [];
  let tick, cleared;
  const old = globalThis.window;
  t.after(()=>{ if (old === undefined) delete globalThis.window; else globalThis.window=old; });
  globalThis.window = {setInterval(fn){tick=fn;return 123;},clearInterval(id){cleared=id;}};
  const stop = api.startPolling(ids,3500,id=>calls.push(id));
  tick();
  stop();
  assert.equal(cleared,123);
  assert.deepEqual(calls,['v','e','v','e']);
  const run = {id:'v',state:'running',taskId:'t'};
  assert.ok(api.sameRun(run,{...run}));
  assert.ok(!api.sameRun(run,{...run,taskId:'other'}));
});

test('a missing video status response keeps the same task polling until completion', async t => {
  const {build} = await import('esbuild');
  const {outputFiles} = await build({
    entryPoints:['src/ui/components/canvas/useCanvasVideo.ts'], bundle:true, write:false, format:'esm',
    plugins:[{name:'test-hooks',setup(builder) {
      builder.onResolve({filter:/^react$/},()=>({path:'hooks',namespace:'fixture'}));
      builder.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`
        export const useRef=current=>({current}),useMemo=fn=>fn(),useState=value=>[value,()=>{}],
          useEffect=fn=>{fn()};
      `}));
    }}],
  });
  const {useCanvasVideo}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
  const old=globalThis.window;
  t.after(()=>{if(old===undefined) delete globalThis.window;else globalThis.window=old;});
  let tick;
  globalThis.window={setInterval(fn){tick=fn;return 1;}};
  const data={videoPending:{id:'v',config:{},run:{id:'v',state:'running',taskId:'paid'}}};
  const current={current:{nodes:[{id:'n',data}]}};
  const requests=[];
  useCanvasVideo(current,(_id,fields)=>Object.assign(data,fields),assert.fail,async(action,{id})=>{
    requests.push([action,id]);
    if(requests.length===1) throw Error('offline');
    return {id,state:'complete',taskId:'paid',url:'https://example.invalid/clip',completedAt:'now'};
  });
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(data.videoPending.run.state,'running');
  assert.equal(data.videoPending.run.taskId,'paid');
  tick();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(data.clips[0].taskId,'paid');
  assert.deepEqual(requests,[['status','v'],['status','v']]);
});

test('only one concurrent canvas checkpoint is created and failed writes preserve it', async t => {
  const dir = await mkdtemp(join(tmpdir(), '画布 checkpoint '));
  t.after(() => rm(dir, {recursive:true,force:true}));
  const file = join(dir,'task.json');
  const attempts = Array.from({length:8}, (_,id)=>({id,state:'running',text:'x'.repeat(1024)}));
  const results = await Promise.allSettled(attempts.map(run=>api.saveCheckpoint(file,run,'create')));
  assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
  for (const result of results) if (result.status==='rejected') assert.equal(result.reason.code,'EEXIST');
  const winner = attempts[results.findIndex(result=>result.status==='fulfilled')];
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')),winner);
  await assert.rejects(api.saveCheckpoint(file,{invalid:1n}),TypeError);
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')),winner);
  const complete = {id:winner.id,state:'complete'};
  await api.saveCheckpoint(file,complete);
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')),complete);
  assert.deepEqual(await readdir(dir),['task.json']);
});
