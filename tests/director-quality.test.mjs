import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

// Node 22.12 needs the project's existing transpiler. Newer runtimes can load TS directly.
async function directorModule(name) {
  const url=new URL('../src/businesses/video-generation/director/'+name+'.ts',import.meta.url);
  if (process.features.typescript) return import(url);
  const { buildSync }=await import('esbuild');
  const {outputFiles}=buildSync({entryPoints:[fileURLToPath(url)],bundle:true,platform:'node',format:'esm',write:false});
  return import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
}
const { direction, reviewTakes, reviewShots }=await directorModule('direction');
const { inspectFootage, footageSummary, retakeDraft }=await directorModule('footage');

test('题材和角色使用不同的拍摄建议', () => {
  for (const [idea, key] of Object.entries({
    乡村:'劳动',剧情:'站位',口播:'换气',美食:'质地',MV:'节拍',搞笑:'笑点',
    情感:'旧物',宣传片:'空间线索',风景:'地平线',商品广告:'真实操作',
  })) assert.ok(direction(idea).includes(key),idea);
  assert.match(direction('风景','','storyboard',true),/空镜/);
  assert.match(direction('对白','','prompt-engineer'),/逐字/);
  assert.match(direction('搞笑短剧','DRAMA'),/笑点/);
});

test('空镜不扣表演分，冲突定位到镜头，缺数据不出分', () => {
  assert.equal(reviewTakes([]),null);
  const take={id:'S1',seconds:4,visual:'特写，侧光下雪从左侧滑落，停在树枝上',camera:'固定机位',sound:'静音'};
  const review=reviewTakes([take],true);
  assert.equal(review.score,100);
  assert.equal(review.dimensions[3].weight,0);
  const conflict=reviewTakes([{...take,camera:'固定机位，环绕',spoken:'还好吗'}]);
  assert.deepEqual(conflict.dimensions.at(-1).targets,['S1']);
  assert.ok(conflict.score<90);
  assert.match(reviewShots([{shot_id:'S2',start_ms:0,end_ms:4000,character_ids:['C1']}],[]).summary,/人物表演（S2）/);
});

test('补拍只引用批准的目标段，保留原词并重新审批', () => {
  const project={id:'p',approved:{specification:{segmentPrompts:['第一段','甲：等等，等等！'],resume:'/old'}}};
  const plan={ratio:'16:9',resolution:'720p',steps:[{seconds:8},{kind:'extend',seconds:6}]};
  const before=structuredClone(project);
  const draft=retakeDraft(project,plan,2,'接缝跳动');
  assert.equal(draft.originalPrompt,'甲：等等，等等！');
  assert.equal(draft.needsBridge,true);
  assert.deepEqual(draft.plannedRangeSeconds,[8,14]);
  assert.equal(draft.prepareDraft.duration,6);
  assert.ok(!('projectId' in draft.prepareDraft) && !JSON.stringify(draft).includes('/old'));
  assert.deepEqual(project,before);
  for (const n of [0,1.1,3]) assert.throws(()=>retakeDraft(project,plan,n,'修改'));
  assert.throws(()=>retakeDraft(project,plan,1,' '));
  assert.throws(()=>retakeDraft({approved:{specification:{prompt:'整片'}}},plan,2,'修改'));
});

test('无法解码或远程地址不影响交付',async()=>{
  const fail=()=>assert.fail('不应调用外部程序');
  assert.equal(await inspectFootage('https://example.org/x.mp4','ffmpeg',fail),null);
  assert.match(footageSummary(null,'文件'),/未判定/);
});

test('本地 FFmpeg 区分黑场定格与正常运动',async t=>{
  const exec=promisify(execFile);
  try { await exec('ffmpeg',['-version']); } catch(e) {
    if(e.code==='ENOENT') return t.skip('缺少 FFmpeg');
    throw e;
  }
  const dir=await mkdtemp(path.join(tmpdir(),'画面 检查-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const run=async(bin,args,{timeoutMs})=>({code:0,...await exec(bin,args,{timeout:timeoutMs})});
  for(const [name,pattern] of [['black','color=c=black'],['motion','testsrc2=size=320x180']]){
    const file=path.join(dir,name+'.mp4');
    await exec('ffmpeg',['-v','error','-f','lavfi','-i',pattern+':r=12:d=3','-c:v','mpeg4',file]);
    const report=await inspectFootage(file,'ffmpeg',run);
    assert.equal(report?.seconds,3);
    if(name==='motion') assert.deepEqual(report.findings,[]);
    else {
      assert.match(footageSummary(report,'第2段'),/接近全黑/);
      assert.match(footageSummary(report,'第2段'),/近静止/);
    }
  }
});

test('朗读校对区分数字语义，保持重复台词和字幕原文',async()=>{
  const {dictionReview}=await directorModule('diction');
  const line='重庆银行，2026年增长12.5%，2026元，AI，等等，等等！';
  const review=dictionReview(line,4);
  assert.ok(review.crowded);
  for(const token of ['二零二六年','二千零二十六元','百分之十二点五','chóng qìng','yín háng','AI确认'])
    assert.ok(review.summary.includes(token),token);
  assert.equal(dictionReview('无对白',2),null);
  assert.equal(dictionReview('等等，等等！',4),null);
  assert.equal(dictionReview('编号123456元',15),null);
  assert.equal(dictionReview('暗号ABCDEF',1).crowded,true);
});

test('民勤读作 mín qín，发音说明与台词字幕分离',async()=>{
  const {placeNameCue,dictionReview}=await directorModule('diction');
  for(const phrase of ['民勤','民勤县','民勤人','民勤瓜二代']){
    assert.match(dictionReview(phrase,5).summary,/mín qín/);
    for (const line of ['甲：{我是'+phrase+'。}','旁白：欢迎来到'+phrase,'乙：“'+phrase+'！”']){
      assert.match(placeNameCue(line),/勤同“琴”/);
    }
  }
  for(const line of ['字幕：“民勤”','画面：民勤县街景','无对白，航拍民勤','甲：{你好}〖民勤〗','旁白：你好。画面是民勤。'])
    assert.equal(placeNameCue(line),'');
});
