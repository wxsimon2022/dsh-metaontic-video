import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { validateRelease } from './validate-release.mjs';
import { validateVersionAdvance } from './version.mjs';

const name = 'dsh-metaontic-video';
const registry = 'https://registry.npmjs.org/';
const json = file => JSON.parse(readFileSync(file, 'utf8'));

export function validateTag(tag, pkg, lock) {
  validateRelease(pkg);
  if (tag !== 'v' + pkg.version || pkg.releaseNotes.prerelease !== false ||
      pkg.name !== name || pkg.publishConfig?.registry !== registry ||
      pkg.repository?.url !== 'git+https://github.com/wxsimon2022/dsh-metaontic-video.git' ||
      [lock, lock.packages?.['']].some(p => p?.name !== name || p.version !== pkg.version)) {
    throw Error('正式标签、包身份、发布配置或锁文件不一致');
  }
}

// Never treat an unavailable registry or a stale dist-tag as an unclaimed version.
export function publicationState(metadata, version, integrity) {
  const latest = metadata['dist-tags']?.latest;
  const versions = metadata.versions;
  if (metadata.name !== name || !versions?.[latest]) throw Error('npm 缺少有效 latest 版本');
  if (versions[version]) {
    if (latest !== version) throw Error('目标版本已存在但不是 latest，请核对 npm，禁止回退');
    if (integrity && versions[version].dist?.integrity !== integrity) throw Error('同版本 npm 成品完整性不一致');
    return 'published';
  }
  validateVersionAdvance(version, latest);
  return 'publish';
}

async function lookup(version, integrity) {
  const res = await fetch(registry + name, {
    headers: { 'cache-control': 'no-cache' }, signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw Error('npm registry HTTP ' + res.status);
  return publicationState(await res.json(), version, integrity);
}

async function main(action, tag) {
  const pkg = json('package.json');
  validateTag(tag, pkg, json('package-lock.json'));
  if (action === 'preflight') return void await lookup(pkg.version);
  const archive = 'dist/metaontic-video-' + pkg.version + '.tgz';
  const integrity = 'sha512-' + createHash('sha512').update(readFileSync(archive)).digest('base64');
  if (action === 'state') return console.log(await lookup(pkg.version, integrity));
  if (action !== 'verify') throw Error('未知操作');
  for (let i = 0; i < 12; i++) {
    if (await lookup(pkg.version, integrity) === 'published') {
      console.log(name + '@' + pkg.version + ' latest 和 SHA-512 已核对');
      return;
    }
    await sleep(5000);
  }
  throw Error('npm 尚未确认，先核对官方源再重跑失败任务');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(...process.argv.slice(2));
}
