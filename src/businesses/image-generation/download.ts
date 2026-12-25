import { createHash, randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';

const MAX_SAVED_IMAGE_BYTES = 24 * 1024 * 1024;
function imageExtension(bytes: Buffer) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return '.jpg';
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return '.png';
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') return '.webp';
  if (bytes.length >= 6 && /^GIF8[79]a$/.test(bytes.subarray(0, 6).toString('ascii'))) return '.gif';
  return '';
}

export async function saveGeneratedImage(imageUrl: string, taskId: string, outputDir: string, signal?: AbortSignal) {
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
