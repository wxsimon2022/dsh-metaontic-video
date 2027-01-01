import { verifyConfirmation } from './confirmation.js';
import { recoveryOnly } from './recovery.js';
import { inspectFootage, footageSummary, reviewSheet } from '../director/footage.js';
import { resolveBinary, runProcess } from '../media/ffmpeg.js';
import path from 'node:path';
import { dshHome } from '../../../shared/paths/index.js';
import { DATA_DIR } from '../../../shared/constants/plugin.js';
import { readOutcome, recordOutcome } from './studio-outcome.js';
import { assertCompiledProduction, readCompiledSource } from '../../film-production/production.binding.js';
import { assertSegmentReviewed } from './segment-review.js';
/** 项目身份、真实审核答复与制作参数的持久化。无密钥、无付费调用。 */
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { readProject, writeProject, sessionOwner } from './project.repository.js';
export { readProject, writeProject, sessionOwner } from './project.repository.js';
import { ref, resolveResolution } from '../config.js';
import { resolveBaseUrl, resolveModel, resolveSubmitPath } from '../providers/connection.js';
import { resumeDirOf, readPauseFile } from './resume.js';
import { resolveSegmentSeconds } from './planning.js';
import { buildProjectPlanning, sameProductionPlan } from './project-spec.js';

const locks = new Set<string>();
const hash = value => createHash('sha256').update(value).digest('hex');
function stable(value): any {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().filter(k => value[k] !== undefined).map(k => [k, stable(value[k])]));
  return value;
}
// 只规范完整 UUID，防止空白或无效编号被当成新建请求。
export function normalizeProjectId(value: unknown) {
  if (typeof value !== 'string') return value;
  const candidate = value.trim().replace(/^`([a-f0-9-]{36})`$/i, '$1');
  return /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(candidate)
    ? candidate.toLowerCase() : value;
}

export async function lockProject(id, fn) {
  if (locks.has(id)) throw Object.assign(new Error('此项目有操作正在等待，请先完成当前操作。'), { code: 'PROJECT_LOCKED', diagnosticField: 'projectId' });
  locks.add(id);
  try { return await fn(); } finally { locks.delete(id); }
}
export async function createProject(exec, subjectType) {
  const data = { version: 1, canvasEligible: true, id: randomUUID(), owner: sessionOwner(exec), subjectType, choice: '', approved: null, planning: null, storyboard: null };
  await writeProject(data);
  return data;
}
export function hasProjectImages(args) {
  for (const field of ['characterReferenceImages','referenceImages']) {
    const images=args?.[field];
    if (images===undefined || (field==='referenceImages' && typeof images==='string' && images.trim())) continue;
    if (!Array.isArray(images) || images.some(image=>typeof image!=='string' || !image.trim())) {
      throw Object.assign(new Error(`${field} 请使用非空图片地址或路径组成的数组；没有此类参考图时请省略该字段。`),
        {code:'TOOL_INPUT_INVALID',diagnosticField:field});
    }
  }
  return [args?.firstFrameUrl, args?.lastFrameUrl, ...(args?.productionStrategy==='independent_shots' && Array.isArray(args.shotFrames)?args.shotFrames.flatMap(frame=>[frame?.firstFrameUrl,frame?.lastFrameUrl]):[]), ...(Array.isArray(args?.referenceImages) ? args.referenceImages : [args?.referenceImages]), ...(args?.characterReferenceImages || [])].some(v => typeof v === 'string' && v.trim());
}
/** 绑定全部生成字段与实际非敏感配置；审批、交付控制参数不影响内容审核。 */
function legacyProductionFingerprint(config, name, args) {
  const ignore = new Set(['projectId', 'resume', 'merge', 'cumulativePreview', 'outputDir', 'keepSegments', 'resetCharacterChoice', 'resumeWithCurrentConfig', 'referenceImagesReviewed', 'inputVideoSeconds']);
  const parameters = Object.fromEntries(Object.entries(args || {}).filter(([k]) => !ignore.has(k)));
  return hash(JSON.stringify(stable({ name, parameters, model: resolveModel(config), baseUrl: resolveBaseUrl(config), submitPath: resolveSubmitPath(config),
    mode: ref(config, 'connectionMode', 'metaontic'), ratio: args.ratio ?? ref(config, 'ratio', '9:16'), resolution: resolveResolution(config, args),
    audio: args.generateAudio ?? ref(config, 'generateAudio', true), watermark: args.watermark ?? ref(config, 'watermark', false), extra: ref(config, 'extraParams', '') })));
}
/** 审核和执行使用同一份有效值；显式相同默认值不构成改稿。 */
export function normalizeProductionSpec(config, name, args) {
 return {...args,ratio:args?.ratio ?? ref(config,'ratio','9:16'),resolution:resolveResolution(config,args||{}),
  generateAudio:args?.generateAudio ?? ref(config,'generateAudio',true),watermark:args?.watermark ?? ref(config,'watermark',false),
  ...(name==='video_generate'?{productionStrategy:args?.productionStrategy ?? 'continuous_segments',mode:args?.mode ?? 'continuous',
    ...(args?.productionStrategy==='independent_shots'?{}:{segmentSeconds:resolveSegmentSeconds(config,args?.segmentSeconds)})}:{mode:args?.mode ?? ref(config,'mode','continuous')})};
}
export function productionFingerprint(config,name,args) {
 return legacyProductionFingerprint(config,name,normalizeProductionSpec(config,name,args));
}
/** 旧审核先核对其原始摘要，配置变化不能借兼容路径绕过审核。 */
export function matchesProductionApproval(config,approval,name,args) {
 const actual=productionFingerprint(config,name,args);
 return actual===approval.fingerprint || (legacyProductionFingerprint(config,name,approval.specification)===approval.fingerprint
  && actual===productionFingerprint(config,name,approval.specification));
}
export async function scriptDigest(file) { return hash(await readFile(file)); }
/** The saved approval is current only while its compiled source, script and effective settings still match. */
export async function currentProductionApproval(config, data, source) {
  const approval = data.approved;
  if (!approval) return { current: false, sourceCurrent: true };
  if (data.filmSource) {
    try { assertCompiledProduction(data, source, approval.specification, resolveModel(config)); }
    catch { return { current: false, sourceCurrent: false }; }
  }
  const digest = await scriptDigest(approval.scriptPath).catch(() => '');
  return { current: Boolean(digest && digest === approval.scriptHash &&
    matchesProductionApproval(config, approval, approval.name, approval.specification)), sourceCurrent: true };
}
export function approvedPlanReference(project, approval=project.approved) {
  return hash(JSON.stringify([project.id,approval.fingerprint,approval.scriptHash,approval.reviewedAt,
    project.storyboard?.imageHash,project.filmSource?.revision,project.filmSource?.plan_digest]));
}

/** 令牌固定本次审核的参数。预检与执行独立读取，期间改稿、改配置或换审核均会失败。 */
export async function resolveApprovedVideoArgs(config, exec, args) {
  if (args?.approvedPlan === undefined) return args;
  if (exec.name !== 'video_generate' || !args.projectId || typeof args.approvedPlan !== 'string'
    || Object.keys(args).some(key => !['projectId','approvedPlan'].includes(key))) {
    throw Object.assign(new Error('批准方案生成只传 projectId 和 approvedPlan；续做使用原 resume。'), {code:'INVALID_APPROVED_PLAN_ARGS'});
  }
  const data = await readProject(args.projectId, exec);
  const approval = data.approved;
  if (approval?.name !== 'video_generate' || approval.resumeDir || approval.specification?.resume || approval.specification?.approvedPlan !== undefined
    || approvedPlanReference(data,approval) !== args.approvedPlan
    || !matchesProductionApproval(config,approval,approval.name,approval.specification)) {
    throw Object.assign(new Error('批准方案已失效，请读取当前项目并审核当前制作方案。'), {code:'APPROVED_PLAN_MISMATCH'});
  }
  const board=data.storyboard;
  if(!board?.imageHash || board.projectId!==data.id || board.scriptPath!==approval.scriptPath || board.scriptHash!==approval.scriptHash
    || await scriptDigest(board.path).catch(()=>'')!==board.imageHash) {
    throw Object.assign(new Error('绑定分镜已改变，请重新展示并审核当前制作材料。'), {code:'STORYBOARD_MISMATCH'});
  }
  return {...approval.specification,projectId:args.projectId};
}

export async function assertProjectApproved(config, exec, args) {
  let candidate = args;
  if (resumeDirOf(args?.resume)) {
    const saved = await readPauseFile(resumeDirOf(args.resume));
    if (args.cumulativePreview === true) {
      if (Object.keys(args).some(k => !['resume', 'cumulativePreview'].includes(k))) throw Object.assign(new Error('累计预览只传resume和cumulativePreview，不改变生成参数。'), { code: 'TOOL_INPUT_INVALID', diagnosticField: 'resume' });
      return;
    }
    // 原任务查询与交付恢复不产生新费用，兼容旧断点。
    if (recoveryOnly(saved)) return;
    if (!saved.options?.projectId) {
      const changed = Object.keys(args).some(k => !(k === 'inputVideoSeconds' && exec.name === 'video_extend' && !saved.options?.inputVideoSeconds) && !['resume', 'cumulativePreview', 'merge', 'outputDir', 'referenceImagesReviewed'].includes(k));
      if (changed) throw Object.assign(new Error('旧进度只可沿原参数续做；变更方案请新建项目并审核。'), { code: 'TOOL_INPUT_INVALID', diagnosticField: 'resume' });
      return;
    }
    candidate = { ...saved.options, prompt: saved.prompt, ...args };
  }
  const data = await readProject(candidate.projectId, exec);
  if (!resumeDirOf(args?.resume) && args.duration == null) throw Object.assign(new Error('生成前必须传入用户已确认的视频时长duration，不得使用默认15秒。'), { code: 'INVALID_DURATION', diagnosticField: 'duration' });
  if (data.approved?.resumeDir && resumeDirOf(args.resume) !== data.approved.resumeDir) throw Object.assign(new Error('此次审核绑定了原续做目录，请使用原resume。'), { code: 'TOOL_INPUT_INVALID', diagnosticField: 'resume' });
  if (data.filmSource) {
    if(exec.name!=='video_generate')throw Error('COMPILED_TOOL_MISMATCH:专业编译方案必须使用video_generate。');
    const source = await readCompiledSource(data.filmSource.path);
    assertCompiledProduction(data,source,args.resume?{...data.approved?.specification,...candidate}:candidate,resolveModel(config));
  }
  if (!data.approved) throw Object.assign(new Error('本项目脚本尚未审核通过，请先展示脚本和分镜，再调用 video_project(action:review)。'), {code:'PROJECT_APPROVAL_REQUIRED', diagnosticField:'projectId'});
  if (await scriptDigest(data.approved.scriptPath) !== data.approved.scriptHash) throw Object.assign(new Error('脚本已修改，请重新审核当前版本。'), {code:'SCRIPT_MISMATCH', diagnosticField:'scriptPath'});
  // 续做时沿用完整审核参数，只覆盖用户本次明确传入的字段。
  const parameters = args.resume ? { ...data.approved.specification, ...args } : candidate;
  if (!matchesProductionApproval(config,data.approved,exec.name,parameters)) throw Object.assign(new Error('制作参数或接入配置已变化，请重新审核脚本和本次完整 specification。'), {code:'PRODUCTION_SPEC_MISMATCH', diagnosticField:'specification'});
  if (!args.resume && exec.name === 'video_generate' && !data.filmSource && data.planning) {
    const actual = buildProjectPlanning(config, {
      duration: parameters.duration,
      ratio: parameters.ratio,
      resolution: parameters.resolution,
      segmentSeconds: parameters.segmentSeconds,
      productionStrategy: parameters.productionStrategy,
      shotDurations: parameters.shotDurations,
    });
    if (!sameProductionPlan(actual.steps, data.planning.steps)) {
      throw Object.assign(new Error('实际生成计划与项目脚本计划不一致，请回到video_project重新prepare、展示新分镜并审核。'), { code: 'TOOL_INPUT_INVALID', diagnosticField: 'planning' });
    }
  }
  if (data.choice === 'generate_first' && !hasProjectImages(parameters)) throw Object.assign(new Error('请先生成或提供角色图、展示审核后再制作。'), { code: 'TOOL_INPUT_INVALID', diagnosticField: 'referenceImages' });
  return data;
}
export async function projectCharacterGate(_config, exec, args) {
  if (!args?.projectId || args.resume) return null;
  const data = await readProject(args.projectId, exec);
  if (data.subjectType === 'product') return hasProjectImages(args) && !(Array.isArray(args?.characterReferenceImages) && args.characterReferenceImages.length)
    ? null : { kind: 'deny', reason: '商品项目必须先把用户已确认的商品图传入referenceImages，再审核并生成；不能询问或生成真人角色图。' };
  if (data.subjectType === 'provided_images') return hasProjectImages(args) ? null : { kind: 'deny', reason: '本项目选择使用已有参考图，请先传入并审核参考素材，再生成。' };
  if (data.subjectType === 'scenery' || data.choice === 'text_only' || data.choice === 'no_characters' || hasProjectImages(args)) return null;
  return { kind: 'deny', reason: '本项目需要先完成角色图选择及图片审核，请在需求阶段调用 video_project(action:prepare)，再展示最终脚本审核。' };
}

/** 宿主审批后执行前再核验，避免等待审批期间脚本/配置变化，亦覆盖直接工具执行。 */
export function withProjectApproval(tool, config) {
  return { ...tool, async execute(args, exec) {
    await verifyConfirmation(config, exec, tool.name, args, productionFingerprint(config, tool.name, args));
    await assertSegmentReviewed(exec, args || {});
    const checked = await assertProjectApproved(config, { ...exec, name: tool.name }, args || {});
    // Query/delivery-only resumes bypass billing approval. Update only their original outcome.
    let tracked=checked;
    if(!checked && args?.resume && !args.cumulativePreview) {
      try {
        const dir=resumeDirOf(args.resume);
        const saved=await readPauseFile(dir);
        const project=await readProject(saved.options.projectId,exec);
        const prior=await readOutcome(path.join(dshHome(),DATA_DIR),project,approvedPlanReference(project),true);
        if(saved.toolName===tool.name && resumeDirOf(prior?.resume)===dir)tracked=project;
      } catch { /* Legacy unbound pause. */ }
    }
    const record = async value => {
      // Read-only previews and unbound legacy recoveries never establish a delivery.
      if (!tracked?.approved || args?.cumulativePreview || (!checked && value.status==='failed')) return;
      await recordOutcome(path.join(dshHome(), DATA_DIR), tracked, approvedPlanReference(tracked), value);
    };
    try {
      const result = await tool.execute(args, exec);
      await record(result).catch(() => {});
      // Inspect only this invocation's local delivery. A decoder failure must never retry a paid job.
      if (checked?.approved && !args?.cumulativePreview && !result?.pendingTaskId && !exec?.signal?.aborted) {
        try {
          const last=result.segments?.filter(segment=>segment.status==='succeeded').at(-1);
          const file=result.merged ? result.videoPath : last?.localPath || result.previewPath || result.videoPath;
          if (!file || (result.status!=='succeeded' && !result.paused)) return result;
          const label=last?.localPath===file?'第'+last.index+'段（段内时间）':'本次交付文件';
          const binary=resolveBinary(config,'ffmpegBinary','ffmpeg');
          const report=await inspectFootage(file,binary,runProcess,exec?.signal);
          result.note=[result.note,footageSummary(report,label)].filter(Boolean).join('\n');
          if (report) {
            const sheet=await reviewSheet(file,report.seconds,binary,runProcess,exec?.signal);
            if (sheet) result.note+='\n本地六帧对照图（抽检区间内从左到右、从上到下）仅供回看，不是成片：'+sheet;
          }
        } catch { /* Preserve delivery and billing state. */ }
      }
      return result;
    } catch (error) {
      await record({ status:'failed', errorCode:error?.code }).catch(() => {});
      throw error;
    }
  } };
}
