import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { TOKEN_NAMES, resolveToken, versionOfTag, releaseNotesOf, parseReleaseNotes, notesFromInput, runCiRelease } from '../scripts/ci-release.mjs';
import { releaseVerification } from '../scripts/release.mjs';

/** 拼一个最小仓库：package.json 与 dist 里的成品。 */
async function fixture({ version = '1.0.0', prerelease = false, items = ['新增：流程画布可视化创作。', '优化：写脚本更快。'], archive = true, bytes = 'tgz-bytes' } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'ci-release-'));
  await mkdir(path.join(dir, 'dist'), { recursive: true });
  await writeFile(path.join(dir, 'package.json'), JSON.stringify({ version, releaseNotes: { version, prerelease, items } }));
  if (archive) await writeFile(path.join(dir, 'dist', `metaontic-video-${version}.tgz`), bytes);
  return dir;
}

test('流水线发版只在正式版标签上跑：ci- 演练标签、预发布标签、分支运行都跳过', () => {
  assert.equal(versionOfTag('v3.9.2'), '3.9.2');
  for (const tag of ['ci-test', 'v3.9.2-beta.1', '3.9.2', 'v3.9', 'master', '', undefined]) assert.equal(versionOfTag(tag), '', `不该发布：${tag}`);
});

test('发版令牌从流水线变量读：优先 GITEE_TOKEN，其余别名也能用，都没有才算缺令牌', () => {
  assert.deepEqual(TOKEN_NAMES[0], 'GITEE_TOKEN');
  assert.deepEqual(resolveToken({ TOKEN_GITEE: '  abc ' }), { name: 'TOKEN_GITEE', token: 'abc' });
  assert.deepEqual(resolveToken({ GITEE_ACCESS_TOKEN: 'x', TOKEN_GITEE: 'y' }), { name: 'GITEE_ACCESS_TOKEN', token: 'x' });
  assert.deepEqual(resolveToken({ GITEE_TOKEN: 'main', TOKEN_GITEE: 'other' }), { name: 'GITEE_TOKEN', token: 'main' });
  assert.deepEqual(resolveToken({ GITEE_TOKEN: '   ' }), { name: '', token: '' });
  assert.deepEqual(resolveToken({}), { name: '', token: '' });
});

test('发行说明只认本版 releaseNotes，且只发正式版', () => {
  const pkg = version => ({ version, releaseNotes: { version, prerelease: false, items: ['优化：写脚本更快。'] } });
  assert.match(releaseNotesOf(pkg('3.9.2'), '3.9.2').notes, /^MetaOnticVideo v3\.9\.2\n\n优化\n- 写脚本更快。\n$/);
  assert.throws(() => releaseNotesOf(pkg('3.9.1'), '3.9.2'), /releaseNotes 不是 v3\.9\.2/);
  assert.throws(() => releaseNotesOf({ version: '3.9.2' }, '3.9.2'), /releaseNotes 不是/);
  assert.throws(() => releaseNotesOf({ version: '3.9.2', releaseNotes: { version: '3.9.2', prerelease: true, items: ['优化：x。'] } }, '3.9.2'), /只发布正式版/);
  // 更新内容仍走本地发版同一套校验：超 100 字或自定义分类直接停。
  assert.throws(() => releaseNotesOf({ version: '3.9.2', releaseNotes: { version: '3.9.2', prerelease: false, items: ['优化：' + '字'.repeat(101)] } }, '3.9.2'), /100 字上限/);
  assert.throws(() => releaseNotesOf({ version: '3.9.2', releaseNotes: { version: '3.9.2', prerelease: false, items: ['修复：悄悄修好了。'] } }, '3.9.2'), /只展示「新增」与「优化」/);
});

test('流水线发版：缺成品、缺令牌、标签与包版本不一致都直接报错，不猜、不伪造发布', async () => {
  assert.equal(versionOfTag('v9.9.99'), '9.9.99');
  for (const tag of ['v10.0.0', 'v0.10.0', 'v0.0.100']) assert.equal(versionOfTag(tag), '');
  const dir = await fixture();
  try {
    await assert.rejects(runCiRelease({ cwd: dir, dist: 'dist', tag: 'v1.0.1', env: { GITEE_TOKEN: 't' }, log: () => {} }), /标签 v1\.0\.1 与包内版本 v1\.0\.0 不一致/);
    await assert.rejects(runCiRelease({ cwd: dir, dist: 'dist', tag: 'v1.0.0', env: {}, log: () => {} }), /没有配置发版令牌/);
    const empty = await fixture({ archive: false });
    try { await assert.rejects(runCiRelease({ cwd: empty, dist: 'dist', tag: 'v1.0.0', env: { GITEE_TOKEN: 't' }, log: () => {} }), /没有找到本次成品/); }
    finally { await rm(empty, { recursive: true, force: true }); }
    const beta = await fixture({ prerelease: true });
    try { await assert.rejects(runCiRelease({ cwd: beta, dist: 'dist', tag: 'v1.0.0', env: { GITEE_TOKEN: 't' }, log: () => {} }), /只发布正式版/); }
    finally { await rm(beta, { recursive: true, force: true }); }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('流水线发版：正式版标签打包发布并核对附件，记录成品校验值', async () => {
  const dir = await fixture();
  const logs = [];
  try {
    const calls = [];
    const publish = async args => { calls.push(args); return 'https://gitee.com/hackloop/dsh-metaontic-video/releases/tag/v1.0.0'; };
    const result = await runCiRelease({ cwd: dir, dist: 'dist', tag: 'v1.0.0', env: { TOKEN_GITEE: 'pipeline-token' }, publish, log: line => logs.push(line) });
    assert.equal(result.status, 'published');
    assert.equal(result.version, '1.0.0');
    assert.equal(result.sha256, createHash('sha256').update('tgz-bytes').digest('hex'), '记录成品 sha256，便于与发布页附件比对');
    assert.equal(calls.length, 1);
    assert.deepEqual(Object.keys(calls[0]).sort(), ['archive', 'notes', 'prerelease', 'tag', 'token']);
    assert.equal(calls[0].token, 'pipeline-token');
    assert.equal(calls[0].tag, 'v1.0.0');
    assert.equal(calls[0].prerelease, false, '两仓都不标预发布');
    assert.equal(calls[0].archive, path.join(dir, 'dist', 'metaontic-video-1.0.0.tgz'));
    assert.equal(calls[0].notes, 'MetaOnticVideo v1.0.0\n\n新增\n- 流程画布可视化创作。\n\n优化\n- 写脚本更快。\n');
    assert.equal(await readFile(path.join(dir, 'dist', 'release-notes.txt'), 'utf8'), calls[0].notes, '说明落盘，随流水线制品留存');
    assert.ok(logs.join('\n').includes('sha256'), '日志里给出体积与校验值，便于事后核对');
    // 重复运行（例如重新触发流水线）不会重建发行版：幂等由 publishGitee 保证。
    await runCiRelease({ cwd: dir, dist: 'dist', tag: 'v1.0.0', env: { GITEE_TOKEN: 'pipeline-token' }, publish, log: line => logs.push(line) });
    assert.equal(calls.length, 2);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('流水线发版：没有标签信息时按跳过处理，返回 0', async () => {
  const dir = await fixture();
  try {
    let called = 0;
    const result = await runCiRelease({ cwd: dir, dist: 'dist', tag: '', env: { GITEE_REF_NAME: 'master', GITEE_TOKEN: 't' }, publish: async () => { called++; }, log: () => {} });
    assert.equal(result.status, 'skipped');
    assert.equal(result.reason, 'not-a-version-tag');
    assert.equal(called, 0, '跳过时不联网发布');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('发版描述：逐行「新增／优化」或整段正文都能解析，条目照旧只收这两类', () => {
  assert.deepEqual(parseReleaseNotes('新增：流程画布可视化创作。\n优化：写脚本更快；连拍不重复计费。'),
    ['新增：流程画布可视化创作。', '优化：写脚本更快；连拍不重复计费。']);
  assert.deepEqual(parseReleaseNotes('MetaOnticVideo v1.0.0\n\n新增\n- 流程画布可视化创作。\n\n优化\n- 写脚本更快。'),
    ['新增：流程画布可视化创作。', '优化：写脚本更快。']);
  assert.deepEqual(parseReleaseNotes('随便写点什么'), [], '解析不出条目就交给调用方报错，不猜');
  assert.deepEqual(parseReleaseNotes('修复：悄悄修好了。'), []);
  const items = ['新增：流程画布可视化创作。', '优化：写脚本更快。'];
  assert.deepEqual(notesFromInput('新增：流程画布可视化创作。\n优化：写脚本更快。', '1.0.0', items), { notes: '', changed: false }, '与 package.json 一致时不重复生成');
  const changed = notesFromInput('优化：写脚本更快。', '1.0.0', items);
  assert.equal(changed.changed, true);
  assert.equal(changed.notes, 'MetaOnticVideo v1.0.0\n\n优化\n- 写脚本更快。\n');
  // 发版描述仍走同一套校验：超 100 字、或写了修复分类都会被拦下。
  assert.throws(() => notesFromInput('优化：' + '字'.repeat(101), '1.0.0', items), /100 字上限/);
  assert.deepEqual(notesFromInput('修复：悄悄修好了。', '1.0.0', []), { notes: '', changed: false }, '解析不出条目时不生成正文，交给 runCiRelease 明确报错');
});

test('手动运行流水线：RELEASE_TAG 指标签、RELEASE_NOTES 指发版描述，成品与包版本仍必须一致', async () => {
  const dir = await fixture();
  try {
    const calls = [];
    const publish = async args => { calls.push(args); return 'https://gitee.com/hackloop/dsh-metaontic-video/releases/tag/v1.0.0'; };
    await runCiRelease({ cwd: dir, dist: 'dist', tag: '', env: { RELEASE_TAG: 'v1.0.0', RELEASE_NOTES: '优化：连拍跳过已有成果的段。', GITEE_TOKEN: 't' }, publish, log: () => {} });
    assert.equal(calls[0].tag, 'v1.0.0');
    assert.equal(calls[0].notes, 'MetaOnticVideo v1.0.0\n\n优化\n- 连拍跳过已有成果的段。\n', '发行版正文用手动填写的描述');
    assert.equal(await readFile(path.join(dir, 'dist', 'release-notes.txt'), 'utf8'), calls[0].notes);
    // 描述写错格式要直接报错，不能悄悄退回 package.json 的说明。
    await assert.rejects(runCiRelease({ cwd: dir, dist: 'dist', tag: '', env: { RELEASE_TAG: 'v1.0.0', RELEASE_NOTES: '这次改了不少东西', GITEE_TOKEN: 't' }, publish, log: () => {} }), /没有可用的更新条目/);
    // 手动填的标签同样要跟包内版本对得上。
    await assert.rejects(runCiRelease({ cwd: dir, dist: 'dist', tag: '', env: { RELEASE_TAG: 'v9.9.9', GITEE_TOKEN: 't' }, publish, log: () => {} }), /与包内版本 v1\.0\.0 不一致/);
    assert.equal(calls.length, 1, '报错的两次都没有发布');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('Gitee Go 仅手动补录，GitHub 流水线校验原成品后同步', async () => {
  const gitee = (await readFile(new URL('../.workflow/MetaOnticVideo.yml', import.meta.url), 'utf8')).replaceAll('\r\n','\n');
  assert.match(gitee, /triggers:\n(?: *#[^\n]*\n)*  trigger: manual\nstages:/);
  assert.match(gitee, /if \[ -n "\$RELEASE_TAG" \]; then.*node scripts\/ci-release\.mjs/);
  assert.doesNotMatch(gitee, /github\.com\/wxsimon2022\/dsh-metaontic-video\.git/);
  assert.match(gitee, /- step: publish@general_artifacts/);
  assert.match(gitee, /dependArtifact: PLUGIN_PACKAGE/);
  const mirror = await readFile(new URL('../.github/workflows/sync-gitee.yml', import.meta.url), 'utf8');
  assert.match(mirror, /gh release download "\$RELEASE_TAG"/);
  assert.match(mirror, /sha256sum -c dist\/archive.sha256/);
  assert.match(mirror, /GIT_ASKPASS="\$askpass" GIT_TERMINAL_PROMPT=0 git push https:\/\/gitee\.com/);
  assert.match(mirror, /node scripts\/publish-gitee\.mjs/);
  assert.doesNotMatch(mirror, /npm pack|git push --force/);
  const release = await readFile(new URL('../scripts/release.mjs', import.meta.url), 'utf8');
  assert.match(release, /channels:\['github','npm'\]/);
  assert.match(release, /workflow','run',mirrorWorkflow/);
});

test('GitHub 侧按标签发布时复用 Gitee 或本机草稿中的同一份成品', async () => {
  const workflow = await readFile(new URL('../.github/workflows/publish.yml', import.meta.url), 'utf8');
  // 标签触发：先看 Gitee 有没有这一版，有就镜像同一个 tgz（不重打包），没有则等待本机上传草稿成品。
  assert.match(workflow, /releases\/tags\/v\$VERSION/);
  assert.match(workflow, /echo "mirror=1" >> "\$GITHUB_OUTPUT"; echo "version=\$VERSION" >> "\$GITHUB_OUTPUT"; echo "sha=-" >> "\$GITHUB_OUTPUT"/);
  assert.match(workflow, /if: \$\{\{ steps\.source\.outputs\.mirror == 'staged' \}\}/);
  assert.match(workflow, /if: \$\{\{ steps\.source\.outputs\.mirror == '1' \}\}/);
  assert.match(workflow, /python3 scripts\/download-published-release\.py "\$\{\{ steps\.source\.outputs\.version \}\}" dist "\$\{\{ steps\.source\.outputs\.sha \}\}"/);
  // 手动镜像（existing_version）仍必须带上原成品 sha256，不能退化成不校验。
  assert.match(workflow, /test "\$SYNC_VERSION" = "\$VERSION"/);
  assert.match(workflow, /echo "sha=\$SYNC_SHA256" >> "\$GITHUB_OUTPUT"/);
  // 双平台安装检查照跑在要发布的那份成品上。
  assert.match(workflow, /os: \[windows-latest, macos-latest\]/);
  assert.match(workflow, /node scripts\/check-package-install\.mjs dist\/\*\.tgz/);
});

test('流水线发版的发布核对写真话：成品来自流水线、本机未打包未上传', () => {
  const line = releaseVerification(false, '', true);
  assert.match(line, /成品打包与 Gitee Release 由 Gitee Go 流水线按标签完成/);
  assert.match(line, /本机未打包、未上传附件/);
  assert.match(line, /未运行 GitHub 双平台 CI/);
  assert.doesNotMatch(releaseVerification(false, '', false), /流水线/, '本地发版仍按原来的口径记录');
});

test('withdrawn releases cannot be recreated by CI even when a valid archive and token exist', async () => {
 const dir=await fixture({version:'4.0.0'});
 try {
  await mkdir(path.join(dir,'docs/engineering'),{recursive:true});
  await writeFile(path.join(dir,'docs/engineering/withdrawn-releases.json'),'["4.0.0"]');
  await assert.rejects(runCiRelease({cwd:dir,tag:'v4.0.0',env:{GITEE_TOKEN:'fixture'},publish:()=>assert.fail('must not publish')}),/已撤回/);
 } finally {await rm(dir,{recursive:true,force:true});}
});
