import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createPreviewHost } from '../preview/host.mjs';

/** 实际设置页 SSR：检查用户可见的设置与界面偏好。 */
async function bootSettings(initial) {
  globalThis.window = {
    navigator: { userAgent: 'node' },
    setTimeout, clearTimeout,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    confirm: () => true,
  };
  globalThis.window.__ModuleLoader__ = { load(entry) { globalThis.__entry = entry; } };
  vm.runInNewContext(readFileSync(new URL('../dist/client.js', import.meta.url), 'utf8'), { AbortController, setTimeout, clearTimeout, window: globalThis.window });
  const plugin = globalThis.__entry.factory((name) => {
    if (name === 'react') return React;
    throw new Error(`未注入的宿主依赖：${name}`);
  });
  const listeners = new Set();
  let value = { connectionMode: 'metaontic', ...initial };
  const form = {
    getSnapshot: () => ({ status: 'ready', value: { ...value }, writable: true, revision: 1, user: {} }),
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    async mutate() { return true; },
    set(key, next) { value = { ...value, [key]: next }; for (const listener of listeners) listener(); },
  };
  const components = {}, dictionaries = {};
  const host = createPreviewHost({ form, components, dictionaries, getLocale: () => 'zh', onUpdate() {} });
  await plugin.apply(host);
  const Page = components['plugins.bundle.config:dsh-metaontic-video'];
  assert.equal(typeof Page, 'function', '设置页组件已注册');
  const render = () => renderToStaticMarkup(React.createElement(Page, { view: 'full' }));
  return { render, form };
}

test('设置页独立展示界面开关，位于生成参数之后且默认不勾选',async()=>{
 const {render}=await bootSettings({});
 const html=render();
 assert.ok(html.includes('在左侧显示 MetaOntic 创作工作台'));
 assert.match(html,/\.mov-interface \.mov-grid,\s*\.mov-advanced-group\[data-group="advancedPicture"\] \.mov-grid/);
 assert.ok(html.indexOf('生成参数')<html.indexOf('界面显示'));
 assert.doesNotMatch(html,/id="metaontic-video-sidebarAssistantEnabled"[^>]*checked=""/);
 const enabled=await bootSettings({sidebarAssistantEnabled:true});
 assert.match(enabled.render(),/id="metaontic-video-sidebarAssistantEnabled"[^>]*checked=""/);
 const disabled=await bootSettings({sidebarAssistantEnabled:false});
 assert.doesNotMatch(disabled.render(),/id="metaontic-video-sidebarAssistantEnabled"[^>]*checked=""/);
});

test('设置页移除更新历史入口，同时保留当前版本说明和检查更新',async()=>{
 const {render}=await bootSettings({});
 const html=render();
 assert.doesNotMatch(html,/历史更新|更新历史|Update history/);
 assert.match(html,/检查更新/);
 assert.match(html,/data-field="releaseNotes"/);
});

test('版本区域以独立卡片呈现当前版本徽标和更新说明层级',async()=>{
 const {render}=await bootSettings({});
 const html=render();
 assert.match(html,/class="mov-card mov-version-card"/);
 assert.match(html,/\.mov-version-card \.mov-current-version/);
 assert.match(html,/\.mov-version-card \[data-field="releaseNotes"\]/);
});

test('开关轨道和滑块使用 Harness 插件启用开关的圆角与品牌色',async()=>{
 const {render}=await bootSettings({});
 const html=render();
 assert.match(html,/\.mov-switch input \{[^}]*border-radius: 999px; corner-shape: round;/);
 assert.match(html,/\.mov-switch input::after \{[^}]*border-radius: 50%; corner-shape: round;/);
 assert.match(html,/\.mov-switch input:checked \{[^}]*--dsw-alias-brand-primary/);
});

test('设备ID紧跟当前版本横向排列，窄屏可换行',async()=>{
 const {render}=await bootSettings({});
 const html=render();
 assert.match(html,/\.mov-version-identity \{[^}]*flex-flow:row wrap/);
 assert.match(html,/data-field="versionCurrent"[\s\S]*data-field="deviceLabel"[\s\S]*设备ID[\s\S]*data-field="releaseNotes"/);
});

test('图片模型先显示 5.5，保留已选型号和旧型号的默认回退',async()=>{
 const pro='doubao-seedream-5-0-pro-260628', newer='doubao-seedream-5-5-261028';
 for(const imageModel of [pro,newer,'doubao-seedream-5-0-260128',undefined]){
  const {render}=await bootSettings({imageModel});
  const select=render().match(/<select[^>]*data-field="imageModel"[^>]*>(.*?)<\/select>/s)?.[1];
  assert.ok(select);
  assert.deepEqual([...select.matchAll(/<option value="([^"]+)"/g)].map(m=>m[1]),[newer,pro]);
  assert.ok(select.includes('value="'+(imageModel===newer?newer:pro)+'" selected=""'));
 }
});
