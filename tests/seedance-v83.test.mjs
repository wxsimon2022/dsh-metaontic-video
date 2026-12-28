import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { materializeSeedanceCase, seedance20, seedance25, seedanceCases } from '../src/agents/examples/seedance-cases.mjs';

const { outputFiles } = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export * from './src/businesses/video-generation/providers/seedance-prompt.ts';
    export { buildSegmentExecutionPrompt } from './src/businesses/video-generation/prompts/generation.ts';
    export { buildGenerationBody, buildRequestBody } from './src/businesses/video-generation/providers/seedance.ts';
    export { videoCapabilities } from './src/businesses/video-generation/providers/capabilities.ts';
  ` }, bundle: true, write: false, platform: 'node', format: 'esm',
});
const api = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));

for (const item of seedanceCases) {
  test(`Seedance V8.3: ${item.id}`, () => {
    const specs = materializeSeedanceCase(item);
    const results = specs.map(api.compileSeedancePrompt);
    for (const [index, result] of results.entries()) {
      assert.equal(result.revision, '8.4.0');
      if (item.error) {
        assert.throws(() => api.assertSeedancePrompt(result), error => error.code === item.error);
        continue;
      }
      api.assertSeedancePrompt(result);
      const original = specs[index].creativeIntent.replace(/^\[\d+–\d+ms\] /gm, '');
      for (const event of original.split('\n')) assert.ok(result.prompt.includes(event));
      for (const line of item.lockedConstraints || []) assert.ok(result.prompt.includes(line));
      assert.ok(result.prompt.includes(`生成 ${specs[index].seconds} 秒`));
      if (item.warning) assert.ok(result.issues.some(issue => issue.level === 'WARNING' && issue.code === item.warning));
      if (item.id === 'dance-reference') assert.equal(result.requestRatio, 'adaptive');
      if (item.compareRatio) {
        const revised = api.compileSeedancePrompt({ ...specs[index], ratio: item.compareRatio });
        assert.equal(revised.prompt, result.prompt);
        assert.equal(revised.requestRatio, item.compareRatio);
      }
    }
    if (item.segments) {
      assert.equal(specs.reduce((sum, segment) => sum + segment.seconds, 0), 60);
      assert.match(results[1].prompt, /^向后延长视频1/);
    }
  });
}

test('model-based text projection preserves authored actions and checks gaps and overlap', () => {
  const spec = materializeSeedanceCase(seedanceCases[2])[0];
  const old = api.compileSeedancePrompt(spec);
  const omni = api.compileSeedancePrompt({ ...spec, model: seedance25 });
  assert.match(old.prompt, /镜头1： 两位老人/);
  assert.doesNotMatch(old.prompt, /\[0–7000ms\]/);
  assert.match(omni.prompt, /\[0–7000ms\]/);
  for (const start of [6000, 8000]) {
    const invalid = api.compileSeedancePrompt({ ...spec, creativeIntent: spec.creativeIntent.replace('[7000–15000ms]', `[${start}–15000ms]`) });
    assert.throws(() => api.assertSeedancePrompt(invalid), /重叠、空档/);
  }
});

test('2.5 flash uses ten-image limit and real request preserves media roles, seed and mode', async () => {
  const config = { model: seedance25, connectionMode: 'volcengine' };
  const flash = 'doubao-seedance-2-5-flash-260628';
  const referenceImages = Array.from({ length: 11 }, (_, n) => `https://example.invalid/ref-${n}.png`);
  assert.equal(api.videoCapabilities(flash).reference_image_limit, 10);
  await assert.rejects(api.buildGenerationBody({ ...config, model: flash }, { prompt: '保持人物', referenceImages }, 10), /10 张/);
  const draft = await api.buildGenerationBody(config, { prompt: '保留动作', firstFrameUrl: referenceImages[0],
    lastFrameUrl: referenceImages[1], ratio: '9:16', resolution: '720p', seed: 14 }, 10);
  assert.equal(draft.body.ratio, 'adaptive');
  assert.equal(draft.body.seed, 14);
  assert.deepEqual(draft.body.content.slice(1).map(item => item.role), ['first_frame', 'last_frame']);
  assert.ok(draft.notes.some(note => note.includes('adaptive')));
  const follow = api.buildRequestBody(config, { prompt: '接续原动作', duration: 10, ratio: '9:16' }, 'https://example.invalid/clip.mp4');
  assert.equal(follow.body.omni_reference_task_type, 'extend');
  assert.equal(follow.body.ratio, 'adaptive');
  assert.equal(follow.body.content[1].role, 'reference_video');
  assert.equal(api.videoCapabilities(seedance20).reference_image_limit, 9);
  assert.equal(api.videoCapabilities('custom-model').seedance_family, null);
});

test('overlong guidance and mute warnings do not truncate or add an audio directive', () => {
  const spec = materializeSeedanceCase(seedanceCases[0])[0];
  const original = '甲'.repeat(600) + '\n人物说{别改原话。}';
  const compiled = api.compileSeedancePrompt({ ...spec, creativeIntent: original, generateAudio: false });
  assert.ok(compiled.prompt.includes(original));
  assert.doesNotMatch(compiled.prompt, /一人说完/);
  assert.ok(compiled.issues.some(issue => issue.code === 'SEEDANCE_PROMPT_GUIDANCE'));
  assert.ok(compiled.issues.some(issue => issue.code === 'SEEDANCE_MUTED_DIALOGUE'));
});

const motionCases = [
  ['15秒女性口播', 15, '正对镜头说完指定原话，重点句抬掌一次，随后放下手并看回镜头。', 'text'],
  ['北京胡同跑步', 10, '女子蹬地起跑，双臂跟随步伐摆动；侧前方同步跟拍，近处砖墙快速掠过，远处屋脊缓慢后移。', 'text'],
  ['咖啡厅两人对话', 15, '右边的人放下杯子再开口，左边的人抬眼听完后才点头，保持两人轴线。', 'reference'],
  ['新疆雪山森林航拍', 15, '沿林线上方缓慢前飞，近处松冠向后掠过，远处雪山从林线后逐步显露。', 'text'],
  ['草原羊群慢移', 10, '羊群缓慢向右过坡，领头羊停下低头，后面的羊顺势绕过；远处山坡保持稳定。', 'text'],
  ['商品多角度', 10, '杯子静置，镜头由正面缓移到斜侧，侧光依次扫过杯口和杯壁刻度，停在手柄轮廓。', 'reference'],
  ['人物参考图行走', 8, '保持参考人物的身份与服装。人物从左脚承重转到右脚落地，往走廊尽头行进，衣摆随步伐摆动，镜头并行跟随。', 'reference'],
  ['汽车高速公路', 10, '汽车加速前行，车轮持续转动；低机位侧后跟拍，护栏快速后掠，远山缓移。', 'text'],
  ['农村老人聊天', 15, '院中两位老人依次说话；一人捧杯，听到对方说完才转头回应，树荫微动。', 'text'],
  ['水果切开创意广告', 8, '刀刃压入果皮，果肉随切口缓慢分开，汁滴落到台面；微距固定取景收在切面。', 'frames'],
  ['用户要求固定机位', 8, '固定机位。人物走入窗边停下，画面内墙上树影随风缓慢移动。', 'text'],
  ['用户要求安静缓慢', 10, '安静缓慢，固定看池面。一片叶子浮入倒影，轻触水面后细小波纹向外散开。', 'frames'],
];

for (const [name, seconds, authored, route] of motionCases) {
  test(`动态镜头请求：${name}`, async () => {
    const reference = 'https://example.invalid/person.png';
    const end = 'https://example.invalid/end.png';
    const assets = route === 'reference' ? { referenceImages: [reference] }
      : route === 'frames' ? { firstFrameUrl: reference, lastFrameUrl: end } : {};
    const { body } = await api.buildGenerationBody(
      { model: seedance25, connectionMode: 'volcengine' },
      { ...assets, prompt: authored, ratio: '16:9', resolution: '720p', generateAudio: false },
      seconds,
    );
    const [text, ...media] = body.content;
    assert.equal(body.duration, seconds);
    assert.equal(body.resolution, '720p');
    assert.equal(body.ratio, route === 'frames' ? 'adaptive' : '16:9');
    assert.equal(body.generate_audio, false);
    assert.equal(text.text.split('\n')[1], authored);
    assert.doesNotMatch(text.text, /【动态设计】|内部自检|物理反馈与空间关系合理/);
    assert.deepEqual(media.map(item => [item.role, item.image_url.url]),
      route === 'reference' ? [['reference_image', reference]]
        : route === 'frames' ? [['first_frame', reference], ['last_frame', end]] : []);
    if (route === 'frames') {
      assert.match(text.text, /从首帧所示状态开始.*\n动作与机位自然过渡到尾帧/);
      assert.doesNotMatch(text.text, /普通参考图/);
    } else if (route === 'reference') {
      assert.match(text.text, /普通参考图仅约束分配给它的主体、场景或风格/);
      assert.doesNotMatch(text.text, /从首帧|尾帧所示/);
    } else {
      assert.doesNotMatch(text.text, /参考画面为视觉锚点/);
    }
  });
}

test('first-line transition and audio markers keep their meaning after segment decoration', () => {
  const transition = '沿上一段路径前移，出弯后逐渐减速。';
  const authored = `【过渡画面】${transition}\n车身出弯时回正，车轮继续滚动。`;
  const wrapped = api.buildSegmentExecutionPrompt({prompt:authored,kind:'extend',index:1,count:3});
  const config = {model:seedance25,connectionMode:'volcengine'};
  const result = api.buildRequestBody(config,{prompt:wrapped,duration:10,ratio:'16:9',resolution:'720p',generateAudio:false},'https://example.invalid/clip.mp4');
  const text = result.body.content[0].text;
  assert.equal(text.split('【过渡画面】').length,2);
  assert.match(text,new RegExp(`【过渡画面】${transition}`));
  assert.doesNotMatch(text,/【执行内容】|同机位顺势进入/);

  const silent = api.buildSegmentExecutionPrompt({prompt:'【声音方案：无声】\n人物看向窗外。',kind:'generate',index:0,count:2});
  const compiled = api.compileSeedancePrompt({model:seedance25,mode:'generate',creativeIntent:silent,seconds:10,ratio:'16:9',resolution:'720p',generateAudio:false,referenceAssets:[]});
  api.assertSeedancePrompt(compiled);
  assert.doesNotMatch(compiled.prompt,/声音方案：无声/);
  const mismatched = api.compileSeedancePrompt({model:seedance25,mode:'generate',creativeIntent:silent,seconds:10,ratio:'16:9',resolution:'720p',generateAudio:true,referenceAssets:[]});
  assert.throws(()=>api.assertSeedancePrompt(mismatched),{code:'SEEDANCE_AUDIO_CONFLICT'});
});

test('single segment preserves a restrained one-shot prompt verbatim', () => {
  const prompt = '固定机位，池水安静。落叶触水，波纹逐渐散开。';
  assert.equal(api.buildSegmentExecutionPrompt({prompt,kind:'generate',index:0,count:1}),prompt);
});

const editingCases = [
  ['公园跑步', ['全景侧前方建立绿道，穿瑜伽裤的成年女子从画面左侧起跑。','按落脚切低机位跟拍，人物继续向右，鞋底压过细叶。','中近景侧跟，保持方向，减速后落在自然呼吸。']],
  ['新疆雪山航拍', ['高位远景交代林线与雪山。','顺山谷方向切低位前飞，松冠掠过下方。','沿同方向升高，以远景揭示完整雪峰。']],
  ['咖啡厅两位女性对话', ['双人中景建立桌两侧的位置，甲放下杯子说{我们慢慢谈。}','同轴切乙近景，仍望向甲，等前句说完再答{好。}']],
  ['女性看镜头口播', ['固定中近景，女性面向镜头说{欢迎回来。}，留短停顿，收回手势。']],
  ['公路汽车', ['远景建立车向右行驶。','切低机位同向侧跟，车轮持续转动，护栏向后掠过。','后方远景保留行驶方向，车沿公路驶远。']],
  ['商品广告', ['全景交代商品轮廓，商标朝前。','切侧光微距展示表面质地，保持标签一致。','回中景展示使用后的状态。']],
  ['草原羊群纪录片', ['远景建立羊群沿坡缓慢移动。','同方向切中景观察领头羊低头，后面的羊自然绕过。']],
  ['人物参考图行走', ['沿用图中人物身份服装，全景从门边起步。','保持原行进方向，切侧前方中景跟随，衣摆顺势摆动。'], 'reference'],
  ['一镜到底', ['一镜到底，镜头从侧后跟到侧前，主体持续行走，最后自然停稳。']],
  ['固定机位', ['固定机位不切换，人物进画放下杯子，然后走出画面。']],
];

for (const [name, shots, reference] of editingCases) {
  test(`同次请求的15秒镜头计划：${name}`, async () => {
    const boundaries = shots.length === 3 ? [0, 4000, 10000, 15000]
      : shots.length === 2 ? [0, 7000, 15000] : [0, 15000];
    const prompt = shots.map((shot,index) => `[${boundaries[index]}–${boundaries[index+1]}ms] ${shot}`).join('\n');
    for (const model of [seedance20, seedance25]) {
      const media = reference ? {referenceImages:['https://example.invalid/person.png']} : {};
      const {body} = await api.buildGenerationBody({model,connectionMode:'volcengine'},
        {prompt,ratio:'16:9',resolution:'720p',...media},15);
      assert.equal(body.duration,15);
      assert.equal(body.content.filter(item=>item.type==='text').length,1);
      assert.deepEqual(body.content.slice(1).map(item=>item.role),reference?['reference_image']:[]);
      const output = body.content[0].text;
      assert.deepEqual(output.split('\n').slice(1,1+shots.length),
        shots.map((shot,index)=>model===seedance20 ? `镜头${index+1}： ${shot}` : `[${boundaries[index]}–${boundaries[index+1]}ms] ${shot}`));
      if (shots.length === 1) assert.doesNotMatch(output,/镜头2|切换到/);
    }
  });
}
