import path from 'node:path';
import { probeMedia } from '../media/ffmpeg.js';
import { inputImageError } from '../../media/assets/references.js';
import { resolveImageInput, validateImageRoles } from '../media/references.js';
import { resolveModel } from '../providers/connection.js';

export async function checkReferencePaths(paths:unknown,config:any,signal?:AbortSignal) {
  if (!Array.isArray(paths) || paths.some(file=>typeof file!=='string' || !path.isAbsolute(file)))
    throw inputImageError('请按顺序提供本地参考图的绝对路径。','referenceImages');
  validateImageRoles({referenceImages:paths},resolveModel(config));
  const checks=[];
  for (const [index,file] of paths.entries()) {
    signal?.throwIfAborted();
    const image=await resolveImageInput(file,'参考图 '+(index+1),null,{allowRecentUpload:false});
    const info=await probeMedia(file,config,signal);
    signal?.throwIfAborted();
    checks.push({index:index+1,bytes:image.bytes,format:String(image.url).slice(5,30).split(';')[0],
      ...(info?.width && info.height ? {width:info.width,height:info.height} : {})});
  }
  return checks;
}
