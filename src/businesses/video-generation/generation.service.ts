import { captureConfirmation } from './workflow/confirmation.js';
import { registerCanvasVideos } from '../canvas/video-generation.js';
import { mediaRuntime } from '../media/runtime.js';
import type { BusinessModule, BusinessRuntime } from '../../app/bootstrap.js';
import { createSegmentReview, assertSegmentReviewed, rememberSegmentProgress } from './workflow/segment-review.js';
import { isVideoDirector } from './prompts/scope.js';
import { projectTool } from './tools/video-project.js';
import { productionFingerprint, assertProjectApproved, resolveApprovedVideoArgs, withProjectApproval } from './workflow/project.js';
import { createStoryboardReviewGuard } from './workflow/storyboard-review.js';
import { createDeliveryOrderGuard } from './workflow/delivery-order.js';
import { createScriptTracker } from './workflow/script-tracking.js';
import { stageTool } from './tools/video-stage.js';
/** Harness 插件入口：注册工具、动态提示词与可选宿主服务。 */
import { withActualCost } from './workflow/actual-cost.js';
import { createLiveProgress, withVideoExecution } from './workflow/execution.js';
import { withResumeLock } from './workflow/resume.js';
import { jsonSafeTool } from '../../shared/utils/json.js';
import { submissionTool } from './tools/media-submission.js';
import { videoTool } from './tools/video-generate.js';
import { extendTool } from './tools/video-extend.js';
import { taskTool } from './tools/video-status.js';
import { setupTool } from './tools/video-setup.js';
import { hyperframesTool } from './internal/hyperframes.js';
import { estimateTool } from './tools/video-estimate.js';
import { configTool } from './tools/video-config.js';
import { buildPromptGuidance } from './prompts/guidance.js';
import { GATED_TOOLS } from './config.js';
import { preflightGate } from './workflow/approval.js';
import { ffmpegInstallOptions } from './media/ffmpeg.js';
import { isManualKey, connectionLabel } from './providers/connection.js';
import { scriptTool } from './tools/video-script.js';
import { evaluationTool } from '../evaluation/index.js';


/**
 * 宿主注入回调的清理函数：只有真的是函数才交给公共生命周期。
 * （宿主没有那项服务时 inject 不跑回调，返回值可能是 undefined。）
 */
function asDisposer(value: unknown): (() => void) | undefined {
  return typeof value === 'function' ? (value as () => void) : undefined;
}

function applyVideoBusiness(runtime: BusinessRuntime) {
  const { ctx, config } = runtime;
  const media = mediaRuntime(runtime);
  runtime.defer(registerCanvasVideos(ctx, config));
  const { deps } = media;
  const segmentReview = createSegmentReview(ctx);
  const segmentObserver = (ctx as any).on('session/event', segmentReview.observe);
  runtime.defer(segmentObserver);
  const storyboardReview = createStoryboardReviewGuard();
  const deliveryOrder = createDeliveryOrderGuard();
  const storyboardObserver = (ctx as any).on('session/event', storyboardReview.observe);
  runtime.defer(storyboardObserver);
  // 标准会话也可手动调用视频工具，续接依据本轮实际调用记录。
  runtime.defer((ctx as any).on('agent/turn-stopping', storyboardReview.continueReview));
  // 交付顺序同样只看会话事件：成片本轮是否已经登记过，决定分段能不能单独展示。
  const deliveryObserver = (ctx as any).on('session/event', deliveryOrder.observe);
  runtime.defer(deliveryObserver);
  // 脚本落盘就是脚本设计阶段的真实终点：由插件收口，助手不必再补一次计时标记。
  const scriptObserver = (ctx as any).on('session/event', createScriptTracker().observe);
  runtime.defer(scriptObserver);
  const register = (tool: DshToolDefinition) => media.register('video', tool);
  const generation = videoTool(config, deps, ctx);
  const extension = extendTool(config, deps, ctx);
  register(jsonSafeTool(stageTool()));
  const project = projectTool(config, ctx, storyboardReview, generation.parameters.properties, extension.parameters.properties, segmentReview);
  register(storyboardReview.trackPresentation(jsonSafeTool(project)));
  register(jsonSafeTool(estimateTool(config)));
  register(storyboardReview.trackPresentation(jsonSafeTool(scriptTool(config))));
  register(jsonSafeTool(submissionTool(config)));
  const rememberVideoResult=async(session,value,exec)=>{
    await Promise.allSettled([deliveryOrder.remember(session,value,exec),rememberSegmentProgress(exec,value)]);
  };
  const live = createLiveProgress();
  runtime.defer(ctx.inject(['webServer'], (host:any) => host.webServer?.register?.({
    kind:'exact', path:'/metaontic-video/live-progress', handler:live.handler,
  })));
  const videoExecution = withVideoExecution(withResumeLock(jsonSafeTool(withActualCost(withProjectApproval(generation, config), config)), 'video_generate', config), rememberVideoResult, undefined, live.update);
  register({...videoExecution,async execute(args,exec) {
    return videoExecution.execute(await resolveApprovedVideoArgs(config,{...exec,name:'video_generate'},args),exec);
  }});
  register(withVideoExecution(withResumeLock(jsonSafeTool(withActualCost(withProjectApproval(extension, config), config)), 'video_extend', config), rememberVideoResult, undefined, live.update));
  register(withVideoExecution(jsonSafeTool(withActualCost(taskTool(config), config))));
  register(jsonSafeTool(setupTool(config)));
  // 雪藏功能：默认不注册，不进入对外技能和提示词，仅供内部显式启用。
  if (process.env.METAONTIC_VIDEO_INTERNAL_HYPERFRAMES === '1') {
    runtime.defer(register(jsonSafeTool(hyperframesTool(config, deps))));
  }
  if (process.env.METAONTIC_VIDEO_INTERNAL_EVALUATION === '1') {
    runtime.defer(register(jsonSafeTool(evaluationTool(config))));
  }
  // 配置工具依赖宿主的 settings 服务；没有该服务时插件其余功能照常可用。
  const cleanup = ctx.inject(['settings'], settingsCtx =>
    runtime.tools.register('video', jsonSafeTool(configTool(config, settingsCtx.settings)), settingsCtx));
  for (const dispose of [asDisposer(cleanup)]) if (dispose) runtime.defer(dispose);
  media.setVideoGuard(async (exec, owner, next) => {
    const storyboardGate = isVideoDirector({ agent: exec.agent }, ctx) ? await storyboardReview.gate(exec) : null;
    if (storyboardGate) return storyboardGate;
    const orderGate = await deliveryOrder.gate(exec);
    if (orderGate) return orderGate;
    if (owner === 'image' || !GATED_TOOLS.includes(exec.name)) return next();
    if (['video_generate', 'video_extend'].includes(exec.name)) {
      try {
        const args=await resolveApprovedVideoArgs(config,exec,exec.arguments || {});
        if(args!==exec.arguments) exec={...exec,arguments:args};
        await assertSegmentReviewed(exec,args);
        await assertProjectApproved(config,exec,args);
      }
      catch (error) { return { kind: 'deny', reason: error?.message || String(error) }; }
    }
    try {
      return await preflightGate(ctx, config, exec, deps, saved =>
        captureConfirmation(config, exec, exec.arguments, productionFingerprint(config, exec.name, exec.arguments), saved));
    } catch (error) {
      const message = error?.message || String(error);
      if (exec.name === 'video_setup') {
        const command = ffmpegInstallOptions().installs[0].command;
        return {
          kind: 'ask',
          reason: `人工确认：准备执行安装命令「${command}」（预检本身出错：${message}）。`,
          displayReason: {
            zh: `准备在这台电脑上装 ffmpeg：${command}。点了「允许」才会执行。`,
            en: `About to install ffmpeg on this machine: ${command}. It runs only after you allow it.`,
          },
        };
      }
      if (isManualKey(config)) return {
        kind: 'ask',
        reason: `人工确认：调用${connectionLabel(config)}（预检异常：${message}）。`,
        displayReason: { zh: `本次通过${connectionLabel(config)}调用视频模型，按实际调用计费。预检异常：${message}。确认后继续。`, en: `Call the video model with actual usage billing. Preflight error: ${message}. Confirm to continue.` },
      };
      return {
        kind: 'ask',
        reason: `人工确认：调用视频模型（预估费用没算出来：${message}）。`,
        displayReason: {
          zh: `本次会调用视频模型，但预估费用没算出来（${message}）。`
            + '点了「允许」才会真正调用。',
          en: 'This will call the video model, but the cost estimate failed. '
            + 'The call runs only after you allow it.',
        },
      };
    }
  });
}

export const videoBusiness: BusinessModule = { id: 'video', apply: applyVideoBusiness, prompt: buildPromptGuidance };
