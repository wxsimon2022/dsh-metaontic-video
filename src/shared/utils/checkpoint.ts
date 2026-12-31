import { randomUUID } from 'node:crypto';
import { link, rm, writeFile } from 'node:fs/promises';
import { publishFile } from './atomic-rename.js';

/** Publish complete JSON only. Initial claims must never replace another owner. */
export async function saveCheckpoint(file: string, run: object, mode: 'create' | 'replace' = 'replace') {
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temp, JSON.stringify(run), { flag:'wx', mode:0o600 });
    if (mode === 'create') await link(temp, file);
    else await publishFile(temp, file);
  } finally {
    await rm(temp, {force:true}).catch(() => { /* Preserve the original write failure. */ });
  }
}
