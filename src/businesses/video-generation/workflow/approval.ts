import { segmentInputs, characterSources } from './execution-plan.js';
import { compileGeneration, compileExtension } from '../providers/seedance.js';
import { deliveryCheck } from './delivery-check.js';
import { resolveOutputDir } from '../utils/files.js';
import { timedStage } from '../../../shared/utils/timing.js';
import { recoveryOnly, rebuildFailedStep } from './recovery.js';
import { preflightImage } from '../../image-generation/approval.js';
import { approvalPolicy } from '../../media/approval-policy.js';
export { approvalPolicy };
import { seedanceRatioNotice } from '../providers/seedance-prompt.js';
import { estimateSegmentCosts } from '../tools/video-estimate.js';
import { characterChoiceGate } from './character-choice.js';
/** workflow/approval：从宿主入口拆出的独立职责模块。 */
import { isManualKey, connectionLabel, assertConfigured, resolveApiKey, resolveModel } from '../providers/connection.js';
import { estimatePlan } from './costs.js';
import { clampInteger } from '../../../shared/utils/validation.js';
import { ref, MIN_SECONDS, MAX_SEGMENTS, MAX_TOTAL_SECONDS, resolveResolution } from '../config.js';
import { sumStepSeconds, resolveSegmentSeconds, modelMaxSeconds } from './planning.js';
import { ffmpegInstallOptions } from '../media/ffmpeg.js';
import { resumeDirOf, readPauseFile, resumePlanFrom, assertResumeConnection } from './resume.js';

/** 续做仍需明确确认当前渠道的实际调用费用。 */
export async function remainingCostText(config, exec, remainingSteps, inputVideoSeconds = undefined) {
  try {
    const estimate = estimateSegmentCosts(config, { ...(exec?.arguments || {}), resolution: resolveResolution(config, exec?.arguments || {}), inputVideoSeconds }, remainingSteps);
    return { cost: `剩余计划基础估价约¥${estimate.cny.toFixed(4)}`, remain: '' };
  } catch (error) { return { cost: `剩余计划无法可靠估价（${error?.message || error}）`, remain: '' }; }
}

export function segmentContinueLine({ toolName = 'video_generate', done, lastSeconds, nextSeconds }) {
  const action = toolName === 'video_extend' ? '延长' : '生成';
  const finished = done > 0 ? `第 ${done} 段（${lastSeconds} 秒）已经生成好` : '还没有生成任何分段';
  return {
    zh: `${finished}。接下来${action}第 ${done + 1} 段（${nextSeconds} 秒）`,
    en: `${done > 0 ? `Segment ${done} (${lastSeconds}s) is done. ` : ''}Next up: `
      + `${toolName === 'video_extend' ? 'extend' : 'generate'} segment ${done + 1} (${nextSeconds}s)`,
  };
}

/**
 * 装 ffmpeg 前的确认：安装命令要在本机跑，必须让用户先看清楚是什么、再决定装不装。
 * （只检查不安装的调用直接放行，不用打扰用户。）
 */
function setupGate(ctx, exec) {
  const args = exec.arguments && typeof exec.arguments === 'object' ? exec.arguments : {};
  if (args?.install !== true) return { kind: 'allow' };

  const { os, installs, bootstrap } = ffmpegInstallOptions(undefined, args?.target);
  const command = String(args?.target || 'ffmpeg') === 'package-manager' && bootstrap
    ? bootstrap.command
    : installs[0].command;

  if (approvalPolicy(ctx, exec) === 'never') {
    return {
      kind: 'deny',
      reason: '当前权限模式关闭了审批提示（完全访问），装环境这种会在本机跑命令的操作没法确认，已停止。'
        + '把权限切到「工作区写入」或「只读」后再让我装；也可以照着这条命令自己在终端执行：'
        + `${command}（${os}）。`,
    };
  }

  return {
    kind: 'ask',
    reason: `人工确认：在 ${os} 上执行安装命令「${command}」。`,
    displayReason: {
      zh: `准备在这台电脑上装 ffmpeg：${command}（${os}）。`
        + '点了「允许」才会执行，安装完成只验证工具；新生成仍需单独确认费用，已有任务按原进度恢复。',
      en: `About to install ffmpeg on this machine: ${command} (${os}). `
        + 'It runs only after you allow it; installation only verifies the tool; new video generation requires separate cost confirmation, while existing tasks should resume their saved progress.',
    },
  };
}

/**
 * 读取本次真实剩余计划；费用只估当前会执行的一段，环境预检检查完整计划。
 * 续做使用暂停记录，不把剩余秒数重新拆段。待查询任务和交付重试不新增生成费用。
 */
export async function estimateArgsFor(config, toolName, args, checkpoint = undefined) {
  const dir = resumeDirOf(args?.resume);
  if (!dir) return args;
  const data = checkpoint ?? await readPauseFile(dir);
  assertResumeConnection(data, config, args);
  const merged = { ...(data.options || {}), ...args };
  const recovering = recoveryOnly(data);
  let plan;
  if (recovering) {
    // Retain measured inputs for the progress card without estimating a new charge.
    plan = data.plan.slice(Number(data.done) || 0);
  } else if (toolName === 'video_generate') {
    plan = resumePlanFrom(data, {
      askedTotal: args?.duration == null ? null : clampInteger(args.duration, MIN_SECONDS, Number.MAX_SAFE_INTEGER, 0),
      segmentSeconds: resolveSegmentSeconds(config, args?.segmentSeconds),
    }).plan;
  } else {
    const fullPlan = data.plan.map(step => ({ ...step }));
    if (args?.segments != null) {
      const count = clampInteger(args.segments, 1, MAX_SEGMENTS, 1);
      const seconds = clampInteger(args.duration, MIN_SECONDS, modelMaxSeconds(config), modelMaxSeconds(config));
      for (let n = 0; n < count && fullPlan.length < MAX_SEGMENTS; n++) fullPlan.push({ kind: 'extend', seconds });
    }
    plan = fullPlan.slice(Number(data.done) || 0);
    const source = Math.max(0, Number(data.options?.inputVideoSeconds) || 0, Number(args.inputVideoSeconds) || 0);
    if (plan.length && !(source > 0 && Number.isFinite(source)))
      throw Object.assign(new Error('请先核实原片时长并传入 inputVideoSeconds，再继续续拍。'), {code:'MISSING_VIDEO_INPUT_DURATION',diagnosticField:'inputVideoSeconds'});
    if (plan.length && source + sumStepSeconds(fullPlan) > MAX_TOTAL_SECONDS)
      throw Object.assign(new Error(`原片与续拍合计不能超过${MAX_TOTAL_SECONDS}秒，请调整后重新审核。`), {code:'INVALID_DURATION',diagnosticField:'duration'});
  }
  const previous = (data.steps || []).at(-1);
  const measuredSeconds = previous?.durationSeconds;
  const hasMeasuredDuration = Number.isFinite(measuredSeconds) && measuredSeconds > 0;
  return { ...merged, inputVideoSeconds: hasMeasuredDuration ? measuredSeconds : previous?.seconds ?? merged.inputVideoSeconds,
    inputDurationEstimated: Boolean(previous && !hasMeasuredDuration && plan[0]?.kind === 'extend'),
    remainingPlan: recovering ? [] : plan,
    duration: sumStepSeconds(plan) };
}

export async function preflightGate(ctx, config, exec, deps = undefined, capture?: (saved?: any) => Promise<void>) {
  // 装环境：只有真要装的时候才拦（让用户先看到命令）；纯检查放行。
  if (exec.name === 'video_setup') return setupGate(ctx, exec);

  if (exec.name === 'media_submission') {
    if (exec.arguments?.action === 'get') return { kind: 'allow' };
    if (approvalPolicy(ctx, exec) === 'never') return { kind: 'deny', reason: '需要用户确认原提交的核对结果。' };
    return { kind: 'ask', reason: exec.arguments?.taskId ? '确认将防重记录关联到渠道侧核对出的原任务 ID，不重新生成。' : '请确认已经在渠道侧核对：原请求没有创建任务。解锁后再生成会产生新费用；若原任务实际存在，可能重复扣费。' };
  }
  if (exec.name === 'video_prepare_image') return preflightImage(ctx, exec, config);

  if (exec.arguments?.resume && exec.arguments?.cumulativePreview === true) return { kind: 'allow' };
  const rawArgs = exec.arguments && typeof exec.arguments === 'object' ? exec.arguments : {};
  let effectiveArgs = rawArgs;
  // 续做入口就是「每段确认」那一关：这一步拿到暂停记录里的进度，确认框才说得清是第几段。
  let resumeSegment = null;
  let savedBody = false;
  let rebuild = false;
  let pause;
  if (resumeDirOf(rawArgs.resume)) {
    try {
      const saved = await readPauseFile(resumeDirOf(rawArgs.resume));
      await capture?.(saved);
      if (Object.values(saved.operationState || {}).some((state: any) => state.phase === 'review')) {
        if (rawArgs.referenceImagesReviewed !== true) return { kind: 'allow' }; // 只返回图片预览，不能提交视频。
        if (approvalPolicy(ctx, exec) === 'never') return { kind: 'deny', reason: '需要确认转换图片效果与视频重试。' };
        return { kind: 'ask', reason: '请确认已看过转换后的全部图片，图片已呈现非真人风格且符合要求，并同意使用这些图片重试视频一次。视频重试按实际调用计费；图片不合适请拒绝，插件不会自动重画。' };
      }

      pause = saved;
      const operation = saved.operationState?.[Number(saved.done) || 0];
      rebuild = rebuildFailedStep(operation, saved.pendingTask);
      savedBody = Boolean(operation?.originalBody && !rebuild);
      effectiveArgs = await estimateArgsFor(config, exec.name, rawArgs, saved);
      const remaining = effectiveArgs.remainingPlan;
      if (remaining?.length === 0) return { kind: 'allow' };
      const lastStep = (saved.steps || []).at(-1);
      resumeSegment = {
        toolName: exec.name,
        done: Number(saved.done) || 0,
        lastSeconds: lastStep?.durationSeconds ?? lastStep?.seconds ?? 0,
        nextSeconds: remaining?.[0]?.seconds ?? 0,
        remainingSeconds: sumStepSeconds(remaining || []),
        remainingSteps: remaining || [],
        inputVideoSeconds: Number(effectiveArgs.inputVideoSeconds) || undefined,
      };
    } catch (error) { return { kind: 'deny', reason: error?.message || String(error) }; }
  }

  // 续做确认框的前半句：第几段做完了、接下来第几段、整条还差多少、还要花多少。
  // 算不出钱就只报秒数，确认框照常弹（不能让估价失败挡住已经确认过的续做）。
  let resumeLead = null;
  if (resumeSegment) {
    const line = segmentContinueLine(resumeSegment);
    let rest = `整条还差 ${resumeSegment.remainingSeconds} 秒`;
    try {
      const measured = await remainingCostText(config, { ...exec, arguments: effectiveArgs }, resumeSegment.remainingSteps, resumeSegment.inputVideoSeconds);
      rest += `（${measured.cost}${measured.remain ? `；${measured.remain}` : ''}）`;
    } catch { /* 估价失败不影响确认框 */ }
    const estimated = effectiveArgs.inputDurationEstimated === true;
    resumeLead = {
      zh: `${line.zh}，${rest}。${estimated ? '参考视频时长未实测，暂按计划估算；若上游返回累计视频，实际费用可能更高。' : ''}`,
      en: `${line.en}; about ${resumeSegment.remainingSeconds}s left in the whole video. ${estimated ? 'Reference duration is unverified and estimated from the plan. Cumulative reference video may cost more. ' : ''}`,
      tailZh: '点「允许」继续往下做；点「拒绝」就先不继续，已经生成好的分段不用重做，之后可用原进度恢复；上游链接过期且本地文件缺失时需先核对取件状态。',
      tailEn: ' Allow to continue; reject to stop here — the segments already generated are kept and you can resume saved progress later if the local files or upstream results remain available.',
    };
  }

  if (approvalPolicy(ctx, exec) === 'never') {
    return {
      kind: 'deny',
      reason: '当前权限模式关闭了审批提示（完全访问），无法做人工确认，已停止调用。'
        + '把权限切到「工作区写入」或「只读」后再生成视频。',
    };
  }

  const args = exec.arguments && typeof exec.arguments === 'object' ? exec.arguments : {};
  const characterChoice = await characterChoiceGate(ctx, config, exec, args);
  if (characterChoice) return characterChoice;

  // ffmpeg 仅影响本地分段合并，不得阻止经费用确认后的模型生成。
  if (isManualKey(config)) {
    assertConfigured(config, resolveApiKey(config));
    const plan = effectiveArgs.remainingPlan ?? estimatePlan(config, exec.name, effectiveArgs);
    const ratio = effectiveArgs.ratio ?? ref(config, 'ratio', 'adaptive');
    const resolution = resolveResolution(config, effectiveArgs);
    let costZh, costEn;
    try {
      const measured = estimateSegmentCosts(config, { ...effectiveArgs, ratio, resolution }, plan);
      costZh = `本段基础估价约¥${measured.segments[0].cny.toFixed(4)}，剩余计划${plan.length}段合计约¥${measured.cny.toFixed(4)}（价目日期${measured.priceDate}，倍率1，最低用量补足未计入）`;
      costEn = `This segment ~CNY ${measured.segments[0].cny.toFixed(4)}; remaining ${plan.length} segments ~CNY ${measured.cny.toFixed(4)} (base estimate, multiplier 1; minimum billing excluded)`;
    } catch (error) { costZh = `无法可靠估价（${error?.message || error}）`; costEn = 'A reliable cost estimate is unavailable'; }
    const nextIndex = resumeSegment?.done ?? 0;
    const standalone = exec.name === 'video_extend';
    const count = nextIndex + plan.length;
    const model = resolveModel(config);
    const characters = (rebuild ? null : pause?.characterReferences) ?? characterSources(config, effectiveArgs).map(url => ({ image_url: { url } }));
    const prompt = String(effectiveArgs.prompt ?? '').trim() || pause?.prompt;
    const input = segmentInputs(config, { ...effectiveArgs, prompt }, plan[0], nextIndex, count,
      pause ? pause.cursor : standalone ? effectiveArgs.startAt : 0, characters, standalone);
    const mode = standalone || plan[0].kind === 'extend' ? 'extend' : 'generate';
    const ratioNotice = seedanceRatioNotice(model, ratio, mode, Boolean(input.firstFrameUrl));
    const audio = input.generateAudio ?? ref(config, 'generateAudio', true);
    let validationNotice = '';
    if (!savedBody && typeof input.prompt === 'string' && Number.isInteger(plan[0]?.seconds)) {
      const { compiled } = mode === 'extend' ? compileExtension(config, input) : compileGeneration(config, input, plan[0].seconds);
      const error = compiled.issues.find(issue => issue.level === 'ERROR');
      if (error) return { kind: 'deny', reason: error.message };
      validationNotice = compiled.issues.filter(issue => issue.level === 'WARNING' && issue.code !== 'SEEDANCE_ADAPTIVE_RATIO')
        .map(issue => issue.message).join('');
    }
    if (!pause) await capture?.();
    const dir = await resolveOutputDir(config, exec, deps);
    validationNotice += await timedStage('delivery_preflight', () =>
      deliveryCheck(config, dir, count > 1 && effectiveArgs.merge !== false, exec.signal));
    const summary = `${effectiveArgs.productionStrategy==='independent_shots'?'独立镜头生成，每镜计费、人物一致性需参考图；':count === 1 && !standalone ? '单段生成；' : '连续续拍；'}${resolveModel(config)} · ${ratio} · ${resolution} · ${audio ? '有音频' : '无音频'} · 本段${plan[0]?.seconds ?? '未知'}秒 · 剩余${plan.map(s => s.seconds).join('+')}秒`;
    return {
      kind: 'ask',
      reason: `${resumeLead?.zh || ''}制作确认：${connectionLabel(config)} ${summary}；${costZh}。按当前 API密钥在渠道的实际用量计费。${ratioNotice}${validationNotice}`,
      displayReason: {
        zh: `${resumeLead?.zh || ''}${summary}；${costZh}。图片及重做另计，按当前 API密钥在渠道的实际用量计费。点「允许」开始本段制作，拒绝则保留已有成果。${ratioNotice}${validationNotice}`,
        en: `${resumeLead?.en || ''}${summary}. ${costEn}. Images and retries cost extra; billed by actual usage. Allow to start this segment; reject to keep existing results.${ratioNotice ? ' Seedance 2.5 requires adaptive aspect ratio for this task. Output inherits the source, so the target ratio is not guaranteed.' : ''}${validationNotice ? ' Review validation and local delivery warnings before allowing this request. ' + validationNotice : ''}`,
      },
    };
  }
  throw Object.assign(new Error('请在设置页选择有效接入方式并保存。'), { code: 'CONFIG_MISSING', missingField: 'connectionMode' });
}
