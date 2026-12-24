/**
 * Standalone preview adapter for the host services consumed by the real client.
 *
 * 每个 slot 注册项按 `名称:key`（list 用 id、keyed 用 key）存下来，面板与设置页因此不会
 * 互相覆盖；`calls` 记录面板按钮触发的宿主动作，预览界面据此显示“点了什么”。
 */
export function createPreviewHost({ form, components, dictionaries, getLocale, onUpdate }) {
  const calls = [];
  const noopSubscribe = () => () => {};
  const previewSession = 'preview-video-session';
  const currentSessionSnapshot = { key: previewSession };
  const sessionListSnapshot = {
    phase: 'ready',
    ids: [previewSession],
    byId: { [previewSession]: { id: previewSession, blank: true, projectionValues: { agentPreset: 'video-director' } } },
  };
  const sessions = {
    list: {
      getSnapshot: () => sessionListSnapshot,
      subscribe: noopSubscribe,
    },
    binding: () => undefined,
  };
  // 左侧栏那一行的显示名由注册项的 label 给（宿主要求传函数），预览按同样方式取。
  const labels = {};
  const uuid = (() => { let n = 0; return () => `reg-${++n}`; })();
  // inject 期间注册的项都要能注销：真实宿主的 inject 返回的就是「注销这轮注册」的 disposer。
  let collecting = null;
  return {
    calls,
    labels,
    locale: {
      register(ns, dictionary) { dictionaries[ns] = dictionary; },
      bind(ns) {
        return (key, args = {}) => String(dictionaries[ns]?.[getLocale()]?.[key] ?? key)
          .replace(/\{(\w+)\}/g, (_, name) => args[name] ?? `{${name}}`);
      },
    },
    configForms: { get: () => form },
    // The preview supplies startedAt directly to progress cards and stands in one video session.
    uiSession: {
      provide() { return () => {}; },
      adapter: { current: { getSnapshot: () => currentSessionSnapshot, subscribe: noopSubscribe } },
    },
    effect(fn) { return fn(); },
    slots: {
      register(spec, component) {
        const key = spec.key || spec.id;
        components[`${spec.name}:${key}`] = component;
        components[key] = components[key] ?? component;
        if (spec.inject) components[`${spec.name}:${key}:props`] = spec.inject;
        if (typeof spec.label === 'function') labels[`${spec.name}:${key}`] = spec.label;
        const token = uuid();
        const off = () => {
          delete components[`${spec.name}:${key}`];
          if (components[key] === component) delete components[key];
          delete components[`${spec.name}:${key}:props`];
          delete labels[`${spec.name}:${key}`];
          void token;
        };
        collecting?.push(off);
        return off;
      },
      inject(_slot, callback) {
        const previous = collecting, offs = [];
        collecting = offs;
        try { callback(); } finally { collecting = previous; }
        // 返回注销函数：宿主关掉入口时调用它，这一轮注册就整批消失。
        return () => { for (const off of offs) off(); };
      },
    },
    get(name) {
      if (name === 'sessions') return sessions;
      if (name === 'uiWorkspace') {
        return {
          startSession: (workspaceId, options) => calls.push({ action: 'startSession', workspaceId, options }),
          openSession: (sessionId) => calls.push({ action: 'openSession', sessionId }),
        };
      }
      if (name === 'pluginNavigation') {
        return { openBundle: (bundle) => calls.push({ action: 'openBundle', bundle }) };
      }
      if (name === 'layout') {
        return { selectPanel: (id) => calls.push({ action: 'selectPanel', id }) };
      }
      if (name === 'remote.pluginManager') return {
        installBundle: async () => { onUpdate(); return {}; },
      };
      return { installBundle: async () => { onUpdate(); return {}; } };
    },
  };
}
