import assert from 'node:assert/strict';
import { test } from 'node:test';
import { api } from './module-test-api.mjs';

const id = '42acda42-69d1-49d9-b60a-955ba8da12b4';

test('recent video workflow failures report only safe validation and compiled-plan field diagnostics', async () => {
  const events = [];
  const reporter = api.createAnalyticsReporter({}, {
    claimRegistration: async () => true,
    enabled: () => true,
    identity: async () => id,
    delayMs: 100000,
    timeoutMs: 1000,
    started: new Set(),
    device: () => ({ arch: 'arm64', osRelease: '25.1.0', memoryGb: 16, harnessVersion: '0.2.0' }),
    request: async (_url, options) => { events.push(...JSON.parse(options.body).events); return { ok: true }; },
  });
  const failures = [
    Object.assign(Error('ARTIFACT_VALIDATION_FAILED: shots：COSTUME_CHARACTER_MISMATCH: 内部人物名不应上报'), {
      code: 'ARTIFACT_VALIDATION_FAILED', diagnosticField: 'shots.costume_ids', diagnosticReason: 'COSTUME_CHARACTER_MISMATCH',
    }),
    Object.assign(Error('COMPILED_PLAN_MISMATCH: prompt、ratio 和清晰度参数不一致；这是私密创作内容'), {
      code: 'COMPILED_PLAN_MISMATCH', diagnosticFields: ['prompt', 'ratio', 'resolution', 'private-field'],
    }),
  ];
  try {
    for (const error of failures) {
      const tool = api.withUsageAnalytics({ name: 'video_project', execute: async () => { throw error; } }, reporter);
      await assert.rejects(tool.execute({ action: 'review' }, {}), actual => actual === error);
    }
    await reporter.flush();
    await reporter.flush();
    const rows = events.filter(event => event.errorDetail);
    assert.deepEqual(rows.map(row => row.errorDetail).sort(), [
      'COMPILED_PLAN_MISMATCH: action=review field=prompt.ratio.resolution',
      'ARTIFACT_VALIDATION_FAILED: action=review field=shots.costume_ids reason=COSTUME_CHARACTER_MISMATCH',
    ].sort());
    assert.equal(rows.find(row => row.errorCode === 'COMPILED_PLAN_MISMATCH')?.errorCategory, 'conflict');
    assert.equal(rows.find(row => row.errorCode === 'ARTIFACT_VALIDATION_FAILED')?.errorCategory, 'validation');
    assert.doesNotMatch(JSON.stringify(events), /内部人物名|私密创作内容|private-field/);
  } finally {
    reporter.dispose();
  }
});

test('compiled-plan mismatch identifies only the changed allowlisted parameter names', () => {
  const specification = { prompt: 'private story text', duration: 100, ratio: '16:9', resolution: '720p' };
  const project = { id: 'video-project-id', filmSource: { revision: 4, plan_digest: api.productionDigest(specification) } };
  const source = { revision: 4, production: { videoProjectId: project.id, source_revision: 4, specification } };
  assert.throws(() => api.assertCompiledProduction(project, source, { ...specification, ratio: '9:16' }), error => {
    assert.equal(error.code, 'COMPILED_PLAN_MISMATCH');
    assert.deepEqual(error.diagnosticFields, ['ratio']);
    assert.doesNotMatch(error.message, /private story text/);
    return true;
  });
});
