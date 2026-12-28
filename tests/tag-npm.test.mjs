import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { publicationState, validateTag, waitForRegistry } from '../scripts/tag-npm.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const pkg = JSON.parse(read('package.json'));
const lock = JSON.parse(read('package-lock.json'));
const tag = 'v' + pkg.version;
const metadata = latest => ({
  name: pkg.name, 'dist-tags': {latest},
  versions: {[latest]: {dist: {integrity: 'sha512-original'}}},
});

test('正式标签必须匹配发布说明、包身份、锁文件和官方源', () => {
  validateTag(tag, pkg, lock);
  for (const bad of ['v4.10.0','v4.6.100','v4.6.01',tag+'-rc.1',pkg.version]) {
    assert.throws(() => validateTag(bad, pkg, lock));
  }
  assert.throws(() => validateTag(tag, pkg, {...lock, packages:{}}));
  assert.throws(() => validateTag(tag, {...pkg, publishConfig:{}}, lock));
  assert.throws(() => validateTag(tag, {...pkg, releaseNotes:{...pkg.releaseNotes,prerelease:true}}, lock));
});

test('npm 仅允许下一正式版本，缺少 latest、跳号和回退均停止', () => {
  for (const [previous,next] of [['4.6.95','4.6.96'],['4.6.99','4.7.0'],['4.9.99','5.0.0']]) {
    assert.equal(publicationState(metadata(previous), next), 'publish');
  }
  for (const version of ['4.6.94','4.6.97','4.6.100']) {
    assert.throws(() => publicationState(metadata('4.6.95'), version));
  }
  assert.throws(() => publicationState({}, '4.6.96'));
});

test('重跑核对同版本完整性，不覆盖同名版本', () => {
  const m=metadata('4.6.96');
  assert.equal(publicationState(m,'4.6.96','sha512-original'),'published');
  assert.throws(() => publicationState(m,'4.6.96','sha512-different'), /完整性/);
  m.versions['4.6.95']={};
  assert.throws(() => publicationState(m,'4.6.95'), /禁止回退/);
});

test('仅新建标签自动发布，隔离本机草稿、手动镜像和 OIDC 权限', () => {
  const flow=read('.github/workflows/publish.yml');
  const [before, rest]=flow.split('\n  npm-publish:');
  const [publish, market]=rest.split('\n  market:');
  assert.match(before,/github.event.created && !github.event.deleted/);
  assert.match(before,/git merge-base --is-ancestor HEAD refs\/remotes\/origin\/master/);
  assert.match(before,/Release-Source,valueonly.*!= local/);
  assert.match(read('scripts/release.mjs'),/Release-Source: local/);
  assert.match(before,/needs: \[prepare, platform-install\]/);
  assert.doesNotMatch(before+market,/id-token: write/);
  assert.match(publish,/needs.prepare.outputs.auto == 'true'/);
  assert.match(publish,/needs: \[prepare, release\]/);
  assert.match(publish,/id-token: write/);
  assert.match(publish,/sha256sum --check[\s\S]+npm publish .*--ignore-scripts --tag latest[\s\S]+tag-npm.mjs verify/);
  assert.doesNotMatch(publish,/NPM_TOKEN|npm ci|npm pack/);
  const [upload, finalize] = publish.split('\n  finalize:');
  assert.match(upload, /npm publish "\$GITHUB_WORKSPACE\/dist\//);
  assert.doesNotMatch(upload, /npm dist-tag add/);
  assert.match(finalize, /needs: \[prepare, npm-publish\]/);
  assert.match(finalize, /sha256sum --check[\s\S]+tag-npm.mjs plan[\s\S]+tag-npm.mjs state[\s\S]+npm dist-tag add[\s\S]+tag-npm.mjs verify/);
  assert.doesNotMatch(finalize, /npm publish/);
  assert.match(market,/needs: finalize/);
});

test('只提升已公开且与验收包一致的下一版，不回退更高版本', () => {
  const m = metadata('4.6.95');
  m.versions['4.6.96'] = {dist:{integrity:'sha512-ok'}};
  assert.equal(publicationState(m, '4.6.96', 'sha512-ok'), 'promote');
  assert.throws(() => publicationState(m, '4.6.96', 'sha512-other'), /完整性/);
  m.versions['4.6.97'] = {};
  assert.throws(() => publicationState(m, '4.6.96', 'sha512-ok'), /禁止回退/);
  assert.throws(() => publicationState(metadata('4.6.10'), '4.6.9'), /禁止回退/);
});

test('等待 npm 审核与 latest 同步，超时或校验失败即停止', async () => {
  const steps = ['publish','promote','published'];
  const probe = () => steps.shift();
  const pause = async ms => assert.equal(ms, 15000);
  assert.equal(await waitForRegistry(probe, s => s !== 'publish', 2, pause), 'promote');
  assert.equal(await waitForRegistry(probe, s => s === 'published', 1), 'published');
  await assert.rejects(waitForRegistry(() => 'publish', () => false, 2, pause), /finalize/);
  await assert.rejects(waitForRegistry(() => { throw Error('完整性'); }, Boolean, 2), /完整性/);
});
