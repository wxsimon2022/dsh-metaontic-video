/** providers/connection：从宿主入口拆出的独立职责模块。 */
import { RELAY_PRESET, ref, envValue } from '../config.js';
import { IMAGE_MODEL, TEXT_MODEL, normalizeTextModel, resolveImageModel } from '../connection-defaults.js';
import { VOLCENGINE } from '../../../shared/constants/plugin.js';

export function relayPreset() {
  // 只走 New API 中转站，路径/模型都取这一份预设。
  return RELAY_PRESET;
}

export function isVolcengine(config) {
  return ref(config, 'connectionMode', 'metaontic') === 'volcengine';
}

export function isMetaontic(config) {
  return ref(config, 'connectionMode', 'metaontic') === 'metaontic';
}

export function isManualKey(config) {
  return isVolcengine(config) || isMetaontic(config);
}

export function connectionLabel(config) {
  return isMetaontic(config) ? 'MetaOntic AI' : '火山引擎';
}

// Accept a pasted Authorization header without sending a duplicate Bearer prefix.
export function normalizeCredential(raw:unknown) {
  const value=String(raw??'').trim();
  const token=value.replace(/^(?:authorization:[ \t]*)?bearer(?:[ \t]+|$)/i,'');
  return /\s|^authorization:|^bearer$/i.test(token) ? '' : token;
}

export function resolveApiKey(config) {
  if (isMetaontic(config)) return normalizeCredential(ref(config, 'metaonticApiKey', ''));
  if (isVolcengine(config)) return normalizeCredential(ref(config, 'volcengineApiKey', ''));
  throw Object.assign(new Error('请在设置页选择 MetaOntic AI 或火山引擎直连并保存配置。'), {
    code: 'CONFIG_MISSING', missingField: 'connectionMode',
  });
}

export function resolveBaseUrl(config) {
  if (isVolcengine(config)) return VOLCENGINE.baseUrl;
  const preset = relayPreset();
  return (String(ref(config, 'baseUrl', '')).trim() || envValue(preset.baseEnv) || preset.baseUrl)
    .replace(/\/+$/, '');
}

export function resolveSubmitPath(config) {
  if (isVolcengine(config)) return VOLCENGINE.submitPath;
  return String(ref(config, 'submitPath', '')).trim() || relayPreset().submitPath;
}

export function resolveQueryPath(config, taskId) {
  if (isVolcengine(config)) return VOLCENGINE.queryPath.replace('{task_id}', encodeURIComponent(taskId));
  const path = String(ref(config, 'queryPath', '')).trim() || relayPreset().queryPath;
  return path.replace('{task_id}', encodeURIComponent(taskId));
}

export function resolveModel(config) {
  const preset = relayPreset();
  return String(ref(config, 'model', '')).trim() || envValue(preset.modelEnv) || preset.model;
}

/** seedance 2.5 的延长走 omni 参考模式，需要固定 ratio 与任务类型。 */
/** 文本模型：设置页选的型号优先，其次环境变量，最后内置默认值；
 *  和图片模型一样按在售候选归一（下线型号读到就换默认值），不留空着调用。 */
export function resolveTextModel(config) {
  const preset = relayPreset();
  const model = String(ref(config, 'textModel', '')).trim() || envValue(preset.textModelEnv) || TEXT_MODEL;
  return normalizeTextModel(model);
}

export function isOmniExtendModel(model) {
  const lowered = String(model).toLowerCase();
  return lowered.includes('seedance-2-5') || lowered.includes('seedance-2.5');
}

export function parseExtraParams(config) {
  const raw = String(ref(config, 'extraParams', '')).trim();
  if (!raw) return {};
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    throw Object.assign(new Error('配置 extraParams 不是合法 JSON 对象字符串。'), {
      code: 'TOOL_INPUT_INVALID', diagnosticField: 'extraParams',
    });
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw Object.assign(new Error('配置 extraParams 必须是 JSON 对象。'), {
      code: 'TOOL_INPUT_INVALID', diagnosticField: 'extraParams',
    });
  }
  return value;
}

export function assertConfigured(config, apiKey) {
  if (isMetaontic(config)) {
    if (!apiKey) throw Object.assign(new Error('请在 MetaOntic AI 模式中配置 API密钥。打开插件设置，填写并保存共用密钥；使用独立密钥时请核对对应模型配置。未发送请求。'), { code:'CONFIG_MISSING', missingField:'metaonticApiKey' });
    return;
  }
  if (isVolcengine(config)) {
    if (!apiKey) throw Object.assign(new Error('请在火山引擎直连模式中配置火山 API密钥。'), {
      code: 'CONFIG_MISSING', missingField: 'volcengineApiKey',
    });
    return;
  }
  throw Object.assign(new Error('请在设置页选择接入方式并保存配置。'), {
    code: 'CONFIG_MISSING', missingField: 'connectionMode',
  });
}

/** 一次调用固定连接和模型；引用更新只影响下一次调用，密钥不写进断点。 */
export function snapshotConfig(config) {
  if (!isManualKey(config)) throw Object.assign(new Error('请在设置页选择有效接入方式并保存。'), {
    code: 'CONFIG_MISSING', missingField: 'connectionMode',
  });
  const snapshot: Record<string, any> = {};
  for (const key of Object.keys(config || {})) snapshot[key] = ref(config, key, undefined);
  snapshot.connectionMode = isVolcengine(config) ? 'volcengine' : 'metaontic';
  snapshot.baseUrl = resolveBaseUrl(config);
  snapshot.model = resolveModel(config);
  snapshot.imageModel = resolveImageModel(ref(config, 'imageModel', IMAGE_MODEL));
  snapshot.textModel = resolveTextModel(config);
  snapshot.submitPath = resolveSubmitPath(config);
  snapshot.queryPath = isVolcengine(config) ? '/api/v3/contents/generations/tasks/{task_id}' : String(ref(config, 'queryPath', '')).trim() || relayPreset().queryPath;
  return Object.freeze(snapshot);
}

/** 文本模型这次调用实际用哪把密钥：共用时就是视频密钥，关了共用就用文本模型自己的那把（没填返回空）。 */
export function resolveTextApiKey(config) {
  if (!isMetaontic(config) || ref(config, 'imageUseVideoKey', true) !== false) return resolveApiKey(config);
  return normalizeCredential(ref(config, 'textApiKey', ''));
}

/** 文本模型沿用当前地址；关了共用密钥时用文本模型自己的 API密钥，没填就停下来让用户补。 */
export function textConfig(config) {
  const snapshot = snapshotConfig(config);
  if (!isMetaontic(snapshot) || ref(snapshot, 'imageUseVideoKey', true) !== false) return snapshot;
  const key = normalizeCredential(ref(snapshot, 'textApiKey', ''));
  if (!key) throw Object.assign(new Error('已关闭模型共用 API密钥，请单独填写文本模型 API密钥。'), { code: 'CONFIG_MISSING', missingField: 'textApiKey' });
  return Object.freeze({ ...snapshot, metaonticApiKey: key });
}

/** 图片沿用当前地址，独立 API密钥仅替换本次图片连接快照。 */
export function imageConfig(config) {
  const snapshot = snapshotConfig(config);
  if (!isMetaontic(snapshot) || ref(snapshot, 'imageUseVideoKey', true) !== false) return snapshot;
  const key = normalizeCredential(ref(snapshot, 'imageApiKey', ''));
  if (!key) throw Object.assign(new Error('已关闭图片与视频共用 API密钥，请单独填写图片模型 API密钥。'), { code: 'CONFIG_MISSING', missingField: 'imageApiKey' });
  return Object.freeze({ ...snapshot, [isMetaontic(snapshot) ? 'metaonticApiKey' : 'apiKey']: key });
}
