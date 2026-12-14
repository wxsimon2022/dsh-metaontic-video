import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { GITEE_QUOTA_KEEP, isGiteeQuotaError, recoverGiteeQuota } from './gitee-quota.mjs';
import { isValidStableTag } from './version.mjs';

export const GITEE_STABLE_URL = 'https://gitee.com/hackloop/dsh-metaontic-video/releases/download/latest/metaontic-video.tgz';
const root = 'https://gitee.com/hackloop/dsh-metaontic-video';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

// 从已公开版本包复制原字节，避免本机与流水线重复打包造成两份不同成品。
export async function publishGiteeStableAlias({ token, tag, archive, request = fetch, quotaKeep = GITEE_QUOTA_KEEP, quotaCleanup = recoverGiteeQuota, log = console.log }) {
  if (!token) throw new Error('Missing GITEE_TOKEN.');
  if (!isValidStableTag(tag)) throw new Error('A stable version tag is required.');
  async function api(path, body) {
    const url = new URL(`${root.replace('gitee.com/', 'gitee.com/api/v5/repos/')}${path}`);
    if (!body) url.searchParams.set('access_token', token);
    const response = await request(url, { method: body ? 'POST' : 'GET', body, signal: AbortSignal.timeout(body ? 300000 : 60000) });
    if (!response.ok) {
      const detail = await response.text?.().catch(() => '') ?? '';
      throw new Error(`Gitee stable asset: HTTP ${response.status}${detail ? ' ' + detail.slice(0, 300) : ''}`);
    }
    return response.json();
  }
  async function download(name) {
    const response = await request(`${root}/releases/download/${tag}/${name}`, { signal: AbortSignal.timeout(300000), cache: 'no-store' });
    if (!response.ok) throw new Error(`Gitee download ${name}: HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) throw new Error('Gitee attachment is not gzip.');
    return bytes;
  }
  const release = await api(`/releases/tags/${tag}`);
  if (!release?.id || release.prerelease || release.draft) throw new Error('A published stable release is required.');
  const path = `/releases/${release.id}/attach_files`;
  const list = await api(path);
  if (!Array.isArray(list)) throw new Error('Invalid Gitee attachment list.');
  const sourceName = `metaontic-video-${tag.slice(1)}.tgz`;
  if (!list.some(item => (item.name || item.file_name) === sourceName)) throw new Error('Published version package is missing.');
  const source = await download(sourceName);
  const sha256 = digest(source);
  if (archive && digest(await readFile(archive)) !== sha256) throw new Error('Gitee version archive SHA-256 differs from the supplied artifact.');
  if (!list.some(item => (item.name || item.file_name) === 'metaontic-video.tgz')) {
    let quotaRecovered = false;
    for (;;) {
      try {
        const form = new FormData();
        form.set('access_token', token);
        form.set('file', new Blob([source]), 'metaontic-video.tgz');
        await api(path, form);
        break;
      } catch (error) {
        // 上传结果不明先复查，不盲目重放上传；并发发布同名文件也只接受原成品。
        const current = await api(path);
        if (Array.isArray(current) && current.some(item => (item.name || item.file_name) === 'metaontic-video.tgz')) break;
        if (!quotaRecovered && isGiteeQuotaError(error)) {
          quotaRecovered = true;
          log(`Gitee 附件配额已满，按保留最近 ${quotaKeep} 个正式版的规则自动清理旧发行版…`);
          try { await quotaCleanup({ token, request, log, keep: quotaKeep, protectedTags: [tag] }); }
          catch (cleanupError) { throw new Error(`${error.message}；自动清理旧发行版失败：${cleanupError.message}`); }
          continue;
        }
        throw error;
      }
    }
  }
  if (digest(await download('metaontic-video.tgz')) !== sha256) throw new Error('Gitee stable asset checksum mismatch; existing asset was not overwritten.');
  log(`Gitee ${tag} fixed asset verified: ${sha256}`);
  return { tag, sha256, url: GITEE_STABLE_URL };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  publishGiteeStableAlias({ token: process.env.GITEE_TOKEN, tag: process.argv[2] }).then(result => console.log(result.url)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
