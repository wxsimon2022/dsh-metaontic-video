import { canvasSpec } from '../image-spec.js';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { dshHome } from '../../shared/paths/index.js';
import { DATA_DIR, SEEDREAM_MODELS } from '../../shared/constants/plugin.js';
import { assertConfigured, imageConfig, isVolcengine, resolveApiKey, resolveBaseUrl } from '../video-generation/providers/connection.js';
import { checkConnections } from '../video-generation/providers/connection-check.js';
import { generateSeedreamImage } from '../video-generation/providers/seedream.js';
import { submissionIdentity, submissionRecordId, readSubmission } from '../video-generation/providers/submissions.js';
import { findLibraryUpload, resolveAssetWorkspace } from '../video-generation/assets/storage.js';
import { resolveImageInput } from '../video-generation/media/references.js';
import type { CanvasRun, ImageConfig } from './types.js';

type Record = CanvasRun & { connection: string; submissionId?: string };
const route = '/metaontic-video/canvas-image';
const validId = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id);

export function registerCanvasImages(ctx, liveConfig) {
  return ctx.inject(['webServer'], scope => {
    if (typeof scope.webServer?.register !== 'function') return;
    const service = createCanvasImageService(scope, liveConfig);
    const dispose = scope.webServer.register({
      kind:'exact', path:route,
      async handler(req, res) {
        let response: Response;
        try {
          if (req.method !== 'POST') {
            response = Response.json({ message:'图片服务需要 POST 请求。' }, { status:405 });
          } else {
            const chunks: Buffer[] = [];
            let size = 0;
            for await (const chunk of req) {
              const bytes = Buffer.from(chunk);
              size += bytes.length;
              if (size > 60000) break;
              chunks.push(bytes);
            }
            if (size > 60000) {
              response = Response.json({ message:'图片请求内容过长。' }, { status:413 });
            } else {
              const protocol = req.socket?.encrypted ? 'https:' : 'http:';
              response = await service.fetch(new Request(new URL(route, protocol + '//' + req.headers.host), {
                method:'POST', headers:req.headers, body:Buffer.concat(chunks).toString('utf8'),
              }));
            }
          }
        } catch {
          response = Response.json({ message:'Harness 图片服务请求无法读取。' }, { status:400 });
        }
        res.statusCode = response.status;
        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.setHeader('cache-control', 'no-store');
        res.end(await response.text());
      },
    });
    return () => { service.dispose(); dispose?.(); };
  });
}

function createCanvasImageService(ctx, liveConfig) {
  const root = path.join(dshHome(), 'state', DATA_DIR, 'canvas-images');
  const file = (id: string) => path.join(root, id + '.json');
  const load = async (id: string): Promise<Record> => JSON.parse(await readFile(file(id), 'utf8'));
  const active = new Set<string>();
  const offers = new Map<string, { config: ImageConfig; connection: ReturnType<typeof imageConfig>; image?: string; expires: number }>();

  function connection() {
    const config = imageConfig(liveConfig);
    if (isVolcengine(config)) throw new Error('请在插件设置中切换到 MetaOntic AI 图片接入。');
    assertConfigured(config, resolveApiKey(config));
    if (!SEEDREAM_MODELS.includes(config.imageModel)) throw new Error('请在插件设置中选择 Seedream 5.0 Pro 图片模型。');
    return config;
  }

  const deniedModels = new Map<string, Set<string>>();
  let permission: { identity:string; expires:number; models:Promise<string[] | undefined> } | undefined;
  function availableModels(config) {
    const identity = submissionIdentity(config);
    if (permission?.identity === identity && permission.expires > Date.now()) return permission.models;
    // Keep verification tied to the resolved image key. The probe never creates a generation task.
    const probe = {...config,imageUseVideoKey:true};
    const models = checkConnections(probe,{imageOnly:true}).then(result=>result.checks[0]?.availableModels);
    permission = {identity,expires:Date.now()+90000,models};
    return models;
  }

  async function process(run: Record, config, body?) {
    active.add(run.id);
    async function save() {
      const temp = file(run.id) + '.' + randomUUID() + '.tmp';
      await writeFile(temp, JSON.stringify(run), { flag:'wx', mode:0o600 });
      await rename(temp, file(run.id));
    }
    try {
      await generateSeedreamImage(config, body, undefined, run.taskId, {
        scope:run.id,
        async onCreated(taskId) { run.taskId = taskId; await save(); },
        async onCompleted(result) {
          run.image = { name:'生成图片', url:result.imageUrl, runId:run.id };
          run.state = 'complete';
          run.completedAt = new Date().toISOString();
          await save();
        },
      });
    } catch (error) {
      if (run.state !== 'complete') {
        run.submissionId = error.submissionId || run.submissionId;
        run.state = error.terminal || (error.status >= 400 && error.status < 500 && error.status !== 408 && !run.taskId) ? 'failed' : 'unknown';
        if (error.code === 'provider_auth') {
          permission = undefined;
          if (!run.taskId && error.status === 403 && body?.model) {
            const denied = deniedModels.get(run.connection) ?? new Set<string>();
            denied.add(body.model);
            deniedModels.set(run.connection, denied);
          }
        }
        run.message = run.state === 'failed'
          ? error.code === 'provider_auth'
            ? `中转站拒绝本次图片请求（HTTP ${error.status}）。请更换模型，或在插件设置检查图片 API 密钥与模型权限。权限更新后可重新检查模型。`
            : error.code === 'provider_quota_exceeded' ? '图片 API 密钥的渠道额度不足。'
              : error.code === 'provider_rate_limited' ? '图片渠道限流，请稍后重新确认费用。'
                : '图片生成失败，请检查模型参数或参考素材。'
          : !run.taskId && run.submissionId ? '提交状态未知。请用 media_submission 核对记录 ' + run.submissionId
            : '任务尚未取回，请核对原任务状态。';
        await save();
      }
    } finally { active.delete(run.id); }
  }

  const expiry = setInterval(() => {
    for (const [id, offer] of offers) if (offer.expires <= Date.now()) offers.delete(id);
  }, 30000);
  expiry.unref();
  return {
    dispose() { clearInterval(expiry); offers.clear(); },
    async fetch(request: Request) {
      const reply = (data, status = 200) => Response.json(data, { status, headers:{ 'Cache-Control':'no-store' } });
      try {
        const origin = request.headers.get('origin');
        const desktop = origin === 'dsh-app://app';
        if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json' ||
          !desktop && (request.headers.get('sec-fetch-site') === 'cross-site' ||
            origin && origin !== new URL(request.url).origin)) {
          return reply({ message:'Harness 拒绝了图片服务请求，请从工作台重新打开创作画布。' }, 403);
        }
        const raw = await request.text();
        if (raw.length > 20000) return reply({}, 413);
        const input = JSON.parse(raw);
        if (input.action === 'models') {
          try {
            const config = connection();
            if (input.refresh === true) {
              permission = undefined;
              deniedModels.delete(submissionIdentity(config));
            }
            const verified = await availableModels(config);
            const denied = deniedModels.get(submissionIdentity(config));
            const models = (verified ?? SEEDREAM_MODELS).filter(model => !denied?.has(model));
            return reply({model:config.imageModel,models,
              message:models.length < SEEDREAM_MODELS.length
                ? models.length ? '仅显示当前可选模型。'
                  : '当前图片 API 密钥没有可用的 Seedream 模型权限。请检查插件设置。'
                : undefined});
          }
          catch (error) { return reply({ message:error.message }); }
        }
        if (input.action === 'prepare') {
          const config = input.config as ImageConfig;
          if (!SEEDREAM_MODELS.includes(config?.model) || typeof config.prompt !== 'string' || !config.prompt.trim() || config.prompt.length > 5000) {
            return reply({ message:'请选择已配置的图片模型，并填写 1–5000 字图片描述。' }, 400);
          }
          if (!canvasSpec(config)) return reply({message:'图片比例或分辨率无效。'}, 400);
          const snapshot = connection();
          const verified = await availableModels(snapshot);
          if (deniedModels.get(submissionIdentity(snapshot))?.has(config.model) ||
            (verified && !verified.includes(config.model))) {
            return reply({message:'当前图片 API 密钥未授权所选模型。请选择可用型号或在插件设置更换密钥。'},403);
          }
          let image: string | undefined;
          try {
            if (config.reference?.assetId) {
              const workspace = await resolveAssetWorkspace(ctx, config.reference.workspace || '');
              const asset = await findLibraryUpload(workspace, config.reference.assetId);
              if (asset?.kind !== 'image') throw new Error();
              const reference = await resolveImageInput(asset.localPath, '参考图');
              if (typeof reference.url !== 'string') throw new Error();
              image = reference.url;
            } else if (config.reference) {
              if (!validId(config.reference.runId)) throw new Error();
              image = (await load(config.reference.runId)).image?.url;
              if (!image) throw new Error();
            }
          } catch { return reply({ message:'参考图不可用，请更换或解除引用。' }, 400); }
          for (const [id, offer] of offers) if (offer.expires <= Date.now()) offers.delete(id);
          if (offers.size >= 20) return reply({ message:'待确认数量过多，请稍后再试。' }, 429);
          const id = randomUUID();
          offers.set(id, { config, connection:snapshot, image, expires:Date.now()+120000 });
          return reply({ id });
        }
        if (!validId(input.id)) return reply({}, 400);
        if (input.action === 'submit' && input.confirmed === true) {
          const offer = offers.get(input.id);
          if (!offer || offer.expires <= Date.now()) return reply({ rejected:true, message:'确认已失效，请重新确认费用。' }, 409);
          offers.delete(input.id);
          const { config, connection: snapshot, image } = offer;
          await mkdir(root, { recursive:true, mode:0o700 });
          const body = { model:config.model, prompt:config.prompt, size:canvasSpec(config)!.size, n:1,
            response_format:'url', watermark:false, ...(image ? { image:[image] } : {}) };
          const requestPath = /\/v1$/i.test(resolveBaseUrl(snapshot)) ? '/tasks/doubao' : '/v1/tasks/doubao';
          const run: Record = { id:input.id, state:'running', connection:submissionIdentity(snapshot),
            submissionId:submissionRecordId(snapshot, requestPath, body) };
          await writeFile(file(run.id), JSON.stringify(run), { mode:0o600, flag:'wx' });
          void process(run, snapshot, body).catch(() => {});
          return reply({ state:run.state });
        }
        if (input.action === 'status' || input.action === 'resume') {
          let run = await load(input.id).catch(error => {
            if (error.code === 'ENOENT') return null;
            throw error;
          });
          if (!run) return reply({ id:input.id, state:'unknown', message:'找不到任务记录。请先核对渠道提交状态。' });
          // A poll may read the old checkpoint just as a worker writes its final state.
          if (run.state === 'running' && !active.has(run.id)) run = await load(run.id);
          if (input.action === 'resume' && !active.has(run.id) && ['unknown','running'].includes(run.state)) {
            if (!run.taskId && run.submissionId) {
              const record = await readSubmission(run.submissionId).catch(error => {
                if (error.code === 'ENOENT') return null;
                throw error;
              });
              if (!record) return reply({ id:run.id, state:'failed', message:'原提交记录已解除锁定，可以重新确认费用。' });
              if (record.scope === run.id && record.identity === run.connection) run.taskId = record.taskId;
            }
            if (!run.taskId) return reply({ id:run.id, state:'unknown', message:run.message });
            const snapshot = connection();
            if (submissionIdentity(snapshot) !== run.connection) return reply({ message:'请恢复原图片接入配置后查询。' }, 409);
            if (active.has(run.id)) return reply({ id:run.id, state:'running' });
            run.state = 'running';
            run.message = undefined;
            void process(run, snapshot).catch(() => {});
          }
          const { id, taskId, image, completedAt } = run;
          return reply({ id, taskId, image, completedAt, state:active.has(id) ? 'running' : run.state === 'running' ? 'unknown' : run.state,
            message:run.message || (!active.has(id) && run.state === 'running' ? '等待中断，请查询原任务。' : undefined) });
        }
        return reply({}, 400);
      } catch { return reply({ message:'图片服务操作失败，请检查插件配置或核对任务状态。' }, 500); }
    },
  };
}
