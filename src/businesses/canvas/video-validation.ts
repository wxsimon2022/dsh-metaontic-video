import type { VideoInput } from './types.js';
import { videoCapabilities } from '../video-generation/providers/capabilities.js';

// Recheck every field on the host. Client constraints alone cannot authorize a submission.
export function validateVideo(input:VideoInput) {
  if (!input || typeof input.model!=='string' || typeof input.prompt!=='string' ||
      !input.prompt.trim() || input.prompt.length>5000) throw Error('请填写 1–5000 字视频描述。');
  const cap=videoCapabilities(input.model);
  if (!cap.supported_durations_ms || !Number.isInteger(input.duration) || input.duration<4 ||
      input.duration*1000>cap.supported_durations_ms.max) throw Error('时长超出所选模型的单段范围。');
  if (!['16:9','9:16'].includes(input.ratio) || !['480p','720p'].includes(input.resolution)
      || typeof input.generateAudio!=='boolean') throw Error('请核对画幅、分辨率及声音开关。');
  if (!Array.isArray(input.images) || input.images.some(item=>!item?.image ||
      !['first','last','references'].includes(item.role))) throw Error('请检查输入图片。');
  if (input.previousId!==undefined && (typeof input.previousId!=='string' || !input.previousId || input.images.length))
    throw Error('续拍需要一个已完成的视频版本，不能混入首尾帧或图片。');
  const count=(role:string)=>input.images.filter(item=>item.role===role).length;
  if (count('first')>1 || count('last')>1 || (count('last') && !count('first'))) throw Error('尾帧需要首帧，每个端口限一张图片。');
  if (count('references') && (count('first') || count('last'))) throw Error('多图参考与首尾帧不能同时使用。');
  if (count('references')>cap.reference_image_limit) throw Error('参考图数量超过模型上限。');
}
