import { publishFile, withFileLockRetry } from '../src/shared/utils/atomic-rename.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import path from 'node:path';
import os from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { sourceOf } from './source.mjs';
const c = vm.createContext({ path, Buffer, process, URL, createHash, randomUUID, ...fs, rename:publishFile, dshHome: () => '/nonexistent-test-host' });
vm.runInContext(sourceOf('businesses/video-generation/assets/storage', 'businesses/video-generation/integrations/assets'), c);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
async function* chunks(bytes) { yield bytes.subarray(0, 8); yield bytes.subarray(8); }

test('uploads persist atomically, deduplicate content, retain original names and isolate workspaces', async () => {
 const root = await fs.mkdtemp(path.join(os.tmpdir(), '素材 assets-'));
 const other = await fs.mkdtemp(path.join(os.tmpdir(), 'other-assets-'));
 try {
  const [a,b] = await Promise.all([c.saveLibraryUpload(root,'产品 图.png',chunks(png)),c.saveLibraryUpload(root,'same.png',chunks(png))]);
  assert.equal(a.localPath,b.localPath);
  assert.ok(a.localPath.startsWith(path.join(root,'metaontic-video','assets')));
  assert.deepEqual(await fs.readFile(a.localPath),png);
  const { assets: list } = await c.listLibraryUploads(root); assert.equal(list.length,1);
  assert.ok(['产品 图.png','same.png'].includes(list[0].name));
  assert.equal((await c.listLibraryUploads(other)).assets.length,0);
  assert.ok((await fs.readdir(path.dirname(a.localPath))).every(name => !name.endsWith('.tmp')));
  await fs.writeFile(path.join(root,'unrelated.png'),png);
  assert.equal((await c.listLibraryUploads(root)).assets.length,1);
 } finally { await fs.rm(root,{recursive:true,force:true}); await fs.rm(other,{recursive:true,force:true}); }
});

test('uploads reject unsupported content, declared oversize, symlink directories and unregistered projects', async () => {
 const root = await fs.mkdtemp(path.join(os.tmpdir(),'asset-boundary-'));
 const outside = await fs.mkdtemp(path.join(os.tmpdir(),'asset-outside-'));
 try {
  await assert.rejects(c.saveLibraryUpload(root,'fake.png',chunks(Buffer.from('<html>bad</html>'))), e=>e.code==='unsupported_media');
  await assert.rejects(c.saveLibraryUpload(root,'huge.mp4',chunks(png),101*1024*1024), e=>e.code==='asset_too_large');
  const ctx={get:()=>({list:()=>[{path:root}]})};
  assert.equal(await c.resolveAssetWorkspace(ctx,root),await fs.realpath(root));
  await assert.rejects(c.resolveAssetWorkspace(ctx,outside), e=>e.code==='workspace_not_registered');
  await assert.rejects(c.resolveAssetWorkspace({get:()=>undefined},outside), e=>e.code==='workspace_not_registered');
  await fs.symlink(outside,path.join(root,'metaontic-video'),process.platform==='win32'?'junction':'dir');
  await assert.rejects(c.saveLibraryUpload(root,'image.png',chunks(png)),e=>e.code==='asset_directory_invalid');
  assert.equal((await fs.readdir(outside)).length,0);
 } finally { await fs.rm(root,{recursive:true,force:true}); await fs.rm(outside,{recursive:true,force:true}); }
});

test('local upload route validates origin and scope and returns only media metadata', async () => {
 const root = await fs.mkdtemp(path.join(os.tmpdir(),'asset-route-'));
 let handler;
 const ctx={get:()=>({list:()=>[{path:root}]}),inject(_names,fn){return fn({webServer:{register(options){handler=options.handler;return ()=>{};}}});}};
 c.registerLibraryAssets(ctx);
 async function request(method,origin,bytes=png){const req=chunks(bytes);Object.assign(req,{method,url:'/metaontic-video/assets?project='+encodeURIComponent(root)+'&name='+encodeURIComponent('商品.png'),headers:{origin,host:'127.0.0.1:1234','content-type':'application/octet-stream'}});const res={statusCode:200,setHeader(){},end(value){this.body=JSON.parse(value);}};await handler(req,res);return res;}
 try {
  assert.equal((await request('POST','https://unrelated.invalid')).statusCode,403);
  const saved=await request('POST','dsh-app://app');assert.equal(saved.statusCode,201);
  const listed=await request('GET','dsh-app://app');assert.equal(listed.body.assets.length,1);
  assert.equal(listed.body.assets[0].name,'商品.png');
  assert.equal((await request('DELETE','dsh-app://app')).statusCode,405);
 } finally { await fs.rm(root,{recursive:true,force:true}); }
});

test('upload pagination includes newest assets beyond 1000 and reaches every older asset', async t => {
 const root = await fs.mkdtemp(path.join(os.tmpdir(), 'asset-pages-'));
 t.after(() => fs.rm(root, { recursive: true, force: true }));
 const folder = path.join(root, 'metaontic-video', 'assets');
 await fs.mkdir(folder, { recursive: true });
 const ids = Array.from({ length: 1001 }, (_, n) => n.toString(16).padStart(64, '0'));
 for (const [index, id] of ids.entries()) {
  const filename = id + '.png';
  const createdAt = new Date(index === 1000 ? 2000 : 1000).toISOString();
  await fs.writeFile(path.join(folder, id + '.json'), JSON.stringify({ id, filename, createdAt }));
  await fs.writeFile(path.join(folder, filename), png);
 }
 let page = await c.listLibraryUploads(root);
 assert.equal(page.assets[0].id, ids[1000]);
 const collected = [];
 for (let count = 0; count < 11; count++) {
  collected.push(...page.assets.map(item => item.id));
  if (!page.nextCursor) break;
  page = await c.listLibraryUploads(root, page.nextCursor);
 }
 assert.deepEqual(collected, [ids[1000], ...ids.slice(0, -1)]);
 assert.equal(page.nextCursor, '');
});

test('interrupted or oversized uploads leave no media, metadata or temporary files', async t => {
 const root = await fs.mkdtemp(path.join(os.tmpdir(), 'asset-interruption-'));
 t.after(() => fs.rm(root, { recursive: true, force: true }));
 async function* interrupted() {
  yield png;
  throw new Error('socket closed');
 }
 async function* oversizedImage() {
  yield png;
  const chunk = Buffer.alloc(1024 * 1024);
  for (let i = 0; i < 20; i++) yield chunk;
 }
 await assert.rejects(c.saveLibraryUpload(root, 'broken.png', interrupted()), /socket closed/);
 await assert.rejects(c.saveLibraryUpload(root, 'short.png', chunks(png), png.length + 1), e => e.code === 'asset_upload_incomplete');
 await assert.rejects(c.saveLibraryUpload(root, 'big.png', oversizedImage()), e => e.code === 'asset_too_large');
 assert.deepEqual(await fs.readdir(path.join(root, 'metaontic-video', 'assets')), []);
});

test('短暂 Windows 文件占用只重试原子改名，持续失败保留原错误', async()=>{
  let tries=0;
  const locked=Object.assign(Error('busy'),{code:'EPERM'});
  await publishFile('temp','target',async(a,b)=>{
    assert.deepEqual([a,b],['temp','target']);
    if(++tries===1) throw locked;
  },'win32');
  assert.equal(tries,2);
  for(const [platform,code,expected] of [['win32','EBUSY',5],['win32','ENOENT',1],['linux','EPERM',1]]) {
    const error=Object.assign(Error('failed'),{code});
    tries=0;
    await assert.rejects(publishFile('temp','target',async()=>{tries++;throw error;},platform),err=>err===error);
    assert.equal(tries,expected);
  }
});

test('Windows 短暂占用仅重试打开句柄，写入失败不重放',async()=>{
 let opened=0,written=0;
 const busy=Object.assign(Error('locked'),{code:'EPERM'});
 const handle=await withFileLockRetry(async()=>{
   if(++opened===1)throw busy;
   return {async writeFile(){written++;throw busy;}};
 },'win32');
 await assert.rejects(handle.writeFile(),error=>error===busy);
 assert.equal(opened,2);
 assert.equal(written,1);
});

test('Harness 默认环境的 dir 资源允许上传和读取，不放行孤立环境及非目录资源',async()=>{
 const home=await fs.mkdtemp(path.join(os.tmpdir(),'asset-env-'));
 const root=path.join(home,'工作区');
 const other=path.join(home,'other');
 const host=vm.createContext({path,Buffer,process,URL,createHash,randomUUID,...fs,rename:publishFile,dshHome:()=>home});
 vm.runInContext(sourceOf('businesses/video-generation/assets/storage','businesses/video-generation/integrations/assets'),host);
 try {
  for(const dir of [root,other,path.join(home,'storages')]) await fs.mkdir(dir);
  const tables={workspaces:{current:{defaultEnvironmentId:'active'}},environments:{
    active:{resources:[{kind:'dir',path:root},{kind:'file',path:other}]},
    unused:{resources:[{kind:'dir',path:other}]}}};
  await fs.writeFile(path.join(home,'storages','workspace.json'),JSON.stringify({tables}));
  const resolved=await host.resolveAssetWorkspace({},root);
  await host.saveLibraryUpload(resolved,'参考.png',chunks(png));
  assert.equal((await host.listLibraryUploads(resolved)).assets.length,1);
  await assert.rejects(host.resolveAssetWorkspace({},other),{code:'workspace_not_registered'});
  await assert.rejects(host.resolveAssetWorkspace({get:()=>({list:()=>[{path:other}]})},root),{code:'workspace_not_registered'});
 } finally {await fs.rm(home,{recursive:true,force:true});}
});
