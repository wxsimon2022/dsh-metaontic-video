import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {api} from './module-test-api.mjs';

test('真实 FFmpeg 裁剪奇数尺寸视频并保留混合音轨，临时文件不叠加长片名',async t=>{
  for(const tool of ['ffmpeg','ffprobe']){
    if(spawnSync(tool,['-version']).error?.code==='ENOENT')return t.skip('缺少 '+tool);
  }
  if(!spawnSync('ffmpeg',['-encoders'],{encoding:'utf8'}).stdout.includes('libx264'))return t.skip('缺少 libx264');
  const dir=await mkdtemp(path.join(tmpdir(),'长片名 '));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const files=['a.mkv','b.mkv'].map(name=>path.join(dir,name));
  const out=path.join(dir,'a'.repeat(process.platform==='win32'?120:245)+'.mp4');
  for(const [i,file] of files.entries()){
    const r=spawnSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc=s=161x91:r=24:d=1',
      ...(i?[]:['-f','lavfi','-i','anullsrc=r=48000:cl=stereo:d=1','-c:a','pcm_s16le']),
      '-c:v','ffv1',file],{encoding:'utf8'});
    assert.equal(r.status,0,r.stderr);
  }
  const prepared=await api.prepareSeamTrims({seamTrimSeconds:'0.1'},files,out);
  try {
    assert.ok(prepared.temps.every(file=>path.basename(file).length<60));
    await api.mergeClips({mergeMode:'reencode'},prepared.files,out);
    const result=spawnSync('ffprobe',['-v','error','-show_entries','stream=codec_type:format=duration','-of','json',out],{encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    const media=JSON.parse(result.stdout);
    assert.deepEqual(media.streams.map(s=>s.codec_type),['video','audio']);
    assert.ok(Math.abs(Number(media.format.duration)-1.9)<0.15);
  } finally {await api.cleanupSegmentTemps(prepared.temps);}
  assert.deepEqual((await readdir(dir)).sort(),[...files,out].map(f=>path.basename(f)).sort());
});
