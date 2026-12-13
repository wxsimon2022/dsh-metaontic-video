import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { api } from './module-test-api.mjs';

test('film workflow local logs retain allowlisted validation coordinates without creative text', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'film-diagnostics-'));
  const previousHome = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  try {
    const failure = Object.assign(Error('ARTIFACT_VALIDATION_FAILED: private user prompt'), {
      diagnosticField: 'shots[2].costume_ids',
      diagnosticReason: 'COSTUME_CHARACTER_MISMATCH',
    });
    const tool = api.withFilmDiagnostics({
      execute: async () => { throw failure; },
    });
    await assert.rejects(tool.execute({ action: 'submit', stage: 'shots', projectId: 'project-id' }, {}), error => error === failure);

    const [day] = await readdir(path.join(home, 'logs', 'metaontic-video'));
    const log = await readFile(path.join(home, 'logs', 'metaontic-video', day, 'requests.jsonl'), 'utf8');
    const record = JSON.parse(log.trim().split('\n').at(-1));
    assert.equal(record.errorCode, 'ARTIFACT_VALIDATION_FAILED');
    assert.equal(record.diagnosticField, 'shots[2].costume_ids');
    assert.equal(record.diagnosticReason, 'COSTUME_CHARACTER_MISMATCH');
    assert.doesNotMatch(log, /private user prompt/);
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousHome;
    await rm(home, { recursive: true, force: true });
  }
});

test('local diagnostic log drops unapproved field paths and free-form reasons', () => {
  const record = api.sanitizeLogRecord({
    diagnosticField: 'shots.private_user_text',
    diagnosticReason: 'private user prompt with details',
  });
  assert.deepEqual(record, {});
});
