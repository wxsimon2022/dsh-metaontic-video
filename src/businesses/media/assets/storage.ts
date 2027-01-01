import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, realpath, lstat, readdir, readFile, writeFile, rm, open, link } from 'node:fs/promises';
import { publishFile as rename } from '../../../shared/utils/atomic-rename.js';
import { dshHome } from '../../../shared/paths/index.js';

const LIMIT = 100 * 1024 * 1024;
export class AssetError extends Error { constructor(public status: number, public code: string) { super(code); } }
/** 只接受已登记的工作区；无法获取清单时拒绝，不退回任意目录。 */
export async function resolveAssetWorkspace(ctx: any, requested: string) {
  if (!requested || !path.isAbsolute(requested) || /[\u0000-\u001f]/.test(requested)) throw new AssetError(400, 'workspace_required');
  let roots: string[] = [];
  try {
    const registry = ctx.get?.('workspaceRegistry');
    const rows = await registry?.list?.();
    if (Array.isArray(rows)) roots = rows.map(row => typeof row === 'string' ? row : row?.path).filter(value => typeof value === 'string' && path.isAbsolute(value));
  } catch { /* Fall back to the host's persisted workspace registry. */ }
  if (!roots.length) {
    try {
      const doc = JSON.parse(await readFile(path.join(dshHome(), 'storages', 'workspace.json'), 'utf8'));
      const environments = doc?.tables?.environments;
      roots = Object.values(doc?.tables?.workspaces || {}).flatMap((row: any) => {
        if (typeof row?.path === 'string' && path.isAbsolute(row.path)) return [row.path];
        const id = row?.defaultEnvironmentId;
        if (typeof id !== 'string' || !environments || !Object.hasOwn(environments,id)) return [];
        const resources = environments[id]?.resources;
        return Array.isArray(resources) ? resources.filter(r => r?.kind === 'dir' &&
          typeof r.path === 'string' && path.isAbsolute(r.path)).map(r => r.path) : [];
      });
    } catch { /* Fail closed below. */ }
  }
  const target = await realpath(requested).catch(() => { throw new AssetError(400, 'workspace_unavailable'); });
  const compare = (value: string) => process.platform === 'win32' ? value.toLowerCase() : value;
  for (const root of roots) {
    const canonical = await realpath(root).catch(() => '');
    if (canonical && compare(canonical) === compare(target)) return target;
  }
  throw new AssetError(403, 'workspace_not_registered');
}
async function assetFolder(project: string, create = false) {
  let current = project;
  for (const part of ['metaontic-video', 'assets']) {
    current = path.join(current, part);
    if (create) await mkdir(current, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
    const info = await lstat(current).catch(error => { if (!create && error.code === 'ENOENT') return null; throw error; });
    if (!info) return null;
    if (!info.isDirectory() || info.isSymbolicLink()) throw new AssetError(403, 'asset_directory_invalid');
  }
  return current;
}
function mediaType(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return { ext: 'png', kind: 'image' };
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return { ext: 'jpg', kind: 'image' };
  if (/^GIF8[79]a$/.test(bytes.subarray(0, 6).toString('ascii'))) return { ext: 'gif', kind: 'image' };
  if (bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP') return { ext: 'webp', kind: 'image' };
  if (bytes.length >= 12 && bytes.subarray(4, 8).toString() === 'ftyp' && /^(isom|iso[2-9]|mp4[12]|avc1|M4V |qt  |MSNV|dash)$/.test(bytes.subarray(8, 12).toString())) return { ext: bytes.subarray(8, 12).toString() === 'qt  ' ? 'mov' : 'mp4', kind: 'video' };
  if (bytes.subarray(0, 4).equals(Buffer.from([26,69,223,163]))) return { ext: 'webm', kind: 'video' };
  throw new AssetError(415, 'unsupported_media');
}
function displayName(value: string) {
  return String(value || '素材').replace(/\\/g, '/').split('/').pop()!.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 160) || '素材';
}
export async function saveLibraryUpload(project: string, name: string, input: AsyncIterable<Buffer>, declaredSize = 0) {
  if (declaredSize > LIMIT) throw new AssetError(413, 'asset_too_large');
  const hash = createHash('sha256');
  const header = Buffer.alloc(12);
  let size = 0;
  let type: ReturnType<typeof mediaType> | undefined;
  let folder: string;
  let temp: string;
  let output: Awaited<ReturnType<typeof open>> | undefined;
  async function startWrite(prefix: Buffer) {
    type = mediaType(prefix);
    if (type.kind === 'image' && size > 20 * 1024 * 1024) throw new AssetError(413, 'asset_too_large');
    folder = await assetFolder(project, true);
    temp = path.join(folder, `.${randomUUID()}.tmp`);
    output = await open(temp, 'wx', 0o600);
    await output.writeFile(prefix);
  }
  try {
    try {
      for await (const bytes of input) {
        const prefixLength = Math.max(0, Math.min(bytes.length, header.length - size));
        if (prefixLength) bytes.copy(header, size, 0, prefixLength);
        size += bytes.length;
        if (size > LIMIT) throw new AssetError(413, 'asset_too_large');
        hash.update(bytes);
        if (size < header.length) continue;
        if (!output) await startWrite(header);
        if (type.kind === 'image' && size > 20 * 1024 * 1024) throw new AssetError(413, 'asset_too_large');
        if (prefixLength < bytes.length) await output.writeFile(bytes.subarray(prefixLength));
      }
      if (declaredSize > 0 && declaredSize !== size) throw new AssetError(400, 'asset_upload_incomplete');
      if (!output) await startWrite(header.subarray(0, size));
    } finally {
      await output?.close();
    }

    const id = hash.digest('hex');
    const filename = `${id}.${type.ext}`;
    const localPath = path.join(folder, filename);
    const metadata = { id, name: displayName(name), kind: type.kind, filename, size, createdAt: new Date().toISOString() };
    const existing = await lstat(localPath).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (existing && !existing.isFile()) throw new AssetError(403, 'asset_file_invalid');
    if (existing) {
      const stored = await open(localPath, 'r');
      const digest = createHash('sha256');
      try {
        for await (const chunk of stored.createReadStream({ autoClose: false })) digest.update(chunk);
      } finally {
        await stored.close();
      }
      if (digest.digest('hex') !== id) throw new AssetError(409, 'asset_content_changed');
    } else {
      await rename(temp, localPath);
    }
    const metaPath = path.join(folder, `${id}.json`);
    const metaTemp = temp + '.json';
    try {
      await writeFile(metaTemp, JSON.stringify(metadata), { flag: 'wx', mode: 0o600 });
      try {
        await link(metaTemp, metaPath);
      } catch (error) {
        if (['ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EPERM'].includes(error.code) &&
            !(await lstat(metaPath).catch(missing => { if (missing.code === 'ENOENT') return null; throw missing; }))) {
          await rename(metaTemp, metaPath);
        } else {
          if (![ 'EEXIST', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EPERM' ].includes(error.code)) throw error;
          if (!(await lstat(metaPath)).isFile()) throw new AssetError(403, 'asset_file_invalid');
          const saved = JSON.parse(await readFile(metaPath, 'utf8'));
          if (saved.id !== id || saved.filename !== filename) throw new AssetError(409, 'asset_content_changed');
          metadata.name = displayName(saved.name);
          metadata.createdAt = String(saved.createdAt || '');
        }
      }
    } finally {
      await rm(metaTemp, { force: true }).catch(() => {});
    }
    return { ...metadata, localPath, category: 'reference', label: metadata.name };
  } finally {
    if (temp) await rm(temp, { force: true }).catch(() => {});
  }
}

const PAGE_SIZE = 100;
const compareAssets = (a: { createdAt: string; id: string }, b: { createdAt: string; id: string }) =>
  b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);

export async function findLibraryUpload(project: string, id: string) {
  if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))return null;
  const directory=await assetFolder(project);
  if(!directory)return null;
  const metadata=path.join(directory,id+'.json');
  if(!(await lstat(metadata).catch(()=>null))?.isFile())return null;
  const data=JSON.parse(await readFile(metadata,'utf8'));
  if(!new RegExp(`^${id}\\.(png|jpg|gif|webp|mp4|mov|webm)$`).test(data.filename))return null;
  const localPath=path.join(directory,data.filename);
  if(!(await lstat(localPath).catch(()=>null))?.isFile())return null;
  return {id,localPath,kind:/\.(mp4|mov|webm)$/.test(localPath)?'video':'image'};
}

export async function listLibraryUploads(project: string, cursor = '') {
  let after: { createdAt: string; id: string } | undefined;
  if (cursor) {
    const [id, createdAt] = cursor.split('|');
    if (!/^[a-f0-9]{64}$/.test(id) || createdAt === undefined) throw new AssetError(400, 'invalid_asset_cursor');
    after = { id, createdAt };
  }
  const folder = await assetFolder(project);
  if (!folder) return { assets: [], nextCursor: '' };
  const candidates = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (!entry.isFile() || !/^[a-f0-9]{64}\.json$/.test(entry.name)) continue;
    const id = entry.name.slice(0, -5);
    try {
      const meta = JSON.parse(await readFile(path.join(folder, entry.name), 'utf8'));
      if (!new RegExp(`^${id}\\.(png|jpg|gif|webp|mp4|mov|webm)$`).test(meta.filename)) continue;
      const candidate = { id, filename: meta.filename, createdAt: String(meta.createdAt || '').replace(/\|/g, ''), name: displayName(meta.name) };
      if (!after || compareAssets(candidate, after) > 0) candidates.push(candidate);
    } catch { /* A missing or malformed entry does not hide other materials. */ }
  }
  candidates.sort(compareAssets);
  const assets = [];
  for (const { filename, ...meta } of candidates) {
    const localPath = path.join(folder, filename);
    const info = await lstat(localPath).catch(() => null);
    if (!info?.isFile()) continue;
    assets.push({ ...meta, kind: /\.(mp4|mov|webm)$/.test(filename) ? 'video' : 'image', localPath, category: 'reference', label: meta.name, size: info.size });
    if (assets.length > PAGE_SIZE) break;
  }
  const last = assets.length > PAGE_SIZE ? assets[PAGE_SIZE - 1] : undefined;
  return { assets: assets.slice(0, PAGE_SIZE), nextCursor: last ? `${last.id}|${last.createdAt}` : '' };
}
