import { createHash } from 'node:crypto';
import { resolveImageInput, imageTargetSize } from '../media/references.js';
import { ref } from '../config.js';
import { isVolcengine } from '../providers/connection.js';
import { readPauseFile, resumeDirOf } from './resume.js';
import { recoveryOnly, rebuildFailedStep } from './recovery.js';
import { shotMaterials } from './shot-materials.js';

// Bind a host confirmation to the exact checkpoint and local image bytes.
// Never persist inline data, credentials or the session identifier.
const pending = new Map<string, string>();
const digest = value => createHash('sha256').update(value).digest('hex');
function key(exec, tool) {
  const session = exec?.agent?.session;
  return exec?.callId && JSON.stringify([session?.id || session?.header?.id, tool, exec.callId]);
}

export async function confirmationDigest(config, args, fingerprint, signal, saved) {
  const hash = createHash('sha256').update(fingerprint).update(JSON.stringify([args.projectId, args.resume, saved]));
  const operation = saved?.operationState?.[saved.done || 0];
  const rebuild = rebuildFailedStep(operation, saved?.pendingTask);
  if (args.cumulativePreview || recoveryOnly(saved) || (operation?.originalBody && !rebuild))
    return hash.digest('hex');
  const merged = { ...saved?.options, ...args };
  const input = shotMaterials(merged, saved?.done || 0, saved?.plan?.length ?? merged.shotDurations?.length ?? 1);
  const size = imageTargetSize(input.ratio || ref(config, 'ratio', 'adaptive'));
  // A continuation uses the approved cached references even if their local originals were moved.
  const frozen = !rebuild && Array.isArray(saved?.characterReferences);
  if (frozen && saved.plan[saved.done]?.kind === 'extend') return hash.digest('hex');
  const sources = [input.firstFrameUrl, input.lastFrameUrl,
    frozen && input.characterReferenceImages === undefined ? [] : input.referenceImages,
    frozen ? [] : input.characterReferenceImages].flat();
  for (const source of new Set(sources)) {
    if (!source || (isVolcengine(config) && /^asset:\/\//.test(source))) continue;
    const image = await resolveImageInput(source, '参考图', size ? { size, config, signal } : null);
    hash.update(digest(image.url));
  }
  return hash.digest('hex');
}

export async function captureConfirmation(config, exec, args, fingerprint, saved) {
  const id = key(exec, exec.name);
  if (!id) return;
  const token = await confirmationDigest(config, args, fingerprint, exec.signal, saved);
  if (pending.size >= 512) pending.delete(pending.keys().next().value);
  pending.set(id, token);
}

export async function verifyConfirmation(config, exec, name, args, fingerprint) {
  const id = key(exec, name);
  if (!id || !pending.has(id)) return; // Legacy hosts still require project and segment approval.
  const dir = resumeDirOf(args.resume);
  const saved = dir ? await readPauseFile(dir) : undefined;
  const token = await confirmationDigest(config, args, fingerprint, exec.signal, saved);
  if (pending.get(id) !== token)
    throw Object.assign(new Error('费用确认后制作参数、素材或任务进度已变化，请重新核对并确认。'), {code:'VIDEO_PLAN_CHANGED'});
  pending.delete(id);
}
