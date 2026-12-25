import { inputImageError } from '../../media/assets/references.js';
export { dshHome, imageTargetSize, resolveImageInput } from '../../media/assets/references.js';
import { isOmniExtendModel } from '../providers/connection.js';
import { videoCapabilities } from '../providers/capabilities.js';

/** 校验视频模型的参考图角色和数量。 */
export function validateImageRoles(args, model) {
  const refs = Array.isArray(args.referenceImages) ? args.referenceImages
    : (args.referenceImages ? [args.referenceImages] : []);
  if (args.lastFrameUrl && !args.firstFrameUrl) throw inputImageError('尾帧必须与首帧一起传入。', 'lastFrameUrl');
  if (refs.length && (args.firstFrameUrl || args.lastFrameUrl)) {
    throw inputImageError('首尾帧与参考图模式互斥，请选择一种；如需组合，用参考图模式并在提示词指定首尾画面。', 'referenceImages');
  }
  const limit = videoCapabilities(model).reference_image_limit ?? (isOmniExtendModel(model) ? 30 : 9);
  if (refs.length > limit) throw inputImageError(`当前模型最多支持 ${limit} 张参考图。`, 'referenceImages');
  if (refs.some((value) => typeof value !== 'string' || !value.trim())) throw inputImageError('每张参考图必须是非空字符串。', 'referenceImages');
  return { refs, limit };
}
