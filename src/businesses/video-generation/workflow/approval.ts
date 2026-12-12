import { compileSeedancePrompt, reviewedSegmentAudio, seedanceRatioNotice } from '../providers/seedance-prompt.js';
import { estimateSegmentCosts } from '../tools/video-estimate.js';
import { characterChoiceGate } from './character-choice.js';
/** workflow/approval：从宿主入口拆出的独立职责模块。 */
import { isManualKey, connectionLabel, assertConfigured, resolveApiKey, resolveModel } from '../providers/connection.js';
import { estimatePlan } from './costs.js';
import { clampInteger } from '../../../shared/utils/validation.js';
import { ref, MIN_SECONDS, MAX_SEGMENTS, resolveResolution } from '../config.js';
import { sumStepSeconds, resolveSegmentSeconds, modelMaxSeconds } from './planning.js';
import { ffmpegInstallOptions, hasFfmpeg, resolveBinary } from '../media/ffmpeg.js';
import { resumeDirOf, readPauseFile, resumePlanFrom, assertResumeConnection } from './resume.js';

function approvalExcerpt(value: unknown, limit = 360) {
  const text = String(value || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  return text.length > limit ? `${text.slice(0, limit).trimEnd()}…（已截短）` : text || '未提供图片描述';
}

function imageApprovalSummary(value: unknown) {
  const text = String(value || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
    || '按当前图片描述生成';
  return Array.from(text).slice(0, 60).join('');
}

function approvalImageSource(value: unknown) {
  const source = String(value || '').trim();
  if (!source) return '未指定原图';
  if (/^data:/i.test(source) || /^[A-Za-z0-9+/]{128,}={0,2}$/.test(source)) return '当前对话提供的内嵌图片';
  if (source === 'latest') return '当前对话最近上传的图片';
  try {
    const url = new URL(source);
    if (['http:', 'https:'].includes(url.protocol)) {
      const file = url.pathname.split('/').filter(Boolean).at(-1);
      return `图片链接 ${url.hostname}${file ? `/${file}` : ''}`;
    }
  } catch { /* Treat non-URL values as local paths or attachment labels. */ }
  const file = source.split(/[\\/]/).filter(Boolean).at(-1);
  return file || '当前指定的参考图';
}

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

export function approvalPolicy(ctx, exec) {
  try {
    const approval = ctx.get('approval');
    if (!approval) return 'missing';
    const session = exec?.agent?.session;
    const override = session && typeof approval.overrideOf === 'function'
      ? approval.overrideOf(session)
      : undefined;
    return override || approval.config?.policy || 'ask';
  } catch {
    return 'ask';
  }
}

const IMAGE_RATIOS = new Set(['1:1', '4:3', '3:2', '16:9', '3:4', '2:3', '9:16']);

/**
 * 装 ffmpeg 前的确认：安装命令要在本机跑，必须让用户先看清楚是什么、再决定装不装。
 * （只检查不安装的调用直接放行，不用打扰用户。）
 */
function setupGate(ctx, exec) {
  const args = exec.arguments && typeof exec.arguments === 'object' ? exec.arguments : {};
  if (args?.install !== true) return { kind: 'allow' };

  const { os, installs, bootstrap } = ffmpegInstallOptions();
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
 * 要合并的长视频遇上「本机没有 ffmpeg」：不往下走，把这次调用退回去，
 * 让模型在对话框里和用户确认「要不要现在装 ffmpeg」——同意就装（宿主会弹审批），
 * 不想装就带 merge:false 重发，只拿分段列表。
 *
 * 返回 null 表示不用拦（不需要合并、或本机已经能跑 ffmpeg）。
 */
export async function ffmpegConsentGate(config, exec, args) {
  if (exec.name !== 'video_generate' && exec.name !== 'video_extend') return null;
  // 用户已经明确说要「只返回分段」，就别再拦了。
  if (args?.merge === false) return null;

  let plan = null;
  // 续做时：合并的文件数 = 已经生成好的段 + 这次要跑的段，所以两边都要算进来。
  let doneSteps = [];
  try {
    const gateArgs = await estimateArgsFor(config, exec.name, args);
    if (gateArgs?.merge === false) return null;
    plan = gateArgs.remainingPlan ?? estimatePlan(config, exec.name, gateArgs);
    const dir = resumeDirOf(args?.resume);
    if (dir) {
      const data = await readPauseFile(dir);
      doneSteps = (data.steps || []).map((step) => ({ kind: step.kind, seconds: step.seconds }));
    }
  } catch {
    plan = null;
  }
  const allSteps = [...doneSteps, ...(plan || [])];
  if (!plan || allSteps.length < 2) return null;
  if (await hasFfmpeg(config, exec.signal)) return null;

  const { os, installs } = ffmpegInstallOptions();
  const command = installs[0].command;
  const sizes = allSteps.map((step) => `${step.seconds}s`).join(' + ');
  const binary = resolveBinary(config, 'ffmpegBinary', 'ffmpeg');
  const lines = [
    `本机没有 ${binary}，本次计划总时长是 ${allSteps.reduce((sum, step) => sum + step.seconds, 0)} 秒`
      + `（会拆成 ${allSteps.length} 段：${sizes}），没有 ffmpeg 就没法合并成一条，所以先停下来了，`
      + '还没有调用模型、没有产生费用。',
    '请在对话框里先和用户确认，不要自己绕过这一步：',
    `1) 问用户要不要现在装 ffmpeg —— 说清他的系统（${os}）和命令：${command}`,
    '   （装好后，已有任务用原resume重试下载或合并；尚未提交的新任务再确认生成费用）。',
    '2) 用户同意安装：调用 video_setup（install:true）——插件会执行上面的命令，'
      + '宿主会先把这条命令拿给用户确认；装完它会自己验证，成功后你按原 duration 重新调用 '
      + 'video_generate 继续生成即可（一般是先装包管理器：本机连 brew 都没有时，'
      + 'video_setup 会返回 nextStep，用 target:"package-manager" 再装一次）。',
    '3) 用户不想装、或者装不了：带 `merge:false` 重新调用 video_generate，'
      + '插件就只生成并返回分段列表（每段上游链接，不下载本地文件），这次不会再拦。',
    '已经装过但不在默认位置的话，把绝对路径填进插件设置里的「ffmpeg 路径」也一样管用；'
      + '安装包自带 ffprobe，分段时长探测会一起解决。',
  ];
  return {
    kind: 'deny',
    reason: lines.join('\n'),
    info: { ffmpegMissing: true, os, command, segments: allSteps.length },
  };
}

/**
 * 读取本次真实剩余计划；费用只估当前会执行的一段，环境预检检查完整计划。
 * 续做使用暂停记录，不把剩余秒数重新拆段。待查询任务和交付重试不新增生成费用。
 */
export async function estimateArgsFor(config, toolName, args) {
  const dir = resumeDirOf(args?.resume);
  if (!dir) return args;
  const data = await readPauseFile(dir);
  assertResumeConnection(data, config, args);
  const merged = { ...(data.options || {}), ...args };
  let plan;
  if (toolName === 'video_generate') {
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
  }
  const previous = (data.steps || []).at(-1);
  const measuredSeconds = previous?.durationSeconds;
  const hasMeasuredDuration = Number.isFinite(measuredSeconds) && measuredSeconds > 0;
  return { ...merged, inputVideoSeconds: hasMeasuredDuration ? measuredSeconds : previous?.seconds ?? merged.inputVideoSeconds,
    inputDurationEstimated: Boolean(previous && !hasMeasuredDuration && plan[0]?.kind === 'extend'),
    remainingPlan: data.pendingTask || data.deliveryPending ? [] : plan,
    duration: sumStepSeconds(plan) };
}

export async function preflightGate(ctx, config, exec) {
  // 装环境：只有真要装的时候才拦（让用户先看到命令）；纯检查放行。
  if (exec.name === 'video_setup') return setupGate(ctx, exec);

  if (exec.name === 'media_submission') {
    if (exec.arguments?.action === 'get') return { kind: 'allow' };
    if (approvalPolicy(ctx, exec) === 'never') return { kind: 'deny', reason: '需要用户确认原提交的核对结果。' };
    return { kind: 'ask', reason: exec.arguments?.taskId ? '确认将防重记录关联到渠道侧核对出的原任务 ID，不重新生成。' : '请确认已经在渠道侧核对：原请求没有创建任务。解锁后再生成会产生新费用；若原任务实际存在，可能重复扣费。' };
  }
  if (exec.name === 'video_prepare_image') {
    if (String(exec.arguments?.taskId || '').trim()) {
      const args = exec.arguments;
      const hasGenerationInput = ['prompt', 'approvalSummary', 'image', 'sourceTaskId', 'ratio', 'quality', 'style', 'seed']
        .some(key => args[key] !== undefined);
      if (hasGenerationInput || ![undefined, 'create_image', 'edit_image', 'create_character', 'convert_reference'].includes(args.operation)) {
        return { kind: 'deny', reason: 'taskId 仅用于查询已提交任务，不能同时携带新建、编辑或其他操作参数。未提交新任务，也不会产生新的生成费用。' };
      }
      return { kind: 'allow' }; // 只查询和取件，不创建新的付费任务。
    }
    const operation = exec.arguments?.operation;
    if (operation === 'list_history') {
      const hasOtherInput = ['taskId', 'sourceTaskId', 'image', 'prompt', 'approvalSummary', 'ratio', 'quality', 'style', 'seed']
        .some(key => exec.arguments[key] !== undefined);
      return hasOtherInput
        ? { kind: 'deny', reason: 'list_history 仅用于读取当前会话历史图片，不能与生成、编辑或任务参数混用。未提交图片任务，也不会产生费用。' }
        : { kind: 'allow' }; // 只读本地当前会话版本索引，不调用图片模型。
    }
    if (!['create_image', 'edit_image', 'create_character', 'convert_reference'].includes(operation)) {
      return { kind: 'deny', reason: '必须明确指定图片用途；商品使用create_image，人物角色图使用create_character，真人照片转换使用convert_reference。未提交图片任务，也不会产生费用。' };
    }
    if (['create_character', 'convert_reference'].includes(operation) && exec.arguments?.subjectKind !== 'person') {
      return { kind: 'deny', reason: '人物角色生成和真人照片转换必须明确标记subjectKind:"person"；商品、场景和道具不能进入该流程。未提交图片任务，也不会产生费用。' };
    }
    if (operation === 'edit_image') {
      const hasImage = typeof exec.arguments?.image === 'string' && Boolean(exec.arguments.image.trim());
      const hasSourceTaskId = typeof exec.arguments?.sourceTaskId === 'string' && Boolean(exec.arguments.sourceTaskId.trim());
      if (hasImage === hasSourceTaskId) return { kind: 'deny', reason: '改图必须且只能指定一个有效底图：image 或当前会话成功版本的 sourceTaskId。未提交任务，也不会产生费用。' };
    }
    if (operation === 'create_image' && (exec.arguments?.image !== undefined || exec.arguments?.sourceTaskId !== undefined)) {
      return { kind: 'deny', reason: '新建图片不能携带编辑底图；如需基于图片修改，请明确使用 edit_image。未提交任务，也不会产生费用。' };
    }
    const imageRatio = String(exec.arguments?.ratio || '').trim();
    if (['create_image', 'edit_image'].includes(operation) && !IMAGE_RATIOS.has(imageRatio)) {
      return { kind: 'deny', reason: imageRatio
        ? '图片比例无效。请使用 1:1、4:3、3:2、16:9、3:4、2:3 或 9:16。未提交任务，也不会产生费用。'
        : '图片比例尚未确认。请先让用户选择常用比例：1:1（方图）、16:9（横屏）、9:16（竖屏），也可选4:3、3:2、3:4或2:3。未提交任务，也不会产生费用。' };
    }
    if (approvalPolicy(ctx, exec) === 'never') return { kind: 'deny', reason: '当前权限模式无法进行图片调用确认。' };
    const creating = operation === 'create_character';
    if (operation === 'create_image' || operation === 'edit_image') {
      const high = exec.arguments?.quality === 'high';
      const preview = exec.arguments?.quality === 'preview'
        || (exec.arguments?.quality == null && ['create_image', 'edit_image'].includes(operation));
      const qualityLabel = high ? '约2K高清' : preview ? '约1K预览' : '约2K图片';
      const content = imageApprovalSummary(exec.arguments?.approvalSummary || exec.arguments?.prompt);
      const source = operation === 'edit_image'
        ? exec.arguments?.sourceTaskId
          ? `\n修改历史图片版本：taskId=${String(exec.arguments.sourceTaskId)}`
          : `\n修改原图：${approvalImageSource(exec.arguments?.image)}`
        : '';
      const detail = high
        ? '这会使用约2K规格提交一张高清图片，按实际渠道调用单独计费。'
        : preview
          ? '先生成约1K低分辨率预览，按实际渠道调用单独计费；用户确认预览后还需另行询问是否生成高清版。'
          : '生成约2K图片，按实际渠道调用单独计费。';
      return {
        kind:'ask',
        reason:operation === 'edit_image'
          ? `调用 Seedream 根据指定原图修改图片：${content}。${detail}`
          : `调用 Seedream 按用户需求生成图片：${content}。${detail}`,
        displayReason: {
          zh: `${operation === 'edit_image' ? '修改' : '生成'}1张图片（${qualityLabel}，${imageRatio}）${source}\n用户诉求摘要：${content}\n${detail}`,
          en: `${operation === 'edit_image' ? 'Edit' : 'Generate'} one image (${qualityLabel}, ${imageRatio})${source ? `\nSource: ${exec.arguments?.sourceTaskId ? `taskId=${String(exec.arguments.sourceTaskId)}` : approvalImageSource(exec.arguments?.image)}` : ''}\nRequest summary: ${content}\nBilled separately based on actual provider usage.`,
        },
      };
    }
    if (!creating && exec.arguments?.characterType === 'realistic') return { kind: 'deny', reason: '真人限制转换必须使用非真人风格，不能转换为真人写实。' };
    const characterLabel = exec.arguments?.characterType === 'realistic' ? '真人写实' : '非真人';
    if (creating) {
      const content = approvalExcerpt(exec.arguments?.prompt);
      const style = approvalExcerpt(exec.arguments?.style, 100);
      return { kind: 'ask', reason: '调用Seedream按文字生成角色参考图，图片单独计费。完成后先展示并核对角色和风格，确认后才用于视频；视频生成另行确认和计费。', displayReason: {
        zh: `生成1张${characterLabel}角色参考图\n角色设定：${content}\n画面风格：${style}\n图片调用单独计费。生成后先看图确认；现在不会生成视频。是否同意？`,
        en: `Generate one ${exec.arguments?.characterType === 'realistic' ? 'photorealistic' : 'stylized'} character reference image.\nCharacter: ${content}\nStyle: ${style}\nBilled separately; review it before any separately confirmed video generation.`,
      } };
    }
    const source = approvalImageSource(exec.arguments?.image);
    const style = approvalExcerpt(exec.arguments?.style, 160);
    return { kind: 'ask', reason: '调用 Seedream 将真人参考图转为非真人风格；图片生成单独按实际调用计费，视频费用另计。', displayReason: {
      zh: `转换1张参考图：${source}\n目标风格：${style}\n图片生成单独按实际调用计费，视频费用另计。确认后开始处理。`,
      en: `Convert one reference image (${source}) to this stylized look: ${style}\nImage generation is billed separately; video costs are separate.`,
    } };
  }

  if (exec.arguments?.resume && exec.arguments?.cumulativePreview === true) return { kind: 'allow' };
  const rawArgs = exec.arguments && typeof exec.arguments === 'object' ? exec.arguments : {};
  let effectiveArgs = rawArgs;
  // 续做入口就是「每段确认」那一关：这一步拿到暂停记录里的进度，确认框才说得清是第几段。
  let resumeSegment = null;
  let savedBody = false;
  if (resumeDirOf(rawArgs.resume)) {
    try {
      const saved = await readPauseFile(resumeDirOf(rawArgs.resume));
      if (Object.values(saved.operationState || {}).some((state: any) => state.phase === 'review')) {
        if (rawArgs.referenceImagesReviewed !== true) return { kind: 'allow' }; // 只返回图片预览，不能提交视频。
        if (approvalPolicy(ctx, exec) === 'never') return { kind: 'deny', reason: '需要确认转换图片效果与视频重试。' };
        return { kind: 'ask', reason: '请确认已看过转换后的全部图片，图片已呈现非真人风格且符合要求，并同意使用这些图片重试视频一次。视频重试按实际调用计费；图片不合适请拒绝，插件不会自动重画。' };
      }

      savedBody = Boolean(saved.operationState?.[Number(saved.done) || 0]?.originalBody);
      effectiveArgs = await estimateArgsFor(config, exec.name, rawArgs);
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

  // 长视频要在本机合并，缺 ffmpeg 就先停下来：把这次调用退回去，
  // 让模型在对话框里问用户「要不要授权我装 ffmpeg」，而不是闷头生成再丢一堆分段。
  const consent = await ffmpegConsentGate(config, exec, args);
  if (consent) return consent;
  if (isManualKey(config)) {
    assertConfigured(config, resolveApiKey(config));
    const plan = effectiveArgs.remainingPlan ?? estimatePlan(config, exec.name, effectiveArgs);
    const ratio = effectiveArgs.ratio ?? ref(config, 'ratio', '9:16');
    const resolution = resolveResolution(config, effectiveArgs);
    let costZh, costEn;
    try {
      const measured = estimateSegmentCosts(config, { ...effectiveArgs, ratio, resolution }, plan);
      costZh = `本段基础估价约¥${measured.segments[0].cny.toFixed(4)}，剩余计划${plan.length}段合计约¥${measured.cny.toFixed(4)}（价目日期${measured.priceDate}，倍率1，最低用量补足未计入）`;
      costEn = `This segment ~CNY ${measured.segments[0].cny.toFixed(4)}; remaining ${plan.length} segments ~CNY ${measured.cny.toFixed(4)} (base estimate, multiplier 1; minimum billing excluded)`;
    } catch (error) { costZh = `无法可靠估价（${error?.message || error}）`; costEn = 'A reliable cost estimate is unavailable'; }
    const nextIndex = resumeSegment?.done ?? 0;
    const nextFrame = effectiveArgs.shotFrames?.[nextIndex];
    const isExtension = plan[0]?.kind === 'extend' || exec.name === 'video_extend';
    const mode = isExtension ? 'extend' : 'generate';
    const model = resolveModel(config);
    const firstFrame = Boolean(nextFrame?.firstFrameUrl || effectiveArgs.firstFrameUrl);
    const ratioNotice = seedanceRatioNotice(model, ratio, mode, firstFrame);
    const segmentPrompt = effectiveArgs.segmentPrompts?.[nextIndex];
    const nextPrompt = segmentPrompt || effectiveArgs.prompt;
    const defaultAudio = effectiveArgs.generateAudio ?? ref(config, 'generateAudio', true);
    const audio = exec.name === 'video_generate' && typeof segmentPrompt === 'string' ? reviewedSegmentAudio(segmentPrompt, defaultAudio) : defaultAudio;
    let validationNotice = '';
    if (!savedBody && typeof nextPrompt === 'string' && Number.isInteger(plan[0]?.seconds)) {
      const compiled = compileSeedancePrompt({
        model, mode, creativeIntent: nextPrompt, seconds: plan[0].seconds, ratio, resolution, generateAudio: audio,
        referenceAssets: isExtension ? ['reference_video'] : firstFrame ? ['first_frame'] : [],
      });
      const error = compiled.issues.find(issue => issue.level === 'ERROR');
      if (error) return { kind: 'deny', reason: error.message };
      validationNotice = compiled.issues.filter(issue => issue.level === 'WARNING' && issue.code !== 'SEEDANCE_ADAPTIVE_RATIO')
        .map(issue => issue.message).join('');
    }
    const summary = `${effectiveArgs.productionStrategy==='independent_shots'?'独立镜头生成，每镜计费、人物一致性需参考图；':'连续续拍；'}${resolveModel(config)} · ${ratio} · ${resolution} · ${audio ? '有音频' : '无音频'} · 本段${plan[0]?.seconds ?? '未知'}秒 · 剩余${plan.map(s => s.seconds).join('+')}秒`;
    return {
      kind: 'ask',
      reason: `${resumeLead?.zh || ''}制作确认：${connectionLabel(config)} ${summary}；${costZh}。按当前 API密钥在渠道的实际用量计费。${ratioNotice}${validationNotice}`,
      displayReason: {
        zh: `${resumeLead?.zh || ''}${summary}；${costZh}。图片及重做另计，按当前 API密钥在渠道的实际用量计费。点「允许」开始本段制作，拒绝则保留已有成果。${ratioNotice}${validationNotice}`,
        en: `${resumeLead?.en || ''}${summary}. ${costEn}. Images and retries cost extra; billed by actual usage. Allow to start this segment; reject to keep existing results.${ratioNotice ? ' Seedance 2.5 requires adaptive aspect ratio for this task. Output inherits the source, so the target ratio is not guaranteed.' : ''}${validationNotice ? ' Review prompt validation warnings before allowing this request.' : ''}`,
      },
    };
  }
  throw new Error('请在设置页选择有效接入方式并保存。');
}
