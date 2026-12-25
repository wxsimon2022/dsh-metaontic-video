import type { BusinessRuntime } from '../../app/bootstrap.js';
import { registerLibraryAssets } from './integrations/assets.js';
import { registerConnectionCheck } from './integrations/connection-check.js';
import { GATED_TOOLS } from './config.js';
import { withMediaPreview } from './workflow/media-preview.js';

type Guard = (exec: DshToolExec, owner: string | undefined, next: () => Promise<DshPreExecuteDecision>) => Promise<unknown>;
type ImageGuard = (ctx: DshContext, exec: DshToolExec) => Promise<DshPreExecuteDecision>;

// A single host can mount several plugin instances. Never share readiness or workdirs across them.
const instances = new WeakMap<BusinessRuntime, ReturnType<typeof createMediaRuntime>>();

export function mediaRuntime(runtime: BusinessRuntime) {
  let instance = instances.get(runtime);
  if (!instance) {
    instance = createMediaRuntime(runtime);
    instances.set(runtime, instance);
  }
  return instance;
}

function createMediaRuntime(runtime: BusinessRuntime) {
  const { ctx, config, tools, defer } = runtime;
  const deps: Record<string, any> = {};
  let videoGuard: Guard | undefined;
  let imageGuard: ImageGuard | undefined;
  let ready = false;
  defer(registerConnectionCheck(ctx, config));
  defer(registerLibraryAssets(ctx));
  defer(ctx.inject(['workingDirectory'], host => {
    deps.workdir = host.workingDirectory;
    return () => { deps.workdir = undefined; };
  }));

  const deny = () => ({ kind: 'deny' as const, reason: '人工确认服务未就绪，已停止操作，未提交付费任务。' });
  try {
    defer(ctx.on('tools/pre-execute', async (exec, next) => {
      const owner = tools.owner(exec.name);
      if (owner && ['video', 'film-director', 'image'].includes(owner) && !tools.allowed(owner, exec)) {
        return { kind: 'deny', reason: tools.denialReason(owner, exec) };
      }
      if (owner !== 'image' && !tools.allowed('video', exec)) return next();
      const dispatch = async () => {
        if (owner !== 'image' || !GATED_TOOLS.includes(exec.name)) return next();
        if (!imageGuard) return deny();
        try { return await imageGuard(ctx, exec); }
        catch { return deny(); }
      };
      // Keep storyboard and delivery checks before any charge, including reference images.
      if (videoGuard) return videoGuard(exec, owner, dispatch);
      if (owner === 'video' && GATED_TOOLS.includes(exec.name)) return deny();
      return dispatch();
    }));
    ready = true;
  } catch (error) {
    ctx.logger?.warn?.(`metaontic-video: 调用前的人工确认卡口注册失败：${error?.message || error}`);
  }
  defer(() => {
    ready = false;
    instances.delete(runtime);
  });
  return {
    deps,
    setVideoGuard(guard: Guard) { videoGuard = guard; },
    setImageGuard(guard: ImageGuard) { imageGuard = guard; },
    register(owner: 'video' | 'image', tool: DshToolDefinition) {
      const guarded = !GATED_TOOLS.includes(tool.name) ? tool : { ...tool, async execute(args, exec) {
        if (!ready || !(owner === 'image' ? imageGuard : videoGuard)) throw new Error(deny().reason);
        return tool.execute(args, exec);
      } };
      return tools.register(owner, withMediaPreview(guarded));
    },
  };
}
