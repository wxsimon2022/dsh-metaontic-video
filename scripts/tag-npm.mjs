import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { validateRelease } from './validate-release.mjs';
import { isValidStableVersion, validateVersionAdvance } from './version.mjs';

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
  if (!isValidStableVersion(version) || !isValidStableVersion(latest) || Array.isArray(versions)) throw Error('npm 版本信息异常');
  const newer = Object.keys(versions).some(v => /^\d+\.\d+\.\d+$/.test(v) &&
    v.localeCompare(version, 'en', { numeric: true }) > 0);
  if (newer) throw Error('npm 已有更高正式版本，禁止回退');
  if (Object.hasOwn(versions, version)) {
    if (latest !== version) validateVersionAdvance(version, latest);
    if (integrity && versions[version].dist?.integrity !== integrity) throw Error('同版本 npm 成品完整性不一致');
    return latest === version ? 'published' : 'promote';
  }
  validateVersionAdvance(version, latest);
  return 'publish';
}

export async function waitForRegistry(probe, accept, attempts, pause = sleep) {
  for (let i = 0; i < attempts; i++) {
    const state = await probe();
    if (accept(state)) return state;
    if (i + 1 < attempts) await pause(15000);
  }
  throw Error('npm 尚未确认公开版本或 latest，请检查审核状态，仅重跑 finalize');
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
  const probe = () => lookup(pkg.version, integrity);
  if (action === 'plan') return console.log(await waitForRegistry(probe, s => s !== 'publish', 40));
  if (action !== 'verify') throw Error('未知操作');
  await waitForRegistry(probe, s => s === 'published', 12);
  console.log(name + '@' + pkg.version + ' latest 和 SHA-512 已核对');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(...process.argv.slice(2));
}
