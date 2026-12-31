/** providers/response：从宿主入口拆出的独立职责模块。 */
import { IMAGE_KEY_TOKENS, IMAGE_EXTENSIONS, VIDEO_URL_KEYS, GENERIC_URL_KEYS } from '../config.js';

/* ---------------- 响应解析：兼容中转站的不同响应形状 ---------------- */

export function findKey(payload, keys, depth = Infinity) {
  if (payload && typeof payload === 'object') {
    if (!Array.isArray(payload)) {
      for (const key of keys) {
        const value = payload[key];
        if (value !== undefined && value !== null && value !== '') return value;
      }
    }
    if (depth <= 0) return undefined;
    for (const value of Array.isArray(payload) ? payload : Object.values(payload)) {
      const found = findKey(value, keys, depth - 1);
      if (found !== undefined && found !== null && found !== '') return found;
    }
  }
  return undefined;
}

function collectUrls(payload, path = [], found = [], videoOnly = false) {
  if (typeof payload === 'string') {
    if (/^https?:\/\//i.test(payload)) found.push([path, payload]);
  } else if (Array.isArray(payload)) {
    for (const item of payload) collectUrls(item, path, found, videoOnly);
  } else if (payload && typeof payload === 'object') {
    if (videoOnly && /^(image|audio|text|subtitle|thumbnail)(?:$|[/_-])/i.test(String(payload.type ?? payload.mime_type ?? ''))) return found;
    for (const [key, value] of Object.entries(payload)) {
      collectUrls(value, [...path, key], found, videoOnly);
    }
  }
  return found;
}

function isImageKey(key) {
  const lowered = String(key || '').toLowerCase();
  return IMAGE_KEY_TOKENS.some((token) => lowered.includes(token));
}

function looksLikeImageUrl(url) {
  return IMAGE_EXTENSIONS.some((ext) => url.split('?')[0].toLowerCase().endsWith(ext));
}

function taskEnvelopes(payload) {
  // Prefer explicit task fields even inside a provider envelope. Request IDs identify traces.
  const envelopes = [payload];
  for (let depth = 0, level = [payload]; depth < 4; depth++) {
    level = level.flatMap(item => ['data', 'output', 'result', 'task']
      .flatMap(key => item?.[key] ?? []).filter(value => value && typeof value === 'object'));
    envelopes.push(...level);
  }
  return envelopes;
}

/** A lookup must not link the first matching ID if another envelope contradicts it.
 * Explicit task fields take precedence over generic request/trace IDs. */
export function matchesTaskLookup(payload, expected: string) {
  const envelopes = taskEnvelopes(payload);
  const explicit = envelopes.flatMap(item => [item?.task_id, item?.taskId]).filter(id => id != null);
  const ids = explicit.length ? explicit : envelopes.map(item => item?.id).filter(id => id != null);
  if (!ids.length) return Boolean(extractStatus(payload));
  return ids.every(id => (typeof id === 'string' || Number.isSafeInteger(id)) && String(id).trim() === expected);
}

export function extractTaskId(payload) {
  const envelopes = taskEnvelopes(payload);
  for (const keys of [['task_id', 'taskId'], ['id']]) {
    for (const item of envelopes) {
      for (const key of keys) {
        const value = item?.[key];
        if (typeof value === 'string' && value.trim()) return value.trim();
      }
    }
  }
  return undefined;
}

const outputContainers = new Set(['data', 'output', 'outputs', 'result', 'results', 'content',
  'video', 'videos', 'artifacts', 'artifact', 'file', 'files', 'task', 'response']);

export function extractVideoUrl(payload) {
  const candidates = collectUrls(payload, [], [], true).filter(([path, url]) => {
    if (!path.length || looksLikeImageUrl(url) || path.some(isImageKey)) return false;
    // Never promote input references or unrelated metadata to a completed video.
    return path.slice(0, -1).every(key => outputContainers.has(String(key).toLowerCase()));
  });
  if (!candidates.length) return undefined;
  for (const wanted of VIDEO_URL_KEYS) {
    for (const [path, url] of candidates) {
      if (path.length && String(path.at(-1)).toLowerCase() === wanted) return url;
    }
  }
  for (const [path, url] of candidates) {
    const key = String(path.at(-1)).toLowerCase();
    if (GENERIC_URL_KEYS.has(key) || (key === 'content_url' && path.length > 1)) return url;
  }
  return undefined;
}

export function extractImageUrl(payload) {
  const found = collectUrls(payload).find(
    ([path, url]) => looksLikeImageUrl(url) || path.some(isImageKey),
  );
  return found?.[1];
}

export function extractStatus(payload) {
  const value = findKey(payload, ['status', 'state', 'task_status']);
  return typeof value === 'string' ? value.toLowerCase() : undefined;
}
