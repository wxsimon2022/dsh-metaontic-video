// Node >=22.15. Run with node --experimental-strip-types --test tests/media-recovery.test.mjs
import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { registerHooks } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = await mkdtemp(join(tmpdir(), 'media-recovery-'));
const requests = [];
let offline = true;
const bodies = [];
const delays = [];
let simulate;

const mocks = {
  'execution-plan.js': {segmentInputs:null, characterSources:null},
  'delivery-check.js': {deliveryCheck:null},
  'files.js': {resolveOutputDir:null},
  'seedance.js': {compileGeneration:null,compileExtension:null},
  'seedance-prompt.js': {compileSeedancePrompt:null, reviewedSegmentAudio:null, seedanceRatioNotice:null},
  'video-estimate.js': {estimateSegmentCosts:null},
  'character-choice.js': {characterChoiceGate:null},
  'costs.js': {estimatePlan:null},
  'validation.js': {clampInteger:null},
  'planning.js': {sumStepSeconds:null, resolveSegmentSeconds:null, modelMaxSeconds:null},
  'ffmpeg.js': {ffmpegInstallOptions:null},
  'resume.js': {resumeDirOf:null, readPauseFile:null, resumePlanFrom:null, assertResumeConnection:null},
  'storage.js': {AssetError:Error, resolveAssetWorkspace:null, findLibraryUpload:null, saveLibraryUpload:null, listLibraryUploads:null},
  'connection-check.js': {checkConnections:null},
  'value.js': {ref:(config,key,fallback)=>config[key] ?? fallback},
  'config.js': {
    DEFAULT_OUTPUT_DIR:'test', GATED_TOOLS:['video_prepare_image','video_generate'],
    MIN_SECONDS:4, MAX_TOTAL_SECONDS:180, MAX_SEGMENTS:10, resolveResolution:null,
    ref: (config, key, fallback) => config[key] ?? fallback,
    FAILED_STATES: new Set(['failed']), SUCCESS_STATES: new Set(['success']),
    VIDEO_URL_KEYS: ['video_url', 'download_url'], GENERIC_URL_KEYS: new Set(['url', 'output', 'video', 'file']),
    IMAGE_KEY_TOKENS: ['image', 'cover', 'preview'], IMAGE_EXTENSIONS: ['.jpg', '.png'],
  },
  'connection.js': {
    isManualKey:null, connectionLabel:null, resolveModel:null,
    imageConfig: config => config, assertConfigured() {}, isVolcengine: () => false,
    resolveBaseUrl: () => 'https://mock.invalid', resolveApiKey: () => 'mock',
  },
  'connection-defaults.js': { IMAGE_MODEL: 'test', SEEDREAM_MODELS: ['test', 'new'] },
  'plugin.js': { DATA_DIR: 'mock', SEEDREAM_MODELS:['test'] },
  'index.js': { dshHome: () => root },
  'references.js': { sniffImageMime: () => null, dshHome: () => root, resolveImageInput: async url => ({url}) },
  'results.js': { artifactLink: () => '' },
  'errors.js': { abortError: () => new Error('aborted') },
  'timing.js': { timedStage: (_, fn) => fn() },
  'transport.js': {
    sleep: async ms => { delays.push(ms); },
    async relayRequest(_, path, options = {}) {
      requests.push([options.method ?? 'GET', path]);
      if (options.method === 'POST') bodies.push(options.body);
      const scripted = simulate?.(path, options);
      if (scripted) return scripted;
      if (options.method === 'POST') return { id: 'trace', data: { taskId: 'T' + bodies.length } };
      if (offline) throw Error('offline');
      if (path.endsWith('/artifacts')) return { artifacts: [{ type: 'image', content_url: 'https://mock.invalid/a.png' }] };
      return { state: 'success' };
    },
  },
};

// Run real submission, polling, history and rendering code against isolated dependencies.
globalThis.__mediaMocks = mocks;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (!specifier.startsWith('.')) return next(specifier, context);
    if (context.parentURL?.includes('/src/shared/utils/')) return next(specifier.replace(/\.js$/, '.ts'), context);
    if (!context.parentURL?.includes('/src/businesses/')) return next(specifier, context);
    const name = specifier.split('/').at(-1);
    if (specifier.includes('/integrations/') || !Object.hasOwn(mocks, name)) return next(specifier.replace(/\.js$/, '.ts'), context);
    const source = 'export const {' + Object.keys(mocks[name]).join(',') + '} = globalThis.__mediaMocks[' + JSON.stringify(name) + ']';
    return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source) };
  },
});
after(async () => {
  hooks.deregister();
  delete globalThis.__mediaMocks;
  await rm(root, { recursive: true, force: true });
});
const { extractTaskId, extractVideoUrl } = await import('../src/businesses/video-generation/providers/response.ts');
const { prepareImageTool } = await import('../src/businesses/video-generation/tools/video-prepare-image.ts');

test('explicit task identifiers take precedence over envelope and trace IDs', () => {
  assert.equal(extractTaskId({ id: 'R', task_id: 'T' }), 'T');
  assert.equal(extractTaskId({ id: 'R', data: { taskId: 'T' } }), 'T');
  assert.equal(extractTaskId({ data: { output: { id: 'T' } } }), 'T');
  assert.equal(extractTaskId({ request_id: 'R', input: { id: 'asset' } }), undefined);
});

test('input or metadata URLs cannot stand in for a video result', () => {
  const url = 'https://mock.invalid/signed?token=1';
  assert.equal(extractVideoUrl({ input: { url, video_url: url }, metadata: { url }, help: url }), undefined);
  assert.equal(extractVideoUrl({ result: { url: 'https://mock.invalid/poster.jpg' } }), undefined);
  assert.equal(extractVideoUrl({ input: { url: url + 'bad' }, content: { video_url: url } }), url);
  assert.equal(extractVideoUrl({ artifacts: [{ type: 'audio', url: url + 'bad' }, { type: 'video', content_url: url }] }), url);
  assert.equal(extractVideoUrl({ data: { output: { url } } }), url);
});

test('interrupted preview resumes in its session with no second POST', async () => {
  const exec = { agent: { session: { id: 'first' } } };
  const tool = prepareImageTool({});
  const list = { operation: 'list_history' };
  await assert.rejects(tool.execute({ operation: 'create_image', prompt: 'desert', ratio: '3:4', seed: 0 }, exec), { taskId: 'T1' });
  assert.deepEqual((await tool.execute(list, exec)).versions, []);
  offline = false;
  const restarted = prepareImageTool({ imageModel: 'new' });
  const query = { taskId: 'T1' };
  const image = await restarted.execute(query, exec);
  assert.equal(image.model, 'test');
  assert.equal(image.quality, 'preview');
  assert.equal(image.ratio, '3:4');
  assert.equal(image.seed, 0);
  assert.match(restarted.output.render(query, image)[0].text, /1K预览/);
  await restarted.execute(query, exec);
  assert.deepEqual((await restarted.execute(list, exec)).versions.map(v => v.taskId), ['T1']);
  const other = await restarted.execute(query, { agent: { session: { id: 'other' } } });
  assert.equal(other.quality, undefined);
  assert.doesNotMatch(restarted.output.render(query, other)[0].text, /1K|2K|高清版/);
  assert.equal(requests.filter(([method]) => method === 'POST').length, 1);
  assert.ok(requests.slice(1).every(([, path]) => path.startsWith('/v1/tasks/T1')));
});

const { canvasSpec, IMAGE_RATIOS, imageSize } = await import('../src/businesses/image-spec.ts');

test('canvas accepts all 14 sizes, retains legacy defaults and rejects invalid values', () => {
  assert.equal(canvasSpec({}).size, '2048x2048');
  assert.equal(canvasSpec({ ratio: '16:9', quality: 'preview' }).size, '1424x800');
  assert.equal(canvasSpec({ ratio: '9:16', quality: 'high' }).size, '1584x2816');
  for (const ratio of IMAGE_RATIOS) {
    for (const quality of ['preview', 'high']) assert.equal(canvasSpec({ ratio, quality }).size, imageSize(ratio, quality));
  }
  assert.equal(canvasSpec({ ratio: 'bad' }), undefined);
  assert.equal(canvasSpec({ quality: 'invalid' }), undefined);
});

test('HD reuses the selected preview, including seed zero, and rejects overrides', async () => {
  offline = false;
  const exec = { agent: { session: { id: 'upgrade' } } };
  const tool = prepareImageTool({});
  const preview = await tool.execute({ operation:'create_image', prompt:'beach', ratio:'3:4', seed:0 }, exec);
  const args = { operation:'generate_high', sourceTaskId:preview.taskId };
  const before = bodies.length;
  await assert.rejects(tool.execute({ ...args, seed:42 }, exec), {code:'TOOL_INPUT_INVALID'});
  await assert.rejects(tool.execute(args, {agent:{session:{id:'other'}}}), {code:'TOOL_INPUT_INVALID'});
  const hd = await prepareImageTool({imageModel:'new'}).execute(args, exec);
  assert.equal(bodies.length, before + 1);
  assert.deepEqual(bodies.at(-1), {...bodies.at(-2), size:'1776x2368'});
  assert.equal(hd.quality, 'high');
  assert.match(tool.output.render(args, hd)[0].text, /2K高清/);
  await assert.rejects(tool.execute({...args,sourceTaskId:hd.taskId}, exec), {code:'TOOL_INPUT_INVALID'});
});

test('external edits require the same reference for HD', async () => {
  offline = false;
  const exec = { agent: { session: { id: 'edit' } } };
  const tool = prepareImageTool({});
  const image = 'https://mock.invalid/source.jpg';
  const preview = await tool.execute({ operation:'edit_image', prompt:'summer', ratio:'1:1', image }, exec);
  const args = { operation:'generate_high', sourceTaskId:preview.taskId };
  const before = bodies.length;
  await assert.rejects(tool.execute(args, exec), {code:'TOOL_INPUT_INVALID'});
  await assert.rejects(tool.execute({...args,image:image+'2'}, exec), {code:'TOOL_INPUT_INVALID'});
  await tool.execute({...args,image}, exec);
  assert.equal(bodies.length, before+1);
  assert.deepEqual(bodies.at(-1).image,[image]);
});

test('transient poll and delayed artifacts retry only reads', async t => {
  offline = false;
  const before = bodies.length;
  delays.length = 0;
  const failures = [{status:429}, {status:503}, {code:'provider_network_error'}];
  let empty = true;
  t.after(() => { simulate = undefined; });
  simulate = (path, options) => {
    if (options.method === 'POST') return;
    if (failures.length) throw failures.shift();
    if (path.endsWith('/artifacts') && empty) { empty = false; return {artifacts:[]}; }
  };
  const result = await prepareImageTool({}).execute({operation:'create_image', prompt:'oasis', ratio:'9:16'}, {});
  assert.ok(result.imageUrl);
  assert.equal(bodies.length, before+1);
  assert.deepEqual(delays, [1000,2000,4000,1000]);
});

test('retry limit, cancellation and non-retryable errors retain original task', async t => {
  const tool = prepareImageTool({});
  t.after(() => { simulate = undefined; });
  const args = {taskId:'original'};
  delays.length = 0;
  simulate = () => { throw {status:503}; };
  await assert.rejects(tool.execute(args, {}), {taskId:'original'});
  assert.equal(delays.length, 3);
  simulate = () => { throw {status:403}; };
  await assert.rejects(tool.execute(args, {}), {status:403});
  await assert.rejects(tool.execute(args, {signal:AbortSignal.abort()}), {code:'ABORTED',taskId:'original'});
  assert.equal(delays.length, 3);
});

test('HD preflight requires billing confirmation and rejects mixed queries without submitting', async () => {
  const { preflightGate } = await import('../src/businesses/video-generation/workflow/approval.ts');
  offline = false;
  const exec = { name:'video_prepare_image', agent:{session:{id:'billing'}} };
  const preview = await prepareImageTool({}).execute({ operation:'create_image', prompt:'trees', ratio:'9:16' }, exec);
  const before = requests.length;
  const args = {operation:'generate_high',sourceTaskId:preview.taskId};
  const gate = (policy, input) => preflightGate({get:()=>({config:{policy}})}, {}, {...exec,arguments:input});
  const result = await gate('ask', args);
  assert.equal(result.kind, 'ask');
  assert.match(result.reason, /2K.*9:16.*单独计费/);
  assert.equal((await gate('never', args)).kind, 'deny');
  assert.equal((await gate('ask', {...args,taskId:'other'})).kind, 'deny');
  assert.equal((await gate('ask', {...args,sourceTaskId:'unknown'})).kind, 'deny');
  assert.equal(requests.length, before);
});

function mockHost(failGate = false) {
  const routes = new Set();
  const registered = new Map();
  const hooks = new Set();
  const disposers = [];
  const defer = fn => { if (typeof fn === 'function') disposers.push(fn); };
  const ctx = {
    get: () => ({config:{policy:'ask'}}),
    workingDirectory: { ensure: async () => root },
    webServer: { register({path}) {
      assert.ok(!routes.has(path));
      routes.add(path);
      return () => routes.delete(path);
    } },
    inject: (_, fn) => fn(ctx),
    on(event, fn) {
      assert.equal(event, 'tools/pre-execute');
      if (failGate) throw Error('unavailable');
      hooks.add(fn);
      return () => hooks.delete(fn);
    },
  };
  const tools = {
    register(owner, tool) {
      assert.ok(!registered.has(tool.name));
      registered.set(tool.name, {owner, tool});
      defer(() => registered.delete(tool.name));
    },
    owner: name => registered.get(name)?.owner,
    allowed: (owner, exec) => exec.access?.includes(owner),
    denialReason: () => 'wrong agent',
  };
  return {
    runtime: {ctx, tools, config:{}, defer}, hooks, routes, registered,
    dispose: () => { while (disposers.length) disposers.pop()(); },
  };
}

test('independent image registration shares one guard and releases all host resources', async t => {
  const { imageBusiness } = await import('../src/businesses/image-generation/index.ts');
  const { mediaRuntime } = await import('../src/businesses/media/runtime.ts');
  const host = mockHost();
  t.after(host.dispose);
  imageBusiness.apply(host.runtime);
  const service = mediaRuntime(host.runtime);
  const name = 'video_prepare_image';
  assert.equal(host.registered.get(name).owner, 'image');
  assert.equal(host.routes.size, 3);
  assert.equal(service.deps.workdir, host.runtime.ctx.workingDirectory);
  const [preflight] = host.hooks;
  const next = async () => ({kind:'allow'});
  const exec = {name, access:['image'], arguments:{operation:'create_image',ratio:'1:1',prompt:'demo'}};
  assert.equal((await preflight(exec, next)).kind, 'ask');
  assert.equal((await preflight({...exec,access:[]}, next)).kind, 'deny');
  service.setVideoGuard(async (call, owner, dispatch) => call.blocked
    ? {kind:'deny',reason:'review'} : owner === 'image' ? dispatch() : {kind:'ask',reason:'video'});
  service.register('video', {name:'video_generate',execute:async()=>({}),output:{}});
  assert.equal(host.hooks.size, 1);
  assert.equal((await preflight({...exec,blocked:true}, next)).reason, 'review');
  assert.equal((await preflight(exec, next)).kind, 'ask');
  assert.equal((await preflight({name:'video_generate',access:['video']}, next)).reason, 'video');
  const {tool} = host.registered.get(name);
  assert.deepEqual(await tool.execute({operation:'list_history'}, {agent:{session:{id:'clean'}}}), {versions:[]});
  host.dispose();
  assert.equal(service.deps.workdir, undefined);
  assert.equal(host.routes.size + host.registered.size + host.hooks.size, 0);
  await assert.rejects(tool.execute(exec.arguments, exec), /确认服务未就绪/);
});

test('failed approval installation blocks paid tools even when another host is ready', async t => {
  const { imageBusiness } = await import('../src/businesses/image-generation/index.ts');
  const good = mockHost();
  const bad = mockHost(true);
  t.after(good.dispose);
  t.after(bad.dispose);
  imageBusiness.apply(good.runtime);
  imageBusiness.apply(bad.runtime);
  const before = requests.length;
  const {tool} = bad.registered.get('video_prepare_image');
  await assert.rejects(tool.execute({operation:'create_image',ratio:'1:1',prompt:'demo'}, {}), /确认服务未就绪/);
  assert.equal(requests.length, before);
});

test('legacy imports and new media services resolve to identical functions', async () => {
  const legacy = await import('../src/businesses/video-generation/providers/submissions.ts');
  const shared = await import('../src/businesses/media/providers/submissions.ts');
  assert.equal(legacy.guardedSubmit, shared.guardedSubmit);
  const current = await import('../src/businesses/image-generation/tools/prepare-image.ts');
  assert.equal(prepareImageTool, current.prepareImageTool);
});
