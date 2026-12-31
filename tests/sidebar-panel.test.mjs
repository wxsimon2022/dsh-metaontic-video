import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sourceOf } from './source.mjs';
import { buildSync } from 'esbuild';

const bundle = buildSync({
  entryPoints:['src/businesses/video-generation/client/panel.ts'],
  platform:'browser', target:'es2022', bundle:true, format:'iife', globalName:'panelApi', write:false,
  loader:{ '.jpg':'dataurl' },
});
function loadPanel(choice, idea, mode, writes=[]) {
  const localStorage = {getItem(key) {
    if (key === 'metaontic-video.default-workspace.v1') return choice;
    if (mode && key.startsWith('metaontic-video.studio.v1.') && key.endsWith('mode')) return JSON.stringify({value:mode});
    if (key.startsWith('metaontic-video.studio.v1.') && key.endsWith('idea')) return JSON.stringify({value:idea});
    return null;
  },setItem(key) { writes.push(key); }};
  const context = vm.createContext({window:{localStorage},localStorage,AbortController,URL,crypto:globalThis.crypto});
  vm.runInContext(bundle.outputFiles[0].text,context);
  return context.panelApi.createSidebarPanel;
}

const TOKENS = { text: 'text', muted: 'muted', border: 'border', cardFill: 'card', controlFill: 'control', primaryFill: 'primary', error: 'error', success: 'success' };
const GUIDE_URL = 'https://ai.mybfs.cn';

/** 用真实面板依赖和隔离的本地存储渲染，避免不同测试共享工作区与草稿。 */
function harness({ mode, writes, choice = null, idea = '清晨湖面', locale = 'zh', props = {}, logo = '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40"/></svg>' } = {}) {
  const context = vm.createContext({ AbortController });
  vm.runInContext(sourceOf('businesses/video-generation/client/locale-studio', 'businesses/video-generation/client/locale-workspace', 'businesses/video-generation/client/locale-settings', 'businesses/video-generation/client/locale'), context);
  const createSidebarPanel = loadPanel(choice, idea, mode, writes);
  const dictionaries = context.createDictionaries();
  const t = (key, args = {}) => String(dictionaries[locale][key] ?? key)
    .replace(/\{(\w+)\}/g, (_, name) => args[name] ?? `{${name}}`);
  const calls = [];
  const panel = createSidebarPanel({
    React: { useMemo: fn => fn(), useSyncExternalStore: (_subscribe, get) => { const snapshot = get(); if (!props.sessions && !props.workspaces && !props.currentSession) assert.equal(get(), snapshot); return snapshot; }, useState: value => [typeof value === 'function' ? value() : value, () => {}], useEffect: () => {}, useRef: () => ({ current: null }), useCallback: callback => callback },
    h: (type, elementProps, ...children) => ({ type, props: elementProps || {}, children: children.flat() }),
    TOKENS, PAGE_CSS: '.mov-btn{}', t, ...(mode ? {CanvasPage:()=>null} : {}),
    PANEL_ID: 'metaontic-video', GUIDE_URL, LOGO_SVG: logo,
  });
  const tree = panel.VideoPanel({
    startWorkbenchSession: (_workspaceId, prompt) => calls.push({ action: 'startSession', prompt }),
    ...props,
  });
  return { panel, tree, calls, t, dictionaries };
}

function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  visit(node);
  for (const child of node.children || []) walk(child, visit);
}
function texts(tree) {
  const out = [];
  walk(tree, (node) => { for (const child of node.children || []) if (typeof child === 'string') out.push(child); });
  return out;
}
function find(tree, match) {
  let hit = null;
  walk(tree, (node) => { if (!hit && match(node)) hit = node; });
  return hit;
}

test('面板给出新会话入口，并显示插件 logo', () => {
  const { tree, calls, panel } = harness({});
  const labels = texts(tree);
  for (const expected of ['MetaOntic', '创作工作台', '开始创作', '让想象，成为电影。']) {
    assert.ok(labels.includes(expected), expected);
  }
  const button = find(tree, (node) => node.type === 'button' && node.children.includes('开始创作'));
  assert.match(button.props.className, /\bmov-panel-start\b/);
  find(tree, node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.deepEqual(calls, [{ action: 'startSession', prompt: '清晨湖面' }]);
  assert.equal(typeof panel.PanelIcon, 'function');
  const logo = panel.PanelIcon({ size: 18 });
  assert.ok(logo, '品牌位应渲染插件 logo');
  assert.match(logo.props.src, /^data:image\/svg\+xml,/);
  assert.equal(logo.props.alt, '');
});

test('创作首页只保留统一入口，创作示例为轻量填充建议而非模式卡片', () => {
  const { tree, t } = harness({});
  const labels = texts(tree);
  assert.ok(labels.includes('开始创作'));
  assert.ok(labels.includes(t('studioMore')));
  assert.ok(!labels.some(label => ['自由创作','全部创作类型','收起创作类型','一句话生成视频','让图片动起来'].includes(label)));
  const suggestions = [];
  walk(tree, node => { if (node.type === 'button' && ['drama','product','documentary','presenter'].includes(node.props?.key)) suggestions.push(node); });
  assert.equal(suggestions.length, 4);
  assert.equal(find(tree, node => node.props?.className === 'mov-panel-template-grid'), null);
  assert.ok(t('panelNewCreation') === '新建创作');
});

test('商品带货入口独立于普通创作首页，商品档案使用版本化本地存储', () => {
  const { tree, t, dictionaries } = harness({});
  assert.ok(texts(tree).includes('商品带货'));
  assert.ok(!texts(tree).includes('让好商品，被更多人看见。'), '普通首页不应被商品工作台覆盖');
  assert.equal(dictionaries.zh.commerceHeadline, '让好商品，被更多人看见。');
  const context = vm.createContext({});
  vm.runInContext(sourceOf('businesses/video-generation/client/commerce-workbench'), context);
  let value = '';
  const storage = { getItem: key => key === 'metaontic-video.commerce-products.v1' ? value : null, setItem: (_key, next) => { value = next; } };
  assert.deepEqual(Array.from(context.readCommerceProducts(storage)), []);
  assert.equal(context.writeCommerceProducts(storage, [{ id:'p1', name:'民勤蜜瓜', assets:[{ localPath:'/workspace/melon.jpg' }] }]), true);
  assert.equal(JSON.parse(value)[0].assets[0].localPath, '/workspace/melon.jpg', '只保存宿主本地素材路径，不复制媒体文件');
  assert.equal(context.readCommerceProducts({ getItem:()=>'{broken' }).length, 0, '损坏的本地记录安全降级');
  assert.equal(context.writeCommerceProducts(null, []), false, '存储不可用时不假报保存成功');
});

test('空白创意不启动会话', () => {
  const {tree,calls} = harness({idea:'   '});
  find(tree, node => node.type === 'form').props.onSubmit({preventDefault(){}});
  assert.deepEqual(calls, []);
});

test('工作台输入框回车开始创作，Shift+回车与输入法确认不触发', () => {
  const { tree, calls } = harness({});
  const input = find(tree, (node) => node.type === 'textarea');
  const press = (extra = {}) => {
    let prevented = false;
    input.props.onKeyDown({ key: 'Enter', shiftKey: false, preventDefault() { prevented = true; }, ...extra });
    return prevented;
  };
  assert.equal(press(), true, '回车应阻止换行并提交');
  assert.deepEqual(calls, [{ action: 'startSession', prompt: '清晨湖面' }]);
  calls.length = 0;
  assert.equal(press({ shiftKey: true }), false, 'Shift+回车保留换行');
  assert.equal(calls.length, 0);
  assert.equal(press({ isComposing: true }), false, '输入法确认候选不提交');
  assert.equal(calls.length, 0);
  assert.equal(press({ nativeEvent: { isComposing: true } }), false, '原生组合态不提交');
  assert.equal(calls.length, 0);
  assert.equal(press({ keyCode: 229 }), false, '输入法 229 键不提交');
  assert.equal(calls.length, 0);
});

test('侧栏项目列表依宿主预设筛选，未选择时展示选择提示', () => {
  const rows = {
    old: { displayTitle: '已完成的片子', projectionValues: { agentPreset: 'creative-video-designer' } },
    recent: { displayTitle: '正在制作', projectionValues: { agentPreset: 'video-director' } },
    unrelated: { displayTitle: '普通对话', projectionValues: { agentPreset: 'default' } },
    blank: { displayTitle: '空白会话', blank: true, projectionValues: { agentPreset: 'video-director' } },
  };
  const { tree } = harness({ props: { workbenchSessions: { getSnapshot: () => new Set(['recent', 'blank', 'unrelated']) }, sessions: { list: { getSnapshot: () => ({ ids: ['recent', 'old', 'unrelated', 'blank'], byId: rows }) } } } });
  assert.ok(texts(tree).includes('空白会话'));
  assert.equal(find(tree, node => node.props?.['aria-current'] === true), null);
  assert.ok(texts(tree).includes('让想象，成为电影。'));
  assert.ok(!texts(tree).some(label => ['普通对话', '已完成的片子'].includes(label)));
});

test('工作台在会话目录就绪后识别历史边界，新会话刷新后仍可用', () => {
  const context = vm.createContext({});
  vm.runInContext(sourceOf('businesses/video-generation/client/workbench-sessions'), context);
  let saved;
  const storage = { getItem: () => saved, setItem: (_key, value) => { saved = value; } };
  const state = context.createWorkbenchSessions(storage);
  const video = { projectionValues: { agentPreset: 'video-director' } };
  const catalog = { ids: ['old', 'blank'], byId: { old: video, blank: { ...video, blank: true } } };
  state.observe({ ...catalog, phase: 'loading' });
  assert.equal(state.getSnapshot().size, 0);
  state.observe({ ...catalog, phase: 'ready' });
  assert.deepEqual([...state.getSnapshot()], ['blank']);
  const updated = { phase: 'ready', ids: ['old', 'blank', 'new'], byId: { old: video, blank: video, new: video } };
  state.observe(updated);
  assert.deepEqual([...state.getSnapshot()], ['blank', 'new']);
  const restored = context.createWorkbenchSessions(storage);
  restored.observe(updated);
  assert.deepEqual([...restored.getSnapshot()], ['blank', 'new']);
});

test('工作台集合会清理已确认的普通模式会话，缺投影的旧记录先保留', () => {
  const context = vm.createContext({});
  vm.runInContext(sourceOf('businesses/video-generation/client/workbench-sessions'), context);
  let saved = JSON.stringify(['standard', 'unknown', 'video']);
  const storage = { getItem: () => saved, setItem: (_key, value) => { saved = value; } };
  const state = context.createWorkbenchSessions(storage);
  state.observe({
    phase: 'ready',
    ids: ['standard', 'video'],
    byId: {
      standard: { projectionValues: { agentPreset: 'standard' } },
      video: { projectionValues: { agentPreset: 'video-director' } },
    },
  });
  assert.deepEqual([...state.getSnapshot()].sort(), ['unknown', 'video']);
  assert.deepEqual(JSON.parse(saved).sort(), ['unknown', 'video']);
});

test('项目预览只订阅选中会话，取消或打开失败释放宿主引用', async () => {
  const context = vm.createContext({ AbortController });
  vm.runInContext(sourceOf('businesses/video-generation/client/workbench-theme', 'businesses/video-generation/client/workbench-sessions', 'businesses/video-generation/client/project-library', 'businesses/video-generation/client/commerce-workbench', 'businesses/video-generation/client/workspace-choice', 'businesses/video-generation/client/panel-sessions', 'businesses/video-generation/client/panel'), context);
  const chat = {}, sent = [];
  const input = { state:{ getSnapshot:() => ({ draft:'', phase:'idle' }), subscribe:() => () => {} }, submit:() => sent.push('sent') };
  const binding = { ctx:{ get(name) { return name === 'conversation' ? { input:{ for(scope) { assert.equal(scope, binding.ctx); return input; } } } : undefined; } } };
  let released = 0;
  const conversation = { binding(value) { assert.equal(value, binding); return { target(name) { assert.equal(name, 'chat'); return chat; } }; } };
  const sessions = { retain(id) { assert.equal(id, 'chosen'); return { ready: Promise.resolve(binding), release() { released++; } }; } };
  const controller = new AbortController();
  const value = await context.connectWorkbenchSession(sessions, conversation, 'chosen', controller.signal);
  assert.equal(value.chat, chat);
  assert.equal(value.input, input);
  value.input.submit();
  assert.deepEqual(sent, ['sent']);
  value.release();
  controller.abort();
  await assert.rejects(context.connectWorkbenchSession(sessions, conversation, 'chosen', controller.signal));
  assert.equal(released, 2);
});

test('工作台只展示会话正文，不展示隐藏推理或工具节点', () => {
  const context = vm.createContext({ AbortController });
  vm.runInContext(sourceOf('businesses/video-generation/client/workbench-theme', 'businesses/video-generation/client/media-preview', 'businesses/video-generation/client/asset-actions', 'businesses/video-generation/client/workbench-projection', 'businesses/video-generation/client/workbench-markdown', 'businesses/video-generation/client/workbench-detail-style', 'businesses/video-generation/client/project-workbench'), context);
  const nodes = new Map([
    ['u', { kind:'user', data:{ content:[{ type:'text', text:'帮我改短一点' }] } }],
    ['r', { kind:'assistant-step', data:{ blocks:[{ kind:'reasoning', text:'隐藏分析' }, { kind:'text', text:'好的，我会保留对白。' }] } }],
    ['t', { kind:'tool-call', data:{ root:{ kind:'tool-call', name:'film_project' } } }],
  ]);
  const messages = context.workbenchConversationMessages({ order:['u','r','t'], nodes });
  assert.deepEqual(messages.map(({ role, text }) => [role, text]), [
    ['user','帮我改短一点'], ['assistant','好的，我会保留对白。'],
  ]);
});

test('已保存的草稿可在会话输入状态就绪前打开', () => {
  const React = {
    useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
    useState: value => [value, () => {}],
    useRef: () => ({current:null}),
    useMemo: compute => compute(),
    useEffect: () => {},
  };
  const context = vm.createContext({});
  vm.runInContext(sourceOf('businesses/video-generation/client/workbench-theme', 'businesses/video-generation/client/media-preview', 'businesses/video-generation/client/asset-actions', 'businesses/video-generation/client/workbench-projection', 'businesses/video-generation/client/workbench-markdown', 'businesses/video-generation/client/workbench-detail-style', 'businesses/video-generation/client/project-workbench'), context);
  const ProjectWorkbench = context.createProjectWorkbench({
    React, t:key => key,
    h:(type, props, ...children) => ({type, props, children}),
  });
  const entry = ProjectWorkbench({
    sessionId:'draft-session', previewTitle:'已保存的草稿',
    savedProject:{production:{id:'draft-project', status:'draft'}},
    useChat:selector => selector(undefined), useInput:selector => selector(undefined),
  });
  assert.ok(texts(entry.type(entry.props)).includes('已保存的草稿'));
});

test('面板不再展示当前配置，配置只在设置页看', () => {
  const { tree, t } = harness({});
  const labels = texts(tree);
  assert.ok(!labels.includes('当前配置'), '配置卡片已移除');
  assert.ok(!labels.includes(t('service')), '不应再显示接入方式取值');
  assert.ok(!labels.includes('doubao-seedream-5-0-pro-260628'), '不应再显示图片模型');
});

test('注入不到 logo 时退回线稿图标', () => {
  const { panel } = harness({ logo: '' });
  const tree = panel.PanelIcon({ size: 18 });
  const img = find(tree, (node) => node.type === 'img');
  assert.equal(img, null, '没有 logo 文本时不该渲染 img');
  const svg = find(tree, (node) => node.type === 'svg');
  assert.ok(svg, '应退回线稿图标');
  assert.equal(svg.props['aria-hidden'], true);
});

test('插件设置按钮在没有宿主导航服务时隐藏，有服务时可点击', () => {
  const disabled = find(harness({}).tree, (node) => node.type === 'button' && node.props['aria-label'] === '打开插件设置');
  assert.equal(disabled, null);
  const calls = [];
  const enabled = find(harness({ props: { openSettings: () => calls.push('settings') } }).tree, (node) => node.type === 'button' && node.props['aria-label'] === '打开插件设置');
  assert.equal(typeof enabled.props.onClick, 'function');
  enabled.props.onClick();
  assert.deepEqual(calls, ['settings']);
});

test('使用说明指向服务端站点，图标跟随宿主给的尺寸', () => {
  const { tree, panel } = harness({});
  const link = find(tree, (node) => node.type === 'a');
  assert.equal(link.props.href, GUIDE_URL);
  assert.equal(link.props.rel, 'noopener noreferrer');
  const collapsed = panel.PanelIcon({ size: 18, active: true });
  const expanded = panel.PanelIcon({ size: 16 });
  assert.equal(collapsed.props.width, 18);
  assert.equal(expanded.props.width, 16);
  assert.equal(collapsed.props['aria-hidden'], true);
});

test('左侧栏图标用插件 logo，取不到 logo 时退回线稿图标', () => {
  const withLogo = harness({}).panel.PanelIcon({ size: 16, active: true });
  assert.equal(withLogo.type, 'img');
  assert.match(withLogo.props.src, /^data:image\/svg\+xml,/);
  assert.equal(withLogo.props.width, 16);

  const withoutLogo = harness({ logo: '' }).panel.PanelIcon({ size: 18 });
  assert.equal(withoutLogo.type, 'svg');
  assert.equal(withoutLogo.props.width, 18);
});

test('英文界面下面板文案全部走字典', () => {
  const { tree, dictionaries } = harness({ locale: 'en' });
  const labels = texts(tree);
  assert.ok(labels.includes(dictionaries.en.studioVideo));
  assert.ok(labels.includes(dictionaries.en.studioStart));
  assert.equal(dictionaries.zh.panelNew, '新建视频创作会话');
  for (const dict of [dictionaries.zh,dictionaries.en]) {
    assert.equal(dict.panelSidebarLabel, 'MetaOntic '+dict.studioVideo);
    assert.equal(dict.panelTitle, dict.studioVideo);
    assert.equal(dict.panelHomePath, dict.studioVideo);
  }
  assert.equal(dictionaries.zh.panelSidebarLabel, 'MetaOntic 创作工作台');
  assert.equal(dictionaries.en.panelSidebarLabel, 'MetaOntic Creative Studio');
});

test('面板文案不再出现裸露的 Key 字样，样式随组件注入', () => {
  const { tree, dictionaries } = harness({});
  for (const locale of ['zh', 'en']) {
    for (const [key, text] of Object.entries(dictionaries[locale])) {
      if (!key.startsWith('panel')) continue;
      assert.doesNotMatch(text, /(?<![A-Za-z])Key(?![A-Za-z])/, key);
    }
  }
  const style = find(tree, (node) => node.type === 'style');
  assert.match(style.children.join(''), /\.mov-panel \{/);
});

test('工作台更新条自带布局与按钮样式，不依赖设置页样式', () => {
  const { tree } = harness({});
  const style = find(tree, (node) => node.type === 'style').children.join('');
  assert.match(style, /\.mov-panel-update>\.mov-notice\{display:grid/);
  assert.match(style, /\.mov-panel-update>\.mov-notice>\.mov-cmd-row\{/);
  assert.match(style, /\.mov-panel-update \.mov-btn\{/);
  assert.match(style, /\.mov-panel-update \.mov-btn-primary\{/);
  assert.match(style, /@container\(max-width:620px\)/, '窄面板时按钮换到文字下方');
});

test('入口用同一个 id 注册左侧栏图标与 main 面板', () => {
  const source = readFileSync(new URL('../src/businesses/video-generation/client.ts', import.meta.url), 'utf8');
  // id 与会话/配置命名空间同源，统一写在 src/shared/constants/plugin.ts。
  assert.match(source, /import \{ GUIDE_URL, PANEL_ID \} from '\.\.\/\.\.\/shared\/constants\/plugin\.js';/);
  const shared = readFileSync(new URL('../src/shared/constants/plugin.ts', import.meta.url), 'utf8');
  assert.match(shared, /export const PLUGIN_ID = 'metaontic-video';/);
  assert.match(shared, /export const PANEL_ID = PLUGIN_ID;/);
  assert.match(source, /name: 'sidebar\.panellist',\s*id: PANEL_ID/);
  // 入口名字只写插件名；有更新改成这一行右端的红点，不再往名字后面接文字。
  assert.match(source, /label: \(\) => t\('panelSidebarLabel'\)/);
  assert.doesNotMatch(source, /panelSidebarLabel'\) \+/, '入口名字里不再拼「有更新」');
  assert.match(source, /name: 'main',\s*key: PANEL_ID/);
  assert.match(source, /agentPreset: preset === 'image-creator' \? 'image-creator' : 'video-director'/);
  assert.match(source, /openBundle\(PLUGIN_PACKAGE\)/);
});

test('面板顶部给更新提示留了位置：注入就显示，不注入不影响其余内容', () => {
  const withBanner = harness({ props: { updateBanner: () => ({ type: 'div', props: { 'data-field': 'panel-update' } }) } });
  assert.ok(find(withBanner.tree, (node) => node.props?.['data-field'] === 'panel-update'), '有更新时顶部显示提示');
  const without = harness({});
  assert.equal(find(without.tree, (node) => node.props?.['data-field'] === 'panel-update'), null, '没有更新时不留空壳');
  assert.ok(texts(without.tree).includes('开始创作'), '不注入更新入口时面板其余内容照旧');
});

test('视频创作面板不再内嵌流程画布，也没有第三方画布安装入口', () => {
  const { tree } = harness({ props: { openCanvasPage: () => { throw new Error('面板不再直接开画布页'); } } });
  const labels = texts(tree);
  assert.ok(!labels.includes('流程画布'), '面板里不该再有流程画布区块');
  assert.ok(!labels.some((text) => /安装原版|打开无限画布|查看画布插件|打开独立页面/.test(text)), '画布入口只留在左侧栏那一行');
  // 画布页有自己的左侧栏入口与 main 槽：面板不渲染画布组件，也不转交 openCanvasPage。
  const source = readFileSync(new URL('../src/businesses/video-generation/client/panel.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /FlowCanvas/, '面板不再接收画布组件');
  assert.doesNotMatch(source, /openCanvasPage/, '面板不再转交画布页入口');
  assert.equal(find(tree, (node) => node.type === 'section' && node.props.className === 'movc'), null, '面板里没有画布容器');
});

test('未配置密钥时主入口引导设置，不启动付费创作', () => {
  const createSidebarPanel = loadPanel(null,'清晨湖面');
  let opened = 0;
  let started = 0;
  const panel = createSidebarPanel({
    React: { useMemo: fn => fn(), useSyncExternalStore: (_subscribe, get) => get(), useState: value => [typeof value === 'function' ? value() : value, () => {}], useEffect: () => {}, useRef: () => ({ current: null }), useCallback: callback => callback },
    h: (type, props, children) => ({ type, props: props || {}, children: Array.isArray(children) ? children : [children] }),
    TOKENS, PAGE_CSS: '', t: key => key, PANEL_ID: 'video', GUIDE_URL,
  });
  const render = value => panel.VideoPanel({ form: { getSnapshot: () => ({ value }), subscribe() {} },
    openSettings: () => opened++, startWorkbenchSession: () => started++ });
  const missing = render({ connectionMode: 'metaontic', metaonticApiKey: '' });
  find(missing, node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(opened, 1);
  assert.equal(started, 0);
  const ready = render({ connectionMode: 'metaontic', metaonticApiKey: 'configured' });
  find(ready, node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(started, 1);
});

test('最近项目按本地日期分组，未知日期放在更早', () => {
  const context = vm.createContext({});
  vm.runInContext(sourceOf('businesses/video-generation/client/panel-sessions', 'businesses/video-generation/client/panel'), context);
  const now = new Date(2026, 11, 2, 10).getTime();
  const rows = [
    { id: 'today', updatedAt: new Date(2026, 11, 2, 1).getTime() },
    { id: 'yesterday', updatedAt: new Date(2026, 11, 1, 23).getTime() },
    { id: 'week', updatedAt: new Date(2026, 10, 26, 12).getTime() },
    { id: 'earlier', updatedAt: new Date(2026, 10, 25, 12).getTime() },
    { id: 'unknown', updatedAt: 0 },
  ];
  assert.deepEqual(Array.from(context.groupRecentProjects(rows, now), group =>
    [group.label, Array.from(group.rows, row => row.id)]), [
    ['panelGroupToday', ['today']],
    ['panelGroupYesterday', ['yesterday']],
    ['panelGroupWeek', ['week']],
    ['panelGroupEarlier', ['earlier', 'unknown']],
  ]);
});

test('项目库以真实字段组合筛选，排序时把未知日期放在已知日期之后', () => {
  const context = vm.createContext({});
  vm.runInContext(sourceOf('businesses/video-generation/client/project-library'), context);
  const rows = [
    { title: '同名一', updatedAt: 10, workType: 'DRAMA', status: 'review' },
    { title: '同名二', updatedAt: 20, workType: 'DRAMA', status: 'draft' },
    { title: '同名三', updatedAt: 0 },
  ];
  const list = (query, filters) => Array.from(context.filterProjectLibrary(rows, query, filters), row => row.title);
  assert.deepEqual(list(' 同名 ', { type: 'DRAMA', status: 'review', sort: 'updated' }), ['同名一']);
  assert.deepEqual(list('', { sort: 'updated' }), ['同名二', '同名一', '同名三']);
  assert.deepEqual(list('', { sort: 'oldest' }), ['同名一', '同名二', '同名三']);
});

test('工作台待审片段按钮只把原断点审核写入草稿，不发送或调用生成',()=>{
  const React={useSyncExternalStore:(_subscribe,snapshot)=>snapshot(),useState:value=>[value,()=>{}],
    useRef:()=>({current:null}),useMemo:compute=>compute(),useEffect:()=>{}};
  const context=vm.createContext({});
  vm.runInContext(sourceOf('businesses/video-generation/client/workbench-theme','businesses/video-generation/client/media-preview','businesses/video-generation/client/asset-actions','businesses/video-generation/client/workbench-projection','businesses/video-generation/client/workbench-markdown','businesses/video-generation/client/workbench-detail-style','businesses/video-generation/client/project-workbench'),context);
  const calls=[];
  const render=context.createProjectWorkbench({React,h:(type,props,...children)=>({type,props,children}),
    t:(key,values)=>values?.resume?key+' '+values.resume:key});
  const result=render({
    sessionId:'segment-session',previewTitle:'片段审核',
    savedProject:{production:{id:'segment-project',status:'approved',segmentProgress:{projectId:'segment-project',
      phase:'segment_review',completed:1,remaining:15,resume:'/test/原进度',media:[]}}},
    useChat:fn=>fn(undefined),useInput:fn=>fn({draft:'已有草稿'}),
    inputActions:{setDraft:value=>calls.push(value),persistDraft:()=>calls.push('persist'),submit:()=>calls.push('unexpected submit')},
    openConversation:id=>calls.push(id),
  });
  const tree=result.type(result.props);
  assert.ok(!texts(tree).includes('workbenchContinueProduction'));
  const button=find(tree,node=>node.type==='button'&&texts(node).includes('workbenchReviewSegment'));
  assert.ok(button);
  button.props.onClick();
  assert.match(calls[0],/已有草稿/);
  assert.match(calls[0],/workbenchSegmentReviewDraft "\/test\/原进度"/);
  assert.deepEqual(calls.slice(1),['persist','segment-session']);
});

test('feedback optimization uses the saved comment and an in-flight click never resubmits', async () => {
  const slots=[];
  let cursor=0;
  const React={
    useSyncExternalStore:(_subscribe,get)=>get(),useMemo:compute=>compute(),useEffect:()=>{},
    useRef:initial=>{const i=cursor++;return slots[i] ?? (slots[i]={current:initial});},
    useState(initial){
      const i=cursor++;
      if (!(i in slots)) slots[i]=initial;
      return [slots[i],value=>{slots[i]=typeof value==='function'?value(slots[i]):value;}];
    },
  };
  const submitted=[];
  let finish;
  const context=vm.createContext({URL,document:{baseURI:'http://localhost/'},WORKBENCH_READ_PATH:'/workbench',
    fetch:(_url,request)=>{submitted.push(JSON.parse(request.body));return new Promise(resolve=>{finish=resolve;});}});
  vm.runInContext(sourceOf('businesses/video-generation/client/workbench-theme','businesses/video-generation/client/media-preview','businesses/video-generation/client/asset-actions','businesses/video-generation/client/workbench-projection','businesses/video-generation/client/workbench-markdown','businesses/video-generation/client/workbench-detail-style','businesses/video-generation/client/project-workbench'),context);
  const render=context.createProjectWorkbench({React,h:(type,props,...children)=>({type,props,children:children.flat()}),
    t:(key,values)=>key==='workbenchFeedbackOptimizeDraft'?values.note:key});
  const drafts=[];
  const entry=render({sessionId:'session',previewTitle:'成片',savedProject:{production:{id:'project',
    segmentProgress:{projectId:'project',phase:'succeeded',media:[{kind:'video',taskId:'task',url:'https://example.invalid/clip.mp4'}]}}},
    useChat:fn=>fn(undefined),useInput:fn=>fn({draft:''}),inputActions:{setDraft:v=>drafts.push(v)},openConversation(){}});
  const tree=()=>{cursor=0;return entry.type(entry.props);};
  find(tree(),node=>node.props?.['aria-label']==='workbenchStudio_video').props.onClick();
  const controls=tree();
  find(controls,node=>node.type==='select'&&node.props?.value==='').props.onChange({target:{value:'https://example.invalid/clip.mp4'}});
  find(tree(),node=>node.props?.placeholder==='workbenchFeedbackPlaceholder').props.onChange({target:{value:'保留这一句反馈'}});
  const form=find(tree(),node=>node.props?.className==='mov-wb-feedback');
  const first=form.props.onSubmit({preventDefault(){}});
  await form.props.onSubmit({preventDefault(){}});
  assert.equal(submitted.length,1);
  finish({ok:true});await first;
  assert.equal(find(tree(),node=>node.props?.placeholder==='workbenchFeedbackPlaceholder').props.value,'');
  find(tree(),node=>node.type==='button'&&texts(node).includes('workbenchFeedbackOptimize')).props.onClick();
  assert.match(drafts[0],/保留这一句反馈/);
});

test('最近项目按会话归组，历史完整、同名不同会话独立、旧会话不合并', () => {
  const context = vm.createContext({});
  vm.runInContext(sourceOf('businesses/video-generation/client/panel-sessions', 'businesses/video-generation/client/panel'),context);
  const rows = [
    { id:'production:old', sessionId:'a', title:'同名', updatedAt:1 },
    { id:'production:b', sessionId:'b', title:'同名', updatedAt:2 },
    { id:'film:new', sessionId:'a', title:'新稿', updatedAt:3 },
    { id:'legacy1', title:'同名', updatedAt:0 },
    { id:'legacy2', title:'同名', updatedAt:0 },
  ];
  const original=structuredClone(rows);
  const grouped=context.projectsByConversation(rows);
  assert.deepEqual(Array.from(grouped.values(), group=>group[0].id),['film:new','production:b','legacy1','legacy2']);
  assert.deepEqual(Array.from(grouped.get('a'),row=>row.id),['film:new','production:old']);
  assert.deepEqual(rows,original);
});

test('新创作使用本机选择，跟随当前对话或阻止误用失效的工作区', () => {
  const items = [{workspaceId:'here', sessionIds:['active']}, {workspaceId:'fixed', sessionIds:[]}];
  for (const [choice, expected] of [[null,['here']],['',['here']],['fixed',['fixed']],['removed',[]]]) {
    const starts = [];
    const {tree} = harness({choice, props:{
      currentSession:{getSnapshot:()=>({key:'active'})},
      workspaces:{list:{getSnapshot:()=>({items})}},
      startWorkbenchSession:id=>starts.push(id),
    }});
    find(tree, node => node.props.className === 'mov-panel-composer').props.onSubmit({preventDefault(){}});
    assert.deepEqual(starts,expected);
  }
});

test('工作台保留首次工作区选择，列表未就绪时不弹窗', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
  for (const name of ['dsh-api-workspace-controller','dsh-client-ui-workspace']) {
    assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/'+name));
  }
  const context = vm.createContext({});
  vm.runInContext(sourceOf('businesses/video-generation/client/workspace-choice'),context);
  const React = {useSyncExternalStore:(_,get)=>get(), useState:v=>[v], useRef:()=>({}), useEffect(){}};
  const h = (type,props,...children)=>({type,props,children});
  const render = snapshot => context.WorkspaceChoice({React,h,t:key=>key,modal:true,list:snapshot && {getSnapshot:()=>snapshot}});
  for (const state of [undefined,{state:'loading'},{state:'error'}]) {
    assert.equal(render(state),null);
  }
  assert.equal(find(render({state:'idle',items:[{workspaceId:'one'}]}),node=>node.type==='select').props.disabled,false);
});


test('隐藏画布入口后，历史画布偏好回退到智能创作，不写入画布',async()=>{
  for (const mode of ['smart','video','image','canvas']) {
    const writes=[],sessions=[];
    const {tree}=harness({mode,writes,props:{startWorkbenchSession:(_workspace,_prompt,preset)=>sessions.push(preset)}});
    await find(tree,node=>node.type==='form').props.onSubmit({preventDefault(){}});
    assert.deepEqual(sessions,[mode==='image'?'image-creator':'video-director'],mode);
    assert.equal(writes.filter(key=>key.startsWith('metaontic-video.canvas.')).length,0,mode);
  }
});

test('模板预览只在视频相关入口展示，未填模板不创建会话或画布',()=>{
  const {t}=harness();
  const seed='【创作模板 · 城市宣传片】'+t('panelIdeaSeed_city');
  for(const mode of ['smart','canvas','image']) {
    const writes=[];
    const {tree,calls}=harness({idea:seed,mode,writes});
    const preview=find(tree,n=>n.type==='summary' && texts(n).join('').includes(t('panelPreview')));
    assert.equal(Boolean(preview),mode!=='image');
    find(tree,node=>node.type==='form').props.onSubmit({preventDefault(){}});
    assert.equal(calls.length,0);
    assert.equal(writes.some(k=>k.startsWith('metaontic-video.canvas.')),false);
  }
});

test('独立密钥按创作入口判断，图片不依赖视频密钥，视频脚本需要文本密钥',()=>{
  for(const [mode,config,expected] of [
    ['image',{imageApiKey:'image'},'session'],
    ['image',{metaonticApiKey:'video'},'settings'],
    ['video',{metaonticApiKey:'video'},'settings'],
    ['smart',{metaonticApiKey:'video'},'settings'],
    ['smart',{metaonticApiKey:'video',textApiKey:'text'},'session'],
    ['video',{metaonticApiKey:'Bearer',textApiKey:'text'},'settings'],
    ['image',{imageApiKey:'***'},'settings'],
    ['video',{metaonticApiKey:'video',textApiKey:'text'},'session'],
    ['image',{metaonticApiKey:'shared',imageUseVideoKey:true},'session'],
  ]) {
    const snapshot={value:{connectionMode:'metaontic',imageUseVideoKey:false,...config}};
    const calls=[];
    const {tree}=harness({mode,props:{form:{getSnapshot:()=>snapshot,subscribe(){}},
      openSettings:()=>calls.push('settings'),startWorkbenchSession:()=>calls.push('session')}});
    find(tree,node=>node.type==='form').props.onSubmit({preventDefault(){}});
    assert.deepEqual(calls,[expected]);
  }
});
