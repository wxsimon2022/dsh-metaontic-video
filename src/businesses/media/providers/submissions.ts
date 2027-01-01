/** 提交前写入防重记录；未知结果不重发。只承诺本机防重，不假设上游支持幂等。 */
import { acquireFileLock } from '../../../shared/utils/file-lock.js';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, readdir } from 'node:fs/promises';
import { saveCheckpoint } from '../../../shared/utils/checkpoint.js';
import { dshHome } from '../../../shared/paths/index.js';
import { DATA_DIR } from '../../../shared/constants/plugin.js';
import { imageConfig, resolveApiKey, resolveBaseUrl, isVolcengine } from './connection.js';
import { relayRequest } from './transport.js';
import { extractTaskId, matchesTaskLookup } from './response.js';
import { abortError } from '../utils/errors.js';

const hash = (value) => createHash('sha256').update(value).digest('hex');
export function submissionIdentity(config) {
  return hash(JSON.stringify([isVolcengine(config) ? 'volcengine' : 'metaontic', resolveBaseUrl(config), hash(resolveApiKey(config))]));
}
export function submissionRecordId(config, requestPath, body) {
  return hash(JSON.stringify([submissionIdentity(config), requestPath, body]));
}
function directory() { return path.join(dshHome(), 'state', DATA_DIR, 'submissions'); }
// This bounded index is only a hint. Always re-read the record under its lock.
const recentTasks = new Map<string, string>();
function taskKey(identity: string, taskId: string) {
  return JSON.stringify([directory(), identity, taskId]);
}
function remember(record) {
  const key = taskKey(record.identity, record.taskId);
  if (recentTasks.size >= 1024) recentTasks.delete(recentTasks.keys().next().value);
  recentTasks.set(key, record.id);
}

async function lockSubmission(id: string) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw Object.assign(new Error('提交记录 ID 格式不正确。'), {
    code: 'TOOL_INPUT_INVALID', diagnosticField: 'submissionId',
  });
  try {
    return await acquireFileLock(path.join(directory(), id + '.lock'), { recoverDead: true });
  } catch (error) {
    if (error.code === 'EEXIST' || /^(LOCK_RECOVERY_UNSAFE|RECOVERY_LOCK_UNSAFE|PROJECT_LOCKED):/.test(error.message)) {
      throw blocked({ id });
    }
    throw error;
  }
}

function blocked(record, diagnosticReason?: string) {
  return Object.assign(new Error(`提交结果尚不确定，已阻止重复提交。记录 ID：${record.id}。请先在渠道记录中核对，再用 media_submission 关联原任务 ID，或在确认未创建后解锁；不要直接重新生成。`), {
    code: 'submission_unknown', submissionId: record.id, ...(diagnosticReason ? { diagnosticReason } : {}),
  });
}
export async function guardedSubmit(config, requestPath, body, signal, scope = '', refreshedImages?: string[]) {
  if (signal?.aborted) throw abortError();
  const identity = submissionIdentity(config);
  // scope 不参与文件名：同一请求即使另开调用，在未确认提交结果时也不能再提交。
  const id = submissionRecordId(config, requestPath, body);
  await mkdir(directory(), { recursive: true, mode: 0o700 });
  const file = path.join(directory(), `${id}.json`);
  const release = await lockSubmission(id);
  try {
    if (signal?.aborted) throw abortError();
    // Signed URLs may rotate. Lock and finish by the original references, only refresh the wire payload.
    const payload = refreshedImages ? {...body, image:refreshedImages} : body;
    return await submitLocked(config, requestPath, payload, signal, scope, id, file, identity);
  } finally { await release(); }
}
async function submitLocked(config, requestPath, body, signal, scope, id, file, identity) {
  const record: Record<string, any> = { id, identity, requestPath, scope, model: body?.model, status: 'submitting', createdAt: new Date().toISOString() };
  try { await saveCheckpoint(file, record, 'create'); }
  catch (error) {
    if (error?.code !== 'EEXIST') throw error;
    const old = await readSubmission(id);
    if (old.taskId && (old.scope ?? '') === scope) return { task_id: old.taskId, id: old.taskId };
    throw blocked(old);
  }
  try {
    const result = await relayRequest(config, requestPath, { method: 'POST', body, signal });
    const taskId = extractTaskId(result);
    if (!taskId) throw Object.assign(new Error('提交响应缺少任务 ID'), { code: 'MISSING_TASK_ID' });
    record.taskId = taskId; record.status = 'created';
    await saveCheckpoint(file, record); // 先持久化，再交回调用者写业务断点。
    remember(record);
    return result;
  } catch (error) {
    // 明确的参数、额度、鉴权和内容拒绝没有创建任务；5xx/超时/断网均按未知处理。
    if (error?.code === 'request_too_large') { await rm(file, { force: true }); throw error; }
    if (error?.status >= 400 && error.status < 500 && error.status !== 408) {
      await rm(file, { force: true }); throw error;
    }
    record.status = 'uncertain';
    await saveCheckpoint(file, record).catch(() => {});
    throw blocked(record, error?.code === 'MISSING_TASK_ID' ? 'MISSING_TASK_ID' : undefined);
  }
}
async function readableRecord(id: string) {
  try { return await readSubmission(id); }
  catch (error) {
    if (error.code === 'ENOENT' || error.recordStatus === 'damaged') return null;
    throw error;
  }
}
async function finishMatching(identity: string, taskId: string, id: string) {
  const matches = record => record?.status === 'created' && record.identity === identity && record.taskId === taskId;
  if (!matches(await readableRecord(id))) return false;
  let release;
  try { release = await lockSubmission(id); }
  catch (error) {
    // A concurrent owner must retain its claim. Cleanup never resubmits.
    if (error.code === 'submission_unknown') return false;
    throw error;
  }
  try {
    if (!matches(await readableRecord(id))) return false;
    await rm(path.join(directory(), id + '.json'));
    recentTasks.delete(taskKey(identity, taskId));
    return true;
  } finally { await release(); }
}
export async function finishSubmission(config, requestPath, body, taskId: string) {
  await finishMatching(submissionIdentity(config), taskId, submissionRecordId(config, requestPath, body));
}
export async function finishKnownTask(config, taskId) {
  const identity = submissionIdentity(config);
  const cached = recentTasks.get(taskKey(identity, taskId));
  if (cached && await finishMatching(identity, taskId, cached)) return;
  for (const name of await readdir(directory()).catch(error => { if (error.code === 'ENOENT') return []; throw error; })) {
    if (/^[a-f0-9]{64}\.json$/.test(name)) await finishMatching(identity, taskId, name.slice(0, -5));
  }
}
export async function readSubmission(id) {
  if (!/^[a-f0-9]{64}$/.test(String(id))) throw Object.assign(new Error('提交记录 ID 格式不正确。'), {
    code: 'TOOL_INPUT_INVALID', diagnosticField: 'submissionId',
  });
  const raw = await readFile(path.join(directory(), `${id}.json`), 'utf8');
  let record;
  try { record = JSON.parse(raw); } catch { /* Legacy records may be empty or truncated. */ }
  if (record?.id === id && typeof record.identity === 'string' && typeof record.requestPath === 'string' &&
      Number.isFinite(Date.parse(record.createdAt)) && ['submitting', 'uncertain', 'created'].includes(record.status) &&
      (record.status !== 'created' || typeof record.taskId === 'string' && record.taskId.length > 0)) return record;
  throw Object.assign(new Error(`提交记录损坏，已保留记录并阻止重复提交。记录 ID：${id}。请在原渠道核对任务；如找到任务 ID，可直接用 video_status 查询视频任务。`), {
    code: 'submission_unknown', submissionId: id, recordStatus: 'damaged',
  });
}
export async function reconcileSubmission(config, id, taskId, confirmedNotCreated) {
  const release = await lockSubmission(id);
  try { return await reconcileLocked(config, id, taskId, confirmedNotCreated); }
  finally { await release(); }
}
async function reconcileLocked(config, id, taskId, confirmedNotCreated) {
  const record = await readSubmission(id);
  if (/\/tasks\/doubao$/.test(record.requestPath)) config = imageConfig(config);
  if (record.identity !== submissionIdentity(config)) {
    throw Object.assign(new Error('请恢复原接入方式、地址和 API密钥后核对提交。'), { code: 'SUBMISSION_CONNECTION_MISMATCH' });
  }
  const file = path.join(directory(), `${id}.json`);
  // 防止运行中的提交被另一工具解锁；进程崩溃残留需等请求超时预算过去。
  if (record.status === 'submitting' && Date.now() - Date.parse(record.createdAt) < 150000) {
    throw Object.assign(new Error('原提交仍可能正在执行，请等待其返回后再核对。'), { code: 'SUBMISSION_IN_PROGRESS' });
  }
  if (taskId !== undefined) {
    if (typeof taskId !== 'string' || !taskId.trim() || confirmedNotCreated === true)
      throw Object.assign(new Error('请提供非空原任务 ID。确认未创建时请省略 taskId，不能同时关联与解锁。'), { code: 'TOOL_INPUT_INVALID', diagnosticField: 'taskId' });
    taskId = taskId.trim();
    if (record.taskId && record.taskId !== taskId)
      throw Object.assign(new Error('记录已关联其他任务 ID，请查询原任务，不能覆盖。'), { code: 'TOOL_INPUT_INVALID', diagnosticField: 'taskId' });
    const image = /\/tasks\/doubao$/.test(record.requestPath);
    const queryPath = image ? record.requestPath.replace(/\/doubao$/, '') + '/' + encodeURIComponent(taskId)
      : (await import('./connection.js')).resolveQueryPath(config, taskId);
    try {
      const result = await relayRequest(config, queryPath);
      if (!matchesTaskLookup(result, taskId)) {
        throw Object.assign(new Error('渠道没有返回可核实的原任务信息'), {code:'provider_bad_response'});
      }
    } catch (error) {
      error.requestPhase = 'query';
      error.message += '。原任务核对未成功，已保留防重记录。请核对渠道和原任务 ID，勿重复生成。';
      throw error;
    }
    record.taskId = taskId; record.status = 'created';
    await saveCheckpoint(file, record);
    remember(record);
    return { submissionId: id, taskId, status: 'linked' };
  }
  if (record.taskId) throw Object.assign(new Error('此记录已有明确任务 ID，请先查询原任务，不能按未创建解锁。'), {
    code: 'TOOL_INPUT_INVALID', diagnosticField: 'confirmedNotCreated',
  });
  if (confirmedNotCreated !== true) throw Object.assign(new Error('必须提供原任务 ID，或由用户在渠道侧核对并明确确认未创建。'), {
    code: 'TOOL_INPUT_INVALID', diagnosticField: 'taskId',
  });
  await rm(file);
  return { submissionId: id, status: 'unlocked', note: '仅解除本机防重，未提交新任务；下一次生成仍需费用确认。' };
}
