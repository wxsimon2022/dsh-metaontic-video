import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { build } from 'esbuild';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';

test('canvas uses confirmed, immutable Seedream requests and recovers real task state', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'canvas-images-'));
  const oldHome = process.env.DSH_HOME;
  const originalFetch = globalThis.fetch;
  process.env.DSH_HOME = dir;
  const bundle = await build({ entryPoints:['src/businesses/canvas/image-generation.ts'], bundle:true, platform:'node', format:'esm', write:false });
  const { registerCanvasImages } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
  const live = { connectionMode:'metaontic', baseUrl:'https://seedream.invalid', metaonticApiKey:'mock-key' };
  let handler;
  const ctx = { inject: (services, activate) => {
    assert.deepEqual(services, ['webServer']);
    return activate({ webServer:{ register:route => {
      assert.equal(route.path, '/metaontic-video/canvas-image');
      handler=route.handler;
      return () => {};
    } } });
  } };
  const dispose = registerCanvasImages(ctx,live);
  const posts = [];
  let providerFailure = false;
  let invalidImage = false;
  let artifactUrl = 'https://seedream.invalid/sample.png';
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQAAAABJRU5ErkJggg==','base64');
  const inline='data:image/png;base64,'+png.toString('base64');
  let expired=false,downloads=0;
  let artifactReads = 0;
  let providerDenied = false;
  let allowNewModel = true;
  globalThis.fetch = async (url, options) => {
    assert.ok(url.startsWith('https://seedream.invalid/'));
    if (url.includes('/sample.png')) {
      downloads++;
      assert.equal(options.headers?.Authorization,undefined);
      if (expired && !url.endsWith('fresh')) return new Response(null,{status:404});
      return new Response(png);
    }
    if (url.endsWith('/models')) return Response.json({data:[
      {id:'doubao-seedream-5-0-pro-260628'},
      ...(allowNewModel ? [{id:'doubao-seedream-5-5-261028'}] : []),
    ]});
    if (url.endsWith('/doubao')) {
      posts.push({body:JSON.parse(options.body), key:options.headers.Authorization});
      if (invalidImage) return Response.json({error:{message:'cannot download image https://private.invalid/token-secret'}},{status:400});
      if (providerDenied) return Response.json({error:{message:'Forbidden'}},{status:403});
      if (providerFailure) throw new Error('mock disconnect after submission');
      return Response.json({task_id:'mock-task'});
    }
    if (url.endsWith('/artifacts')) { artifactReads++; return Response.json({artifacts:[{type:'image',content_url:artifactUrl}]}); }
    return Response.json({status:'SUCCESS'});
  };
  const call = async (action, fields = {}, headers = {}) => {
    const req = Readable.from([Buffer.from(JSON.stringify({action,...fields}))]);
    req.method = 'POST';
    req.headers = {host:'host.invalid','content-type':'application/json',...headers};
    let data;
    const res = { setHeader() {}, end(body) { data = JSON.parse(body); } };
    await handler(req,res);
    return {status:res.statusCode,...data};
  };
  async function state(id, expected) {
    for (let count=0; count<150; count++) {
      const result = await call('status',{id});
      if (result.state === expected) return result;
      await setTimeout(20);
    }
    assert.fail('Expected task state: ' + expected);
  }
  try {
    const { model, models } = await call('models');
    const newer = 'doubao-seedream-5-5-261028';
    assert.deepEqual(models,[model,newer]);
    assert.ok(model);
    assert.equal((await call('models',{}, {origin:'dsh-app://app','sec-fetch-site':'cross-site'})).model, model);
    assert.equal((await call('models',{}, {origin:'https://other.invalid','sec-fetch-site':'cross-site'})).status,403);
    live.imageModel = 'unsupported-model';
    assert.equal((await call('models')).model, undefined);
    delete live.imageModel;
    assert.equal((await call('prepare',{config:{model,prompt:' '}})).status,400);
    let offer = await call('prepare',{config:{model,prompt:'A square forest scene'}});
    assert.equal((await call('submit',{id:offer.id})).status,400);
    assert.equal(posts.length,0);
    live.metaonticApiKey = 'changed-key';
    const stale = await call('submit',{id:offer.id,confirmed:true});
    assert.equal(stale.status,409);
    assert.equal(stale.rejected,true);
    assert.equal(posts.length,0);
    live.metaonticApiKey = 'mock-key';
    offer = await call('prepare',{config:{model,prompt:'A square forest scene'}});
    const results = await Promise.all([call('submit',{id:offer.id,confirmed:true}),call('submit',{id:offer.id,confirmed:true})]);
    assert.deepEqual(results.map(result => result.status).sort(),[200,409]);
    const complete = await state(offer.id,'complete');
    assert.equal(complete.taskId,'mock-task');
    assert.equal(posts.length,1);
    assert.equal(posts[0].key,'Bearer mock-key');
    assert.deepEqual(posts[0].body,{model,prompt:'A square forest scene',size:'2048x2048',n:1,response_format:'url',watermark:false});
    const next = await call('prepare',{config:{model:newer,prompt:'Add soft light',reference:complete.image}});
    providerFailure = true;
    await call('submit',{id:next.id,confirmed:true});
    assert.match((await state(next.id,'unknown')).message,/media_submission/);
    assert.equal(posts[1].body.model,newer);
    assert.deepEqual(posts[1].body.image,[inline]);
    assert.equal((await call('resume',{id:next.id})).state,'unknown');
    assert.equal(posts.length,2);
    assert.equal((await call('status',{id:offer.id})).state,'complete');
    allowNewModel = false;
    assert.deepEqual((await call('models',{refresh:true})).models,[model]);
    const forbidden = await call('prepare',{config:{model:newer,prompt:'Unavailable'}});
    assert.equal(forbidden.status,403);
    assert.equal(posts.length,2);
    allowNewModel = true;
    await call('models',{refresh:true});
    const denied = await call('prepare',{config:{model:newer,prompt:'Rejected by the channel'}});
    providerFailure = false;
    providerDenied = true;
    await call('submit',{id:denied.id,confirmed:true});
    assert.match((await state(denied.id,'failed')).message,/HTTP 403/);
    assert.deepEqual((await call('models')).models,[model]);
    assert.equal((await call('prepare',{config:{model:newer,prompt:'Try again'}})).status,403);
    assert.equal(posts.length,3);
    assert.deepEqual((await call('models',{refresh:true})).models,[model,newer]);
    providerDenied=false;
    artifactUrl='https://seedream.invalid/sample.png?access=old';
    const signed=await call('prepare',{config:{model,prompt:'source'}});
    await call('submit',{id:signed.id,confirmed:true});
    const reference=(await state(signed.id,'complete')).image;
    const file=path.join(dir,'state','metaontic-video','canvas-images','originals',signed.id+'.png');
    assert.deepEqual(await readFile(file),png);
    assert.equal((await call('original',{id:signed.id})).localPath,file);
    assert.equal((await call('original',{id:'../fake'})).status,400);
    const before=downloads;
    expired=true;
    async function preview(id,site='same-origin'){
      let data;
      const res={setHeader(){},end(body){data=body;}};
      await handler({method:'GET',url:'/metaontic-video/canvas-image?id='+id,headers:{'sec-fetch-site':site}},res);
      return [res.statusCode,data];
    }
    assert.deepEqual(await preview(signed.id),[200,png]);
    assert.equal((await preview(signed.id,'cross-site'))[0],403);
    assert.equal((await preview('../fake'))[0],404);
    assert.equal(downloads,before);
    await rm(file);
    const reads=artifactReads;
    const config={model:newer,prompt:'edit',reference};
    artifactUrl='https://seedream.invalid/sample.png?access=fresh';
    const edit=await call('prepare',{config});
    assert.equal(artifactReads,reads+1);
    assert.deepEqual(await readFile(file),png);
    assert.deepEqual(await preview(signed.id),[200,png]);
    assert.equal(posts.length,4);
    invalidImage=true;
    await call('submit',{id:edit.id,confirmed:true});
    const rejected=await state(edit.id,'failed');
    assert.match(rejected.message,/参考图.*HTTP 400/);
    assert.doesNotMatch(rejected.message,/private|token-secret/);
    assert.deepEqual(posts[4].body.image,[inline]);
    invalidImage=false;
    providerFailure=true;
    const lost=await call('prepare',{config});
    await call('submit',{id:lost.id,confirmed:true});
    await state(lost.id,'unknown');
    artifactUrl='https://seedream.invalid/sample.png?access=changed';
    const replay=await call('prepare',{config});
    await call('submit',{id:replay.id,confirmed:true});
    await state(replay.id,'unknown');
    assert.equal(posts.length,6,'rotating a temporary URL cannot bypass an uncertain submission');
    await rm(file);
    artifactUrl='https://seedream.invalid/sample.png?access=unavailable';
    assert.match((await call('prepare',{config})).message,/重新上传/);
    await assert.rejects(readFile(file),{code:'ENOENT'});
    artifactUrl='';
    assert.equal((await call('prepare',{config})).status,400);
    assert.equal(posts.length,6);
  } finally {
    dispose(); globalThis.fetch = originalFetch;
    if (oldHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = oldHome;
    await rm(dir,{recursive:true,force:true});
  }
});
