import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const { outputFiles } = await build({
  entryPoints: ['src/businesses/video-generation/providers/transport.ts'],
  bundle: true, platform: 'node', format: 'esm', write: false,
});
const { waitForCompletion } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
const config = { maxWaitMs: 40, pollIntervalMs: 200 };

test('poll interval longer than the remaining budget does not start another query', async t => {
  let queries = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    queries++;
    return Response.json({ status: 'running' });
  });
  assert.deepEqual(await waitForCompletion(config, 'original-task', undefined), {
    taskId: 'original-task', status: 'timeout',
  });
  assert.equal(queries, 1);
});

test('the wait budget bounds an in-flight query and preserves the original task ID', async t => {
  t.mock.method(globalThis, 'fetch', async (_url, { signal }) => {
    await new Promise((resolve, reject) => {
      const fallback = setTimeout(() => resolve(), 200);
      signal.addEventListener('abort', () => {
        clearTimeout(fallback);
        reject(signal.reason);
      }, { once: true });
    });
    assert.fail('query did not receive the wait deadline');
  });
  assert.deepEqual(await waitForCompletion(config, 'original-task', undefined), {
    taskId: 'original-task', status: 'timeout',
  });
});

test('user cancellation is distinct from expiry of the polling budget', async t => {
  const controller = new AbortController();
  t.mock.method(globalThis, 'fetch', async (_url, { signal }) => {
    controller.abort();
    throw signal.reason;
  });
  await assert.rejects(waitForCompletion(config, 'original-task', controller.signal), { code: 'ABORTED' });
});

test('a query authentication error keeps the original task in unknown state', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json(
    { error: { message: 'Invalid key' } }, { status: 401 }));
  const result = await waitForCompletion({ ...config, maxWaitMs: 1000, pollErrorRetries: 1 },
    'original-task', undefined);
  assert.equal(result.taskId, 'original-task');
  assert.equal(result.status, 'unknown');
  assert.equal(result.errorCode, 'provider_auth');
});

test('a successful provider response without a video remains queryable', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ status: 'succeeded' }));
  const result = await waitForCompletion({ ...config, maxWaitMs: 1000 }, 'original-task', undefined);
  assert.equal(result.taskId, 'original-task');
  assert.equal(result.status, 'unknown');
  assert.equal(result.errorCode, 'provider_bad_response');
});

test('401/403 stop polling immediately with the original ID even with a retry budget',async t=>{
  let status=401;
  const calls=t.mock.method(globalThis,'fetch',async()=>Response.json({error:{message:'denied'}},{status}));
  for(status of [401,403]){
    const before=calls.mock.callCount();
    const result=await waitForCompletion({maxWaitMs:5000,pollIntervalMs:10,pollErrorRetries:5},'saved-task',undefined);
    assert.equal(calls.mock.callCount()-before,1);
    assert.equal(result.status,'unknown');
    assert.equal(result.errorCode,'provider_auth');
    assert.equal(result.taskId,'saved-task');
  }
});
