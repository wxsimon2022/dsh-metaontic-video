import { toolOutcome } from './outcomes.js';
import { diagnosticError, isStableErrorCode } from '../../shared/utils/timing.js';
/** 旁路匿名统计：调用方不等待网络；队列、超时、重试与退出均有界。 */
import { randomUUID, createHash } from 'node:crypto';
import { acquireFileLock } from '../../shared/utils/file-lock.js';
import { mkdir, readFile, writeFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { dshHome } from '../../shared/paths/index.js';
import { PLUGIN_BUILD_CHANNEL, PLUGIN_VERSION } from '../../shared/constants/version.js';
import { ref } from '../settings/value.js';
import { ANALYTICS_URL, DATA_DIR, PLUGIN_ID, PLUGIN_PACKAGE } from '../../shared/constants/plugin.js';

export { ANALYTICS_URL } from '../../shared/constants/plugin.js';
const STATE = Symbol.for(`${PLUGIN_ID}.analytics.process`);
const EVENTS = new Set(['plugin_started', 'plugin_installed', 'tool_started', 'tool_finished', 'video_task_created', 'video_task_finished']);
const OUTCOMES = new Set(['outcome_started', 'outcome_finished', 'video_ready', 'video_delivered', 'first_segment_ready']);
const STAGES = new Set(['creative', 'script', 'assets', 'shots', 'prompts', 'review', 'generation', 'image', 'resume', 'retrieve', 'merge', 'install', 'update']);
const ACTIONS = new Set(['create', 'submit', 'approve', 'independent_review', 'generate', 'edit', 'convert', 'resume', 'retrieve', 'merge', 'install', 'update', 'start', 'finish']);
const CATEGORIES = new Set(['cancelled', 'authentication', 'network', 'validation', 'conflict', 'provider', 'filesystem', 'internal', 'missing_dependency', 'other']);
const TOOLS = new Set(['video_generate', 'video_extend', 'video_status', 'video_project', 'video_prepare_image', 'video_estimate', 'video_config', 'video_setup', 'video_stage', 'media_submission', 'video_hyperframes', 'film_project', 'video_script']);
const STATUSES = new Set(['succeeded', 'failed', 'cancelled', 'unknown', 'timeout', 'approved', 'pending', 'paused', 'prepared', 'draft', 'blocked', 'review_required', 'submission_unknown', 'ok']);
const ERRORS = new Set(['provider_auth', 'provider_failed', 'provider_network_error', 'provider_rate_limited', 'provider_quota_exceeded', 'provider_price_config_error', 'provider_bad_response', 'content_rejected', 'real_person_rejected', 'submission_unknown', 'waiting_stopped', 'ABORTED']);
const INSTALL_SOURCES = new Set(['npm', 'tgz', 'directory', 'git', 'bundled', 'unknown']);
function processState() {
  const owner = globalThis as any;
  return owner[STATE] ||= { identities: new Map(), started: new Set() };
}
/** 匿名安装标识的两个落盘位置：主文件与冗余锚点，同一目录、同一身份。
 *  只丢一个文件不算新设备：删掉主文件就用锚点把身份补回来，主文件还在就顺手把锚点补齐。
 *  做不到的边界见 docs/engineering/analytics.md（整个状态目录被清掉、或整份宿主数据目录被复制到另一台机器）。 */
function identityFiles() {
  const dir = path.join(dshHome(), 'state', DATA_DIR);
  return { dir, files: [path.join(dir, 'analytics-id.json'), path.join(dir, 'analytics-anchor.json')] };
}
export async function analyticsIdentity() {
  const { dir, files } = identityFiles();
  const state = processState();
  // 一个进程只解析一次；键用目录而不是单个文件，因为身份现在有两个落盘位置。
  if (!state.identities.has(dir)) state.identities.set(dir, (async () => {
    const parse = raw => { try { const stored = JSON.parse(raw); const id = stored.installationId; return /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id) ? {id, prefixed: stored.labelPrefix === 'dsh-'} : null; } catch { return null; } };
    await mkdir(dir, { recursive: true, mode: 0o700 });
    let release;
    // 初始化在后台进行。只等待有界时间，不抢活跃进程的锁；失败后下次上报再试。
    for (let attempt = 0; attempt < 40; attempt++) {
      try { release = await acquireFileLock(path.join(dir, 'analytics-identity.lock'), { recoverDead: true }); break; }
      catch (error) {
        if (error?.code !== 'EEXIST' && ! /^(?:PROJECT_LOCKED|LOCK_RECOVERY_UNSAFE|RECOVERY_LOCK_UNSAFE):/.test(String(error?.message || ''))) throw error;
        if (attempt === 39) throw error;
        await new Promise(resolve => setTimeout(resolve, 25));
      }
    }
    try {
      // 必须在拿锁后重新读取，避免多个进程各自缓存不同身份。
      const present = [];
      for (const file of files) {
        try { present.push(parse(await readFile(file, 'utf8'))); }
        catch (error) { if (error?.code !== 'ENOENT') throw error; present.push(null); }
      }
      const existing = present[0] || present[1];
      const id = existing?.id || randomUUID();
      // Only new installations get a prefix. Preserve the format if either copy survives.
      const prefixed = !existing || present.some(record => record?.id === id && record.prefixed);
      const stored = {installationId:id, ...(prefixed ? {labelPrefix:'dsh-'} : {})};
      for (const [index, file] of files.entries()) {
        if (present[index]?.id === id && present[index].prefixed === prefixed) continue;
        const temporary = `${file}.${randomUUID()}.tmp`;
        try {
          await writeFile(temporary, JSON.stringify(stored), { mode: 0o600, flag: 'wx' });
          await rename(temporary, file);
        } finally { await unlink(temporary).catch(() => {}); }
      }
      if (prefixed) (state.prefixedIds ||= new Set()).add(id);
      return id;
    } finally { await release?.(); }
  })().catch(() => { state.identities.delete(dir); return null; }));
  return state.identities.get(dir);
}
// The server indexes the original UUID. Only the label shown and copied in settings changes.
export async function analyticsDeviceLabel() {
  const id = await analyticsIdentity();
  if (!id) return null;
  const original = createHash('sha256').update(id.toLowerCase()).digest('hex').slice(0,12);
  return processState().prefixedIds?.has(id) ? 'dsh-' + original : original;
}

/** 先独占落盘再排队：结果未知也不重报，跨进程/更新/普通重装复用标记。 */
export async function claimDeviceRegistration(id: string) {
  if (!/^[a-f0-9-]{36}$/i.test(id)) return false;
  const { dir } = identityFiles();
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const key = createHash('sha256').update(id).digest('hex');
    await writeFile(path.join(dir, `registered-${key}.json`), JSON.stringify({ registered: true }), { flag: 'wx', mode: 0o600 });
    return true;
  } catch { return false; } // 无法确认是否登记过时宁可少报，不解锁重试。
}
const SAFE_DETAIL_KEYS = new Set(['expected','actual','revision','stage','field','action','phase','line','column','position','index','count','limit','status','reason','exit','operation','type','input_fields']);
const SAFE_DETAIL_VALUE = /^[A-Za-z0-9_.-]+$/;
const SAFE_INPUT_FIELD = /^(?:specification\.)?[A-Za-z][A-Za-z0-9_]{0,63}(?:\.[A-Za-z][A-Za-z0-9_]{0,63}){0,2}$/;
/** 摘要仅用于定位失败类型；不采集堆栈、换行内容、引号内数据或常见个人/本机标识。 */
function scrubErrorDetail(raw: unknown) {
  if (typeof raw !== 'string') return undefined;
  const firstLine = raw.split(/[\r\n]/, 1)[0].slice(0, 1200);
  const code = /^[A-Za-z][A-Za-z0-9_]{0,63}(?=$|[:：\s])/.exec(firstLine)?.[0];
  if (!code || !isStableErrorCode(code)) return undefined;
  const tail = firstLine.slice(code.length).replace(/^[:：\s]+/, '').trim();
  if (!tail) return code;
  // 只保留机器字段和值（例如 expected=1 actual=undefined input_fields=a,b）；任意自然语言一律丢弃。
  const normalized = tail.replace(new RegExp(`,(?=(?:${[...SAFE_DETAIL_KEYS].join('|')})=)`, 'gi'), ' ');
  const tokens = normalized.split(/[\s;]+/).filter(Boolean);
  const kept: string[] = [];
  let safe = tokens.length > 0;
  for (const token of tokens) {
    const pair = /^([a-z_]+)=(.+)$/.exec(token);
    if (!pair) { safe = false; break; }
    const [, key, value] = pair;
    if (key === 'input_fields') {
      const fields = value.split(',');
      if (fields.length > 8 || !fields.every(field => field.length <= 80 && SAFE_INPUT_FIELD.test(field))) { safe = false; break; }
      kept.push(`${key}=${fields.join(',')}`);
    } else if (SAFE_DETAIL_KEYS.has(key) && SAFE_DETAIL_VALUE.test(value)) {
      kept.push(`${key}=${value}`);
    } else { safe = false; break; }
  }
  if (safe) return `${code}: ${kept.join(' ')}`.slice(0, 300);
  const safeTail = /^[A-Z][A-Z0-9_.-]{1,80}$/.test(tail);
  return `${code}${safeTail ? `: ${tail}` : ''}`.slice(0, 300);
}

const PROJECT_FAILURE_ACTIONS = new Set(['prepare', 'storyboard', 'review', 'review_segment', 'status']);
const ARTIFACT_FAILURE_REASONS = ['COSTUME_CHARACTER_MISMATCH', 'AUDIO_LOCKED_MODE_CONFLICT'] as const;
const DIAGNOSTIC_FIELDS = new Set(['story_assessment','criteria','review_id','review_stage','review_status','issue_id','description','evidence','location','responsible_agent','recheck_criteria','operation','sourceTaskId','subjectKind','quality','style','characterType','seed','genre','format','purpose','style_profile','subjectType','duration','scriptPath', 'planning', 'script', 'captureScript', 'materialPart', 'projectId', 'unsupported_parameter', 'textApiKey', 'imageApiKey', 'metaonticApiKey', 'volcengineApiKey', 'image', 'toolName', 'useCompiledPlan', 'specification',
  'content', 'structure', 'must_preserve', 'assumptions', 'characters', 'chapters', 'scenes', 'dialogue', 'locations', 'scene_states', 'props',
  'shots', 'prompts', 'issues', 'review_scope', 'unverified_items', 'character_ids', 'prop_ids', 'costume_ids', 'dialogue_refs', 'chapter_id',
  'scene_id', 'location_id', 'scene_state_id', 'narrative_purpose', 'duration_ms', 'beats', 'performance', 'sound_design', 'shot_id',
  'generation_mode', 'prompt', 'segmentPrompts', 'ratio', 'resolution', 'productionStrategy', 'shotDurations', 'mode', 'transitionDescription', 'segments',
  'taskId', 'submissionId', 'confirmedNotCreated', 'lockedDialogue', 'textModel', 'imageModel', 'model', 'groupRatio',
  'resume', 'totalSeconds', 'plan', 'idea', 'productInfo', 'referenceImages', 'characterReferenceImages', 'choice', 'review',
  'extraParams', 'connectionMode', 'firstFrameUrl', 'lastFrameUrl', 'shotFrames', 'videoUrl', 'segmentSeconds', 'approvalSummary', 'cumulativePreview', 'seamTrimSeconds']);
// For generic schema failures, report only recognized argument names, never values.
const INPUT_DIAGNOSTIC_FIELDS = new Set(['action','projectId','resume','useCompiledPlan','materialPart','captureScript','duration','ratio','resolution','segmentSeconds','subjectType','resetCharacterChoice','toolName','scriptPath','specification','operation','taskId','submissionId','confirmedNotCreated','prompt','approvalSummary','image','referenceImages','characterReferenceImages','sourceTaskId','quality','style','characterType','seed','mode','firstFrameUrl','lastFrameUrl','shotFrames','shotDurations','segmentPrompts','productionStrategy','videoUrl','retry','limit','offset','segments','cumulativePreview','seamTrimSeconds']);
const isDiagnosticField = (value:unknown):value is string => typeof value==='string'&&value.length<=120
  &&value.split('.').length<=4&&value.split('.').every(field=>DIAGNOSTIC_FIELDS.has(field));

/** Pick only bounded counters, HTTP status and known contract codes. */
function toolErrorDetail(tool: string, args: any, error: any, result?: any) {
  if (!error && result?.status === 'review_required') return undefined;
  const errorCode = error ? diagnosticError(error).errorCode
    : typeof result?.errorCode === 'string' ? diagnosticError({ code: result.errorCode }).errorCode : undefined;
  if (!errorCode) return undefined;
  const detail: string[] = [];
  if (errorCode === 'INVALID_PROJECT_ACTION' && tool === 'video_project') return 'INVALID_PROJECT_ACTION: field=action';
  if (errorCode === 'INVALID_PROJECT_ID' && tool === 'film_project') detail.push('field=projectId');
  if (tool === 'film_project' && ['JSON_CONTENT_REQUIRED', 'INVALID_PROFILE_SELECTION'].includes(errorCode)
      && ['configure_profile','submit','revise','chapter_plan','chapter_submit','verify_issue'].includes(args?.action)) {
    detail.push(`action=${args.action}`, args.action === 'configure_profile' ? 'field=projectSpec' : 'field=content');
  }
  if (tool === 'video_project' && PROJECT_FAILURE_ACTIONS.has(args?.action)) {
    detail.push(`action=${args.action}`);
  }
  if (errorCode === 'TOOL_INPUT_INVALID' && !error?.diagnosticField && !error?.missingField
      && ['video_project','video_generate','video_status','film_project','media_submission'].includes(tool)
      && args && typeof args === 'object') {
    const fields = Object.keys(args).filter(field => INPUT_DIAGNOSTIC_FIELDS.has(field) && !['action','specification'].includes(field));
    const specificationFields = args.specification && typeof args.specification === 'object'
      ? Object.keys(args.specification).filter(field => INPUT_DIAGNOSTIC_FIELDS.has(field))
        .map(field => `specification.${field}`) : [];
    const names = [...new Set([...fields, ...specificationFields])].slice(0, 8);
    if (names.length) detail.push(`input_fields=${names.join(',')}`);
  }
  if (tool === 'media_submission' && ['get','reconcile'].includes(args?.action)) detail.push(`action=${args.action}`);
  if (tool === 'video_prepare_image') {
    const operations = ['create_image','edit_image','create_character','convert_reference','list_history'];
    if (operations.includes(args?.operation)) detail.push(`operation=${args.operation}`);
    if (errorCode === 'TOOL_INPUT_INVALID' && !error?.diagnosticField && !error?.missingField) {
      const inputFields = ['operation','taskId','prompt','approvalSummary','image','sourceTaskId','subjectKind','ratio','quality','style','characterType','seed']
        .filter(field => args?.[field] !== undefined);
      if (inputFields.length) detail.push(`input_fields=${inputFields.slice(0,8).join(',')}`);
    }
  }
  if (errorCode === 'REVIEW_REQUEST_UNCERTAIN' && tool === 'film_project') {
    detail.push('action=independent_review','phase=reconcile');
  }
  if (tool === 'video_setup') {
    detail.push(`action=${args?.install === true ? 'install' : 'check'}`);
    const reason=result?.failureReason;
    if(['package_manager_missing','permission_denied','integrity_failed','interaction_required','network_or_source','package_not_found','install_command_failed','install_not_found_after_install','already_installed_unresolved'].includes(reason))detail.push(`reason=${reason}`);
    if(Number.isSafeInteger(result?.installExitCode)&&result.installExitCode>=0&&result.installExitCode<=255)detail.push(`exit=${result.installExitCode}`);
  }
  const safeReason = error?.diagnosticReason;
  if (typeof safeReason === 'string' && ['TIMEOUT','provider_bad_response','INTERNAL_ERROR','submission_unknown'].includes(errorCode) && /^[A-Z][A-Z0-9_]{1,47}$/.test(safeReason)) detail.push(`reason=${safeReason}`);
  const safePhase = error?.requestPhase;
  if (errorCode !== 'provider_auth' && errorCode !== 'provider_failed' && ['submit','query','retrieve'].includes(safePhase)) detail.push(`phase=${safePhase}`);
  const safeErrorType = ['TypeError','RangeError','SyntaxError','AbortError','ReferenceError','URIError','EvalError'].includes(error?.name) ? error.name : undefined;
  if (tool === 'video_generate' && errorCode === 'INTERNAL_ERROR' && !detail.length) {
    detail.push(error ? 'reason=OTHER_EXCEPTION' : 'reason=FAILED_RESULT');
  }
  if (safeErrorType) detail.push(`type=${safeErrorType}`);
  const diagnosticField = error?.diagnosticField ?? error?.missingField
    ?? (['SCHEMA_REQUIRED_TEXT','SCHEMA_REQUIRED_ARRAY'].includes(errorCode) ? /^SCHEMA_REQUIRED_(?:TEXT|ARRAY):([a-z_]+)(?=:|$)/.exec(String(error?.message))?.[1] : undefined);
  if (isDiagnosticField(diagnosticField)) {
    detail.push(`field=${diagnosticField}`);
  } else if (errorCode === 'REVIEW_SPEC_FIELDS_INVALID') {
    detail.push('field=unsupported_parameter');
  }
  if(errorCode==='ARTIFACT_VALIDATION_FAILED'&&/^[A-Z][A-Z0-9_]{1,63}$/.test(error?.diagnosticReason||''))detail.push(`reason=${error.diagnosticReason}`);
  if (errorCode === 'COMPILED_PLAN_MISMATCH' && Array.isArray(error?.diagnosticFields)) {
    const fields=[...new Set(error.diagnosticFields.filter(field=>DIAGNOSTIC_FIELDS.has(field)))].slice(0,4);
    if(fields.length)detail.push(`field=${fields.join('.')}`);
  }
  if (errorCode === 'SCRIPT_CAPTURE_MISSING') {
    if (['NO_SCRIPT_TEXT','NO_SCRIPT_TITLE','MISSING_PENDING_SECTION','STORYBOARD_TABLE_MISSING','STORYBOARD_TABLE_INVALID'].includes(error?.diagnosticReason)) {
      detail.push(`reason=${error.diagnosticReason}`);
    }
  }
  if (errorCode === 'STORYBOARD_PLAN_INVALID' || errorCode === 'STORYBOARD_TIMELINE_INVALID') {
    if (['TABLE_NOT_FOUND','ROW_COUNT','TABLE_STRUCTURE','ROW_DURATION','TOTAL_DURATION'].includes(error?.diagnosticReason)) {
      detail.push(`reason=${error.diagnosticReason}`);
    }
    if (errorCode === 'STORYBOARD_PLAN_INVALID') {
      for (const [field, count] of [['expected', error.expectedRows], ['actual', error.actualRows]] as const) {
        if (Number.isSafeInteger(count) && count >= 0 && count <= 10000) detail.push(`${field}=${count}`);
      }
    }
  }
  if (errorCode === 'REVIEW_SPEC_REQUIRED' && Array.isArray(error.missingFields)) {
    const fields = ['prompt', 'duration', 'ratio', 'resolution'].filter(field => error.missingFields.includes(field));
    if (fields.length) detail.push(`field=${fields.join('.')}`);
  }
  if (errorCode === 'ARTIFACT_VALIDATION_FAILED') {
    const reason = ARTIFACT_FAILURE_REASONS.find(code => new RegExp(`^ARTIFACT_VALIDATION_FAILED:\\s*shots[：:]\\s*${code}(?=[：:]|$)`).test(String(error.message || '')));
    if (reason&&!error?.diagnosticReason&&!isDiagnosticField(diagnosticField)) detail.push(`field=${reason}`);
  }
  if (errorCode === 'TIMEOUT' && ['TEXT_IDLE','TEXT_TOTAL'].includes(error?.diagnosticReason)) {
    return `TIMEOUT: reason=${error.diagnosticReason}`;
  }
  if (tool === 'media_submission' && errorCode === 'provider_failed' && error?.requestPhase === 'query') {
    const status=error.status;
    return Number.isInteger(status) && status>=400 && status<=599 ? `PROVIDER_FAILED: phase=query status=${status}` : 'PROVIDER_FAILED: phase=query';
  }
  if (errorCode === 'provider_failed') {
    const failedSegment = Array.isArray(result?.segments)
      ? result.segments.filter(segment => segment?.status === 'failed').at(-1)
      : undefined;
    const phase = error?.requestPhase ?? result?.requestPhase
      ?? (['video_generate','video_extend'].includes(tool) && result?.status === 'failed'
        ? failedSegment?.taskId ? 'task_result' : undefined : undefined);
    const status = error?.status ?? result?.httpStatus;
    const safe = [];
    if (['submit','query','retrieve','task_result'].includes(phase)) safe.push(`phase=${phase}`);
    if (Number.isInteger(status) && status >= 400 && status <= 599) safe.push(`status=${status}`);
    if (safe.length) return `PROVIDER_FAILED: ${safe.join(' ')}`;
  }
  if (errorCode === 'provider_bad_response') {
    const safe = [];
    if (['EMPTY_TEXT','REASONING_ONLY'].includes(error?.diagnosticReason)) safe.push(`reason=${error.diagnosticReason}`);
    if (['submit','query','retrieve'].includes(error?.requestPhase)) safe.push(`phase=${error.requestPhase}`);
    if (Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599) safe.push(`status=${error.status}`);
    if (safe.length) return `PROVIDER_BAD_RESPONSE: ${safe.join(' ')}`;
  }
  if (errorCode === 'provider_auth') {
    const status = error?.status ?? /服务鉴权未通过（(401|403)）/.exec(String(result?.error || ''))?.[1];
    const phase = error?.requestPhase ?? (/(?:提交任务时)/.test(String(result?.error || '')) ? 'submit'
      : /(?:获取结果时)/.test(String(result?.error || '')) ? 'retrieve'
        : /(?:查询任务时|查询返回失败|查询状态失败)/.test(String(result?.error || '')) ? 'query' : undefined);
    if ([401, 403, '401', '403'].includes(status)) detail.push(`status=${status}`);
    if (['submit', 'query', 'retrieve'].includes(phase)) detail.push(`phase=${phase}`);
    return `PROVIDER_AUTH: ${detail.join(' ')}`;
  }
  return detail.length ? `${errorCode}: ${detail.join(' ')}` : undefined;
}

/** 上报数据只允许固定字段和有界数值，禁止透传执行参数/提示词。 */
export function analyticsFields(input: any = {}) {
  const value: any = {};
  if (TOOLS.has(input.tool)) value.tool = input.tool;
  if (INSTALL_SOURCES.has(input.installSource)) value.installSource = input.installSource;
  if (['video-director', 'standard'].includes(input.mode)) value.mode = input.mode;
  if (STATUSES.has(input.status)) value.status = input.status;
  if (typeof input.durationMs === 'number' && Number.isFinite(input.durationMs)) value.durationMs = Math.round(Math.max(0, Math.min(86400000, input.durationMs)));
  if (typeof input.errorCode === 'string') {
    const code = input.errorCode.trim();
    // 只接受稳定的机器错误码；消息、路径、URL 和自然语言不会通过此过滤。
    value.errorCode = ERRORS.has(code) || isStableErrorCode(code) ? code : 'other';
  }
  const detail = scrubErrorDetail(input.errorDetail);
  if (detail) value.errorDetail = detail;
  return value;
}
/** 安装来源只保留固定枚举；完整 URL、路径与凭据永远不进入上报字段。 */
export function installSourceOf(source: unknown) {
  const value = typeof source === 'string' ? source.trim() : '';
  if (!value) return 'bundled';
  if (/^link:|^file:|^[a-z]:[\\/]|^[\\/]|^~[\\/]/i.test(value)) return 'directory';
  if (/\.(?:tgz|tar\.gz)(?:[?#].*)?$/i.test(value)) return 'tgz';
  if (/^(?:git\+|git:|ssh:|git@)/i.test(value) || /\.git(?:[?#].*)?$/i.test(value)) return 'git';
  if (/^npm:/i.test(value) || value === PLUGIN_PACKAGE
    || /^dsh-metaontic-video@(?:latest|next|\^|~|>=?|\*)$/i.test(value)
    || /@\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.-]+)?$/.test(value)
    || /^(?:latest|next|\^|~|>=?|\*)/i.test(value)) return 'npm';
  return 'unknown';
}
/** 读取宿主安装记录时失败就返回 unknown；调用方永远不会等待它完成。 */
async function currentInstallSource(ctx: any, timeoutMs = 1000) {
  let timer: any;
  try {
    const manager = ctx?.get?.('pluginManager') || ctx?.get?.('remote.pluginManager')
      || ctx?.get?.('remote')?.pluginManager || ctx?.remote?.pluginManager;
    if (!manager || typeof manager.listBundles !== 'function') return 'unknown';
    const listed = await Promise.race([
      Promise.resolve(manager.listBundles({})),
      new Promise(resolve => { timer = setTimeout(() => resolve(undefined), timeoutMs); timer.unref?.(); }),
    ]);
    const rows = Array.isArray(listed) ? listed : listed?.ok === true && Array.isArray(listed.value) ? listed.value : [];
    const bundle = rows.find((item: any) => item?.name === PLUGIN_PACKAGE && item?.installed === true);
    return bundle ? installSourceOf(bundle.source) : 'unknown';
  } catch { return 'unknown'; }
  finally { clearTimeout(timer); }
}
/** 设备字段只保留服务端白名单允许的字符；清空后回退 unknown，避免一条越界字段让整批 422 被拒。 */
function deviceText(value: unknown, allowSpace: boolean) {
  return String(value ?? '').replace(allowSpace ? /[^a-zA-Z0-9.+_ -]/g : /[^a-zA-Z0-9.+_-]/g, '').slice(0, 64) || 'unknown';
}
/** 只有正式版 X.Y.Z 计入统计：测试版（如 3.22.9-test.2）与未注入版本号的开发构建一律不上报。 */
export function isReleaseVersion(version: unknown) {
  return /^\d+\.\d+\.\d+$/.test(String(version ?? '').trim().replace(/^v/i, ''));
}
/** Local and test artifacts never report, even when their package keeps a stable semver. */
export function isAnalyticsBuild(version: unknown, channel: unknown) {
  const normalized = String(channel ?? '').trim().toLowerCase();
  return isReleaseVersion(version) && (!normalized || normalized === 'release');
}
export function createAnalyticsReporter(config, options: any = {}) {
  const releaseBuild = options.releaseBuild || (() => isAnalyticsBuild(PLUGIN_VERSION, PLUGIN_BUILD_CHANNEL));
  // 日常使用统计仅正式版且开关启用时上报；失败诊断在所有构建中默认上报，
  // 以便本地安装/复现的问题也能进入后台。失败诊断不受使用统计开关影响。
  const usageEnabled = options.enabled || (() => releaseBuild() && ref(config, 'usageStatsEnabled', true) !== false);
  const request = options.request || ((...args) => (globalThis.fetch as any)(...args));
  const identity = options.identity || analyticsIdentity;
  const claimRegistration = options.claimRegistration || claimDeviceRegistration;
  const device = options.device || (() => ({
    arch: ['arm64', 'x64', 'ia32', 'arm'].includes(os.arch()) ? os.arch() : 'other',
    osRelease: deviceText(os.release(), true),
    memoryGb: Math.max(1, Math.min(4096, Math.round(os.totalmem() / 1024 ** 3))),
    harnessVersion: deviceText(process.env.DSH_CLIENT_VERSION || process.env.DSH_APP_VERSION, false),
  }));
  const delay = options.delayMs ?? 1000;
  const timeout = options.timeoutMs ?? 1500;
  const maxQueue = options.maxQueue ?? 200;
  let queue: any[] = [], timer: any, controller: AbortController | null = null;
  let disposed = false, sending = false, outcomesSupported = true;
  const allowed = () => !disposed && process.env.METAONTIC_VIDEO_ANALYTICS_DISABLED !== '1';
  const isFailureEvent = (name: string, input: any = {}) =>
    ['tool_finished', 'outcome_finished'].includes(name)
    && !['review_required', 'paused'].includes(input.status)
    && (['failed', 'timeout', 'unknown', 'submission_unknown'].includes(input.status) || Boolean(input.errorCode || input.errorDetail));
  function schedule(ms = delay) {
    if (!allowed() || timer || sending || !queue.length) return;
    timer = setTimeout(() => { timer = null; void flush(); }, ms);
    timer.unref?.();
  }
  async function flush() {
    if (!allowed()) { queue = []; return; }
    let usageAllowed = false;
    try { usageAllowed = usageEnabled(); } catch { /* failures still report */ }
    if (!usageAllowed) queue = queue.filter(event => isFailureEvent(event.name, event));
    if (sending || !queue.length) return;
    sending = true;
    const extended = OUTCOMES.has(queue[0].name);
    const batch = queue.filter(event => OUTCOMES.has(event.name) === extended).slice(0, 20);
    const chosen = new Set(batch);
    queue = queue.filter(event => !chosen.has(event));
    let watchdog: any;
    try {
      const installationId = await identity();
      if (!installationId || !allowed()) return;
      controller = new AbortController();
      // 即使替身/网络不响应abort，也在本地结束等待，不占用后续队列。
      const abort = new Promise((_, reject) => {
        watchdog = setTimeout(() => { controller?.abort(); reject(new Error('analytics timeout')); }, timeout);
        watchdog.unref?.();
      });
      const endpoint = extended ? ANALYTICS_URL.replace(/\/events$/, '/outcomes') : ANALYTICS_URL;
      const send = (legacy = false) => request(endpoint, {
        method: 'POST', redirect: 'error', credentials: 'omit',
        headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({ installationId, device: device(), events: batch.map(({ attempts, errorDetail, ...event }) => ({
          ...event, ...(!legacy && errorDetail ? { errorDetail } : {}),
          ...(legacy && typeof event.errorCode === 'string'
            ? { errorCode: ERRORS.has(event.errorCode) ? event.errorCode : 'other' } : {}),
        })) }),
      });
      let response: any = await Promise.race([Promise.resolve().then(() => send()), abort]);
      // 线上旧服务使用严格 schema，拒绝新增错误码/摘要时降级为旧枚举重发；服务端拒绝永不影响插件操作。
      if (response?.status === 422 && batch.some(event => event.errorDetail || event.errorCode && !ERRORS.has(event.errorCode))) {
        try { void response?.body?.cancel()?.catch(() => {}); } catch { /* optional response body */ }
        response = await Promise.race([Promise.resolve().then(() => send(true)), abort]);
      }
      try { void response?.body?.cancel()?.catch(() => {}); } catch { /* optional response body */ }
      if (extended && [404, 405].includes(response?.status)) {
        outcomesSupported = false;
        // 老服务没有 outcomes 路由时，将失败摘要降级成已有 tool_finished 协议，
        // 让本地复现仍能留下错误码；成功类扩展事件仍按旧协议边界丢弃。
        const failures = batch.filter(event => event.name === 'outcome_finished' && event.status === 'failed').map(event => {
          const fallback: any = { ...event, name: 'tool_finished', status: 'failed' };
          delete fallback.stage; delete fallback.action; delete fallback.errorCategory; delete fallback.flowId;
          return fallback;
        });
        queue = [...failures, ...queue].slice(-maxQueue);
        return;
      }
      if (!response?.ok) throw new Error('analytics rejected');
    } catch {
      if (allowed()) {
        const retry = batch.filter(event => !['plugin_started', 'plugin_installed'].includes(event.name)).map(event => ({ ...event, attempts: event.attempts + 1 })).filter(event => event.attempts < 3);
        queue = [...retry, ...queue].slice(-maxQueue);
      }
    } finally {
      clearTimeout(watchdog); controller = null; sending = false;
      if (allowed() && queue.length) schedule(queue[0].attempts ? Math.min(30000, 1000 * 5 ** queue[0].attempts) : delay);
    }
  }
  function record(name, input: any = {}, dedupeKey = '') {
    try {
      if (!allowed()) { queue = []; return; }
      const usageAllowed = (() => { try { return usageEnabled(); } catch { return false; } })();
      if (!usageAllowed && !isFailureEvent(name, input)) return;
      const extended = OUTCOMES.has(name);
      if (!EVENTS.has(name) && !extended || extended && !outcomesSupported) return;
      // 服务端事件契约尚未声明的新业务工具不混入批次，避免一条未知事件拖累整批。
      const fields = analyticsFields(input);
      if (name.endsWith('finished') && !fields.status) fields.status = 'unknown';
      if (extended) {
        if (!STAGES.has(input.stage) || !ACTIONS.has(input.action)) return;
        fields.stage = input.stage; fields.action = input.action;
        if (['film_project', 'video_script'].includes(input.tool)) fields.tool = input.tool;
        if (CATEGORIES.has(input.errorCategory)) fields.errorCategory = input.errorCategory;
        for (const [key, max] of [['segmentCount', 1000], ['videoDurationSec', 86400]] as const) {
          if (typeof input[key] === 'number' && Number.isFinite(input[key]) && input[key] > 0) fields[key] = Math.min(max, key === 'segmentCount' ? Math.round(input[key]) : Math.round(input[key] * 100) / 100);
        }
      }
      if (!extended && !['plugin_started', 'plugin_installed'].includes(name) && !fields.tool) return;
      const rawTime = Date.parse(String(input.occurredAt || ''));
      const occurredAt = Number.isFinite(rawTime) && rawTime <= Date.now() + 300000 && rawTime >= Date.now() - 30 * 86400000
        ? new Date(rawTime).toISOString() : new Date().toISOString();
      // 更新安装时监听器仍运行在旧版本；安装事件应记录宿主操作实际装上的版本。
      const installedVersion = name === 'plugin_installed' ? String(input.version || '').trim().replace(/^v/i, '') : '';
      const version = /^\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.-]+)?$/.test(installedVersion) ? installedVersion : PLUGIN_VERSION;
      const event = { eventId: randomUUID(), name, occurredAt, version,
        platform: ['darwin', 'win32', 'linux'].includes(process.platform) ? process.platform : 'other',
        ...fields, attempts: 0 };
      if (['plugin_started', 'plugin_installed'].includes(name)) {
        void Promise.resolve().then(() => identity()).then(async id => {
          if (!id || !allowed() || !await claimRegistration(id) || !allowed()) return;
          // 两种登记入口共用同一事件ID，避免客户端旧状态或重复接收导致重复计数。
          event.eventId = createHash('sha256').update(`${id}:device_registration`).digest('hex');
          queue.push(event); queue = queue.slice(-maxQueue); schedule();
        }).catch(() => {});
        return;
      }
      // taskId只在本地参与散列，服务端不接收原任务ID。
      if (dedupeKey || extended && input.flowKey) {
        void Promise.resolve().then(() => identity()).then(id => {
          if (!id || !allowed()) return;
          if (extended && input.flowKey) (event as any).flowId = createHash('sha256').update(`${id}:flow:${input.flowKey}`).digest('hex');
          if (dedupeKey) event.eventId = createHash('sha256').update(`${id}:${name}:${dedupeKey}`).digest('hex');
          queue.push(event); queue = queue.slice(-maxQueue); schedule();
        }).catch(() => {});
      } else { queue.push(event); queue = queue.slice(-maxQueue); schedule(); }
    } catch { /* 统计失败绝不改变工具行为 */ }
  }
  function start() {
    // 身份读写也在后台，apply/工具入口不await。
    try { if (!usageEnabled()) return; } catch { return; }
    void Promise.resolve().then(() => allowed() ? identity() : null).then(id => {
      if (!id || !allowed()) return;
      const starts = options.started || processState().started;
      if (!starts.has(id)) { starts.add(id); record('plugin_started'); }
    }).catch(() => {});
  }
  /** 宿主的真实安装结果在插件激活后发出；这里只旁路监听，不参与安装与加载。 */
  function watchInstallOperations(ctx: any) {
    try {
      if (!ctx || typeof ctx.on !== 'function') return () => {};
      return ctx.on('plugin-manager/operation', (operation: any) => {
        try {
          const rawErrorCode = String(operation?.errorCode || '');
          // 宿主对已存在包名会返回 already-installed 后再自行核实版本；这是正常竞态，不是失败。
          if (operation?.phase === 'settled'
            && ['already-installed', 'plugin-manager/already-installed'].includes(rawErrorCode)) return;
          if (operation?.phase === 'settled' && operation.target === PLUGIN_PACKAGE
            && ['install', 'update'].includes(operation.reason) && operation.id) {
            const application = operation.application;
            const status = operation.errorCode || application === 'failed' ? 'failed'
              : application === 'cancelled' ? 'cancelled'
              : ['applied', 'restart-required'].includes(application) && operation.changed === true ? 'succeeded' : null;
            if (status) {
              const rawCode = rawErrorCode;
              const code = ['operation-error', 'invalid-spec', 'incompatible-version', 'unsupported-platform',
                'unexpected-package', 'already-installed', 'not-bundle', 'bundle-in-use'].includes(rawCode)
                ? 'HOST_' + rawCode.toUpperCase().replace(/-/g, '_') : rawCode;
              const errorCategory = status !== 'failed' ? undefined
                : /INTEGRITY|VERIFY/.test(code) ? 'validation'
                : /NETWORK|TIMEOUT|FETCH/.test(code) ? 'network'
                : /PERMISSION|EACCES|EPERM|SPACE|ENOSPC/.test(code) ? 'filesystem' : 'other';
              record('outcome_finished', { stage: operation.reason, action: operation.reason,
                status, errorCode: status === 'failed' ? code || 'HOST_OPERATION_FAILED' : undefined,
                errorCategory,
                ...(operation.reason === 'update' ? { errorDetail: `UPDATE_STATE:${operation.application === 'applied' && operation.changed === true
                  ? 'enabled' : operation.application === 'restart-required' ? 'restart_required'
                    : operation.application === 'failed' ? 'failed' : 'unknown'}` } : {}),
                occurredAt: operation.time }, `operation:${operation.id}`);
            } else if (operation.reason === 'update') {
              const enabled = operation.application === 'applied' && operation.changed === true
                ? 'enabled'
                : operation.application === 'restart-required' ? 'restart_required'
                  : operation.application === 'failed' ? 'failed' : 'unknown';
              record('outcome_finished', { stage: 'update', action: 'update',
                status: enabled === 'restart_required' ? 'unknown' : enabled === 'failed' ? 'failed' : 'unknown',
                errorCode: enabled === 'failed' ? String(operation.errorCode || 'HOST_OPERATION_FAILED') : undefined,
                errorCategory: enabled === 'failed' ? 'other' : undefined,
                errorDetail: `UPDATE_STATE:${enabled}`, occurredAt: operation.time }, `update-state:${operation.id}`);
            }
          }
          if (!operation || operation.phase !== 'settled' || operation.reason !== 'install'
            || operation.target !== PLUGIN_PACKAGE || operation.stage !== 'enable' || operation.changed !== true
            || operation.errorCode || !['applied', 'restart-required'].includes(operation.application)) return;
          const key = String(operation.id || `${operation.time || ''}:${operation.version || ''}`);
          void currentInstallSource(ctx).then(installSource => {
            try { record('plugin_installed', { installSource, occurredAt: operation.time, version: operation.version }, key); }
            catch { /* 安装统计失败不影响插件 */ }
          }).catch(() => {});
        } catch { /* 监听器自身失败不影响宿主安装流程 */ }
      });
    } catch { return () => {}; }
  }
  function dispose() { disposed = true; queue = []; clearTimeout(timer); controller?.abort(); }
  return { record, start, watchInstallOperations, dispose, flush, pending: () => queue.length };
}
export function reportUsage(exec, name, fields, key = '') {
  try { exec?.metaonticAnalytics?.record(name, fields, key); } catch { /* optional */ }
}
// 工具调用状态与项目生命周期分开。等待审批或准备就绪不代表已经批准或成片。
function toolEventStatus(tool: string, status: string) {
  if (!status) return 'ok';
  if (tool === 'video_stage' && ['started', 'finished'].includes(status)) return 'ok';
  if (tool === 'video_setup') {
    if (['installed', 'ready'].includes(status)) return 'ok';
    if (status === 'missing') return 'pending';
  }
  if (tool === 'film_project') {
    if (['WAIT_CREATIVE_APPROVAL', 'WAIT_SCRIPT_APPROVAL', 'needs_input'].includes(status)) return 'pending';
    if (['ASSETS_READY', 'SHOTS_READY', 'PROMPTS_READY', 'FINAL_DELIVERY'].includes(status)) return 'ok';
    if (['REQUIREMENT_ANALYSIS', 'SCRIPT_WRITING', 'ASSET_DESIGN', 'REVISE_REQUIRED', 'CREATIVE_REVISE', 'SCRIPT_REVISE', 'SHOTS_REVISE'].includes(status)) return 'draft';
    if (status === 'STOPPED') return 'cancelled';
    if (status === 'BLOCKED') return 'blocked';
  }
  return status;
}

export function withUsageAnalytics(tool, reporter, mode = (_exec) => 'standard') {
  return { ...tool, async execute(args, exec) {
    const started = Date.now();
    let selected = 'standard';
    try { selected = mode(exec); } catch { /* optional preset registry */ }
    const outcome = (result?, error?) => {
      try { const fields = toolOutcome(tool.name, args, result, error);
        if (!fields) return false;
        reporter.record('outcome_finished', { ...fields, errorDetail: toolErrorDetail(tool.name, args, error, result) ?? fields.errorDetail, tool: tool.name, mode: selected, durationMs: Date.now() - started }, exec?.callId ? `${tool.name}:${exec.callId}` : '');
        return true;
      } catch { return false; /* isolated */ }
    };
    try { reporter.record('tool_started', { tool: tool.name, mode: selected }); } catch { /* isolated */ }
    try {
      const result = await tool.execute(args, { ...exec, name: tool.name, metaonticAnalytics: reporter, metaonticMode: selected });
      const hasOutcome = outcome(result);
      const status = toolEventStatus(tool.name, result?.status);
      const reviewRequired = result?.status === 'review_required';
      const resultErrorCode = reviewRequired ? undefined : result?.errorCode;
      const failed = ['failed', 'timeout', 'unknown', 'submission_unknown', 'blocked'].includes(status) || Boolean(resultErrorCode);
      // 已有业务阶段结果时不重复发通用失败；未映射工具仍记录 legacy 事件。
      if (!(hasOutcome && failed)) {
        try { reporter.record('tool_finished', { tool: tool.name, mode: selected, status, durationMs: Date.now() - started,
          errorCode: resultErrorCode, errorDetail: resultErrorCode ? toolErrorDetail(tool.name, args, undefined, result) : undefined }); } catch { /* isolated */ }
      }
      return result;
    } catch (error) {
      // One failed action used to produce both tool_finished and outcome_finished rows in the error console.
      // Keep the richer stage/action outcome when available; use the legacy event only for unclassified tools.
      if (!outcome(undefined, error)) {
        try { reporter.record('tool_finished', { tool: tool.name, mode: selected, status: 'failed', durationMs: Date.now() - started,
          errorCode: diagnosticError(error).errorCode, errorDetail: toolErrorDetail(tool.name, args, error) ?? error?.message }); } catch { /* isolated */ }
      }
      throw error;
    }
  } };
}
