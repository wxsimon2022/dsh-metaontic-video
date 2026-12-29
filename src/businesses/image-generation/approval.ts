import { characterViewError } from './character-view.js';
import { checkedImageConfig, resolveHighPreview } from './tools/prepare-image.js';
import { IMAGE_RATIOS as ratios } from '../image-spec.js';
import { approvalPolicy } from '../media/approval-policy.js';

const IMAGE_RATIOS = new Set<string>(ratios);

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

export async function preflightImage(ctx: DshContext, exec, config): Promise<DshPreExecuteDecision> {
  const viewError=characterViewError(exec.arguments);
  if (viewError) return {kind:'deny',reason:viewError};
  if (String(exec.arguments?.taskId || '').trim()) {
    const args = exec.arguments;
    const hasGenerationInput = ['prompt', 'approvalSummary', 'characterView', 'image', 'sourceTaskId', 'ratio', 'quality', 'style', 'seed']
      .some(key => args[key] !== undefined);
    if (hasGenerationInput || ![undefined, 'create_image', 'edit_image', 'create_character', 'convert_reference'].includes(args.operation)) {
      return { kind: 'deny', reason: 'taskId 仅用于查询已提交任务，不能同时携带新建、编辑或其他操作参数。未提交新任务，也不会产生新的生成费用。' };
    }
    return { kind: 'allow' }; // 只查询和取件，不创建新的付费任务。
  }
  const operation = exec.arguments?.operation;
  // 本地历史和原任务查询不进入新建审批。仅在费用确认前读取配置，不向渠道发请求。
  if (['generate_high', 'create_image', 'edit_image', 'create_character', 'convert_reference'].includes(operation)) {
    try { checkedImageConfig(config); }
    catch (error) {
      if (error?.code === 'CONFIG_MISSING' || error?.diagnosticField === 'connectionMode')
        return { kind: 'deny', reason: error.message };
      throw error;
    }
  }
  if (operation === 'generate_high') {
    if (approvalPolicy(ctx, exec) === 'never') return { kind: 'deny', reason: '当前权限模式无法进行图片调用确认。' };
    try {
      const preview = await resolveHighPreview(exec, exec.arguments);
      return { kind: 'ask', reason: `按预览 ${preview.taskId} 的原始参数重新生成 1 张约2K高清图（${preview.ratio}，${preview.model}），单独计费，画面可能变化。\n${imageApprovalSummary(preview.prompt)}` };
    } catch (error) { return { kind: 'deny', reason: error.message }; }
  }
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
  if (typeof exec.arguments.style !== 'string' || !exec.arguments.style.trim())
    return { kind: 'deny', reason: '缺少 style。请填入已确认的具体画面风格，characterType 不能替代 style。未确定时先询问用户，未提交图片任务。' };
  if (creating && (typeof exec.arguments.prompt !== 'string' || !exec.arguments.prompt.trim()))
    return { kind: 'deny', reason: '请先确认角色外形设定并填入 prompt，未提交图片任务。' };
  const characterLabel = exec.arguments?.characterType === 'realistic' ? '真人写实' : '非真人';
  if (creating) {
    const full=exec.arguments?.characterView==='full';
    const source=full ? approvalImageSource(exec.arguments.image) : '';
    const content = approvalExcerpt(exec.arguments?.prompt);
    const style = approvalExcerpt(exec.arguments?.style, 100);
    return { kind: 'ask', reason: '调用Seedream生成单张角色参考图，图片单独计费。完成后先展示并核对角色和风格，确认后才用于视频；视频生成另行确认和计费。', displayReason: {
      zh: `生成1张${characterLabel}${full?'正面全身照，面部参考：'+source:'人脸特写'}\n角色设定：${content}\n画面风格：${style}\n图片调用单独计费。生成后先看图确认；现在不会生成视频。是否同意？`,
      en: `Generate one ${exec.arguments?.characterType === 'realistic' ? 'photorealistic' : 'stylized'} ${full?'full-length portrait using the approved face reference: '+source:'face close-up'}.\nCharacter: ${content}\nStyle: ${style}\nBilled separately; review it before any separately confirmed video generation.`,
    } };
  }
  const source = approvalImageSource(exec.arguments?.image);
  const style = approvalExcerpt(exec.arguments?.style, 160);
  return { kind: 'ask', reason: '调用 Seedream 将真人参考图转为非真人风格；图片生成单独按实际调用计费，视频费用另计。', displayReason: {
    zh: `转换1张参考图：${source}\n目标风格：${style}\n图片生成单独按实际调用计费，视频费用另计。确认后开始处理。`,
    en: `Convert one reference image (${source}) to this stylized look: ${style}\nImage generation is billed separately; video costs are separate.`,
  } };
}
