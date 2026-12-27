import './no-network-analytics.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { api } from './module-test-api.mjs';

const config = {connectionMode:'metaontic', model:'doubao-seedance-2-0-mini-260615'};
const step = {kind:'generate', seconds:10};
test('四个摄影镜头按原顺序映射为一次十秒生成，禁止跨付费边界切开动作', () => {
  const table = '|镜号|画面|时长|对白|\n|---|---|---|---|\n' +
    ['整体','纹理','环绕','定格'].map((shot,i)=>`|${i+1}|${shot}|2.5秒|台词${i+1}|`).join('\n');
  const plan = api.validateStoryboardPlan(table,[step],10);
  assert.equal(plan.rows.length,1);
  assert.match(plan.rows[0].visual,/整体.*纹理.*环绕.*定格/);
  assert.equal(plan.rows[0].dialogue.length,4);
  assert.throws(()=>api.validateStoryboardPlan(table,[{seconds:4},{seconds:6}],10),{code:'STORYBOARD_PLAN_INVALID'});
});
test('独立镜头不继承其他首帧，预检及实际编译共享音频、运镜和图片角色', async () => {
  const args = {productionStrategy:'independent_shots', segmentPrompts:['推近', '商品包装定格'],
    firstFrameUrl:'https://example.org/first',shotFrames:[{},{}], generateAudio:false};
  const characters = [{image_url:{url:'https://example.org/product'}}];
  const input = api.segmentInputs(config,args,step,1,2,10,characters);
  assert.equal(input.firstFrameUrl,undefined);
  assert.deepEqual(input.referenceImages,['https://example.org/product']);
  const preview = api.compileGeneration(config,input,10);
  const {body} = await api.buildGenerationBody(config,input,10);
  assert.equal(body.content[0].text,preview.compiled.prompt);
  assert.match(body.content[0].text,/独立镜头 2\/2.*\n商品包装定格/);
  assert.match(body.content[0].text,/表面纹理/);
  assert.equal(body.content[1].role,'reference_image');
  assert.equal(body.generate_audio,false);
  assert.equal(args.referenceImages,undefined);
  assert.throws(()=>api.segmentInputs(config,{...args,shotFrames:[{},{lastFrameUrl:'x'}]},step,1,2,0,[]),/尾帧必须/);
});
test('同一调用的本地参考图变更需重新确认，检查文件不残留', async t => {
  const dir = await mkdtemp(join(tmpdir(),'流程测试 '));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const exec = {callId:'A',agent:{session:{id:'one'}},name:'video_generate'};
  const args = {firstFrameUrl:join(dir,'image.jpg'),ratio:'adaptive'};
  await writeFile(args.firstFrameUrl,Buffer.from([255,216,255,0]));
  await api.captureConfirmation(config,exec,args,'plan',undefined);
  await writeFile(args.firstFrameUrl,Buffer.from([255,216,255,1]));
  await assert.rejects(api.verifyConfirmation(config,exec,exec.name,args,'plan'),{code:'VIDEO_PLAN_CHANGED'});
  await api.deliveryCheck(config,dir,false,undefined);
  assert.deepEqual(await readdir(dir),['image.jpg']);
});
test('恢复分流和交付告警保留明确边界', () => {
  assert.equal(api.recoveryMode({pendingTask:{taskId:'abc'}}),'query');
  assert.equal(api.recoveryMode({deliveryPending:true}),'deliver');
  assert.throws(()=>api.recoveryOnly({pendingTask:{taskId:'abc'},deliveryPending:true}),{code:'RESUME_STATE_UNCONFIRMED'});
  assert.equal(api.rebuildFailedStep({originalResult:{status:'failed',errorCode:'real_person_rejected'}},null),false);
  const video = {width:1920,height:1080,durationSeconds:10,videoDurationSeconds:10,audioDurationSeconds:10};
  assert.deepEqual(api.mediaWarnings(video,10),[]);
  assert.equal(api.mediaWarnings({...video,audioDurationSeconds:8},15).length,2);
});
