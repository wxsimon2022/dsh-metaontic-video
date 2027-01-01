import { createHash, randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { publishFile } from '../../shared/utils/atomic-rename.js';

const MAX_SAVED_IMAGE_BYTES = 24 * 1024 * 1024;
function imageExtension(bytes: Buffer) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return '.jpg';
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return '.png';
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') return '.webp';
  if (bytes.length >= 6 && /^GIF8[79]a$/.test(bytes.subarray(0, 6).toString('ascii'))) return '.gif';
  return '';
}

function safeImageUrl(imageUrl:string) {
  const parsed=new URL(imageUrl);
  if (parsed.protocol!=='https:' || parsed.username || parsed.password) throw Error('图片地址无效');
  return parsed;
}

async function download(parsed:URL, signal:AbortSignal) {
  const response=await fetch(parsed,{signal});
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(()=>{});
    throw Object.assign(Error('图片下载失败'),{status:response.status});
  }
  if (response.url) safeImageUrl(response.url);
  const declared = Number(response.headers.get('content-length'));
  if (declared > MAX_SAVED_IMAGE_BYTES) {
    await response.body.cancel();
    throw Error('图片超过 24 MB');
  }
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
  return {bytes,extension};
}

export async function saveGeneratedImage(imageUrl:string, taskId:string, outputDir:string, signal?:AbortSignal,
  refresh?: (signal:AbortSignal)=>Promise<string>) {
  const directory = path.join(outputDir, 'images');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const stem = `image-${createHash('sha256').update(taskId).digest('hex').slice(0, 24)}`;
  for (const extension of ['.jpg', '.png', '.webp', '.gif']) {
    const existing = path.join(directory, stem + extension);
    if ((await stat(existing).catch(() => null))?.isFile()) return existing;
  }

  // Retry the read only. File writes and the paid generation are outside this loop.
  const budget=AbortSignal.timeout(150000);
  const overall=signal ? AbortSignal.any([signal,budget]) : budget;
  let parsed=safeImageUrl(imageUrl);
  let result:Awaited<ReturnType<typeof download>>;
  for (let attempt=0;;attempt++) {
    overall.throwIfAborted();
    const readSignal=AbortSignal.any([overall,AbortSignal.timeout(90000)]);
    try {
      result=await download(parsed,readSignal);
      break;
    } catch (error) {
      if (attempt || overall.aborted) throw error;
      if (refresh && [403,404,410].includes(error.status)) {
        parsed=safeImageUrl(await refresh(AbortSignal.any([overall,AbortSignal.timeout(12000)])));
      } else if (!(error.name==='TimeoutError' || readSignal.aborted || error instanceof TypeError ||
                   error.status===408 || error.status>=500)) throw error;
    }
  }
  overall.throwIfAborted();
  const {bytes,extension}=result;
  const destination = path.join(directory, stem + extension);
  const temporary = `${destination}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 });
    try { await publishFile(temporary, destination); }
    catch (error) {
      if ((error.code === 'EEXIST' || error.code === 'EPERM') && (await stat(destination).catch(() => null))?.isFile()) return destination;
      throw error;
    }
    return destination;
  } finally { await rm(temporary, { force: true }).catch(() => {}); }
}
