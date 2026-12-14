import {hostUpdateResult} from './update-host-fixture.mjs';
import { api } from './module-test-api.mjs';
import { sourceOf } from './source.mjs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {test} from 'node:test';
function setup(fail = false, options = {}) {
  const state = { connectionMode: 'metaontic', apiKey: 'previous', deviceSecret: 'device', model: 'model', ...(options.state || {}) };
  const events = []; let calls = 0;
  const connectionBusy = options.connectionBusy || { current: false };
  const ctx = vm.createContext({
    form: { async mutate(ops) { calls++; if (fail) return false; for (const op of ops) { if (op.op === 'unset') delete state[op.path[0]]; else state[op.path[0]] = op.value; } return true; } },
    connectionBusy, window: { confirm: () => true }, snapshot: { user: { ...state } },
    PLUGIN_OWNED_KEYS: Object.keys(state), serviceActive: options.serviceActive || (() => true),
    clearLoggedOut: () => events.push('logged-in'), forgetDevice: () => events.push('forgot-device'),
    deviceWrites: () => [['deviceId', 'new-device'], ['deviceSecret', 'new-secret']],
    registerApiRoot: () => 'https://example.invalid',
    clear: () => {}, setSaveError: x => events.push(['error', x]),
    setStatus: x => events.push(['status', x]), setRegisterStatus: x => events.push(['register', x]),
    setDraft: () => {}, setVisibleKey: () => {}, setRegisterEmail: () => {}, setRegisterMessage: () => {}, setRegisterCode: () => {}, setQuota: () => {},
    flashStatus: x => events.push(['flash', x]),
    settingsError: e => e?.message || String(e), t: (key, args) => args ? `${key}: ${args.message}` : key,
    loadQuota: async () => {}, loadUsage: async () => {},
  });
  ctx.confirm = () => true;
  Object.assign(ctx, api.createSettingsState({React: {}}));
  Object.assign(ctx, api.createSettingsActions(ctx));
  return { ctx, state, events, calls: () => calls };
}
test('reset clears in one operation and preserves local identity if rejected', async () => {
  const h = setup(); await h.ctx.reset();
  assert.equal(h.calls(), 1); assert.deepEqual(h.state, {});
  assert.ok(h.events.some(e => Array.isArray(e) && e[0] === 'flash' && e[1] === 'reset'));
  const rejected = setup(true); await rejected.ctx.reset();
  assert.equal(rejected.calls(), 1); assert.equal(rejected.state.apiKey, 'previous'); assert.ok(!rejected.events.includes('forgot-device'));
  assert.ok(rejected.events.some(e => Array.isArray(e) && e[0] === 'error' && /resetFailed/.test(e[1])));
  assert.equal(rejected.ctx.connectionBusy.current, false);
});
test('wait and seam validation accepts defaults and rejects invalid combinations', () => {
  const { ctx } = setup();
  assert.doesNotThrow(() => ctx.validateSettings({}));
  assert.doesNotThrow(() => ctx.validateSettings({ pollIntervalMs: 1500, maxWaitMs: 2000, seamTrimSeconds: '0.5,0' }));
  for (const args of [{ pollIntervalMs: '' }, { pollIntervalMs: 500 }, { maxWaitMs: 1000 }, { maxWaitMs: Infinity }, { pollIntervalMs: 1000.5 }]) assert.throws(() => ctx.validateSettings(args), /invalidWait/);
  for (const seamTrimSeconds of ['0.5,', '-1', '3.1', 'bad']) assert.throws(() => ctx.validateSettings({ seamTrimSeconds }), /invalidSeam/);
});
test('wait controls show seconds, retain millisecond precision and preserve an empty draft', () => {
  const ctx = vm.createContext({
    draft: {}, value: { pollIntervalMs: 5500, maxWaitMs: 600000 }, snapshot: {}, SELECTS: {}, visibleKey: '', inputStyle: {},
    h: (tag, props, ...children) => ({ tag, props, children }),
    edit: (key, value) => { ctx.draft[key] = value; },
  });
  Object.assign(ctx, api.createSettingsActions(ctx));
  const field = { key: 'pollIntervalMs', kind: 'number' };
  let input = ctx.control(field); assert.equal(input.props.value, 5.5); assert.equal(input.props.min, 1);
  input.props.onChange({ target: { value: '1.125' } }); assert.equal(ctx.draft.pollIntervalMs, 1125);
  input = ctx.control(field); assert.equal(input.props.value, 1.125);
  input.props.onChange({ target: { value: '' } }); assert.equal(ctx.control(field).props.value, '');
  delete ctx.value.maxWaitMs; assert.equal(ctx.control({ key: 'maxWaitMs', kind: 'number' }).props.value, 600);
});
test('update bell only appears for newer versions and names the available version', () => {
  const ctx = vm.createContext({ h: (tag, props, ...children) => ({ tag, props, children }) });
  Object.assign(ctx, api.createUpdates({h:ctx.h}));
  const t = (_key, args) => `New version ${args.version}`;
  assert.equal(ctx.updateBell(t, '3.2.2', '3.2.2'), null);
  assert.equal(ctx.updateBell(t, '3.2.1', '3.2.2'), null);
  assert.equal(ctx.updateBell(t, '', '3.2.2'), null);
  const bell = ctx.updateBell(t, '3.2.3', '3.2.2');
  assert.equal(bell.props['data-field'], 'update-bell');
  assert.equal(bell.props['aria-label'], 'New version 3.2.3');
});
test('automatic update failures do not change page status; manual failures remain visible', async () => {
  const events = [];
  const ctx = vm.createContext({
    fetchLatestVersion: async () => { throw new Error('offline'); },
    setUpdateStatus: value => events.push(value), setUpdateMessage: value => events.push(value),
    t: (_key, args) => args.message,
  });
  Object.assign(ctx, api.createUpdateActions(ctx));
  assert.equal(await ctx.checkForUpdate(true), '');
  assert.deepEqual(events, []);
  assert.equal(await ctx.checkForUpdate(false), '');
  assert.ok(events.includes('failed')); assert.ok(events.includes('offline'));
});
test('update checks use only the host mirror endpoint and fail cleanly when it is unavailable', async () => {
  const requested = [];
  const ctx = vm.createContext({
    PLUGIN_VERSION: '3.3.0',
    fetchUpdateSource: async url => {
      requested.push(String(url));
      return { json: async () => ({status:'ready',version:'3.3.1'}) };
    },
  });
  Object.assign(ctx, api.createUpdates({h:ctx.h,fetchSource:ctx.fetchUpdateSource}));
  assert.equal(await ctx.fetchLatestVersion(), '3.3.1');
  assert.deepEqual(requested, ['/api/metaontic-video/update-version']);
  ctx.fetchUpdateSource = async () => { throw new Error('offline'); };
  const offline = api.createUpdates({h:ctx.h,fetchSource:ctx.fetchUpdateSource});
  await assert.rejects(offline.fetchLatestVersion(), /中国镜像源/);
});

test('online updates report hot application, required restart and inactive installation separately', async () => {
  for (const [application, status, message] of [
    ['applied', 'applied', 'versionUpdateDone'],
    ['restart-required', 'restart', 'versionUpdateRestart'],
    ['overridden', 'pending', 'versionUpdatePending'],
    ['cancelled', 'ok', 'versionUpdateCancelled'],
  ]) {
    const states = [], messages = [];
    const ctx = vm.createContext({
      verifyRuntime:async()=>true, setUpdateConfirm() {}, setUpdateStatus: value => states.push(value), setUpdateMessage: value => messages.push(value),
      manager: () => ({ manager: { listBundles: async () => ({ok:true,value:[{name:'metaontic-video',installed:true,source:'metaontic-video@3.0.0'}]}), updateBundle: async () => (hostUpdateResult({ application, version: '3.4.0' })) } }),
      PLUGIN_PACKAGE: 'metaontic-video', UPDATE_SPEC: 'git+https://example.invalid/plugin.git', UPDATE_ATTEMPTS: 2,
      updateConfirm: true, updateCommit: { current: '' }, updateLatest: '3.4.0', setUpdateLatest() {}, forgetUpdateCheck() {},
      t: key => key,
    });
    Object.assign(ctx, api.createUpdateActions(ctx));
    await ctx.runOnlineUpdate();
    assert.equal(states.at(-1), status, application);
    assert.equal(messages.at(-1), message, application);
  }
});

test('first Save waits for background device synchronization instead of silently returning', async () => {
  const h = setup();
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  h.ctx.connectionBusy.current = true; h.ctx.connectionBusy.pending = pending;
  h.ctx.saveInFlight = { current: false };
  h.ctx.draft = { connectionMode: 'metaontic', metaonticApiKey: 'video-key' };
  h.ctx.same = (a,b) => a === b;
  h.ctx.form.getSnapshot = () => ({ value: { ...h.state } });
  Object.assign(h.ctx, api.createSettingsActions(h.ctx));
  const first = h.ctx.save();
  await h.ctx.save(); // double click while waiting cannot queue a second save
  assert.equal(h.calls(), 0);
  h.ctx.connectionBusy.current = false; h.ctx.connectionBusy.pending = null; release();
  await first;
  assert.equal(h.calls(), 1); assert.equal(h.state.connectionMode, 'metaontic');
  assert.equal(h.state.metaonticApiKey, 'video-key'); assert.equal(h.state.apiKey, 'previous');
  assert.equal(h.ctx.saveInFlight.current, false);
  assert.ok(h.events.some(e => Array.isArray(e) && e[0] === 'flash' && e[1] === 'saved'));
});

test('save retains edits made while the write is in flight', async () => {
  const h = setup(); let release; let currentDraft = { model: 'submitted' };
  h.ctx.saveInFlight = {current:false}; h.ctx.draft = {...currentDraft};
  h.ctx.same = (a,b) => a === b;
  h.ctx.form.getSnapshot = () => ({value:{...h.state}});
  h.ctx.form.mutate = () => new Promise(resolve => { release = resolve; });
  h.ctx.setDraft = update => { currentDraft = typeof update === 'function' ? update(currentDraft) : update; };
  Object.assign(h.ctx, api.createSettingsActions(h.ctx));
  const saving = h.ctx.save();
  currentDraft = {model:'edited-again',ratio:'16:9'};
  release(true); await saving;
  assert.deepEqual(JSON.parse(JSON.stringify(currentDraft)), {model:'edited-again',ratio:'16:9'});
});



test('重置插件仅清空设置，新旧设备ID和两个本地身份文件保持不变', async () => {
  const {mkdtemp, mkdir, readFile, writeFile, rm} = await import('node:fs/promises');
  const {join} = await import('node:path');
  const {tmpdir} = await import('node:os');
  const old = process.env.DSH_HOME;
  const root = await mkdtemp(join(tmpdir(), 'mov-reset-'));
  try {
    for (const legacy of [true,false]) {
      process.env.DSH_HOME = join(root, legacy ? 'legacy' : 'new');
      const dir = join(process.env.DSH_HOME,'state','metaontic-video');
      const files = ['analytics-id.json','analytics-anchor.json'].map(name=>join(dir,name));
      await mkdir(dir,{recursive:true});
      if (legacy) await writeFile(files[0],JSON.stringify({installationId:'42acda42-69d1-49d9-b60a-955ba8da12b4'}));
      const label = await api.analyticsDeviceLabel();
      assert.match(label, legacy ? /^[a-f0-9]{12}$/ : /^dsh-[a-f0-9]{12}$/);
      const readBoth = () => Promise.all(files.map(file=>readFile(file,'utf8')));
      const before = await readBoth();
      const h = setup(false,{state:{metaonticApiKey:'test-key'}});
      await h.ctx.reset();
      assert.deepEqual(h.state,{});
      assert.deepEqual(await readBoth(),before);
      assert.equal(await api.analyticsDeviceLabel(),label);
    }
  } finally {
    if (old === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = old;
    await rm(root,{recursive:true,force:true});
  }
});
