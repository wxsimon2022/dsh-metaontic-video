import { diagnosticError, isStableErrorCode } from '../../shared/utils/timing.js';

const SAFE_DETAIL_KEYS = new Set(['expected','actual','revision','stage','field','action','phase','line','column','position','index','count','limit','status','reason','exit','operation','type','input_fields']);
const SAFE_DETAIL_VALUE = /^[A-Za-z0-9_.-]+$/;
const SAFE_INPUT_FIELD = /^(?:specification\.)?[A-Za-z][A-Za-z0-9_]{0,63}(?:\.[A-Za-z][A-Za-z0-9_]{0,63}){0,2}$/;
/** 摘要仅用于定位失败类型；不采集堆栈、换行内容、引号内数据或常见个人/本机标识。 */
export function scrubErrorDetail(raw: unknown) {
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
export function toolErrorDetail(tool: string, args: any, error: any, result?: any) {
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
  if (errorCode === 'REVIEW_SPEC_REQUIRED' && Array.isArray(error?.missingFields)) {
    const fields = ['prompt', 'duration', 'ratio', 'resolution'].filter(field => error.missingFields.includes(field));
    if (fields.length) detail.push(`field=${fields.join('.')}`);
  }
  if (errorCode === 'ARTIFACT_VALIDATION_FAILED') {
    const reason = ARTIFACT_FAILURE_REASONS.find(code => new RegExp(`^ARTIFACT_VALIDATION_FAILED:\\s*shots[：:]\\s*${code}(?=[：:]|$)`).test(String(error?.message || '')));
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
    const status = error?.status ?? result?.httpStatus ?? /服务鉴权未通过（(401|403)）/.exec(String(result?.error || ''))?.[1];
    const phase = error?.requestPhase ?? result?.requestPhase ?? (/(?:提交任务时)/.test(String(result?.error || '')) ? 'submit'
      : /(?:获取结果时)/.test(String(result?.error || '')) ? 'retrieve'
        : /(?:查询任务时|查询返回失败|查询状态失败)/.test(String(result?.error || '')) ? 'query' : undefined);
    if ([401, 403, '401', '403'].includes(status)) detail.push(`status=${status}`);
    if (['submit', 'query', 'retrieve'].includes(phase)) detail.push(`phase=${phase}`);
    return `PROVIDER_AUTH: ${detail.join(' ')}`;
  }
  return detail.length ? `${errorCode}: ${detail.join(' ')}` : undefined;
}
