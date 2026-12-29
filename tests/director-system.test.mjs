import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { seedance20, seedance25 } from '../src/agents/examples/seedance-cases.mjs';

const { outputFiles } = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export * from "./src/businesses/video-generation/director/creative.ts";
    export * from "./src/businesses/video-generation/director/studio.ts";
    export { scriptPrompt } from "./src/businesses/video-generation/providers/text.ts";
    export * from "./src/businesses/video-generation/director/execution.ts";
    export * from './src/businesses/video-generation/providers/seedance-prompt.ts';
    export { buildSegmentExecutionPrompt } from './src/businesses/video-generation/prompts/generation.ts';
    export { buildGenerationBody, buildRequestBody } from './src/businesses/video-generation/providers/seedance.ts';
    export { videoCapabilities } from './src/businesses/video-generation/providers/capabilities.ts';
  ` }, bundle: true, write: false, platform: 'node', format: 'esm',
});
const api = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));

test('local pitches adapt to source, user choice and shooting restrictions',()=>{
  const brief={idea:'沙漠里的白兰瓜产品广告，空镜',seconds:15,ratio:'9:16',style:'固定机位 黑白 50mm 深景深 逆光'};
  const plan=api.pitch(brief);
  assert.equal(plan.selected.id,'contrast');
  assert.ok(!plan.ranked.some(o=>o.id==='reaction'));
  assert.match(plan.visual.lens,/50mm.*固定/);
  assert.match(plan.visual.light,/逆光/);
  assert.match(plan.visual.palette,/不加彩色/);
  assert.match(api.directorNotes(plan),/竖屏/);
  assert.equal(api.pitch(brief,'return').selected.id,'return');
  const original=api.pitch({...brief,idea:'0–3秒 等待，3–15秒 揭晓'},'trace');
  assert.equal(original.selected.id,'original');
  assert.deepEqual(original.rhythm,[]);
  for(let seconds=4;seconds<=60;seconds++){
    const beats=api.pitch({...brief,seconds}).rhythm;
    assert.equal(beats[0].start,0);
    assert.equal(beats.at(-1).end,seconds);
    assert.ok(beats.every((b,i)=>b.end>b.start&&(!i||beats[i-1].end===b.start)));
  }
});

test('proposed keyframes and continuity preserve identity and original lines',()=>{
  const row={visual:'人物站定→向左迈步→衣角飘起→向左离开',camera:'中景',dialogue:[{line:'甲：“A→B→C”'}]};
  const board=api.stageBoard([row,{visual:'向右返回'}],'9:16','person',1,'hash');
  assert.match(board.draft.segmentPrompts[0],/甲：“A→B→C”/);
  assert.match(board.continuity[0],/方向/);
  assert.ok(board.preview.frames.every(f=>f.requiresReference&&f.arguments.operation==='edit_image'&&f.arguments.subjectKind==='person'));
  assert.equal(api.actionLine('“A→B→C”'),'“A→B→C”');
  assert.ok(api.continuityNotes([row,row]).some(s=>s.includes('相似')));
});

for(const model of [seedance20,seedance25]) test('actual request compiles typed action track without editing speech '+model,async()=>{
  const prompt='[0–5000ms] '+api.actionLine('手悬空→推杯→水面荡开→杯停桌边')+'\n甲：“等等。”';
  const {body}=await api.buildGenerationBody({model,connectionMode:'volcengine'},{prompt,ratio:'16:9',resolution:'720p',generateAudio:true},5);
  const text=body.content[0].text;
  assert.match(text,/起幅：手悬空；随后：推杯；可见反馈：水面荡开；收幅停在：杯停桌边/);
  assert.ok(text.includes('甲：“等等。”'));
  assert.ok(text.includes(model===seedance20?'镜头1：':'[0–5000ms]'));
  const result=api.compileSeedancePrompt({model,mode:'generate',creativeIntent:'【摄影】中景 · 固定机位 · 环绕',seconds:5,ratio:'16:9',generateAudio:true,referenceAssets:[]});
  assert.ok(result.issues.some(i=>i.code==='SEEDANCE_CAMERA_CONFLICT'));
});

test('read lighting and transition from the board without inventing either',()=>{
  const draft=api.shotDraft({header:['光线','转场'],raw:['左侧光','沿门框匹配剪辑'],visual:'门开了'});
  assert.match(draft,/【光线】左侧光\n门开了\n【转场】沿门框匹配剪辑/);
  assert.equal(api.shotDraft({visual:'门开了'}),'门开了');
  const source='甲：“开场\n'+api.actionLine('一→二→三')+'\n结束”';
  assert.equal(api.renderActionTrack(source),source);
});

test('warn about tight reactions and reversed screen direction without changing the approved action',()=>{
  const creativeIntent='[0–800ms] 近景\n'+api.actionLine('停下→推门→门开→向左走')+'\n[800–5000ms] 全景\n'+api.actionLine('向右走→站定→停留');
  const result=api.compileSeedancePrompt({model:seedance25,mode:'generate',creativeIntent,seconds:5,ratio:'16:9',resolution:'720p',generateAudio:true,referenceAssets:[]});
  for(const code of ['SEEDANCE_CONTINUITY','SEEDANCE_REACTION_TIME']) assert.ok(result.issues.some(i=>i.code===code));
  assert.match(result.prompt,/向左走[\s\S]*向右走/);
});

test('model-led concepts respect explicit modes, revisions and authorship',()=>{
  const input={idea:'民勤白兰瓜宣传片',seconds:15,ratio:'16:9'};
  const plan=api.commission(input);
  assert.equal(plan.count,3);
  assert.equal(plan.level,'master');
  const request=api.scriptPrompt({...input,totalSeconds:15,plan:[{seconds:15,kind:'generate'}],referenceNotes:'用暗部剪影隔开冷暖'});
  assert.match(request,/用暗部剪影隔开冷暖/);
  assert.match(request,/方案A/);
  assert.doesNotMatch(request,/反差揭示|微观观察|首尾回环/);
  for(const override of [{revision:true},{intensity:'quick'},{intensity:'free'},{idea:'0–15秒 原镜头'},{chosenIdea:'倒影里认出瓜田'}]){
    assert.doesNotMatch(api.studioNotes(api.commission({...input,...override})),/方案A/);
  }
  const read=api.readProposals('# 沙丘\n方案A：沙→水→瓜\n方案B：沙→雾→瓜\n方案C：手→光→影\n采用：C\n## 正文',plan);
  assert.equal(read.selected,'C');
  assert.equal(read.warnings.length,1);
  assert.ok(api.readProposals('# 正文',plan).warnings.length);
});

test('shooting cues survive the board and request without leaking sound into preview',async()=>{
  const visual='平静→推杯→水晃→停稳〔空间〕窗边〔光影〕侧光〔表演〕松手〔声音〕杯底轻响〔衔接〕接圆月';
  const board=api.stageBoard([{visual}],'16:9','scenery',1,'hash');
  const {body}=await api.buildGenerationBody({model:seedance25,connectionMode:'volcengine'},{...board.draft,ratio:'16:9',resolution:'720p'},5);
  const text=body.content[0].text;
  for(const cue of ['侧光','窗边','水晃','松手','杯底轻响','接圆月'])assert.equal(text.split(cue).length,2);
  const preview=board.preview.frames[0].arguments.prompt;
  assert.match(preview,/窗边.*\n侧光/);
  assert.doesNotMatch(preview,/杯底轻响|接圆月/);
  for(const source of ['“〔声音〕台词”','门〔空间〕外〔空间〕内','门〔未知〕字'])assert.equal(api.shotDraft({visual:source}),source);
});

test('raw labelled single shot and prepared draft compile identically, silent remains silent',()=>{
  const visual='手抬起→落下→水花溅起→水面静止〔声音〕水声〔空间〕水边';
  const compile=creativeIntent=>api.compileSeedancePrompt({model:seedance25,mode:'generate',creativeIntent,seconds:5,ratio:'16:9',resolution:'720p',generateAudio:false,referenceAssets:[]});
  const raw=compile(visual);
  assert.equal(raw.prompt,compile(api.shotDraft({visual})).prompt);
  assert.ok(raw.issues.some(i=>i.code==='SEEDANCE_SILENT_CUE'));
});

test('复核选定方案首帧与实际分镜的差异',()=>{
  const audit=api.readProposals('方案A：沙丘→绿洲→湖水\n方案B：露珠→瓜田→夕阳\n方案C：风沙→群山→晚霞\n采用：B',
    {count:3},['沙丘','瓜田','夕阳']);
  assert.equal(audit.warnings.length,1);
  assert.match(audit.warnings[0],/首帧/);
});
