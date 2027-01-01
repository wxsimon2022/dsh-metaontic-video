import { saveCheckpoint } from '../../shared/utils/checkpoint.js';
import { checkpointWarning } from './checkpoint.js';
import { imageInputs, maxImageInputs } from './image-inputs.js';
import { registerCanvasEndpoint } from './endpoint.js';
import { canvasSpec } from '../image-spec.js';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { dshHome } from '../../shared/paths/index.js';
import { DATA_DIR, SEEDREAM_MODELS } from '../../shared/constants/plugin.js';
import { assertConfigured, imageConfig, isVolcengine, resolveApiKey, resolveBaseUrl } from '../media/providers/connection.js';
import { canvasOriginal } from './image-original.js';
import { checkConnections } from '../media/providers/connection-check.js';
import { generateSeedreamImage } from '../image-generation/providers/seedream.js';
import { submissionIdentity, submissionRecordId, readSubmission } from '../media/providers/submissions.js';
import { findLibraryUpload, resolveAssetWorkspace } from '../media/assets/storage.js';
import { resolveImageInput } from '../media/assets/references.js';
import type { CanvasRun, ImageConfig } from './types.js';

type Record = CanvasRun & { connection: string; submissionId?: string };
const route = '/metaontic-video/canvas-image';
const validId = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id);

// Never echo provider responses, temporary URLs or prompts into a persisted checkpoint.
function imageFailure(error:any, body:any) {
  const status=Number.isInteger(error.status) ? '（HTTP '+error.status+'）' : '';
  const detail=String(error.message || '');
  if (error.code==='request_too_large' || error.status===413) return '图片请求过大，请压缩参考图或减少张数后重新确认。';
  if (error.code==='provider_price_config_error') return '图片模型计价配置异常，请联系渠道核对。';
  if (error.code==='content_rejected' || error.code==='real_person_rejected') return '图片请求未通过渠道内容审核，请检查描述与参考图。';
  if (error.status===404) return '图片接口未找到（HTTP 404），请检查接入地址与模型。';
  if (/pixel|resolution|aspect.ratio|image.size|分辨率|像素|宽高比/i.test(detail)) return '渠道不接受当前图片尺寸'+status+'，请调整画幅或分辨率。';
  if (body?.image?.length && /expired|download|fetch image|invalid.image|image.url|base64|过期|下载|图片格式/i.test(detail)) return '渠道无法读取参考图'+status+'，请重新上传原图并替换引用。';
  if (error.terminal) return '渠道返回图片任务失败，未自动重试。请按原任务编号核对失败原因。';
  return '图片提交被渠道拒绝'+status+'。'+(body?.image?.length ? '本次含 '+body.image.length+' 张参考图，请核对图片格式、链接有效期和模型规格。' : '请核对模型、尺寸及图片描述。');
}

export function registerCanvasImages(ctx, liveConfig) {
  return registerCanvasEndpoint(ctx, route, scope => createCanvasImageService(scope, liveConfig));
}

export function createCanvasImageService(ctx, liveConfig) {
  const root = path.join(dshHome(), 'state', DATA_DIR, 'canvas-images');
  const file = (id: string) => path.join(root, id + '.json');
  const load = async (id: string): Promise<Record> => JSON.parse(await readFile(file(id), 'utf8'));
  const accepting = new Set<string>();
  const active = new Set<string>();
  const offers = new Map<string, { config: ImageConfig; connection: ReturnType<typeof imageConfig>; images: string[]; originalImages:string[]; expires: number }>();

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

  async function process(run: Record, config, body?, refreshedImages?:string[]) {
    active.add(run.id);
    const save = () => saveCheckpoint(file(run.id), run);
    try {
      await generateSeedreamImage(config, body, undefined, run.taskId, {
        scope:run.id, refreshedImages,
        async onCreated(taskId) { run.taskId = taskId; await save(); },
        async onCompleted(result) {
          run.image = { name:'生成图片', url:result.imageUrl, runId:run.id };
          run.state = 'complete';
          run.completedAt = new Date().toISOString();
          await save();
          try { await canvasOriginal(root,run.id,run,config); }
          catch {
            run.message='图片已生成，本地保存失败。请检查磁盘空间或手动保存原图，勿重复生成。';
            await save();
          }
        },
      });
    } catch (error) {
      if (run.state === 'complete') {
        checkpointWarning(ctx, 'image')();
      } else {
        run.submissionId = error.submissionId || run.submissionId;
        run.state = error.code==='request_too_large' || error.terminal || (error.status >= 400 && error.status < 500 && error.status !== 408 && !run.taskId) ? 'failed' : 'unknown';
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
                : imageFailure(error,body)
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
    async readImage(id:string) {
      if (!validId(id)) throw Error('图片编号无效');
      return canvasOriginal(root,id,await load(id),liveConfig);
    },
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
          if (ctx.get?.('approval')?.config?.policy==='never')
            return reply({rejected:true,message:'当前权限策略无法确认图片费用。'},403);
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
          if (config.castImages!==undefined && !Array.isArray(config.castImages))
            return reply({message:'角色图列表无效。'},400);
          const refs=imageInputs(config);
          if (refs.length>maxImageInputs) return reply({message:'请将参考图减少到 6 张以内。'},400);
          const images:string[]=[];
          const originalImages:string[]=[];
          for (const ref of refs) {
            try {
              if (ref.assetId && !ref.runId) {
                const workspace=await resolveAssetWorkspace(ctx,ref.workspace || '');
                const asset=await findLibraryUpload(workspace,ref.assetId);
                if (asset?.kind!=='image') throw Error();
                const reference=await resolveImageInput(asset.localPath,'参考图');
                if (typeof reference.url!=='string') throw Error();
                images.push(reference.url);
                originalImages.push(reference.url);
              } else {
                if (!validId(ref.runId) || ref.assetId) throw Error();
                const source=await load(ref.runId);
                const url=source.image?.url;
                if (source.state!=='complete' || !url) throw Error();
                originalImages.push(url);
                const original=await canvasOriginal(root,ref.runId,source,snapshot);
                if (original.bytes.length>8*1024*1024) return reply({message:'参考图超过 8 MB，请压缩后重新上传。'},400);
                images.push('data:'+original.mime+';base64,'+original.bytes.toString('base64'));
              }
            } catch { return reply({message:'第 '+(images.length+1)+' 张参考图不可用，请重新上传原图或解除引用。'},400); }
          }
          for (const [id, offer] of offers) if (offer.expires <= Date.now()) offers.delete(id);
          if (offers.size >= 20) return reply({ message:'待确认数量过多，请稍后再试。' }, 429);
          const id = randomUUID();
          offers.set(id, { config, connection:snapshot, images, originalImages, expires:Date.now()+120000 });
          return reply({ id });
        }
        if (!validId(input.id)) return reply({}, 400);
        if (input.action === 'original') {
          try {
            const original=await canvasOriginal(root,input.id,await load(input.id),liveConfig);
            return reply({localPath:original.file});
          } catch { return reply({message:'无法读取本地或渠道原图，请重新上传。'},404); }
        }
        if (input.action === 'cancel') { offers.delete(input.id); return reply({cancelled:true}); }
        if (input.action === 'submit' && input.confirmed === true) {
          const offer = offers.get(input.id);
          // A replay may arrive while the first confirmation is still creating its checkpoint.
          // Only an unused offer can be definitively rejected.
          if (accepting.has(input.id)) return reply({message:'正在核对原图片任务。'},409);
          if (!offer || offer.expires <= Date.now()) {
            const exists=await stat(file(input.id)).catch(error=>{
              if (error.code!=='ENOENT') throw error;
              return null;
            });
            if (exists) return reply({message:'图片任务已提交，请查询原任务。'},409);
            return reply({rejected:true,message:'确认已失效，请重新确认费用。'},409);
          }
          offers.delete(input.id);
          if (ctx.get?.('approval')?.config?.policy==='never')
            return reply({rejected:true,message:'当前权限策略无法确认图片费用。'},403);
          const { config, connection: snapshot, images, originalImages } = offer;
          try {
            if (submissionIdentity(connection())!==submissionIdentity(snapshot)) throw Error();
          } catch {
            return reply({rejected:true,message:'图片连接设置已变化，请重新确认费用。'},409);
          }
          accepting.add(input.id);
          try {
            await mkdir(root, { recursive:true, mode:0o700 });
            const body = { model:config.model, prompt:config.prompt, size:canvasSpec(config)!.size, n:1,
              response_format:'url', watermark:false, ...(images.length ? { image:originalImages } : {}) };
            const requestPath = /\/v1$/i.test(resolveBaseUrl(snapshot)) ? '/tasks/doubao' : '/v1/tasks/doubao';
            const run: Record = { id:input.id, state:'running', connection:submissionIdentity(snapshot),
              submissionId:submissionRecordId(snapshot, requestPath, body) };
            await saveCheckpoint(file(run.id), run, 'create');
            void process(run, snapshot, body, images.length ? images : undefined).catch(checkpointWarning(ctx, 'image'));
            return reply({ state:run.state });
          } finally { accepting.delete(input.id); }
        }
        if (input.action === 'status' || input.action === 'resume') {
          if (accepting.has(input.id)) return reply({id:input.id,state:'running'});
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
            void process(run, snapshot).catch(checkpointWarning(ctx, 'image'));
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
