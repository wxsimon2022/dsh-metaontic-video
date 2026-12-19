import type { Stage } from './types.js';
import { jsonParseDiagnostic, parseJsonContent } from './json-content.js';
import { MAX_VIDEO_SECONDS } from '../../../shared/constants/limits.js';
export const FILM_ACTIONS = ['create', 'read', 'validate', 'submit', 'approve', 'export', 'next', 'compile', 'revise', 'schedule', 'task_result', 'route', 'verify_issue', 'configure_profile', 'diagnose', 'recover_lock', 'chapter_plan', 'chapter_submit', 'review_context', 'independent_review', 'capabilities', 'review_requests', 'retry_review'] as const;
export type FilmAction = typeof FILM_ACTIONS[number];
export const READ_ACTIONS: readonly FilmAction[] = ['read', 'next', 'route', 'validate', 'export', 'diagnose', 'review_context', 'capabilities', 'review_requests'];
interface BaseCommand { action: FilmAction; projectId?: string; expectedRevision?: number; responseMode?: 'compact' | 'full'; stage?: Stage; projectSpecPayload?: any; continuityPayload?: any }
export type FilmCommand = BaseCommand & (
  { action: 'create'; title: string; sourceBrief: string; durationSeconds: number; operationId?: string; projectSpec?: string; ratio?: string; resolution?: string } |
  { action: 'submit' | 'validate' | 'revise' | 'chapter_plan' | 'chapter_submit' | 'configure_profile' | 'verify_issue'; content?: string; projectSpec?: string; continuity?: string; payload: any } |
  { action: 'retry_review'; requestKey: string } |
  { action: Exclude<FilmAction, 'create' | 'submit' | 'validate' | 'revise' | 'chapter_plan' | 'chapter_submit' | 'configure_profile' | 'verify_issue' | 'retry_review'> }
);
/** 工具 Schema 保持宿主兼容；入口按动作校验，不再让缺参数一路进入磁盘或模型调用。 */
export function parseFilmCommand(raw: any): FilmCommand & Record<string, any> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !FILM_ACTIONS.includes(raw.action)) throw Error('INVALID_ACTION:请使用 film_project 支持的 action。已知项目先用 next 和原 projectId 获取下一步，仅按 tool_arguments 调用，不能将流程状态作为 action。');
  const normalizeId = (value: unknown) =>
    typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value.trim())
      ? value.trim().toLowerCase() : value;
  const args = { ...raw };
  if (args.projectId !== undefined) args.projectId = normalizeId(args.projectId);
  // Historical tool responses used snake_case. Never infer an ID from another session.
  if (args.action !== 'create' && args.project_id !== undefined) {
    args.project_id = normalizeId(args.project_id);
    if (args.projectId !== undefined && args.projectId !== args.project_id) throw Error('INVALID_PROJECT_ID:项目编号冲突，请核对原项目。');
    args.projectId = args.project_id;
  }
  if (args.expected_revision !== undefined) {
    if (args.expectedRevision !== undefined && args.expectedRevision !== args.expected_revision) throw Error('REVISION_CONFLICT:请使用原项目最新修订号。');
    args.expectedRevision = args.expected_revision;
  }
  if (args.action !== 'create' && (typeof args.projectId !== 'string' || !/^[a-f0-9-]{36}$/.test(args.projectId))) throw Error('INVALID_PROJECT_ID:除create外，必须在工具参数顶层传projectId，复制最近返回的project_id；content内部project_id不能替代。保留已有材料，不重新create。');
  if (!READ_ACTIONS.includes(args.action) && !['create', 'recover_lock'].includes(args.action)
    && (!Number.isSafeInteger(args.expectedRevision) || args.expectedRevision < 0)) throw Error('EXPECTED_REVISION_REQUIRED:写操作须在工具参数顶层传expectedRevision，使用最近工具返回的项目revision或expectedRevision，不使用产物修订号，不默认填0；状态不明先read原项目。');
  if (args.responseMode !== undefined && !['compact', 'full'].includes(args.responseMode)) throw Error('INVALID_RESPONSE_MODE');
  if (args.action === 'submit' && args.stage === 'review') throw Error('INDEPENDENT_REVIEW_REQUIRED:终审报告只能由 independent_review 生成与保存，不能手动 submit。先调用 next/read 获取当前审核任务，再调用 independent_review。');
  if (args.operationId !== undefined && (typeof args.operationId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(args.operationId))) throw Error('INVALID_OPERATION_ID');
  if (['submit', 'validate', 'approve', 'revise', 'chapter_submit'].includes(args.action)
    && !['creative', 'script', 'assets', 'shots', 'prompts', 'review'].includes(args.stage)) throw Error('INVALID_STAGE');
  if (args.action === 'create') {
    if (!Number.isInteger(args.durationSeconds) || args.durationSeconds < 15 || args.durationSeconds > MAX_VIDEO_SECONDS) throw Error(`INVALID_REQUIREMENTS:视频总时长须为15–${MAX_VIDEO_SECONDS}秒整数。`);
    const missing=['title','sourceBrief'].filter(key=>typeof args[key]!=='string'||!args[key].trim());
    if(missing.length)throw Error(`INVALID_REQUIREMENTS:请补齐 ${missing.join('、')}，沿用用户确认的标题和原始创作要求。`);
    if (args.projectSpec !== undefined) {
      if (typeof args.projectSpec !== 'string') throw Error('INVALID_PROJECT_SPEC_JSON:projectSpec 必须是 JSON 字符串，不能直接传对象；只修正参数形状，保留原内容。');
      let spec; try { spec = parseJsonContent(args.projectSpec); } catch (error:any) { throw Error(`INVALID_PROJECT_SPEC_JSON:${jsonParseDiagnostic(args.projectSpec,error,'projectSpec')}`); }
      if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw Error('INVALID_PROJECT_SPEC_JSON');
      args.projectSpecPayload = spec;
    }
  }
  if (args.action === 'chapter_submit') {
    if (typeof args.chapterId !== 'string' || !args.chapterId.trim()) throw Error('CHAPTER_ID_REQUIRED:chapter_submit必须在工具参数顶层传chapterId，使用当前章节任务chapter.chapter_id。');
    if (typeof args.continuity !== 'string') throw Error('CHAPTER_CONTINUITY_REQUIRED:chapter_submit必须传continuity JSON字符串，包含established_facts数组、unresolved_threads数组、character_state对象。');
    let continuity;
    try { continuity = parseJsonContent(args.continuity); } catch (error:any) { throw Error(`CHAPTER_CONTINUITY_REQUIRED:${jsonParseDiagnostic(args.continuity,error,'continuity')} continuity必须包含established_facts数组、unresolved_threads数组、character_state对象；只记录已知事实。`); }
    if (!continuity || typeof continuity !== 'object' || Array.isArray(continuity) || !Array.isArray(continuity.established_facts) || !Array.isArray(continuity.unresolved_threads) || !continuity.character_state || typeof continuity.character_state !== 'object' || Array.isArray(continuity.character_state)) throw Error('CHAPTER_CONTINUITY_REQUIRED:continuity必须包含established_facts数组、unresolved_threads数组、character_state对象；只记录已知事实。');
    args.continuityPayload = continuity;
  }
  if (args.action === 'task_result' && (typeof args.taskKey !== 'string' || !args.taskKey || !['running', 'completed', 'failed'].includes(args.taskStatus))) throw Error('INVALID_TASK_RESULT');
  if (args.action === 'verify_issue' && (typeof args.issueId !== 'string' || !args.issueId)) throw Error('ISSUE_ID_REQUIRED');
  if (args.materialPart !== undefined && (!Number.isSafeInteger(args.materialPart) || args.materialPart < 1)) throw Error('INVALID_MATERIAL_PART');
  if (args.action === 'retry_review' && !/^[a-f0-9]{64}$/.test(args.requestKey || '')) throw Error('INVALID_REVIEW_REQUEST_KEY');
  if (args.entityIds !== undefined && (!Array.isArray(args.entityIds) || args.entityIds.some(id => typeof id !== 'string' || !id))) throw Error('INVALID_ENTITY_IDS');
  // Use native tool arguments to avoid escaping the same JSON twice.
  if (args.commandData !== undefined || args.commandItems !== undefined) {
    const list=['revise','chapter_plan'].includes(args.action);
    const value=list?args.commandItems:args.commandData;
    if ((!list && !['configure_profile','verify_issue'].includes(args.action)) ||
        args.content!==undefined || args.projectSpec!==undefined || args.artifact!==undefined ||
        (list ? args.commandData : args.commandItems)!==undefined ||
        !value || typeof value!=='object' || Array.isArray(value)!==list) {
      throw Error('INVALID_COMMAND_PAYLOAD:revise、chapter_plan 用 commandItems 数组，configure_profile、verify_issue 用 commandData 对象。不要同时传 content、projectSpec 或 artifact。');
    }
    args.content=JSON.stringify(value);
  }
  if (args.artifact !== undefined) {
    if (!['submit', 'validate', 'chapter_submit'].includes(args.action) || args.content !== undefined) {
      throw Error('INVALID_ARTIFACT_ARGUMENT:submit、validate、chapter_submit 可传顶层 artifact，与 content 二选一。');
    }
    if (typeof args.artifact === 'string') {
      try { args.artifact = parseJsonContent(args.artifact); }
      catch (error:any) { throw Error(`INVALID_ARTIFACT_JSON:${jsonParseDiagnostic(args.artifact,error,'artifact')}`); }
    }
    if (!args.artifact || typeof args.artifact !== 'object' || Array.isArray(args.artifact)) {
      throw Error('INVALID_ARTIFACT_ARGUMENT:artifact 必须是顶层对象。');
    }
    args.payload = args.artifact;
    return args;
  }
  if (args.action==='submit' && typeof args.content!=='string') {
    throw Error(`JSON_CONTENT_REQUIRED:submit(${args.stage}) 缺少材料。复制最近 nextTask.tool_arguments 的项目、阶段和修订参数，再在工具参数顶层传完整 artifact 对象；也可用 content JSON 字符串，二选一。沿用原项目和已有产物。`);
  }
  // 兼容使用通用 content 字段提交的配置；不合并两份可能冲突的选择。
  if (args.action === 'configure_profile' && args.content !== undefined) {
    if (args.projectSpec !== undefined) throw Error('INVALID_PROFILE_SELECTION:只传 projectSpec，不要同时传 content。');
    args.projectSpec = args.content;
    delete args.content;
  }
  const jsonField = args.action === 'configure_profile' ? 'projectSpec'
    : ['submit', 'revise', 'chapter_plan', 'chapter_submit', 'verify_issue'].includes(args.action) ? 'content' : null;
  if (jsonField) {
    if (typeof args[jsonField] !== 'string') {
      throw Error(`JSON_CONTENT_REQUIRED:${args.action} 必须在工具参数顶层传 ${jsonField} JSON 字符串。${jsonField==='projectSpec'?'项目规格写入 projectSpec，使用当前项目与修订。':''}`);
    }
    try { args.payload = parseJsonContent(args[jsonField]); } catch (error:any) {
      const code=args.action==='submit'?'INVALID_ARTIFACT_JSON':'INVALID_COMMAND_JSON';
      const alternative=['revise','chapter_plan'].includes(args.action)?'commandItems 数组':['configure_profile','verify_issue'].includes(args.action)?'commandData 对象':'artifact 对象';
      throw Error(`${code}:${jsonParseDiagnostic(args[jsonField],error,`${args.action} 的 ${jsonField}`)}也可以移除 ${jsonField}，改用顶层 ${alternative}，不要重复序列化。`);
    }
    const array = ['revise', 'chapter_plan'].includes(args.action);
    if (!args.payload || typeof args.payload !== 'object' || Array.isArray(args.payload) !== array) throw Error(`INVALID_COMMAND_PAYLOAD:${args.action}的${jsonField}必须是${array ? 'JSON数组' : 'JSON对象'}字符串，不带Markdown围栏；只修正参数形状，保留原内容与项目。`);
  }
  return args;
}
