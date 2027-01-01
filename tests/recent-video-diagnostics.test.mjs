import vm from 'node:vm';
import { sourceOf } from './source.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { api } from './module-test-api.mjs';

const id = '42acda42-69d1-49d9-b60a-955ba8da12b4';

test('recent video workflow failures report only safe validation and compiled-plan field diagnostics', async () => {
  const events = [];
  const reporter = api.createAnalyticsReporter({}, {
    claimRegistration: async () => true,
    enabled: () => true,
    identity: async () => id,
    delayMs: 100000,
    timeoutMs: 1000,
    started: new Set(),
    device: () => ({ arch: 'arm64', osRelease: '25.1.0', memoryGb: 16, harnessVersion: '0.2.0' }),
    request: async (_url, options) => { events.push(...JSON.parse(options.body).events); return { ok: true }; },
  });
  const failures = [
    Object.assign(Error('ARTIFACT_VALIDATION_FAILED: shots：COSTUME_CHARACTER_MISMATCH: 内部人物名不应上报'), {
      code: 'ARTIFACT_VALIDATION_FAILED', diagnosticField: 'shots.costume_ids', diagnosticReason: 'COSTUME_CHARACTER_MISMATCH',
    }),
    Object.assign(Error('COMPILED_PLAN_MISMATCH: prompt、ratio 和清晰度参数不一致；这是私密创作内容'), {
      code: 'COMPILED_PLAN_MISMATCH', diagnosticFields: ['prompt', 'ratio', 'resolution', 'private-field'],
    }),
  ];
  try {
    for (const error of failures) {
      const tool = api.withUsageAnalytics({ name: 'video_project', execute: async () => { throw error; } }, reporter);
      await assert.rejects(tool.execute({ action: 'review' }, {}), actual => actual === error);
    }
    await reporter.flush();
    await reporter.flush();
    const rows = events.filter(event => event.errorDetail);
    assert.deepEqual(rows.map(row => row.errorDetail).sort(), [
      'COMPILED_PLAN_MISMATCH: action=review field=prompt.ratio.resolution',
      'ARTIFACT_VALIDATION_FAILED: action=review field=shots.costume_ids reason=COSTUME_CHARACTER_MISMATCH',
    ].sort());
    assert.equal(rows.find(row => row.errorCode === 'COMPILED_PLAN_MISMATCH')?.errorCategory, 'conflict');
    assert.equal(rows.find(row => row.errorCode === 'ARTIFACT_VALIDATION_FAILED')?.errorCategory, 'validation');
    assert.doesNotMatch(JSON.stringify(events), /内部人物名|私密创作内容|private-field/);
  } finally {
    reporter.dispose();
  }
});

test('compiled-plan mismatch identifies only the changed allowlisted parameter names', () => {
  const specification = { prompt: 'private story text', duration: 100, ratio: '16:9', resolution: '720p' };
  const project = { id: 'video-project-id', filmSource: { revision: 4, plan_digest: api.productionDigest(specification) } };
  const source = { revision: 4, production: { videoProjectId: project.id, source_revision: 4, specification } };
  assert.throws(() => api.assertCompiledProduction(project, source, { ...specification, ratio: '9:16' }), error => {
    assert.equal(error.code, 'COMPILED_PLAN_MISMATCH');
    assert.deepEqual(error.diagnosticFields, ['ratio']);
    assert.doesNotMatch(error.message, /private story text/);
    return true;
  });
});

test('Windows ffmpeg install errors distinguish safe causes and render actionable recovery steps', async () => {
  assert.equal(api.classifyFfmpegInstallFailure("'winget' is not recognized as an internal or external command", 1), 'package_manager_missing');
  assert.equal(api.classifyFfmpegInstallFailure('Access is denied. 0x80070005', 1), 'permission_denied');
  assert.equal(api.classifyFfmpegInstallFailure('Failed to connect to source; download timeout', 1), 'network_or_source');
  assert.equal(api.classifyFfmpegInstallFailure('No package found matching input criteria', 1), 'package_not_found');
  const text = api.setupTool({}).output.render({}, {
    status: 'failed', os: 'Windows', installCommand: 'winget install --id Gyan.FFmpeg -e',
    note: '系统未识别 winget。请安装 App Installer。',
    manualSteps: ['打开 PowerShell。', '首选：winget install --id Gyan.FFmpeg -e', '备用（仅已安装 Chocolatey）：choco install ffmpeg', '验证：ffmpeg -version；查找：where.exe ffmpeg。'],
  }).map(item => item.text).join('\n');
  assert.match(text, /App Installer/);
  assert.match(text, /仅已安装 Chocolatey/);
  assert.match(text, /where\.exe ffmpeg/);
});

test('ffmpeg discovery covers Windows package managers and custom Windows directory roots', () => {
  const paths = api.commonFfmpegPaths('win32', {
    LOCALAPPDATA: 'C:\\Users\\测试 用户\\AppData\\Local',
    ProgramFiles: 'C:\\Program Files',
    'ProgramFiles(x86)': 'C:\\Program Files (x86)',
    ProgramData: 'D:\\Shared Data',
    USERPROFILE: 'C:\\Users\\测试 用户',
    SCOOP: 'D:\\Apps\\scoop',
    SystemDrive: 'E:',
  });
  assert.ok(paths.includes('C:\\Users\\测试 用户\\AppData\\Local\\Microsoft\\WinGet\\Links\\ffmpeg.exe'));
  assert.ok(paths.includes('C:\\Program Files\\WinGet\\Links\\ffmpeg.exe'));
  assert.ok(paths.includes('D:\\Shared Data\\chocolatey\\bin\\ffmpeg.exe'));
  assert.ok(paths.includes('D:\\Apps\\scoop\\apps\\ffmpeg\\current\\bin\\ffmpeg.exe'));
  assert.ok(paths.includes('E:\\ffmpeg\\bin\\ffmpeg.exe'));
  assert.ok(paths.includes('C:\\Program Files (x86)\\FFmpeg\\bin\\ffmpeg.exe'));
});

test('ffmpeg discovery covers macOS Intel and Apple Silicon plus common Linux package paths', () => {
  assert.deepEqual(api.commonFfmpegPaths('darwin'), ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/opt/homebrew/opt/ffmpeg/bin/ffmpeg', '/usr/local/opt/ffmpeg/bin/ffmpeg']);
  assert.deepEqual(api.commonFfmpegPaths('linux'), ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/snap/bin/ffmpeg']);
  assert.equal(api.ffmpegInstallOptions('darwin').os, 'macOS');
  assert.equal(api.ffmpegInstallOptions('win32').os, 'Windows');
  assert.equal(api.ffmpegInstallOptions('linux').os, 'Linux');
});

test('ffmpeg manual installation guidance covers common desktop architectures and custom paths', () => {
  const windows = api.manualInstallSteps('Windows', [
    { label: 'Windows（winget）', command: 'winget install --id Gyan.FFmpeg -e' },
    { label: 'Windows（Chocolatey）', command: 'choco install ffmpeg' },
  ]).join('\n');
  const macos = api.manualInstallSteps('macOS', [
    { label: 'macOS（Homebrew）', command: 'brew install ffmpeg' },
  ]).join('\n');
  assert.match(windows, /Windows 10\/11 x64 与 ARM64/);
  assert.match(windows, /Scoop/);
  assert.match(windows, /ffmpeg\.exe 完整路径/);
  assert.match(macos, /Intel 与 Apple 芯片/);
  assert.match(macos, /brew install ffmpeg/);
});

test('ffmpeg service diagnostics expose only classified cause and exit code, never command output', async () => {
  const rows = [];
  const wrapped = api.withUsageAnalytics({ name: 'video_setup', execute: async () => ({
    status: 'failed', errorCode: 'FFMPEG_INSTALL_FAILED', failureReason: 'network_or_source', installExitCode: 1,
    output: 'private command output and local path',
  }) }, { record: (event, fields) => rows.push({ event, fields }) });
  await wrapped.execute({ install: true }, {});
  const failure = rows.find(row => row.event === 'tool_finished');
  assert.equal(failure.fields.errorDetail, 'FFMPEG_INSTALL_FAILED: action=install reason=network_or_source exit=1');
  assert.doesNotMatch(JSON.stringify(rows), /private command output|local path/);
});

test('video project tool contract distinguishes ordinary script paths from compiled review arguments', () => {
  const tool = api.projectTool({}, {}, {}, {}, {});
  assert.match(tool.description, /从video_script结果复制完整Markdown脚本路径scriptPath/);
  assert.match(tool.description, /普通项目review必须带上当前video_script返回的完整生成参数/);
  assert.match(tool.description, /reviewArguments原样作为下一次调用参数/);
  assert.match(tool.parameters.properties.scriptPath.description, /不能省略或猜路径/);
});

test('Windows 仅检查 WinGet 的 Gyan.FFmpeg 便携包版本目录，忽略其他包、链接和不可读目录',async()=>{
 const pkg='Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe';
 const dir=name=>({name,isDirectory:()=>true});
 const paths=await api.wingetFfmpegPaths({LOCALAPPDATA:'D:\\测试 用户',ProgramFiles:'C:\\Program Files'},async path=>{
  if(path.startsWith('C:'))throw Error('EACCES');
  if(path.endsWith('Packages'))return [dir(pkg),dir('Other.FFmpeg'),dir('../Gyan.FFmpeg')];
  assert.ok(path.endsWith(pkg));
  return [dir('ffmpeg-7.1-full_build'),dir('ffmpeg-8.0-full_build'),dir('bin'),dir('other'),{name:'ffmpeg-link',isDirectory:()=>false}];
 });
 assert.equal(paths.pop(),'D:\\测试 用户\\Microsoft\\WinGet\\Packages\\'+pkg+'\\bin\\ffmpeg.exe');
 assert.deepEqual(paths,['8.0','7.1'].map(v=>'D:\\测试 用户\\Microsoft\\WinGet\\Packages\\'+pkg+'\\ffmpeg-'+v+'-full_build\\bin\\ffmpeg.exe'));
 const result=api.setupTool({}).output.render({}, {status:'pending',requiresConfiguration:true,ffmpegPath:paths[0]});
 assert.match(result[0].text,/保存.*路径/);
 assert.doesNotMatch(result[0].text,/正常合并/);
});

test('安装前检查 macOS 和 Windows 常用路径，发现现有 FFmpeg 时不重复安装', async () => {
  const source = sourceOf('businesses/video-generation/tools/video-setup');
  for (const existing of ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', 'C:\\Program Files\\WinGet\\Links\\ffmpeg.exe']) {
    const os = existing.startsWith('/') ? 'macOS' : 'Windows';
    let runs = 0;
    const context = vm.createContext({
      resolveBinary: (_, key, fallback) => fallback,
      ffmpegInstallOptions: () => ({ os, installs: [{ command: 'install' }] }),
      findInstalledFfmpeg: async () => existing,
      probeBinaryVersion: async file => file === existing ? 'ffmpeg version 7' : null,
      runProcess: async () => { runs++; },
    });
    vm.runInContext(source, context);
    for (const install of [false, true]) {
      const result = await context.setupTool({}).execute({ install }, {});
      assert.equal(result.status, 'pending');
      assert.equal(result.ffmpegPath, existing);
      assert.equal(result.requiresConfiguration, true);
      assert.equal(runs, 0);
    }
  }
});

test('安装命令异常与成功后未发现二进制分开，安装 Homebrew 后等待确认', async () => {
  assert.equal(api.classifyFfmpegInstallFailure('执行超时', null), 'install_command_failed');
  assert.equal(api.classifyFfmpegInstallFailure('Download complete', 0), 'install_not_found_after_install');
  const commands = [];
  const context = vm.createContext({
    resolveBinary: (_, key, fallback) => fallback,
    ffmpegInstallOptions: () => ({ os: 'macOS', installs: [{ command: 'brew install ffmpeg' }], bootstrap: { command: 'bootstrap' } }),
    probeBinaryVersion: async () => null,
    tail: value => value,
    runProcess: async command => { commands.push(command); return { code: 0 }; },
  });
  vm.runInContext(sourceOf('businesses/video-generation/tools/video-setup'), context);
  const result = await context.setupTool({}).execute({ install: true, target: 'package-manager' }, {});
  assert.equal(result.status, 'pending');
  assert.equal(result.installCommand, 'brew install ffmpeg');
  assert.deepEqual(commands, ['bootstrap']);
});

test('动态提示按当前模型独立检查密钥且不包含密钥值',()=>{
 const cfg={metaonticApiKey:'dummy-secret',imageUseVideoKey:false,imageApiKey:'dummy-image'};
 for(const scope of ['production','creation']){
   const prompt=api.buildPromptGuidance(cfg,scope);
   assert.match(prompt,/暂停以下调用：普通脚本生成（video_script）。/);
   assert.doesNotMatch(prompt,/dummy-/);
   assert.doesNotMatch(api.buildPromptGuidance({...cfg,textApiKey:'dummy-text'},scope),/暂停以下调用|dummy-/);
 }
 assert.match(api.buildPromptGuidance({connectionMode:'volcengine',volcengineApiKey:'  '}),/暂停以下调用：普通脚本生成（video_script）、图片生成与改图、视频生成/);
});

test('winget 源不可用与查询无结果分别处理',()=>{
 for(const msg of ['Failed when opening source: winget','Source unavailable','打开源失败'])
   assert.equal(api.classifyFfmpegInstallFailure(msg,1),'network_or_source');
 assert.equal(api.classifyFfmpegInstallFailure('No package found matching input criteria',1),'package_not_found');
});

test('粘贴 Authorization 请求头时，独立和共享密钥只保留一次令牌',()=>{
  const config={connectionMode:'metaontic',metaonticApiKey:' Bearer video ',imageUseVideoKey:false,
    textApiKey:'Authorization: Bearer test-text',imageApiKey:'bearer test-image'};
  assert.equal(api.resolveApiKey(config),'video');
  assert.equal(api.resolveTextApiKey(config),'test-text');
  assert.equal(api.resolveApiKey(api.textConfig(config)),'test-text');
  assert.equal(api.resolveApiKey(api.imageConfig(config)),'test-image');
  assert.equal(config.metaonticApiKey,' Bearer video ');
  assert.equal(api.resolveApiKey({metaonticApiKey:'"Bearer sample-key"'}),'sample-key');
  for(const metaonticApiKey of ['***','••••','key\u0000bad','key\u200b'])assert.equal(api.resolveApiKey({metaonticApiKey}),'');
  for(const metaonticApiKey of ['Bearer','Bearer Bearer invalid','one\ntwo','Authorization: Basic invalid'])
    assert.equal(api.resolveApiKey({metaonticApiKey}),'');
});

test('Windows 备用安装命令与本次审批一致，默认只执行一次 winget',async()=>{
  const commands=[];
  const context=vm.createContext({
    approvalPolicy:()=> 'ask',resolveBinary:(_,key,fallback)=>fallback,
    ffmpegInstallOptions:(_,target)=>api.ffmpegInstallOptions('win32',target),
    findInstalledFfmpeg:async()=>null, probeBinaryVersion:async()=>null,
    tail:value=>value,runProcess:async cmd=>{commands.push(cmd);return {code:1,stderr:'network error'};},
  });
  vm.runInContext(sourceOf('businesses/video-generation/tools/video-setup','businesses/video-generation/workflow/approval'),context);
  for(const target of ['ffmpeg','chocolatey']) {
    const args={target,install:true};
    const approval=context.setupGate({},{arguments:args});
    assert.equal(approval.kind,'ask');
    const result=await context.setupTool({}).execute(args,{});
    assert.equal(result.failureReason,'network_or_source');
    assert.ok(approval.reason.includes(commands.at(-1)));
    assert.equal(result.installCommand,commands.at(-1));
  }
  assert.equal(commands.length,2);
  assert.match(commands[0],/^winget install /);
  assert.equal(commands[1],'choco install ffmpeg');
  assert.throws(()=>api.ffmpegInstallOptions('linux','chocolatey'),{code:'TOOL_INPUT_INVALID'});
  assert.equal(api.resolveBinary({ffmpegBinary:'"C:\\Program Files\\ffmpeg.exe"'},'ffmpegBinary','ffmpeg'),'C:\\Program Files\\ffmpeg.exe');
});

test('重复的旧版主风格不再引入冲突，保留其他明确选择和真实冲突校验',()=>{
  for(const preset of ['cinematic_realism','rural_documentary','minidv','stylized_animation']){
    for(const styles of [preset,[preset]]) {
      const profile=api.scriptCreativeProfile(JSON.stringify({styles,cinematography:['fixed']}),preset);
      assert.deepEqual(profile,{cinematography:['fixed']});
      assert.ok(api.scriptPrompt({idea:'民勤',style_profile:preset,creative_profile:profile,totalSeconds:15}));
    }
  }
  const profile=api.scriptCreativeProfile('{"styles":["commercial"]}','minidv');
  assert.throws(()=>api.scriptPrompt({idea:'民勤',style_profile:'minidv',creative_profile:profile,totalSeconds:15}),/CREATIVE_PROFILE_CONFLICT/);
});

test('Windows 安装状态与程序可用性分开判断，识别无升级和缺少包管理器',()=>{
 assert.equal(api.classifyFfmpegInstallFailure('No applicable upgrade found.',1),'already_installed_unresolved');
 assert.equal(api.classifyFfmpegInstallFailure('找到了已安装的现有包。未找到可用的升级。',1),'already_installed_unresolved');
 assert.equal(api.classifyFfmpegInstallFailure('',9009),'package_manager_missing');
 assert.equal(api.classifyFfmpegInstallFailure('',0x800b0109|0),'network_or_source');
 const paths=api.commonFfmpegPaths('win32',{SCOOP_GLOBAL:'D:\\Scoop',ProgramW6432:'C:\\Program Files'});
 assert.ok(paths.includes('D:\\Scoop\\apps\\ffmpeg\\current\\bin\\ffmpeg.exe'));
 assert.ok(paths.includes('C:\\Program Files\\WinGet\\Links\\ffmpeg.exe'));
});

test('独立图片密钥与生成工具遵循同一格式检查，不能用视频密钥兜底',()=>{
 for(const imageApiKey of ['Bearer','***','sk-****1234','a\nb']){
   const cfg={metaonticApiKey:'private-video',imageUseVideoKey:false,textApiKey:'private-text',imageApiKey};
   for(const scope of ['creation','production']) assert.match(api.buildPromptGuidance(cfg,scope),/暂停以下调用：图片生成与改图。/);
   assert.throws(()=>api.imageConfig(cfg),{code:'CONFIG_MISSING',missingField:'imageApiKey'});
 }
});

test('winget 同时输出源失败和未匹配时优先提示修复源',()=>{
 for(const output of ['Failed when searching source: winget\nNo package found matching input criteria.',
   '搜索源时失败: winget\n找不到与输入条件匹配的程序包。']){
  assert.equal(api.classifyFfmpegInstallFailure(output,1),'network_or_source');
 }
});

test('带引号的 Bearer 值只发送令牌，配置赋值和多密钥粘贴在请求前拦截',()=>{
  for(const metaonticApiKey of ['Authorization: Bearer "test-key"', "Bearer 'test-key'"])
    assert.equal(api.resolveApiKey({metaonticApiKey}),'test-key');
  for(const metaonticApiKey of ['API_KEY=test-key','METAONTIC_API_KEY=test-key','metaonticApiKey=test-key','Bearer "one" "two"','Bearer "one\ntwo"','Bearer "Bearer token"'])
    assert.equal(api.resolveApiKey({metaonticApiKey}),'');
  assert.equal(api.resolveApiKey({metaonticApiKey:'test-key=='}),'test-key==');
});

test('FFmpeg 区分已接受协议后的源故障、待确认协议与 Homebrew 缺失',()=>{
  for(const log of ['Accepted source agreements\nFailed when searching source: winget','已同意软件源协议\n下载失败','--accept-source-agreements\nSource unavailable'])
    assert.equal(api.classifyFfmpegInstallFailure(log,1),'network_or_source');
  for(const log of ['Source agreements not accepted','Do you agree to all the source agreements terms?','是否同意源协议？'])
    assert.equal(api.classifyFfmpegInstallFailure(log,1),'interaction_required');
  for(const log of ['zsh: command not found: brew','/bin/sh: brew: command not found','sh: brew: not found'])
    assert.equal(api.classifyFfmpegInstallFailure(log,127),'package_manager_missing');
  assert.notEqual(api.classifyFfmpegInstallFailure('brew: formula not found',1),'package_manager_missing');
});
