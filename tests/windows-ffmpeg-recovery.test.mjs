import {spawn,spawnSync} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import path from 'node:path';
import vm from 'node:vm';
import {sourceOf} from './source.mjs';

const source=sourceOf('businesses/media/assets/ffmpeg','businesses/video-generation/tools/video-setup');
const root='D:\\中文 用户\\AppData\\Local';
const pkg='Gyan.FFmpeg.Essentials_Microsoft.Winget.Source_8wekyb3d8bbwe';
const home=path.win32.join(root,'Microsoft','WinGet','Packages',pkg,'ffmpeg-8.0-essentials_build');
const bin=path.win32.join(home,'bin');
const encoder=path.win32.join(bin,'ffmpeg.exe');
const probe=path.win32.join(bin,'ffprobe.exe');

function windows({installed=true,probeAvailable=true,installCode=0,banner='ffmpeg version 8.0',log=''}={}) {
  const calls=[];
  const entries=new Set();
  const install=()=>{entries.add(encoder);if(probeAvailable)entries.add(probe);};
  if(installed)install();
  function spawn(file,args,options) {
    calls.push({file,args,options});
    const child=Object.assign(new EventEmitter(),{stdout:new EventEmitter(),stderr:new EventEmitter(),kill(){}});
    queueMicrotask(()=>{
      if(options.shell){
        if(!installCode)install();
        child.stderr.emit('data',log);
        child.emit('close',installCode);return;
      }
      if(!entries.has(file)){
        child.emit('error',Object.assign(Error('not found'),{code:'ENOENT'}));return;
      }
      if(args[0]==='-version')child.stdout.emit('data',file===probe?'ffprobe version 8.0':banner);
      child.emit('close',args[0]==='-bad'?1:0);
    });
    return child;
  }
  const ctx=vm.createContext({
    ref:(cfg,key,fallback)=>cfg[key]??fallback,process:{platform:'win32',env:{LOCALAPPDATA:root}},
    path,AbortSignal,setTimeout,clearTimeout,spawn,tail:(s,n)=>s.slice(-n),
    abortError:()=>Object.assign(Error('stop'),{code:'ABORTED'}),
    statSync:file=>({isDirectory:()=>file===bin||file===home,isFile:()=>entries.has(file)}),
    readdir:async dir=>[dir.endsWith('Packages')?pkg:path.win32.basename(home)].map(name=>({name,isDirectory:()=>true})),
  });
  vm.runInContext(source,ctx);
  return {ctx,calls,entries};
}

test('PATH 失效时从 WinGet 发现工具，检查和实际合并使用同一安装，无重复安装',async()=>{
  const {ctx,calls,entries}=windows();
  const result=await ctx.setupTool({}).execute({install:true},{});
  assert.equal(result.status,'ready');
  assert.equal(result.ffmpegPath,encoder);
  assert.equal(result.ffprobePath,probe);
  assert.equal(await ctx.hasFfmpeg({}),true);
  const args=['-i','文件 名.mp4','成片.mp4'];
  assert.equal((await ctx.runProcess('ffmpeg',args)).code,0);
  assert.equal(calls.at(-1).file,encoder);
  assert.equal(calls.at(-1).args,args);
  assert.equal(calls.some(c=>c.options.shell),false);
  entries.delete(encoder);
  assert.equal(await ctx.hasFfmpeg({}),false);
});

test('安装成功后进程不重启即可取用，独立验证 ffprobe，安装仅一次',async()=>{
  for(const probeAvailable of [true,false]){
    const {ctx,calls}=windows({installed:false,probeAvailable});
    const result=await ctx.setupTool({}).execute({install:true},{});
    assert.equal(result.status,'installed');
    assert.equal(result.ffmpegPath,encoder);
    assert.equal(result.ffprobePath,probeAvailable?probe:undefined);
    assert.equal(await ctx.hasFfmpeg({}),true);
    assert.equal(calls.filter(c=>c.options.shell).length,1);
    assert.match(result.installCommand,/--source winget --disable-interactivity/);
    assert.doesNotMatch(result.installCommand,/--accept-/);
  }
});

test('支持带引号的安装目录、bin 与 exe，尊重单独设置的 ffprobe 和错误路径',async()=>{
  const {ctx,calls}=windows();
  for(const file of [home,bin,encoder]){
    const config={ffmpegBinary:'"'+file+'"'};
    assert.equal(ctx.resolveBinary(config,'ffmpegBinary','ffmpeg'),encoder);
    assert.equal(ctx.resolveBinary(config,'ffprobeBinary','ffprobe'),probe);
    assert.equal(ctx.resolveBinary({...config,ffprobeBinary:'D:\\other.exe'},'ffprobeBinary','ffprobe'),'D:\\other.exe');
  }
  assert.equal(await ctx.hasFfmpeg({ffmpegBinary:'D:\\other.exe'}),false);
  assert.equal(calls.length,1);
  assert.equal((await ctx.runProcess(encoder,['-bad'])).code,1);
  assert.equal(calls.length,2);
});

test('错误版本、取消和安装失败均不能误报成功或自动换源',async()=>{
  assert.equal(await windows({banner:'unrelated program'}).ctx.hasFfmpeg({}),false);
  const {ctx,calls}=windows({installed:false});
  await assert.rejects(ctx.setupTool({}).execute({install:true},{signal:AbortSignal.abort()}),{code:'ABORTED'});
  assert.equal(calls.length,0);
  for(const [log,installCode,reason] of [
    ['Source agreements not accepted',1,'interaction_required'],
    ['Download complete. Hash mismatch',1,'integrity_failed'],
    ['Download complete. Access is denied',1,'permission_denied'],
    ['',0x80072ee7|0,'network_or_source'],
    ['The source was not found: winget',1,'network_or_source'],
  ]){
    const env=windows({installed:false,log,installCode});
    const result=await env.ctx.setupTool({}).execute({install:true},{});
    assert.equal(result.failureReason,reason,log);
    assert.equal(result.status,'failed');
    assert.equal(env.calls.filter(c=>c.options.shell).length,1);
    if(reason==='interaction_required')assert.doesNotMatch(result.manualSteps.join(' '),/--disable-interactivity/);
  }
});

test('模拟未刷新 PATH，使用真实 FFmpeg 拼接两段视频并用 FFprobe 验证成片',async t=>{
  for(const name of ['ffmpeg','ffprobe']){
    const check=spawnSync(name,['-version']);
    if(check.error?.code==='ENOENT')return t.skip('本机缺少 '+name);
    assert.equal(check.status,0);
  }
  const dir=await mkdtemp(path.join(tmpdir(),'视频 合并-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const {ctx}=windows();
  // The harness only maps paths. Spawning, encoding, merging and probing run for real.
  ctx.spawn=(file,args,opts)=>{
    assert.ok(!opts.shell);
    const name=file===encoder?'ffmpeg':file===probe?'ffprobe':path.join(dir,'missing.exe');
    return spawn(name,args,opts);
  };
  const run=async args=>{
    const result=await ctx.runProcess('ffmpeg',['-v','error',...args]);
    assert.equal(result.code,0,result.stderr);
  };
  const files=['red','blue'].map(color=>path.join(dir,color+'.mp4'));
  for(const [i,color] of ['red','blue'].entries())
    await run(['-f','lavfi','-i','color=c='+color+':s=160x90:r=10:d=1','-c:v','mpeg4',files[i]]);
  const out=path.join(dir,'完整 成片.mp4');
  await run(['-i',files[0],'-i',files[1],'-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0[v]','-map','[v]','-c:v','mpeg4',out]);
  const media=await ctx.probeMedia(out,{},undefined);
  assert.equal(media.width,160);
  assert.ok(Math.abs(media.durationSeconds-2)<0.1);
});

test('缺失或误配 ffprobe 不宣称可以合并，不重复安装 FFmpeg',async()=>{
  for (const config of [{},{ffprobeBinary:encoder}]) {
    const {ctx,calls}=windows({probeAvailable:false});
    const tool=ctx.setupTool(config);
    const result=await tool.execute({install:true},{});
    assert.equal(result.status,'pending');
    const text=tool.output.render({},result)[0].text;
    assert.match(text,/ffprobe 不可用/);
    assert.match(text,/ffprobe -version/);
    assert.doesNotMatch(text,/正常合并|直接合并|不影响合并/);
    assert.ok(!calls.some(c=>c.options.shell));
  }
  const {ctx}=windows();
  assert.equal(await ctx.hasFfmpeg({ffmpegBinary:probe}),false);
});

test('macOS 手动选择 ffmpeg 时识别同目录 ffprobe，保留显式路径',()=>{
  const {ctx}=windows();
  ctx.process.platform='darwin';
  const config={ffmpegBinary:'/Applications/视频 工具/bin/ffmpeg'};
  ctx.statSync=file=>({isFile:()=>file==='/Applications/视频 工具/bin/ffprobe'});
  assert.equal(ctx.resolveBinary(config,'ffprobeBinary','ffprobe'),'/Applications/视频 工具/bin/ffprobe');
  assert.equal(ctx.resolveBinary({...config,ffprobeBinary:'/other/probe'},'ffprobeBinary','ffprobe'),'/other/probe');
});
