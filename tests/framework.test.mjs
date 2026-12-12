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
  assert.equal((imagePrompt.match(/## 视觉设计/g) || []).length, 1);
  assert.match(imagePrompt, /先确定这张图要表达什么/);
  assert.match(imagePrompt, /不要求用户先选择“完善方案\/直接出图”/);
  assert.match(imagePrompt, /主体不必居中/);
  assert.match(imagePrompt, /画幅改变时重新组织布局/);
  assert.match(imagePrompt, /Logo、扁平插画等.*不强加摄影透视/);
  assert.match(imagePrompt, /不默认人物年轻漂亮、清晨\/黄昏、居中、三分法、浅景深、85mm/);
  assert.match(imagePrompt, /只改用户指定部分/);
  assert.match(imagePrompt, /create_character/);
  assert.match(imagePrompt, /Preserve，列出用户要求与需要保持的重要特征；Change，明确用户要求改变的对象和范围；Reconcile/);
  assert.match(imagePrompt, /模型编辑能力不能保证人物身份、文字或Logo逐像素一致/);
  assert.match(imagePrompt, /视频首帧关注明确的初始状态、运动方向留白和可延展空间/);
  assert.match(imagePrompt, /用途和抽象偏好已转成合适的视觉选择/);
  assert.doesNotMatch(imagePrompt, /### 创意提示词示例|固定提示词模板/);
  assert.match(imagePrompt, /不提供在线原图入口/);
  assert.match(imagePrompt, /不要探测或调用视频工具/);
  assert.match(imagePrompt, /只有用户明确接受静态图片替代时/);
  assert.match(imagePrompt, /只读调用 \*\*list_history\*\*/);
  assert.match(imagePrompt, /sourceTaskId/);
  assert.match(imagePrompt, /不把「创意视频设计师」推荐为成片生成入口/);

  const h = host('image-creator');
  const dispose = api.createPluginRuntime({
    agents: [imageAgent],
    businesses: [business('image'), api.videoBusiness],
  })(h.ctx, {});
  try {
    assert.match(h.text(), /二维画布/);
    assert.match(h.text(), /输出前在内部确认/);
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
    ['运动人像：公园跑步', /运动关注姿态瞬间、方向和速度线索/],
    ['乡土纪实：民勤放羊老人', /人像\/纪实关注自然状态、身份特征和人物环境关系/],
    ['雪景风光：喀纳斯', /风景\/建筑关注尺度、地貌、天气、层次与引导线/],
    ['商品摄影：护肤品', /商品\/广告关注真实结构、包装、标识、卖点、材质和商业信息布局/],
    ['地方商品海报：民勤蜜瓜', /海报关注主视觉、文字准确性、信息层级和阅读顺序/],
    ['极简科技 Logo', /Logo 关注几何关系、正负形、识别度与缩放简洁性/],
    ['儿童绘本插画', /儿童插画、传统绘画和概念艺术关注媒介特征及造型语言/],
    ['中国传统水墨', /传统绘画/],
    ['电影剧照', /电影剧照关注人物关系、场景信息和情绪/],
    ['全身角色参考图', /角色参考图关注全身或指定构图下的清晰辨识/],
    ['视频生成首帧', /视频首帧关注明确的初始状态、运动方向留白和可延展空间/],
    ['16:9、9:16、1:1 画幅适配', /画幅改变时重新组织布局，不简单裁切同一构图/],
    ['保持人物，仅改背景', /人物尽量保留身份与未指定外观/],
    ['保持商品，改光线构图', /商品尽量保留结构、包装和标识/],
    ['固定构图与指定光影', /用户明确指定的内容是必须遵守的约束/],
    ['简洁提示词', /简单任务保持简洁，复杂任务再展开/],
    ['approval shows a brief request summary, not the full image prompt', /approvalSummary.*最多60字.*完整视觉提示词只放在 prompt 中提交图片模型/],
    ['image tool calls separate read, query, create and edit intents', /一次工具调用只执行一个明确意图/],
  ];
  for (const [name, contract] of cases) assert.ok(contract.test(prompt), name);
});
test('image intent and clarification contract covers Phase 3 conversation scenarios', () => {
  const prompt = api.agents.find(item => item.id === 'image-creator')?.prompt() || '';
  const cases = [
    ['minimal rural elder idea is actionable', /主题简单也足以开始，不索要专业参数/],
    ['minimal technology logo idea is actionable', /具体图片成品（如“设计一个科技 Logo”/],
    ['abstract preference becomes visible design choices', /将抽象偏好转成与当前画面相符的可见选择/],
    ['sports moment is designed without a template', /运动关注姿态瞬间、方向和速度线索/],
    ['video request does not become a still image request', /用图片制作\/续做成片.*按视频任务处理并引导到「视频创作助手」/],
    ['video cover purpose is understood', /视频封面重视缩略图主体与标题留白/],
    ['background edit preserves person identity', /人物尽量保留身份与未指定外观/],
    ['two references are not falsely passed as one image payload', /不能把多张图同时传给生成模型/],
    ['prompt optimization is not image generation', /用户要求润色、增强、重组、精简图片描述时，只返回优化后的描述，不调用生图工具/],
    ['image analysis is not generation or editing', /只分析模型当前确实可见的图，不生成或编辑图片/],
    ['user can delegate creative choices', /“不要问我直接设计”时遵守并自主决定剩余事项/],
    ['minimal composition request is preserved', /用户明确指定的内容是必须遵守的约束/],
    ['9:16 continuation uses conversation context', /“这个、刚才那张、人物别变、换背景、恢复上一版”/],
    ['missing factual price is clarified, not invented', /必须出现的品牌名称\/真实价格缺失/],
    ['conflicting hard requirements are clarified', /明确要求彼此冲突/],
    ['edit without any available base image is clarified', /修改没有可用底图/],
    ['history versions are explicitly selectable', /sourceTaskId 精确选底图/],
    ['history lookup is read-only and does not infer the latest as target', /不把最近结果无条件当作编辑对象/],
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
