import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { publicationState, validateTag } from '../scripts/tag-npm.mjs';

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

test('重跑只接受 latest 指向同一份包，不覆盖同名版本', () => {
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
  assert.match(market,/needs: npm-publish/);
});

test('回归、发布与镜像脚本均用 Node 22，发布前安装支持 OIDC 的固定 npm', () => {
  for (const file of ['video-regression', 'publish', 'sync-gitee']) {
    const workflow = read('.github/workflows/' + file + '.yml');
    const versions = [...workflow.matchAll(/node-version:\s*['"]?(\d+)/g)];
    assert.ok(versions.length > 0 && versions.every(m => m[1] === '22'), file);
    assert.doesNotMatch(workflow, /uses: actions\/[\w-]+@v4\b/);
  }
  assert.match(read('.github/workflows/publish.yml'), /npm install --global npm@11\.21\.3 --ignore-scripts[\s\S]+npm publish /);
});
