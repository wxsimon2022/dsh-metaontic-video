import './no-network-analytics.mjs';
import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { build } from 'esbuild';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
const directory = await mkdtemp(path.join(os.tmpdir(), '业务框架 test '));
const before = process.env.DSH_HOME;
process.env.DSH_HOME = directory;
after(async () => {
  if (before === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = before;
  await rm(directory, { recursive: true, force: true });
});
await build({ stdin: { contents: `
export * from './src/app/bootstrap.ts';
export * from './src/app/registry/agent.registry.ts';
export * from './src/app/composition/client.composer.ts';
export * from './src/businesses/video-generation/index.ts';
export {isVideoDirector} from './src/businesses/video-generation/prompts/scope.ts';
export {agents} from './src/agents/index.ts';
`, resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'esm', outfile: path.join(directory, 'api.mjs') });
const api = await import(pathToFileURL(path.join(directory, 'api.mjs')));
const agent = (id, businesses, extra = {}) => ({ id, name: id, businesses, skills: [], icon: '', ...extra });
function host(selected = 'writer') {
  const tools = new Map(), cleaned = [], warnings = [], events = new Map();
  let prompt;
  const ctx = {
    get: name => name === 'agentPresets' ? { presetForSession: () => selected } : undefined,
    tools: { register(tool) { tools.set(tool.name, tool); return () => { cleaned.push(tool.name); tools.delete(tool.name); }; } },
    on(name, handler) { events.set(name, handler); return () => events.delete(name); },
    inject(names, install) { if (names.includes('systemPrompt')) return install({ systemPrompt: { section(value) { prompt = value; return () => { prompt = null; }; } } }); },
    logger: { warn: message => warnings.push(message) },
  };
  return { ctx, tools, cleaned, warnings, events, select: id => { selected = id; }, text: () => prompt?.text({ agent: { session: { header: { agentPreset: 'old' } } } }) };
}
const exec = { agent: { session: { header: { agentPreset: 'old' } } } };
function business(id) {
  return { id, prompt: config => `${id}:${config.value}`, apply(runtime) {
    runtime.tools.register(id, { name: `${id}_run`, description: id, execute: args => ({ status: 'succeeded', value: args.value }) });
  } };
}
test('two businesses share a runtime while tool scope and live prompts follow the current agent', async () => {
  const h = host();
  const config = { value: 'one' };
  const apply = api.createPluginRuntime({ agents: [agent('writer', ['writing']), agent('seller', ['commerce']), agent('both', ['writing', 'commerce'])], businesses: [business('writing'), business('commerce')] });
  const dispose = apply(h.ctx, config);
  assert.equal(h.text(), 'writing:one');
  assert.deepEqual(await h.tools.get('writing_run').execute({ value: 'article' }, exec), { status: 'succeeded', value: 'article' });
  await assert.rejects(h.tools.get('commerce_run').execute({}, exec), /当前助手未启用此业务/);
  h.select('seller'); config.value = 'two';
  assert.equal(h.text(), 'commerce:two');
  await assert.rejects(h.tools.get('writing_run').execute({}, exec), /当前助手未启用此业务/);
  h.select('both'); assert.equal(h.text(), 'writing:two\n\ncommerce:two');
  h.select(null); assert.equal(h.text(), '');
  assert.equal((await h.tools.get('writing_run').execute({ value: 'manual' }, exec)).value, 'manual');
  h.select('unknown'); assert.equal(h.text(), '');
  dispose(); dispose();
  assert.equal(h.tools.size, 0); assert.equal(h.cleaned.length, 2); assert.equal(h.text(), undefined);
});
test('a third video agent inherits video behavior without modifying video business identity checks', async () => {
  const h = host('tutorial-video');
  const dispose = api.createPluginRuntime({ agents: [agent('tutorial-video', ['video'], { prompt: () => '教程专题' }), agent('writer', ['writing'])], businesses: [api.videoBusiness, business('writing')] })(h.ctx, { model: 'seedance-2.5' });
  try {
    assert.equal(api.isVideoDirector(exec, h.ctx), true);
    assert.match(h.text(), /总时长 ≤ 30 秒/); assert.match(h.text(), /教程专题/);
    h.select('writer'); assert.equal(api.isVideoDirector(exec, h.ctx), false);
    assert.doesNotMatch(h.text(), /视频创作/);
    await assert.rejects(h.tools.get('video_config')?.execute({}, exec) || h.tools.get('video_status').execute({}, exec), /请切换到「视频创作助手」/);
    const gate = h.events.get('tools/pre-execute');
    assert.equal((await gate({ ...exec, name: 'video_generate' }, () => ({ kind: 'allow' }))).kind, 'deny');
    assert.equal((await gate({ ...exec, name: 'ask_user_question' }, () => ({ kind: 'allow' }))).kind, 'allow');
  } finally { dispose(); }
});
test('image creator routes video requests without probing tools and receives a precise scope denial', async () => {
  const imageAgent = api.agents.find(item => item.id === 'image-creator');
  assert.ok(imageAgent);
  const imagePrompt = imageAgent.prompt();
  assert.equal((imagePrompt.match(/## 07\. 二维画布空间设计/g) || []).length, 1);
  assert.match(imagePrompt, /首先确定图片需要表达什么/);
  assert.match(imagePrompt, /不要求用户先确认完整的视觉设计方案/);
  assert.match(imagePrompt, /偏置布局/);
  assert.match(imagePrompt, /画幅改变时，应重新设计必要的空间布局/);
  assert.match(imagePrompt, /对于Logo、扁平插画、平面海报和抽象艺术，根据媒介特征决定是否表现三维空间/);
  assert.match(imagePrompt, /年轻漂亮的人物[\s\S]*清晨或黄昏场景[\s\S]*居中或三分法构图/);
  assert.match(imagePrompt, /只修改用户指定的部分/);
  assert.match(imagePrompt, /create_character/);
  assert.match(imagePrompt, /图片编辑遵循 Preserve、Change、Reconcile 三步原则/);
  assert.match(imagePrompt, /模型编辑不能保证人物身份、文字、Logo或未修改区域逐像素一致/);
  assert.match(imagePrompt, /图片封面[\s\S]*重点关注缩略图识别/);
  assert.match(imagePrompt, /用户提出的自然、高级、简洁、真实、电影感、科技感、故事感等要求，应转换为具体可见的视觉设计/);
  assert.doesNotMatch(imagePrompt, /### 创意提示词示例|固定提示词模板/);
  assert.match(imagePrompt, /不提供在线原图入口/);
  assert.match(imagePrompt, /本助手仅负责静态图片相关任务/);
  assert.match(imagePrompt, /不调用无关业务工具，不探测无关业务能力/);
  assert.match(imagePrompt, /可以只读调用 list_history/);
  assert.match(imagePrompt, /sourceTaskId/);
  assert.match(imagePrompt, /用户进一步明确要求按照描述生成图片时，才进入实际图片生成流程/);

  const h = host('image-creator');
  const dispose = api.createPluginRuntime({
    agents: [imageAgent],
    businesses: [business('image'), api.videoBusiness],
  })(h.ctx, {});
  try {
    assert.match(h.text(), /二维画布/);
    assert.match(h.text(), /输出图片描述或提交图片工具之前，进行内部质量检查/);
    const gate = h.events.get('tools/pre-execute');
    const denied = await gate({ ...exec, name: 'video_generate' }, () => ({ kind: 'allow' }));
    assert.equal(denied.kind, 'deny');
    assert.match(denied.reason, /图片创作助手/);
    assert.match(denied.reason, /请切换到「视频创作助手」/);
    assert.match(denied.reason, /不要在当前助手重复调用视频工具/);
    await assert.rejects(h.tools.get('video_generate').execute({ prompt: 'test' }, exec), /切换到「视频创作助手」/);
  } finally { dispose(); }
});
test('image prompt contract covers the requested visual creation regression scenarios', () => {
  const prompt = api.agents.find(item => item.id === 'image-creator')?.prompt() || '';
  const cases = [
    ['运动人像：公园跑步', /运动摄影[\s\S]*动作瞬间、身体结构、运动方向、环境互动和视觉张力/],
    ['乡土纪实：民勤放羊老人', /生活纪实[\s\S]*真实生活状态、地域环境、人物关系、自然光线/],
    ['雪景风光：喀纳斯', /风景摄影[\s\S]*自然地貌、天气、空间尺度、光影层次/],
    ['商品摄影：护肤品', /商品摄影[\s\S]*商品真实结构、展示角度、材质、包装/],
    ['地方商品海报：民勤蜜瓜', /商业海报[\s\S]*主视觉、信息层级、文字准确性、版式结构/],
    ['极简科技 Logo', /品牌Logo[\s\S]*几何结构、图形概念、正负形、识别度/],
    ['儿童绘本插画', /儿童插画[\s\S]*清晰造型、适合主题的色彩/],
    ['中国传统水墨', /传统绘画/],
    ['电影剧照', /创作类型与用途自适应[\s\S]*人物关系/],
    ['全身角色参考图', /人物角色参考图[\s\S]*人物辨识特征、人体比例/],
    ['视频生成首帧素材的边界', /图片创作助手[\s\S]*静态图片相关任务/],
    ['16:9、9:16、1:1 画幅适配', /横屏重点考虑横向空间[\s\S]*竖屏重点考虑纵向层级[\s\S]*方图重点考虑视觉集中/],
    ['保持人物，仅改背景', /人物编辑尽量保留身份特征和未指定外观/],
    ['保持商品，改光线构图', /商品编辑尽量保留真实结构、包装和品牌标识/],
    ['固定构图与指定光影', /用户明确指定的主体、身份、数量、颜色、文字、风格、画幅、构图/],
    ['简洁提示词', /简单任务保持简洁，复杂任务提供足够的视觉信息/],
    ['approval shows a brief request summary, not the full image prompt', /approvalSummary 必须使用简短中文概括用户主体、用途和核心要求，最多60字[\s\S]*不得将完整视觉提示词复制到 approvalSummary/],
    ['image tool calls separate read, query, create and edit intents', /一次工具调用只执行一个明确意图/],
  ];
  for (const [name, contract] of cases) assert.ok(contract.test(prompt), name);
});
test('image intent and clarification contract covers Phase 3 conversation scenarios', () => {
  const prompt = api.agents.find(item => item.id === 'image-creator')?.prompt() || '';
  const cases = [
    ['minimal rural elder idea is actionable', /不因为创意简单而要求用户补充非必要信息/],
    ['minimal technology logo idea is actionable', /设计一个科技品牌Logo/],
    ['abstract preference becomes visible design choices', /抽象审美要求转化为具体可见的设计/],
    ['sports moment is designed without a template', /运动摄影[\s\S]*动作瞬间、身体结构、运动方向/],
    ['video requests stay outside the static-image scope', /本助手仅负责静态图片相关任务/],
    ['cover purpose is understood', /图片封面[\s\S]*重点关注缩略图识别/],
    ['background edit preserves person identity', /人物编辑尽量保留身份特征和未指定外观/],
    ['two references are not falsely passed as one image payload', /当前工具不能将多张图片同时传给生成模型/],
    ['prompt optimization is not image generation', /用户仅要求编写、润色、增强、精简、翻译或重新组织图片描述时[\s\S]*不调用图片生成工具/],
    ['image analysis is not generation or editing', /只依据当前模型实际可见的图片进行分析[\s\S]*不自动生成或编辑图片/],
    ['user can delegate creative choices', /用户要求“不要问我，直接设计”时，自主完成专业视觉设计/],
    ['explicit requirements are preserved', /第一层：强制要求/],
    ['9:16 continuation uses conversation context', /结合当前会话上下文理解[\s\S]*这个。[\s\S]*刚才那张/],
    ['missing factual price is clarified, not invented', /必须出现的真实品牌名称、价格或商业文案缺失/],
    ['conflicting hard requirements are clarified', /明确要求之间存在无法解决的冲突/],
    ['edit without any available base image is clarified', /用户要求修改图片，但没有可用底图/],
    ['history versions are explicitly selectable', /使用有效的 sourceTaskId 精确选择底图/],
    ['history lookup does not substitute the latest result', /不使用最新图片替代指定历史版本/],
  ];
  for (const [name, contract] of cases) assert.ok(contract.test(prompt), name);
});
test('duplicate definitions and missing business dependencies fail before host registration', () => {
  assert.throws(() => api.createPluginRuntime({ agents: [agent('a', ['missing'])], businesses: [] }), /缺少业务模块/);
  assert.throws(() => api.createPluginRuntime({ agents: [agent('a', []), agent('a', [])], businesses: [] }), /重复或无效/);
  assert.throws(() => api.createPluginRuntime({ agents: [], businesses: [business('same'), business('same')] }), /重复或无效/);
});
test('tool name collision rolls back previously registered tools and module resources', () => {
  const h = host(); let released = false;
  const first = { ...business('writing'), apply(runtime) { business('writing').apply(runtime); runtime.defer(() => { released = true; }); } };
  const second = { id: 'other', apply(runtime) { runtime.tools.register('other', { name: 'writing_run', description: '', execute() {} }); } };
  assert.throws(() => api.createPluginRuntime({ agents: [], businesses: [first, second] })(h.ctx), /工具名称重复/);
  assert.equal(h.tools.size, 0); assert.equal(released, true); assert.deepEqual(h.cleaned, ['writing_run']);
});
test('partial business registration failure and cleanup errors do not leak other resources', () => {
  const h = host(); let cleaned = 0;
  const module = { id: 'broken', apply(runtime) {
    business('broken').apply(runtime);
    runtime.defer(() => { cleaned++; });
    runtime.defer(() => { throw new Error('cleanup failure'); });
    throw new Error('registration failure');
  } };
  assert.throws(() => api.createPluginRuntime({ agents: [], businesses: [module] })(h.ctx), /registration failure/);
  assert.equal(h.tools.size, 0); assert.equal(cleaned, 1); assert.equal(h.warnings.length, 1);
});
test('browser modules merge settings pages into one host slot without overwriting each other', () => {
  const registrations = [], dependencies = [];
  const h = (type, props, ...children) => ({ type, props, children });
  function module(id) { return { id, create() { return { inject: ['slots', id], apply(ctx, { settings }) { dependencies.push(id); settings.register({ id, namespace: 'example', Page: function Page() { return id; } }); } }; } }; }
  const plugin = api.createClientRuntime(() => ({ createElement: h }), [module('writing'), module('commerce')]);
  assert.deepEqual(plugin.inject, ['slots', 'writing', 'commerce']);
  plugin.apply({ effect: f => f(), slots: { inject: (_, f) => f(), register: (spec, Page) => registrations.push({ spec, Page }) } });
  assert.deepEqual(dependencies, ['writing', 'commerce']); assert.equal(registrations.length, 1);
  const tree = registrations[0].Page({}); assert.equal(tree.children.length, 2);
  assert.deepEqual(tree.children.map(child => child.type()), ['writing', 'commerce']);
  assert.throws(() => api.createClientRuntime(() => ({}), [module('same'), module('same')]), /重复或无效/);
});
test('built-in agent declarations agree with shipped preset, icon, locale and skill resources', async () => {
  const patch = await readFile('cordis.patch.yml', 'utf8');
  const pkg = JSON.parse(await readFile('package.json', 'utf8'));
  assert.deepEqual(api.agents.map(agent=>agent.id).sort(),['image-creator','video-director']);
  assert.doesNotMatch(patch,/creative-video-designer|无论创意是否完整/);
  assert.match(patch,/需求完整时直接准备方案/);
  assert.equal(Object.keys(pkg.exports).some(key=>key.includes('creative-video-designer')),false);
  for (const definition of api.agents) {
    assert.ok(patch.includes(`id: ${definition.id}`));
    assert.equal(JSON.parse(await readFile(`locale/presets/${definition.id}/zh.json`, 'utf8')).meta.title, definition.name);
    assert.ok(pkg.exports[`./presets/${definition.id}`]);
    assert.ok((await readFile(definition.icon, 'utf8')).includes('<svg'));
    for (const skill of definition.skills) assert.ok((await readFile(`skills/${skill}/SKILL.md`, 'utf8')).length > 0);
  }
});
test('the shared host framework builds without importing any business or built-in agent', async () => {
  const result = await build({ entryPoints: ['src/app/bootstrap.ts'], bundle: true, platform: 'node', format: 'esm', write: false, metafile: true });
  for (const input of Object.keys(result.metafile.inputs)) assert.doesNotMatch(input, /src\/(businesses|agents)\//);
});
test('overlapping hot reloads cannot restore a registry whose runtime was already disposed', () => {
  const ctx = {}, fallback = api.createAgentRegistry([]);
  const first = api.createAgentRegistry([agent('first', [])]), second = api.createAgentRegistry([agent('second', [])]);
  const stopFirst = api.bindAgentRegistry(ctx, first), stopSecond = api.bindAgentRegistry(ctx, second);
  stopFirst(); assert.equal(api.registryForContext(ctx, fallback), second);
  stopSecond(); assert.equal(api.registryForContext(ctx, fallback), fallback);
});

test('retired designer sessions never become unrestricted or appear in the active registry',()=>{
  const registry=api.createAgentRegistry([agent('video-director',['video'])],[agent('creative-video-designer',['video'])]);
  const context={agent:{session:{header:{agentPreset:'creative-video-designer'}}}};
  const ctx=selected=>({get:()=>({presetForSession:()=>selected})});
  assert.equal(registry.get('creative-video-designer'),null);
  assert.equal(registry.list().length,1);
  for(const selected of [null,'creative-video-designer']) {
    assert.deepEqual(registry.resolve(context,ctx(selected)).businesses,[]);
  }
  assert.equal(registry.resolve(context,ctx('video-director')).id,'video-director');
  assert.equal(registry.resolve(context,ctx('standard')),null);
});
