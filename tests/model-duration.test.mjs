import { api as context } from './module-test-api.mjs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
for (const [model, max] of [['doubao-seedance-2-0-mini-260615', 15], ['doubao-seedance-2-0-fast-260128', 15], ['doubao-seedance-2-5-260628', 30], ['seedance-2.5', 30]]) {
 test(`${model}: mapped limits and boundary plans`, () => {
  const config = { model, singleMaxSeconds: 15, duration: 15 };
  assert.equal(context.resolveSingleMax(config), max);
  assert.equal(context.resolveSegmentSeconds(config), max);
  assert.equal(context.resolveSegmentSeconds(config, 99), max);
  for (let total = 4; total <= 180; total++) {
   const plan = context.planVideoSegments(total, max, max);
   assert.equal(plan.reduce((n, s) => n + s.seconds, 0), total);
   assert.ok(plan.every(s => s.seconds >= 4 && s.seconds <= max));
   assert.equal(plan.length === 1, total <= max);
  }
 });
}

test('video duration is capped at 180 seconds across planning and parsing', () => {
  const config = { model: 'seedance-2.5' };
  assert.equal(context.parseVideoDuration(180), 180);
  assert.equal(context.parseVideoDuration(181), null);
  assert.equal(context.resolveTargetPlan(config, { duration: 180 }).total, 180);
  assert.throws(() => context.resolveTargetPlan(config, { duration: 181 }), error => error.code === 'INVALID_DURATION' && /180/.test(error.message));
  const shotDurations = Array(31).fill(10);
  assert.throws(() => context.resolveTargetPlan(config, { productionStrategy: 'independent_shots', duration: 310, shotDurations }), error => error.code === 'INVALID_DURATION');
});

test('segment prompts reject missing or incomplete multi-segment input before submission', () => {
  assert.equal(context.resolveSegmentPrompts(undefined, 1), null);
  assert.throws(() => context.resolveSegmentPrompts(undefined, 2), /segmentPrompts/);
  assert.throws(() => context.resolveSegmentPrompts(['first'], 2));
  assert.throws(() => context.resolveSegmentPrompts(['first', '  '], 2));
  assert.equal(context.resolveSegmentPrompts([' first ', ' next '], 2).join('|'), 'first|next');
});

test('invalid resolution uses a stable validation error', () => {
  assert.throws(() => context.resolveResolution({}, {resolution:'1080p'}), {code:'INVALID_RESOLUTION', diagnosticField:'resolution'});
});

test('official image limits and mutually exclusive input roles', () => {
  assert.throws(() => context.validateImageRoles({lastFrameUrl:'last'}, 'seedance-2-0'), {code:'TOOL_INPUT_INVALID', diagnosticField:'lastFrameUrl'});
  assert.throws(() => context.validateImageRoles({firstFrameUrl:'first', referenceImages:['ref']}, 'seedance-2-0'), {code:'TOOL_INPUT_INVALID', diagnosticField:'referenceImages'});
  const refs = Array.from({length:10}, (_,i)=>`image-${i}`);
  assert.throws(() => context.validateImageRoles({referenceImages:refs}, 'seedance-2-0'), {code:'TOOL_INPUT_INVALID', diagnosticField:'referenceImages'});
  assert.equal(context.validateImageRoles({referenceImages:refs}, 'seedance-2-5').refs.length, 10);
  assert.equal(context.validateImageRoles({referenceImages:refs.slice(0, 9)}, 'seedance-2-0').limit, 9);
  assert.throws(() => context.validateImageRoles({referenceImages:['']}, 'seedance-2-0'), {code:'TOOL_INPUT_INVALID', diagnosticField:'referenceImages'});
});

test('180秒可分镜生成，181秒不得静默截短或从旧断点发起新付费分段',async()=>{
 const config={model:'seedance-2.5'};
 const independent={productionStrategy:'independent_shots',duration:180,shotDurations:Array(6).fill(30)};
 assert.equal(context.resolveTargetPlan(config,independent).total,180);
 assert.throws(()=>context.scriptPrompt({idea:'长片',totalSeconds:181}),{code:'INVALID_DURATION'});
 assert.throws(()=>context.planVideoSegments(181,30,30),{code:'INVALID_DURATION'});
 const args={resume:'old'};
 const checkpoint={done:1,cursor:30,plan:Array.from({length:7},(_,i)=>({kind:i?'extend':'generate',seconds:30}))};
 for (const tool of ['video_generate','video_extend']) {
   const estimate=extra=>context.estimateArgsFor(config,tool,args,{...checkpoint,...extra});
   if (tool === 'video_extend') await assert.rejects(()=>estimate({}),{code:'MISSING_VIDEO_INPUT_DURATION'});
   await assert.rejects(()=>estimate({options:{inputVideoSeconds:10}}),{code:'INVALID_DURATION'});
   assert.deepEqual((await estimate({deliveryPending:true})).remainingPlan,[]);
   assert.deepEqual((await estimate({pendingTask:{taskId:'running'}})).remainingPlan,[]);
 }
 const extension={done:1,plan:[{kind:'extend',seconds:15},{kind:'extend',seconds:15}],options:{inputVideoSeconds:151}};
 await assert.rejects(()=>context.estimateArgsFor(config,'video_extend',{...args,inputVideoSeconds:1},extension),{code:'INVALID_DURATION'});
});
