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
const mocks = {
  'config.js': {
    ref: (config, key, fallback) => config[key] ?? fallback,
    FAILED_STATES: new Set(['failed']), SUCCESS_STATES: new Set(['success']),
    VIDEO_URL_KEYS: ['video_url', 'download_url'], GENERIC_URL_KEYS: new Set(['url', 'output', 'video', 'file']),
    IMAGE_KEY_TOKENS: ['image', 'cover', 'preview'], IMAGE_EXTENSIONS: ['.jpg', '.png'],
  },
  'connection.js': {
    imageConfig: config => config, assertConfigured() {}, isVolcengine: () => false,
    resolveBaseUrl: () => 'https://mock.invalid', resolveApiKey: () => 'mock',
  },
  'connection-defaults.js': { IMAGE_MODEL: 'test', SEEDREAM_MODELS: ['test', 'new'] },
  'plugin.js': { DATA_DIR: 'mock' },
  'index.js': { dshHome: () => root },
  'references.js': { dshHome: () => root, resolveImageInput() {} },
  'results.js': { artifactLink: () => '' },
  'errors.js': { abortError: () => new Error('aborted') },
  'timing.js': { timedStage: (_, fn) => fn() },
  'transport.js': {
    sleep: () => { throw Error('Unexpected poll'); },
    async relayRequest(_, path, options = {}) {
      requests.push([options.method ?? 'GET', path]);
      if (options.method === 'POST') return { id: 'trace', data: { taskId: 'T1' } };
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
    if (!specifier.startsWith('.') || !context.parentURL?.includes('/video-generation/')) return next(specifier, context);
    const name = specifier.split('/').at(-1);
    if (!Object.hasOwn(mocks, name)) return next(specifier.replace(/\.js$/, '.ts'), context);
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
