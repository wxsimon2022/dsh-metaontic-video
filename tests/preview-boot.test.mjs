import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPreviewHost } from '../preview/host.mjs';

/** 设置快照桩：验证视频创作助手按用户设置注册和卸载。 */
function switchForm(value = {}) {
  const listeners = new Set();
  let current = { ...value };
  return {
    getSnapshot: () => ({ status: 'ready', value: { ...current }, writable: true, revision: 1 }),
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    set(key, next) { current = { ...current, [key]: next }; for (const listener of listeners) listener(); },
  };
}

async function boot(form, { strict = false } = {}) {
  let entry;
  vm.runInNewContext(readFileSync(new URL('../dist/client.js', import.meta.url), 'utf8'), {
    AbortController, setTimeout, clearTimeout,
    window: { __ModuleLoader__: { load(value) { entry = value; } } },
  });
  const plugin = entry.factory(() => ({ createElement() {} }));
  const components = {}, dictionaries = {};
  const host = createPreviewHost({ form, components, dictionaries, getLocale: () => 'zh', onUpdate() {} });
  for (const service of plugin.inject) assert.ok(host[service], service);
  let ctx = host;
  if (strict) {
    const injected = new Set(plugin.inject);
    ctx = new Proxy(host, {
      get(target, prop, receiver) {
        if ((prop === 'uiWorkspace' || prop === 'workspaces') && !injected.has(prop)) {
          throw new Error(`cannot get property "${prop}" without inject`);
        }
        return Reflect.get(target, prop, receiver);
      },
    });
  }
  await assert.doesNotReject(async () => plugin.apply(ctx));
  return { host, components, dictionaries };
}

test('左侧视频创作助手默认关闭，显式开启后才注册入口', async () => {
  const off = await boot(switchForm({}));
  assert.equal(off.components['sidebar.panellist:metaontic-video'], undefined, '未配置时默认不显示');
  assert.equal(off.components['main:metaontic-video'], undefined, '未配置时默认不注册面板');
  const form = switchForm({ sidebarAssistantEnabled: true });
  const on = await boot(form);
  assert.equal(typeof on.components['sidebar.panellist:metaontic-video'], 'function', '显式开启后显示');
  assert.equal(typeof on.components['main:metaontic-video'], 'function', '显式开启后注册面板');
  form.set('sidebarAssistantEnabled', false);
  assert.equal(on.components['sidebar.panellist:metaontic-video'], undefined, '关闭后立即隐藏');
  assert.equal(on.components['main:metaontic-video'], undefined, '关闭后立即卸载面板');
});

test('standalone preview host mounts the real client and registers settings and progress views', async () => {
  // 把 slot 注册项按 名称:key 存下来，便于分别断言设置页、进度视图与左侧栏面板。
  const { host, components, dictionaries } = await boot(switchForm({ sidebarAssistantEnabled: true }));
  for (const key of ['metaontic-video', 'video_generate', 'video_extend', 'video_status', 'metaontic-video-progress']) {
    assert.equal(typeof components[key], 'function', key);
  }
  assert.equal(host.locale.bind('settings.metaonticVideo')('save'), '保存');
  assert.equal(host.locale.bind('settings.metaonticVideo')('panelTitle'), '创作工作台');
  assert.equal(typeof components['plugins.bundle.config:dsh-metaontic-video'], 'function', '设置页');
  assert.equal(typeof components['tool.call.toolview:video_generate'], 'function', '工具卡片');
  assert.equal(typeof components['conversation.input.dock:metaontic-video-progress'], 'function', '输入框进度');
  assert.equal(typeof components['conversation.view:metaontic-video-assets'], 'function', '对话素材库视图');
  assert.equal(components['conversation.view:metaontic-video-workbench'], undefined, '项目工作台不在对话顶部重复注册');
  assert.equal(typeof components['sidebar.panellist:metaontic-video'], 'function', '左侧栏图标');
  assert.equal(typeof components['main:metaontic-video'], 'function', '左侧栏面板本体');
  const panel = components['main:metaontic-video:props']();
  panel.startWorkbenchSession(undefined, '');
  const started = host.calls.at(-1);
  assert.equal(started.action, 'startSession');
  assert.equal(started.workspaceId, undefined);
  assert.equal(started.options.agentPreset, 'video-director');
  panel.openSettings();
  const opened = host.calls.at(-1);
  assert.equal(opened.action, 'openBundle');
  assert.equal(opened.bundle, 'dsh-metaontic-video');
});

test('面板只通过 ctx.get 访问未注入的工作区服务', async () => {
  const { host, components } = await boot(switchForm({ sidebarAssistantEnabled: true }), { strict: true });
  const panel = components['main:metaontic-video:props']();
  panel.startWorkbenchSession(undefined, '测试创作');
  const started = host.calls.at(-1);
  assert.equal(started.action, 'startSession');
  assert.equal(started.workspaceId, undefined);
  assert.equal(started.options.agentPreset, 'video-director');
  assert.equal(started.options.prompt, '测试创作');
  panel.openWorkbenchSession('session-1');
  assert.deepEqual(host.calls.at(-1), { action: 'openSession', sessionId: 'session-1' });
});

test('preview current-session store returns a stable snapshot between updates', () => {
  const host = createPreviewHost({});
  const store = host.uiSession.adapter.current;
  assert.equal(store.getSnapshot(), store.getSnapshot());
});
