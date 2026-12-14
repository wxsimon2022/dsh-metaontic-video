import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { validVersion, newer, repository, notesFor, notesLength, NOTES_LIMIT, NOTES_CATEGORIES } from '../scripts/release.mjs';

test('release input rejects nonstable versions and command-shaped repository names',()=>{
 for(const v of ['3.1.2-beta.1','v3.1.2','03.1.2','--help','3.1','10.0.0','0.10.0','0.0.100','0.0.01'])assert.equal(validVersion(v),false);
 for(const v of ['0.0.0','4.5.0','9.9.99'])assert.equal(validVersion(v),true);
 assert.equal(newer('3.9.3','3.9.2'),true);assert.equal(newer('3.9.2','3.9.2'),false);
 assert.equal(repository('git@ssh.github.com:owner/repo.git','github.com').slug,'owner/repo');
 assert.equal(repository('https://gitee.com/owner/repo.git','gitee.com').web,'https://gitee.com/owner/repo');
 for(const source of ['--upload-pack=evil','https://example.com/owner/repo','git@github.com:owner/repo;bad','https://github.com/../repo'])assert.throws(()=>repository(source,'github.com'));
 assert.throws(()=>notesFor('1.0.0',['unstructured']));assert.throws(()=>notesFor('1.0.0',['新增：text\nforged section']));
 // 版本更新内容只展示「新增」与「优化」：修复必须并入优化，不能单列一节。
 assert.deepEqual(NOTES_CATEGORIES,['新增','优化']);
 assert.throws(()=>notesFor('1.0.0',['修复：把某个问题修好了。']),/只展示「新增」与「优化」/);
 assert.deepEqual(notesFor('1.0.0',['优化：把某个问题修好了。']).map(x=>x.category),['优化']);
 // 版本更新内容不超过100字：整篇合计（分类前缀不计），刚好100字放行，多一个字直接拒绝。
 assert.equal(NOTES_LIMIT,100);
 assert.equal(notesLength(['新增：'+'字'.repeat(60),'优化：'+'字'.repeat(40)]),100);
 assert.deepEqual(notesFor('1.0.0',['新增：'+'字'.repeat(60),'优化：'+'字'.repeat(40)]).map(x=>x.category),['新增','优化']);
 assert.throws(()=>notesFor('1.0.0',['新增：'+'字'.repeat(60),'优化：'+'字'.repeat(41)]),/100 字上限/);
 assert.throws(()=>notesFor('1.0.0',['优化：'+'字'.repeat(101)]),/100 字上限/);
});

test('release dry run changes no files, tags or git index and starts no publication',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'meta-release-dry-'));
 try {
  await mkdir(path.join(dir,'scripts'));
  await copyFile(new URL('../scripts/release.mjs',import.meta.url),path.join(dir,'scripts/release.mjs'));
  await copyFile(new URL('../scripts/version.mjs',import.meta.url),path.join(dir,'scripts/version.mjs'));
  await copyFile(new URL('../scripts/sync-promo-address.mjs',import.meta.url),path.join(dir,'scripts/sync-promo-address.mjs'));
  await writeFile(path.join(dir,'package.json'),'{"type":"module","version":"1.0.0"}');
  await writeFile(path.join(dir,'MetaOnticVideo使用说明书.md'),'# 安装指南\n使用正式成品。');
  await writeFile(path.join(dir,'plan.json'),JSON.stringify({items:['优化：覆盖整个待发布范围的具体改动。'],guideReview:'已核对安装步骤与操作指南，本次无变化。'}));
  const git=(...a)=>execFileSync('git',a,{cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  git('init','-b','master');git('add','.');git('-c','user.name=Test','-c','user.email=test@localhost','commit','-m','fixture');git('tag','v1.0.0');
  const before=git('status','--porcelain');const tags=git('tag');const head=git('rev-parse','HEAD');const pkg=await readFile(path.join(dir,'package.json'),'utf8');
  // 宣传页路径显式指向不存在的文件：演练环境不该去碰本机服务端仓库里的真实宣传页。
  const env={...process.env,METAONTIC_PROMO_PATH:path.join(dir,'no-promo','index.html')};
  const result=spawnSync(process.execPath,[path.join(dir,'scripts/release.mjs'),'1.0.1','--notes',path.join(dir,'plan.json'),'--dry-run'],{encoding:'utf8',timeout:10000,env});
  assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/DRY RUN/);assert.match(result.stdout,/metaontic-video-1.0.1.tgz/);
  assert.match(result.stdout,/GitHub \+ npm，流水线同步 Gitee/);
  assert.match(result.stdout,/GitHub 核对与 npm 提交确认 → 调度 Gitee 镜像/);
  const local=spawnSync(process.execPath,[path.join(dir,'scripts/release.mjs'),'1.0.1','--notes',path.join(dir,'plan.json'),'--dry-run','--local'],{encoding:'utf8',timeout:10000,env});
  assert.equal(local.status,0,local.stderr);assert.match(local.stdout,/上传并核对 Gitee Release 附件/);
  for (const flag of ['--pipeline','--ci']) {
   const piped=spawnSync(process.execPath,[path.join(dir,'scripts/release.mjs'),'1.0.1','--notes',path.join(dir,'plan.json'),'--dry-run',flag],{encoding:'utf8',timeout:10000,env});
   assert.notEqual(piped.status,0);assert.match(piped.stderr,/Gitee Go 自动发版已停用/);
  }
  const both=spawnSync(process.execPath,[path.join(dir,'scripts/release.mjs'),'1.0.1','--notes',path.join(dir,'plan.json'),'--dry-run','--both'],{encoding:'utf8',timeout:10000,env});
  assert.equal(both.status,0,both.stderr);assert.match(both.stdout,/Gitee \+ GitHub/);assert.match(both.stdout,/github\.com\/wxsimon2022\/dsh-metaontic-video\/releases\/tag\/v1\.0\.1/);
  const all=spawnSync(process.execPath,[path.join(dir,'scripts/release.mjs'),'1.0.1','--notes',path.join(dir,'plan.json'),'--dry-run','--all'],{encoding:'utf8',timeout:10000,env});
  assert.equal(all.status,0,all.stderr);assert.match(all.stdout,/GitHub \+ npm，流水线同步 Gitee/);assert.match(all.stdout,/npm 提交确认/);
  const invalidAll=spawnSync(process.execPath,[path.join(dir,'scripts/release.mjs'),'1.0.1','--all','--pipeline','--dry-run'],{encoding:'utf8',timeout:10000,env});
  assert.notEqual(invalidAll.status,0);assert.match(invalidAll.stderr,/Gitee Go 自动发版已停用/);
  assert.equal(git('status','--porcelain'),before);assert.equal(git('tag'),tags);assert.equal(git('rev-parse','HEAD'),head);assert.equal(await readFile(path.join(dir,'package.json'),'utf8'),pkg);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('tag and Release body contain only public changes; verification stays in engineering records', async () => {
 const { publicReleaseNotes, releaseVerification } = await import('../scripts/release.mjs');
 const items = ['新增：图片可直接预览。', '优化：分段结果先审核再继续。'];
 const body = publicReleaseNotes('3.8.1', items);
 assert.equal(body, 'MetaOnticVideo v3.8.1\n\n新增\n- 图片可直接预览。\n\n优化\n- 分段结果先审核再继续。\n');
 for (const both of [false, true]) {
  const verification = releaseVerification(both, '- 宣传页地址已同步。\n');
  assert.match(verification, /验证/);
  assert.match(verification, /宣传页地址已同步/);
  assert.doesNotMatch(body, /验证|测试|构建|CI|桌面|宣传页/);
 }
 const source = await readFile(new URL('../scripts/release.mjs', import.meta.url), 'utf8');
 assert.match(source, /const notesText=publicReleaseNotes\(version,plan.items\)/, 'resume never publishes legacy notes containing verification');
});

test('release and mirror publish only universal tgz while retaining both platform install checks', async () => {
 const workflow = await readFile(new URL('../.github/workflows/publish.yml', import.meta.url), 'utf8');
 const release = await readFile(new URL('../scripts/release.mjs', import.meta.url), 'utf8');
 assert.match(workflow, /os: \[windows-latest, macos-latest\]/);
 assert.doesNotMatch(workflow, /package-windows|dist\/\*\.zip/);
 assert.match(release, /const assets=\[?`metaontic-video-\$\{version\}\.tgz`\]/);
 assert.doesNotMatch(release, /scripts\/package-windows\.py/);
});

test('dual release stages local bytes, waits for the tag commit and leaves independent GitHub history intact', async () => {
 const source = await readFile(new URL('../scripts/release.mjs', import.meta.url), 'utf8');
 const workflow = await readFile(new URL('../.github/workflows/publish.yml', import.meta.url), 'utf8');
 assert.match(source, /push\(github,'github.com','GitHub 标签',\[tag\]\)/);
 assert.match(source, /headSha===git\('rev-parse',`\$\{tag\}\^\{commit\}`\)/);
 assert.match(source, /'--draft'/);
 assert.match(source, /remoteDigest!==localDigest/);
 assert.match(workflow, /Download the staged local package/);
 assert.match(workflow, /scripts\/publish-stable-alias\.mjs/);
 const alias = await readFile(new URL('../scripts/publish-stable-alias.mjs', import.meta.url), 'utf8');
 assert.match(alias, /'--draft=false', '--prerelease=false'/);
 assert.match(workflow, /previous\/\*\.tgz/);
 assert.doesNotMatch(workflow, /gh release upload .*--clobber/);
});
