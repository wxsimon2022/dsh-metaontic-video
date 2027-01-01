import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { publishFile as rename } from '../../../shared/utils/atomic-rename.js';
import path from 'node:path';
import { dshHome } from '../../../shared/paths/index.js';
import { DATA_DIR } from '../../../shared/constants/plugin.js';

const hashSession = (value: string) => createHash('sha256').update(value).digest('hex');

export function sessionOwner(exec) {
  const session = exec?.agent?.session;
  const id = session?.id || session?.header?.id;
  if (typeof id !== 'string' || !id) throw Object.assign(new Error('项目操作需要可识别的会话，尚未提交视频。'), { code: 'SESSION_REQUIRED' });
  return hashSession(id);
}

function projectFile(id) {
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw Object.assign(new Error('缺少有效 projectId，请先调用 video_project(action:prepare)。'), {
    code: 'INVALID_PROJECT_ID', diagnosticField: 'projectId',
  });
  return path.join(dshHome(), DATA_DIR, 'projects', `${id}.json`);
}
export async function readProject(id, exec) {
  const file = projectFile(id);
  const owner = sessionOwner(exec);
  const data = JSON.parse(await readFile(file, 'utf8').catch(error => {
    if (error?.code !== 'ENOENT') throw error;
    throw Object.assign(new Error('当前会话找不到该制作项目，请从原会话打开项目并核对 projectId。'), { code:'VIDEO_PROJECT_NOT_FOUND' });
  }));
  if (data.version !== 1 || data.owner !== owner) throw Object.assign(new Error('此项目不属于当前会话。'), {
    code: 'INVALID_PROJECT_ID', diagnosticField: 'projectId',
  });
  return data;
}
export async function writeProject(data) {
  const file = projectFile(data.id);
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${randomUUID()}.tmp`;
  try { await writeFile(temp, JSON.stringify(data), { mode: 0o600, flag: 'wx' }); await rename(temp, file); }
  finally { await rm(temp, { force: true }).catch(() => {}); }
}
