import { publishGiteeStableAlias } from './publish-gitee-stable-alias.mjs';
import { GITEE_QUOTA_KEEP, isGiteeQuotaError, recoverGiteeQuota } from './gitee-quota.mjs';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isValidStableTag } from './version.mjs';

export async function publishGitee({ token, tag, archive, notes, prerelease = false, request = fetch, retry = { attempts: 4, delayMs: 20000 }, quotaKeep = GITEE_QUOTA_KEEP, quotaCleanup = recoverGiteeQuota, log = console.log }) {
  if (!token) throw new Error('Missing GITEE_TOKEN. Add it to GitHub Actions repository secrets.');
  if (!isValidStableTag(tag) && !/^v[0-9]\.[0-9]\.(?:0|[1-9][0-9]?)-beta\.[1-9]\d*$/.test(tag)) throw new Error('A version tag is required.');
  const base = 'https://gitee.com/api/v5/repos/hackloop/dsh-metaontic-video';
  async function api(path, { method = 'GET', data, file, allow404 = false } = {}) {
    const url = new URL(base + path);
    let body;
    if (method === 'GET') url.searchParams.set('access_token', token);
    else if (file) {
      body = new FormData();
      body.set('access_token', token);
      body.set('file', new Blob([file]), basename(archive));
    } else {
      body = new URLSearchParams({ access_token: token, ...data });
    }
    // Uploads are much slower than metadata calls; a short timeout aborted the Windows ZIP mid-transfer.
    const response = await request(url, { method, body, signal: AbortSignal.timeout(file ? 300000 : 60000) });
    if (allow404 && response.status === 404) return null;
    if (!response.ok) {
      // 保留服务端正文，否则线上只能看到一个孤立的状态码，无法判断是限流、超时还是内容校验。
      const detail = await response.text?.().catch(() => '') ?? '';
      throw new Error(`Gitee ${method} ${path}: HTTP ${response.status}${detail ? ' ' + detail.slice(0, 300) : ''}`);
    }
    return response.json();
  }
  let release = await api(`/releases/tags/${tag}`, { allow404: true });
  if (!release) release = await api('/releases', { method: 'POST', data: {
    tag_name: tag, name: `MetaOnticVideo ${tag}`, body: notes, target_commitish: 'master', prerelease: String(prerelease),
  } });
  if (release?.id && (release.body !== notes || release.prerelease !== prerelease)) {
    release = await api(`/releases/${release.id}`, { method: 'PATCH', data: { tag_name: tag, name: `MetaOnticVideo ${tag}`, body: notes, prerelease: String(prerelease) } });
    if (release.body !== notes || release.prerelease !== prerelease) throw new Error('Gitee release notes or channel verification failed.');
  }
  if (!release?.id) throw new Error('Gitee did not return a release ID.');
  const path = `/releases/${release.id}/attach_files`;
  const attachments = await api(path);
  if (!Array.isArray(attachments)) throw new Error('Invalid Gitee attachment list.');
  const bytes = await readFile(archive);
  const name = basename(archive);
  const listed = list => Array.isArray(list) && list.some(item => (item.name || item.file_name) === name);
  const stored = list => listed(list) && list.some(item => (item.name || item.file_name) === name && Number(item.size) === bytes.length);
  const existing = attachments.find(item => (item.name || item.file_name) === name);
  if (existing) {
    // 同版本已有同名附件就不再上传：谁先发布谁作数。本机发布后流水线还会按标签跑一遍，
    // 两边各打一份包时大小会不同，这里只核对、不覆盖，也不会把先发布的那份换成另一份成品。
    log(Number(existing.size) === bytes.length
      ? `Gitee ${tag} 已有同大小附件 ${name}，只核对不重复上传。`
      : `Gitee ${tag} 已有附件 ${name}（${existing.size} 字节，本次成品 ${bytes.length} 字节）：只核对不覆盖，成品以先发布的那份为准。`);
  } else {
    // 海外 runner 到 Gitee 的上传速度波动很大，实测同一个包第一次成功、第二次 HTTP 400；
    // 失败先复查附件表（Gitee 可能在客户端放弃后才收完），再按退避重试，避免整次发布因一次慢上传失败。
    const attempts = Math.max(1, Number(retry?.attempts) || 1);
    const delayMs = Math.max(0, Number(retry?.delayMs) || 0);
    let failure, quotaRecovered = false;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try { await api(path, { method: 'POST', file: bytes }); failure = undefined; break; }
      catch (error) {
        failure = error;
        if (stored(await api(path).catch(() => null))) { failure = undefined; break; }
        if (!quotaRecovered && isGiteeQuotaError(error)) {
          quotaRecovered = true;
          log(`Gitee 附件配额已满，按保留最近 ${quotaKeep} 个正式版的规则自动清理旧发行版…`);
          try { await quotaCleanup({ token, request, log, keep: quotaKeep, protectedTags: [tag] }); }
          catch (cleanupError) { failure = new Error(`${error.message}；自动清理旧发行版失败：${cleanupError.message}`); break; }
          // 清理成功后重试同一次上传；成功前不会再次触发清理，避免循环删除。
          attempt -= 1;
          continue;
        }
        if (attempt < attempts && delayMs) await new Promise(resolve => setTimeout(resolve, delayMs));
      }
    }
    if (failure) throw new Error(`Gitee 上传 ${name} 重试 ${attempts} 次仍失败：${failure.message}`);
  }
  const finalList = await api(path);
  if (!(existing ? listed(finalList) : stored(finalList))) throw new Error('Gitee attachment verification failed.');
  return `https://gitee.com/hackloop/dsh-metaontic-video/releases/tag/${tag}`;
}

export async function publishGiteeWithAlias(options) {
  const url = await publishGitee(options);
  if (!options.prerelease) await publishGiteeStableAlias(options);
  return url;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [tag, archive, notesFile] = process.argv.slice(2);
  try {
    const url = await publishGiteeWithAlias({ token: process.env.GITEE_TOKEN, prerelease: process.env.GITEE_PRERELEASE === 'true', tag, archive, notes: await readFile(notesFile, 'utf8'), retry: { attempts: Number(process.env.GITEE_UPLOAD_ATTEMPTS) || 4, delayMs: Number(process.env.GITEE_UPLOAD_DELAY_MS) || 20000 } });
    console.log(`Gitee Release verified: ${url}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
