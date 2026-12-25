import { IMAGE_RATIOS, imageSize, type ImageRatio } from '../../image-spec.js';
export { IMAGE_RATIOS, imageSize };
import { artifactLink } from './results.js';
/** 对话图片生成、参考图编辑及视频角色图。 */
import { ref } from '../config.js';
import { assertConfigured, resolveApiKey, isVolcengine, imageConfig } from '../providers/connection.js';
import { resolveImageInput } from '../media/references.js';
import { generateSeedreamImage } from '../providers/seedream.js';
import { IMAGE_MODEL, SEEDREAM_MODELS } from '../connection-defaults.js';
import { randomInt, randomUUID, createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { dshHome } from '../../../shared/paths/index.js';
import { DATA_DIR } from '../../../shared/constants/plugin.js';

const MAX_SAVED_IMAGE_BYTES = 24 * 1024 * 1024;
const MAX_SESSION_IMAGE_VERSIONS = 100;
type ImageVersionRecord = {
  taskId: string;
  parentTaskId?: string;
  imageUrl: string;
  localPath?: string;
  prompt: string;
  operation: string;
  ratio: string;
  quality: string;
  seed?: number;
  subjectKind?: string;
  referenceHash?: string;
  model: string;
  createdAt: string;
};
type ImageSessionHistory = { version: 1; images: ImageVersionRecord[] };
const imageHistoryLocks = new Map<string, Promise<void>>();

function sessionHistoryKey(exec: DshToolExec): string {
  const session = exec?.agent?.session;
  if (!session || typeof session !== 'object') return '';
  const value = session as { id?: unknown; header?: { id?: unknown } };
  const id = typeof value.id === 'string' ? value.id : typeof value.header?.id === 'string' ? value.header.id : '';
  return id.trim() ? createHash('sha256').update(id.trim()).digest('hex') : '';
}
function imageHistoryPath(key: string): string {
  return path.join(dshHome(), 'state', DATA_DIR, 'image-sessions', `${key}.json`);
}
function isImageVersion(value: unknown): value is ImageVersionRecord {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return typeof row.taskId === 'string' && typeof row.imageUrl === 'string' && typeof row.prompt === 'string'
    && typeof row.operation === 'string' && typeof row.ratio === 'string' && typeof row.quality === 'string'
    && typeof row.model === 'string' && typeof row.createdAt === 'string'
    && (row.seed === undefined || Number.isSafeInteger(row.seed))
    && (row.subjectKind === undefined || typeof row.subjectKind === 'string')
    && (row.parentTaskId === undefined || typeof row.parentTaskId === 'string')
    && (row.localPath === undefined || typeof row.localPath === 'string');
}
async function readImageHistory(key: string): Promise<ImageSessionHistory> {
  try {
    const raw = await readFile(imageHistoryPath(key), 'utf8');
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { throw Object.assign(new Error('本地图片版本记录格式损坏，已保留原文件并停止历史图片选择。'), { code: 'IMAGE_HISTORY_INVALID' }); }
    if (!parsed || typeof parsed !== 'object') throw Object.assign(new Error('本地图片版本记录格式无效，已保留原文件。'), { code: 'IMAGE_HISTORY_INVALID' });
    const record = parsed as { version?: unknown; images?: unknown };
    if (record.version !== 1 || !Array.isArray(record.images) || !record.images.every(isImageVersion)) {
      throw Object.assign(new Error('本地图片版本记录结构不受支持，已保留原文件。'), { code: 'IMAGE_HISTORY_INVALID' });
    }
    return { version: 1, images: record.images };
  } catch (error) {
    if (error?.code === 'ENOENT') return { version: 1, images: [] };
    throw error;
  }
}
async function withImageHistoryLock<T>(key: string, action: () => Promise<T>): Promise<T> {
  const previous = imageHistoryLocks.get(key) || Promise.resolve();
  let release = () => {};
  const current = new Promise<void>(resolve => { release = resolve; });
  imageHistoryLocks.set(key, current);
  await previous.catch(() => {});
  try { return await action(); }
  finally {
    release();
    if (imageHistoryLocks.get(key) === current) imageHistoryLocks.delete(key);
  }
}
async function writeImageHistory(key: string, images: ImageVersionRecord[]): Promise<void> {
  const file = imageHistoryPath(key);
  const directory = path.dirname(file);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    // Incomplete tasks must not displace successful versions.
    const pending = images.filter(item => !item.imageUrl).slice(-MAX_SESSION_IMAGE_VERSIONS);
    const completed = images.filter(item => item.imageUrl).slice(-MAX_SESSION_IMAGE_VERSIONS);
    await writeFile(temporary, JSON.stringify({ version: 1, images: [...completed, ...pending] }), { flag: 'wx', mode: 0o600 });
    await rename(temporary, file);
  } finally { await rm(temporary, { force: true }).catch(() => {}); }
}
async function findImageVersion(exec: DshToolExec, taskId: string): Promise<ImageVersionRecord | undefined> {
  const key = sessionHistoryKey(exec);
  if (!key) throw Object.assign(new Error('当前对话没有可用的会话标识，无法选择历史图片版本。'), { code: 'TOOL_INPUT_INVALID' });
  const history = await readImageHistory(key);
  return history.images.find(item => item.taskId === taskId && Boolean(item.imageUrl));
}
async function saveImageVersion(exec: DshToolExec, image: ImageVersionRecord): Promise<boolean> {
  const key = sessionHistoryKey(exec);
  if (!key) return false;
  await withImageHistoryLock(key, async () => {
    const history = await readImageHistory(key);
    // A repeated submission may refer to an already completed task.
    if (!image.imageUrl && history.images.some(item => item.taskId === image.taskId)) return;
    const images = history.images.filter(item => item.taskId !== image.taskId);
    images.push(image);
    await writeImageHistory(key, images);
  });
  return true;
}
async function updateImageVersionResult(exec: DshToolExec, result: { taskId: string; imageUrl: string; localPath?: string }): Promise<ImageVersionRecord | undefined> {
  const key = sessionHistoryKey(exec);
  if (!key) return;
  return withImageHistoryLock(key, async () => {
    const history = await readImageHistory(key);
    const index = history.images.findIndex(item => item.taskId === result.taskId);
    if (index < 0) return;
    const current = history.images[index];
    history.images[index] = { ...current, imageUrl: result.imageUrl || current.imageUrl, ...(result.localPath ? { localPath: result.localPath } : {}) };
    await writeImageHistory(key, history.images);
    return history.images[index];
  });
}
async function findParentImageVersion(exec: DshToolExec, image: string): Promise<ImageVersionRecord | undefined> {
  const key = sessionHistoryKey(exec);
  if (!key) return undefined;
  const history = await readImageHistory(key);
  const value = image.trim().replace(/^@/, '');
  const resolvedPath = /^https?:\/\//i.test(value) || /^data:image\//i.test(value) ? '' : path.resolve(value);
  return [...history.images].reverse().find(item => item.imageUrl === value || Boolean(resolvedPath && item.localPath && path.resolve(item.localPath) === resolvedPath));
}

function imageExtension(bytes: Buffer) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return '.jpg';
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return '.png';
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') return '.webp';
  if (bytes.length >= 6 && /^GIF8[79]a$/.test(bytes.subarray(0, 6).toString('ascii'))) return '.gif';
  return '';
}

async function saveGeneratedImage(imageUrl: string, taskId: string, outputDir: string, signal?: AbortSignal) {
  let parsed: URL;
  try { parsed = new URL(imageUrl); } catch { throw new Error('图片结果地址无效，保留上游图片链接。'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error('图片结果地址不是安全的 HTTPS 地址，保留上游图片链接。');
  const directory = path.join(outputDir, 'images');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const stem = `image-${createHash('sha256').update(taskId).digest('hex').slice(0, 24)}`;
  for (const extension of ['.jpg', '.png', '.webp', '.gif']) {
    const existing = path.join(directory, stem + extension);
    if ((await stat(existing).catch(() => null))?.isFile()) return existing;
  }

  const timeout = AbortSignal.timeout(45000);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const response = await fetch(parsed, { signal: requestSignal });
  if (!response.ok || !response.body) throw new Error(`下载图片副本失败（HTTP ${response.status}），保留上游图片链接。`);
  if (response.url && new URL(response.url).protocol !== 'https:') throw new Error('图片下载跳转到非 HTTPS 地址，保留上游图片链接。');
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_SAVED_IMAGE_BYTES) throw new Error('图片文件超过 24 MB，本地副本未保存。');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_SAVED_IMAGE_BYTES) {
        await reader.cancel();
        throw new Error('图片文件超过 24 MB，本地副本未保存。');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = Buffer.concat(chunks.map(chunk => Buffer.from(chunk)), size);
  const extension = imageExtension(bytes);
  if (!extension) throw new Error('图片内容格式无法识别，本地副本未保存。');
  const destination = path.join(directory, stem + extension);
  const temporary = `${destination}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 });
    try { await rename(temporary, destination); }
    catch (error) {
      if ((error.code === 'EEXIST' || error.code === 'EPERM') && (await stat(destination).catch(() => null))?.isFile()) return destination;
      throw error;
    }
    return destination;
  } finally { await rm(temporary, { force: true }).catch(() => {}); }
}

// Persist only a fingerprint of external reference data, never inline image bytes.
function referenceHash(url?: string) {
  return url ? createHash('sha256').update(url).digest('hex') : undefined;
}

export async function resolveHighPreview(exec: DshToolExec, args) {
  const fail = (message: string): never => { throw Object.assign(new Error(message), { code: 'TOOL_INPUT_INVALID', diagnosticField: 'sourceTaskId' }); };
  if (Object.keys(args).some(key => args[key] !== undefined && !['operation', 'sourceTaskId', 'image'].includes(key)))
    fail('高清生成只接受原预览 sourceTaskId 和必要时的原始底图，不能覆盖创作参数。');
  const id = typeof args.sourceTaskId === 'string' ? args.sourceTaskId.trim() : '';
  const preview = id ? await findImageVersion(exec, id) : undefined;
  if (!preview || preview.quality !== 'preview' || !['create_image', 'edit_image'].includes(preview.operation)
      || !Number.isSafeInteger(preview.seed) || !SEEDREAM_MODELS.includes(preview.model) || !IMAGE_RATIOS.includes(preview.ratio as ImageRatio))
    fail('请选择本会话中参数完整且已成功的预览图。');
  const external = preview.operation === 'edit_image' && !preview.parentTaskId;
  if (external && (!preview.referenceHash || typeof args.image !== 'string' || !args.image.trim()))
    fail('请提供原预览使用的外部底图。旧版缺少底图记录时请重新预览。');
  if (!external && args.image !== undefined) fail('该预览无需另传底图。');
  return preview;
}

export function prepareImageTool(liveConfig, progress: Parameters<typeof generateSeedreamImage>[4] = {}, outputDirectory?: (exec: DshToolExec) => Promise<string>) {
  async function withLocalCopy(result, exec) {
    if (typeof outputDirectory !== 'function') return result;
    try {
      const outputDir = await outputDirectory(exec);
      return { ...result, localPath: await saveGeneratedImage(result.imageUrl, result.taskId, outputDir, exec?.signal) };
    } catch (error) {
      return { ...result, localSaveError: error instanceof Error ? error.message : '图片本地副本保存失败。' };
    }
  }
  async function saveHistory(exec, result, operation, prompt, ratio, quality, model, parentTaskId?, seed?: number, subjectKind?: string, fingerprint?: string) {
    try {
      const saved = await saveImageVersion(exec, {
        taskId: result.taskId, ...(parentTaskId ? { parentTaskId } : {}), imageUrl: result.imageUrl,
        ...(result.localPath ? { localPath: result.localPath } : {}), prompt, operation, ratio, quality, model, seed, subjectKind, referenceHash: fingerprint,
        createdAt: new Date().toISOString(),
      });
      if (!saved) return '本次图片已生成，但宿主未提供会话标识，连续创作索引未保存；后续请重新选择或提供这张图片。';
      return '';
    } catch {
      return '本次图片已生成，但本地连续创作索引未能保存；后续请重新选择或提供这张图片，未登记的历史版本无法按 taskId 取回。';
    }
  }
  return {
    name: 'video_prepare_image',
    description: 'MetaOnticVideo 图片工具。每次调用只执行一种意图：list_history 只读当前会话历史；填写 taskId 只查询既有任务，不能同时传新建/编辑参数；create_image 新建；edit_image 修改且必须指定一个底图。提及、上传或分析图片不等于授权生成。比例须由用户确认；支持1:1、4:3、3:2、16:9、3:4、2:3、9:16。quality 默认 preview（约1K）；用户确认预览后须另行询问是否付费调用 generate_high（约2K），sourceTaskId 指向原预览。人物角色定妆图使用 create_character。convert_reference 仅在用户明确同意后转换真人照片为非真人艺术风格。',
    parameters: {
      type: 'object',
      properties: {
        operation: { type: 'string', enum: ['convert_reference', 'create_character', 'create_image', 'edit_image', 'generate_high', 'list_history'], description: 'generate_high仅在确认另付费后按sourceTaskId复用预览参数生成高清。必须显式指定：list_history只读列出当前会话成功版本；create_image生成商品/场景/道具等图片；edit_image修改指定原图；create_character仅生成视频人物角色图；convert_reference仅按用户明确授权转换其真人参考照片，无默认值。' },
        subjectKind: { type: 'string', enum: ['person', 'product', 'scene', 'prop'], description: '说明图片主体类别。create_character和convert_reference必须为person；商品参考图用product并配create_image/edit_image。' },
        prompt: { type: 'string', description: 'create_image填写画面描述，适用于商品/场景/道具等；edit_image填写要修改和保留的内容；create_character仅用于人物，填写已审核的人物外形、服饰与稳定特征。不要用create_character生成商品或道具参考图。' },
        approvalSummary: { type: 'string', description: 'create_image/edit_image 用于费用确认卡的一句话中文摘要，最多60字，概括用户诉求的主体、用途和核心要求；不要复制完整视觉提示词。只用于展示，不参与图片模型请求。' },
        taskId: { type: 'string', description: '查询已提交图片任务并取件，不重新提交或扣取新的生成费用。填写时 operation 仅可作为结果类型提示；不得同时传 prompt、image、sourceTaskId、ratio、quality、style 或 seed。' },
        sourceTaskId: { type: 'string', description: 'generate_high必填原预览编号；edit_image 可选：从当前会话已成功生成的图片版本中明确选择底图 taskId。与 image 二选一；不会跨会话查找。' },
        seed: { type: 'integer', description: '可选随机种子。用户要求重新出图时使用不同 seed 并确认费用；相同参数的重复调用会复用已提交任务。' },
        ratio: { type: 'string', enum: [...IMAGE_RATIOS], description: '图片比例。图片创作/改图必须先取得用户确认；未指定时先询问并展示常用选项。视频参考图沿用项目已确认的画幅。' },
        quality: { type: 'string', enum: ['preview', 'high'], description: 'preview为约1K低分辨率预览；high为约2K高清图。图片创作助手先用preview，用户看过并确认后再询问是否另行付费出high。未提供时为high以保持既有视频参考图行为。' },
        image: { type: 'string', description: 'edit_image 或 convert_reference 使用的原图公网URL、base64或本机路径。继续改图时传指定成果的 imageUrl。' },
        characterType: { type: 'string', enum: ['realistic', 'stylized'], description: '仅create_character：realistic真人写实（风格选项第一位），stylized非真人动画/插画。须用户明确选择；未指定沿用stylized。convert_reference只允许stylized。' },
        style: { type: 'string', description: '已与用户确定的画面风格。真人写实选项仅用于人物create_character；商品、场景、道具按其材质和用途描述风格。convert_reference必须使用非真人艺术风格。' },
      },
      required: [],
    },
    output: {
      schema: { type: 'object', properties: { operation: { type: 'string' }, subjectKind: { type: 'string' }, taskId: { type: 'string' }, parentTaskId: { type: 'string' }, imageUrl: { type: 'string' }, localPath: { type: 'string' }, localSaveError: { type: 'string' }, contextWarning: { type: 'string' }, model: { type: 'string' }, ratio: { type: 'string' }, quality: { type: 'string' }, seed: { type: 'integer' }, reviewRequired: { type: 'boolean' }, versions: { type: 'array', items: { type: 'object', properties: { taskId: { type: 'string' }, parentTaskId: { type: 'string' }, promptExcerpt: { type: 'string' }, ratio: { type: 'string' }, model: { type: 'string' }, createdAt: { type: 'string' } } } } } },
      render(args, value) {
        if (args?.operation === 'list_history') {
          const versions = Array.isArray(value?.versions) ? value.versions : [];
          return [{ type: 'text', text: versions.length
            ? `当前会话最近 ${versions.length} 个成功图片版本（只读）：\n${versions.map((item, index) => `${index + 1}. taskId=${item.taskId}${item.parentTaskId ? `，来源=${item.parentTaskId}` : ''}，比例=${item.ratio}，时间=${item.createdAt}\n   描述：${item.promptExcerpt}`).join('\n')}`
            : '当前会话没有已登记的成功图片版本。' }];
        }
        if (args?.taskId && !value.quality) {
          const link = value.localPath ? artifactLink('下载图片', value.localPath, '') : '';
          return [{ type:'text', text:['图片已取回。', link, value.contextWarning, value.localSaveError].filter(Boolean).join('\n') }];
        }
        if (['create_image', 'edit_image'].includes(value.operation ?? args?.operation)) {
          const productReview = (value.subjectKind ?? args?.subjectKind) === 'product' ? '若作为视频商品参考图，先在正文展示并请用户确认商品外观；确认后才加入referenceImages审核。' : '';
          const review = value.quality === 'preview'
            ? '这是低分辨率预览。先展示并听取用户意见；用户确认效果后，再询问是否另行付费生成高清版。未明确同意前不得调用高清生成。'
            : '这是用户看过并确认预览后另行生成的高清版。';
          const download = value.localPath ? artifactLink('下载图片', value.localPath, '') : '';
          return [{ type:'text', text:`图片已生成。${download ? `\n${download}` : '\n本地图片副本暂不可下载。'}${value.localSaveError ? `\n本地保存提示：${value.localSaveError}` : ''}${value.contextWarning ? `\n${value.contextWarning}` : ''}\n图片模型：${value.model} · ${value.ratio} · ${value.quality === 'high' ? '约2K高清' : '约1K预览'}\n请在正文展示图片并提供本地下载链接，不展示在线原图入口。${review}${productReview}后续修改以用户指定的图片为输入。` }];
        }
        const download = value.localPath ? artifactLink('下载图片', value.localPath, '') : '';
        return [{ type: 'text', text: `角色参考图已生成：${download || '本地图片副本暂不可下载'}${value.localSaveError ? `\n本地保存提示：${value.localSaveError}` : ''}${value.contextWarning ? `\n${value.contextWarning}` : ''}\n图片模型：${value.model}\n请在正文展示图片并提供本地下载入口，再核对风格与角色；参考图属于过程材料，不要登记进交付卡片（卡片只放最终成片）。明确确认后再用于视频，不自动重画。` }];
      },
    },
    timeoutMs: 480000,
    isConcurrencySafe() { return true; },
    async execute(args, exec) {
      if (args?.operation === 'list_history') {
        if (['taskId', 'sourceTaskId', 'image', 'prompt', 'approvalSummary', 'ratio', 'quality', 'style', 'seed']
          .some(key => args?.[key] !== undefined)) throw Object.assign(new Error('list_history 只读列出版本，不能同时传入生成、编辑或任务参数。'), { code: 'TOOL_INPUT_INVALID', diagnosticField: 'operation' });
        const key = sessionHistoryKey(exec);
        if (!key) throw Object.assign(new Error('当前对话没有可用的会话标识，无法读取图片版本。'), { code: 'TOOL_INPUT_INVALID' });
        const history = await readImageHistory(key);
        return { versions: history.images.filter(item => item.imageUrl).slice(-20).reverse().map(item => ({
          taskId: item.taskId, ...(item.parentTaskId ? { parentTaskId: item.parentTaskId } : {}),
          promptExcerpt: item.prompt.slice(0, 180), ratio: item.ratio, model: item.model, createdAt: item.createdAt,
        })) };
      }
      const config = imageConfig(liveConfig);
      const taskProgress=progress;
      if (isVolcengine(config)) throw Object.assign(new Error('对话作图、改图与角色参考图生成使用 MetaOntic AI 图片接入，火山直连暂不提供此图片通道。'), { code: 'TOOL_INPUT_INVALID', diagnosticField: 'connectionMode' });
      assertConfigured(config, resolveApiKey(config));
      const preview = args?.operation === 'generate_high' ? await resolveHighPreview(exec, args) : undefined;
      if (preview) {
        args = { operation: preview.operation, prompt: preview.prompt, ratio: preview.ratio, quality: 'high',
          subjectKind: preview.subjectKind, seed: preview.seed, sourceTaskId: preview.parentTaskId, image: args.image };
      }
      const model = preview?.model ?? String(ref(config, 'imageModel', IMAGE_MODEL));
      if (!SEEDREAM_MODELS.includes(model)) throw Object.assign(new Error('请选择受支持的 Seedream 图片模型。'), { code: 'TOOL_INPUT_INVALID', diagnosticField: 'imageModel' });
      if (args?.taskId !== undefined && !String(args.taskId).trim()) throw Object.assign(new Error('图片 taskId 不能为空白。'), { code: 'TOOL_INPUT_INVALID', diagnosticField: 'taskId' });
      if (args?.taskId) {
        const hasGenerationInput = ['prompt', 'approvalSummary', 'image', 'sourceTaskId', 'ratio', 'quality', 'style', 'seed']
          .some(key => args?.[key] !== undefined);
        if (hasGenerationInput || ![undefined, 'create_image', 'edit_image', 'create_character', 'convert_reference'].includes(args?.operation)) {
          throw Object.assign(new Error('taskId 仅用于查询已提交任务，不能同时携带新建、编辑或其他操作参数。'), { code: 'TOOL_INPUT_INVALID', diagnosticField: 'taskId' });
        }
        const result = await generateSeedreamImage(config, undefined, exec?.signal, String(args.taskId).trim(), taskProgress);
        const output = await withLocalCopy(result, exec);
        let saved: ImageVersionRecord | undefined;
        try { saved = await updateImageVersionResult(exec, output); }
        catch { output.contextWarning = '图片任务已查询，但本地图片版本索引无法更新；当前结果仍可使用。'; }
        if (!saved) {
          output.contextWarning ||= '缺少原任务的创作参数，无法确认原图规格。';
          return { ...output, reviewRequired: true };
        }
        const { operation, ratio, quality, seed, parentTaskId, subjectKind } = saved;
        return { ...output, operation, model: saved.model, ratio, quality, seed, parentTaskId, subjectKind,
          reviewRequired: !['create_image', 'edit_image'].includes(operation) || subjectKind === 'product' };
      }
      const imageInputError = (diagnosticField:string, message:string) => Object.assign(new Error(message), {code:'TOOL_INPUT_INVALID', diagnosticField});
      const operation = args?.operation;
      if (!operation) throw imageInputError('operation', '请明确指定图片用途 operation；商品参考图使用 create_image，人物角色图使用 create_character，真人照片转换仅使用 convert_reference 并须用户明确同意。');
      const standalone = operation === 'create_image' || operation === 'edit_image';
      if (!standalone && !['convert_reference', 'create_character'].includes(operation)) throw imageInputError('operation', '不支持的图片操作。请将 operation 设为 create_image、edit_image、create_character 或 convert_reference。');
      if (args?.sourceTaskId && operation !== 'edit_image') throw imageInputError('sourceTaskId', 'sourceTaskId 仅可用于 edit_image 选择历史图片底图。');
      if (args?.sourceTaskId && args?.image) throw imageInputError('sourceTaskId', '历史版本和 image 不能同时指定底图，请二选一。');
      if (['create_character', 'convert_reference'].includes(operation) && args?.subjectKind !== 'person') throw imageInputError('subjectKind', `${operation}仅用于人物主体；商品、场景和道具请使用create_image或edit_image并传subjectKind。`);
      const ratio = String(args?.ratio || (standalone ? '' : '1:1')).trim() as ImageRatio;
      if (!IMAGE_RATIOS.includes(ratio)) throw imageInputError('ratio', '请先选择图片比例：1:1、4:3、3:2、16:9、3:4、2:3 或 9:16。');
      const quality = args?.quality ?? (standalone ? 'preview' : 'high');
      if (quality !== 'preview' && quality !== 'high') throw imageInputError('quality', '图片质量只支持 preview 或 high。');
      if (args?.subjectKind === 'product' && !standalone) throw imageInputError('subjectKind', '商品参考图不得进入人物角色生成或真人照片转换流程，请使用create_image或edit_image。');
      const style = String(args?.style || '').trim();
      if (!standalone && !style) throw imageInputError('style', '请先确定画面风格。');
      const characterType = args?.characterType ?? 'stylized';
      if (!['realistic', 'stylized'].includes(characterType)) throw imageInputError('characterType', '不支持的角色风格类型。');
      if (operation === 'convert_reference' && characterType !== 'stylized') throw imageInputError('characterType', '真人限制转换必须使用非真人风格，不能转换为真人写实。');
      if (args?.seed !== undefined && !Number.isSafeInteger(args.seed)) throw imageInputError('seed', 'seed 必须是安全整数。');
      let input;
      let prompt;
      let parentTaskId = '';
      if (standalone) {
        prompt = String(args?.prompt || '').trim();
        if (!prompt || prompt.length > 5000) throw imageInputError('prompt', '请填写 1–5000 字的图片描述或修改指令。');
        if (operation === 'edit_image') {
          if (args?.sourceTaskId) {
            const sourceTaskId = String(args.sourceTaskId).trim();
            const source = sourceTaskId ? await findImageVersion(exec, sourceTaskId) : undefined;
            if (!source) throw Object.assign(new Error('当前会话找不到这个成功的历史图片版本；请检查 taskId 或重新提供图片。'), { code: 'TOOL_INPUT_INVALID', diagnosticField: 'sourceTaskId' });
            parentTaskId = source.taskId;
            if (source.localPath) {
              try { input = await resolveImageInput(source.localPath, '历史图片底图', null, { allowRecentUpload:false }); }
              catch { input = source.imageUrl ? await resolveImageInput(source.imageUrl, '历史图片底图', null, { allowRecentUpload:false }) : undefined; }
            } else if (source.imageUrl) input = await resolveImageInput(source.imageUrl, '历史图片底图', null, { allowRecentUpload:false });
            if (!input) throw Object.assign(new Error('历史图片没有可用的本地文件或图片地址，请重新提供底图。'), { code: 'TOOL_INPUT_INVALID', diagnosticField: 'sourceTaskId' });
          } else {
            input = await resolveImageInput(args?.image, '待修改原图', null, { allowRecentUpload:false });
            const parent = await findParentImageVersion(exec, String(args?.image || ''));
            parentTaskId = parent?.taskId || '';
          }
        } else if (args?.image) throw Object.assign(new Error('根据原图修改请使用 edit_image。'), { code: 'TOOL_INPUT_INVALID', diagnosticField: 'image' });
      } else if (operation === 'create_character') {
        const character = String(args?.prompt || '').trim();
        if (!character) throw Object.assign(new Error('请先确认角色外形设定，再生成角色参考图。'), { code: 'TOOL_INPUT_INVALID', diagnosticField: 'prompt' });
        if (args?.image) throw Object.assign(new Error('文生角色图不需要原图；已有图片请使用转换操作。'), { code: 'TOOL_INPUT_INVALID', diagnosticField: 'image' });
        const appearance = characterType === 'realistic'
          ? '采用真人写实摄影风格，自然的皮肤纹理、真实的人体比例与柔和光影，不使用卡通、插画或动画造型。'
          : '采用明显的非真人插画或动画造型，不要输出摄影或看起来仍是真人的照片。';
        prompt = `生成一张用于统一人物素材库的角色定妆参考图。角色设定：${character}。已确认风格：${style}。${appearance}清晰呈现角色的脸部、发型、服装及体型特征；画面仅一位对应角色。背景默认采用均匀、低对比的浅灰色纯色无缝背景，不出现纹理、渐变、场景物件或环境景观；若用户在角色设定或已确认要求中明确指定了其他背景，则严格采用该指定背景。不要画人物多视图拼图、分身或额外人物，不添加文字、字幕、Logo或水印。`;
      } else {
        input = await resolveImageInput(args?.image, '真人参考图');
        prompt = `将参考照片中的真人转换为明显的非真人艺术角色，风格：${style}。保留服装、发型、姿态、构图和场景关系，使用清晰的绘画或动画材质与造型，不要输出摄影、写实皮肤或看起来仍是真人照片的画面。不添加文字。`;
      }
      const fingerprint = referenceHash(input?.url);
      if (preview?.referenceHash && fingerprint !== preview.referenceHash)
        throw imageInputError('image', '底图与预览时不一致，请使用同一原图或重新预览。');
      const seed = args?.seed ?? (standalone && quality === 'preview' ? randomInt(0, 2147483647) : undefined);
      const result = await generateSeedreamImage(config, {
        ...(seed !== undefined ? { seed } : {}),
        model, ...(input ? { image: [input.url] } : {}), size: imageSize(ratio, quality), n: 1, response_format: 'url', watermark: false,
        prompt,
      }, exec?.signal, undefined, {
        ...taskProgress,
        async onCreated(taskId) {
          // Empty URL marks a checkpoint, never a usable image or an edit source.
          await saveHistory(exec, { taskId, imageUrl: '' }, operation, prompt, ratio, quality, model, parentTaskId || undefined, seed, args?.subjectKind, fingerprint);
          await taskProgress.onCreated?.(taskId);
        },
      });
      const output = await withLocalCopy(result, exec);
      const contextWarning = await saveHistory(exec, output, operation, prompt, ratio, quality, model, parentTaskId || undefined, seed, args?.subjectKind, fingerprint);
      return { ...output, operation, subjectKind: args?.subjectKind, model, ratio, quality, ...(seed !== undefined ? { seed } : {}), ...(parentTaskId ? { parentTaskId } : {}), ...(contextWarning ? { contextWarning } : {}), reviewRequired: !standalone || args?.subjectKind === 'product' };
    },
  };
}
