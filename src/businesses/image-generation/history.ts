import { createHash, randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { dshHome } from '../../shared/paths/index.js';
import { DATA_DIR } from '../../shared/constants/plugin.js';

const MAX_SESSION_IMAGE_VERSIONS = 100;
export type ImageVersionRecord = {
  taskId: string;
  failed?: boolean;
  connection?: string;
  parentTaskId?: string;
  imageUrl: string;
  localPath?: string;
  prompt: string;
  operation: string;
  ratio: string;
  quality: string;
  seed?: number;
  subjectKind?: string;
  referenceHash?: string;
  model: string;
  createdAt: string;
};
type ImageSessionHistory = { version: 1; images: ImageVersionRecord[] };
const imageHistoryLocks = new Map<string, Promise<void>>();

function sessionHistoryKey(exec: DshToolExec): string {
  const session = exec?.agent?.session;
  if (!session || typeof session !== 'object') return '';
  const value = session as { id?: unknown; header?: { id?: unknown } };
  const id = typeof value.id === 'string' ? value.id : typeof value.header?.id === 'string' ? value.header.id : '';
  return id.trim() ? createHash('sha256').update(id.trim()).digest('hex') : '';
}
function imageHistoryPath(key: string): string {
  return path.join(dshHome(), 'state', DATA_DIR, 'image-sessions', `${key}.json`);
}
function isImageVersion(value: unknown): value is ImageVersionRecord {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return (row.failed === undefined || typeof row.failed === 'boolean')
    && (row.connection === undefined || typeof row.connection === 'string')
    && typeof row.taskId === 'string' && typeof row.imageUrl === 'string' && typeof row.prompt === 'string'
    && typeof row.operation === 'string' && typeof row.ratio === 'string' && typeof row.quality === 'string'
    && typeof row.model === 'string' && typeof row.createdAt === 'string'
    && (row.seed === undefined || Number.isSafeInteger(row.seed))
    && (row.subjectKind === undefined || typeof row.subjectKind === 'string')
    && (row.parentTaskId === undefined || typeof row.parentTaskId === 'string')
    && (row.localPath === undefined || typeof row.localPath === 'string');
}
async function readImageHistory(key: string): Promise<ImageSessionHistory> {
  try {
    const raw = await readFile(imageHistoryPath(key), 'utf8');
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { throw Object.assign(new Error('本地图片版本记录格式损坏，已保留原文件并停止历史图片选择。'), { code: 'IMAGE_HISTORY_INVALID' }); }
    if (!parsed || typeof parsed !== 'object') throw Object.assign(new Error('本地图片版本记录格式无效，已保留原文件。'), { code: 'IMAGE_HISTORY_INVALID' });
    const record = parsed as { version?: unknown; images?: unknown };
    if (record.version !== 1 || !Array.isArray(record.images) || !record.images.every(isImageVersion)) {
      throw Object.assign(new Error('本地图片版本记录结构不受支持，已保留原文件。'), { code: 'IMAGE_HISTORY_INVALID' });
    }
    return { version: 1, images: record.images };
  } catch (error) {
    if (error?.code === 'ENOENT') return { version: 1, images: [] };
    throw error;
  }
}
async function withImageHistoryLock<T>(key: string, action: () => Promise<T>): Promise<T> {
  const previous = imageHistoryLocks.get(key) || Promise.resolve();
  let release = () => {};
  const current = new Promise<void>(resolve => { release = resolve; });
  imageHistoryLocks.set(key, current);
  await previous.catch(() => {});
  try { return await action(); }
  finally {
    release();
    if (imageHistoryLocks.get(key) === current) imageHistoryLocks.delete(key);
  }
}
async function writeImageHistory(key: string, images: ImageVersionRecord[]): Promise<void> {
  const file = imageHistoryPath(key);
  const directory = path.dirname(file);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    // Incomplete tasks must not displace successful versions.
    const pending = images.filter(item => !item.imageUrl).slice(-MAX_SESSION_IMAGE_VERSIONS);
    const completed = images.filter(item => item.imageUrl).slice(-MAX_SESSION_IMAGE_VERSIONS);
    await writeFile(temporary, JSON.stringify({ version: 1, images: [...completed, ...pending] }), { flag: 'wx', mode: 0o600 });
    await rename(temporary, file);
  } finally { await rm(temporary, { force: true }).catch(() => {}); }
}
export async function findImageVersion(exec: DshToolExec, taskId: string): Promise<ImageVersionRecord | undefined> {
  const key = sessionHistoryKey(exec);
  if (!key) throw Object.assign(new Error('当前对话没有可用的会话标识，无法选择历史图片版本。'), { code: 'TOOL_INPUT_INVALID' });
  const history = await readImageHistory(key);
  return history.images.find(item => item.taskId === taskId && Boolean(item.imageUrl));
}
export async function saveImageVersion(exec: DshToolExec, image: ImageVersionRecord): Promise<boolean> {
  const key = sessionHistoryKey(exec);
  if (!key) return false;
  await withImageHistoryLock(key, async () => {
    const history = await readImageHistory(key);
    // A repeated submission may refer to an already completed task.
    if (!image.imageUrl && history.images.some(item => item.taskId === image.taskId)) return;
    const images = history.images.filter(item => item.taskId !== image.taskId);
    images.push(image);
    await writeImageHistory(key, images);
  });
  return true;
}
export async function updateImageVersionResult(exec: DshToolExec, result: { taskId: string; imageUrl: string; localPath?: string }): Promise<ImageVersionRecord | undefined> {
  const key = sessionHistoryKey(exec);
  if (!key) return;
  return withImageHistoryLock(key, async () => {
    const history = await readImageHistory(key);
    const index = history.images.findIndex(item => item.taskId === result.taskId);
    if (index < 0) return;
    const current = history.images[index];
    history.images[index] = { ...current, failed:undefined, imageUrl: result.imageUrl || current.imageUrl, ...(result.localPath ? { localPath: result.localPath } : {}) };
    await writeImageHistory(key, history.images);
    return history.images[index];
  });
}
export async function findParentImageVersion(exec: DshToolExec, image: string): Promise<ImageVersionRecord | undefined> {
  const key = sessionHistoryKey(exec);
  if (!key) return undefined;
  const history = await readImageHistory(key);
  const value = image.trim().replace(/^@/, '');
  const resolvedPath = /^https?:\/\//i.test(value) || /^data:image\//i.test(value) ? '' : path.resolve(value);
  return [...history.images].reverse().find(item => item.imageUrl === value || Boolean(resolvedPath && item.localPath && path.resolve(item.localPath) === resolvedPath));
}

// Persist only a fingerprint of external reference data, never inline image bytes.
export function referenceHash(url?: string) {
  return url ? createHash('sha256').update(url).digest('hex') : undefined;
}

export async function listImageVersions(exec: DshToolExec) {
  const key = sessionHistoryKey(exec);
  if (!key) throw Object.assign(new Error('当前对话没有可用的会话标识，无法读取图片版本。'), { code: 'TOOL_INPUT_INVALID' });
  const history = await readImageHistory(key);
  return { versions: history.images.filter(item => item.imageUrl).slice(-20).reverse().map(item => ({
    taskId: item.taskId, ...(item.parentTaskId ? { parentTaskId: item.parentTaskId } : {}),
    promptExcerpt: item.prompt.slice(0, 180), ratio: item.ratio, model: item.model, createdAt: item.createdAt,
  })) };
}


// Active means a live worker is handling this task. An old checkpoint alone cannot establish that.
const activeImages = new Map<string,number>();
export function trackImageTask(exec:DshToolExec, taskId:string) {
  const id=sessionHistoryKey(exec)+':'+taskId;
  activeImages.set(id,(activeImages.get(id)||0)+1);
  return ()=>{
    const count=activeImages.get(id)||0;
    if (count<=1) activeImages.delete(id);
    else activeImages.set(id,count-1);
  };
}

export async function markImageFailed(exec:DshToolExec,taskId:string) {
  const key=sessionHistoryKey(exec);
  if (!key) return;
  await withImageHistoryLock(key,async()=>{
    const {images}=await readImageHistory(key);
    const row=images.find(item=>item.taskId===taskId);
    if (!row || row.imageUrl || row.failed) return;
    row.failed=true;
    await writeImageHistory(key,images);
  });
}

export async function sessionImageTasks(sessionId:string) {
  const key=sessionHistoryKey({agent:{session:{id:sessionId}}} as DshToolExec);
  const {images}=await readImageHistory(key);
  return images.map(image=>({...image,active:activeImages.has(key+':'+image.taskId)}));
}
