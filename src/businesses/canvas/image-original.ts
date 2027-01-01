import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { publishFile } from '../../shared/utils/atomic-rename.js';
import { sniffImageMime } from '../media/assets/references.js';
import { imageConfig, resolveBaseUrl } from '../media/providers/connection.js';
import { submissionIdentity } from '../media/providers/submissions.js';
import { relayRequest } from '../media/providers/transport.js';

const formats = new Map([['image/png','png'], ['image/jpeg','jpg'], ['image/webp','webp'], ['image/gif','gif']]);
const limit = 32 * 1024 * 1024;
type Original = { file:string; bytes:Buffer; mime:string };
const pending = new Map<string,Promise<Original>>();

async function download(url:string, origin:string) {
  const target = new URL(url);
  // Never forward the plugin credential, or follow redirects from a stored link.
  if (target.origin !== origin || target.protocol !== 'https:' || target.username || target.password) throw Error('图片地址不属于当前渠道');
  const response = await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000)});
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    throw Error('图片不可用或超过 32 MB');
  }
  const chunks:Buffer[]=[];
  let size=0;
  const reader=response.body.getReader();
  for (;;) {
    const {done,value}=await reader.read();
    if (done) break;
    size+=value.byteLength;
    if (size>limit) { await reader.cancel(); throw Error('图片超过 32 MB'); }
    chunks.push(Buffer.from(value));
  }
  const bytes=Buffer.concat(chunks);
  const mime=sniffImageMime(bytes);
  if (!mime || !formats.has(mime)) throw Error('图片格式无效');
  return {bytes,mime};
}

async function restore(base:string, run:any, liveConfig:any) {
  for (const [mime,ext] of formats) {
    const file=base+'.'+ext;
    try {
      const info=await lstat(file);
      if (!info.isFile() || info.size>limit) throw Error('本地图片无效');
      const bytes=await readFile(file);
      if (sniffImageMime(bytes)===mime) return {file,bytes,mime};
    } catch (error) {
      if (error.code!=='ENOENT') throw error;
    }
  }
  const config=imageConfig(liveConfig);
  const baseUrl=resolveBaseUrl(config);
  const origin=new URL(baseUrl).origin;
  let image;
  try { image=await download(run.image.url,origin); }
  catch (error) {
    if (!run.taskId || submissionIdentity(config)!==run.connection) throw error;
    const prefix=/\/v1$/i.test(baseUrl)?'':'/v1';
    const result=await relayRequest(config,prefix+'/tasks/'+encodeURIComponent(run.taskId)+'/artifacts',
      {signal:AbortSignal.timeout(12000)});
    const fresh=result?.artifacts?.find(item=>/image/i.test(item.type))?.content_url;
    if (!fresh || fresh===run.image.url) throw error;
    image=await download(fresh,origin);
  }
  await mkdir(path.dirname(base),{recursive:true,mode:0o700});
  const file=base+'.'+formats.get(image.mime);
  const temp=file+'.'+randomUUID()+'.part';
  try {
    await writeFile(temp,image.bytes,{flag:'wx',mode:0o600});
    await publishFile(temp,file);
  } finally { await rm(temp,{force:true}).catch(()=>{}); }
  return {file,...image};
}

// Local storage is addressed only by a completed server-side run, never a client path.
export async function canvasOriginal(root:string,id:string,run:any,liveConfig:any):Promise<Original> {
  if (!/^[a-f0-9-]{36}$/i.test(id) || run.state!=='complete' || run.image?.runId!==id) throw Error('图片任务无效');
  const base=path.join(root,'originals',id);
  let work=pending.get(base);
  if (!work) {
    work=restore(base,run,liveConfig).finally(()=>pending.delete(base));
    pending.set(base,work);
  }
  return work;
}
