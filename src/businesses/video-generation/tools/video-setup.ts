/** tools/video-setup：从宿主入口拆出的独立职责模块。 */
import { resolveBinary, ffmpegInstallOptions, probeBinaryVersion, runProcess, findInstalledFfmpeg } from '../media/ffmpeg.js';
import { tail } from '../utils/files.js';

export function classifyFfmpegInstallFailure(output:string, exitCode:number|null|undefined) {
  if (exitCode===0) return 'install_not_found_after_install';
  const code=exitCode==null?'':'0x'+(exitCode>>>0).toString(16);
  if(/command not found:\s*brew\b|\bbrew:\s*(?:command )?not found\b/i.test(output))return 'package_manager_missing';
  if(exitCode===9009)return 'package_manager_missing';
  const evidence=output+'\n'+code;
  if(/(?:winget|choco)(?:\.exe)?['"]?\s+(?:is not recognized|not found|不是内部或外部命令|无法识别)|无法将.{0,3}(?:winget|choco).{0,3}识别|command not found:\s*(?:winget|choco)/i.test(output))return 'package_manager_missing';
  if(/access is denied|permission denied|0x80070005|需要提升权限|拒绝访问|requires elevation/i.test(evidence))return 'permission_denied';
  if(/hash (?:does not match|mismatch)|checksum mismatch|哈希.{0,6}不匹配|校验和不匹配/i.test(output))return 'integrity_failed';
  const prompts=output.replace(/--accept-(?:source|package)-agreements|\baccepted (?:source |package )?agreements?|已同意[^\r\n]{0,12}?(?:协议|条款)/gi,'');
  if(/agreements?.{0,40}(?:not accepted|must be accepted|required)|(?:accept|agree to).{0,30}agreements?|同意.{0,12}(?:协议|条款)|需要.{0,12}交互/i.test(prompts))return 'interaction_required';
  if(/no applicable upgrade|no available upgrade|already installed|已安装了?现有包|未找到可用的升级|没有可用的升级/i.test(output))return 'already_installed_unresolved';
  if(/source[^\r\n]*(?:unavailable|failed|not found)|failed (?:to open|when opening) source|打开源失败|network|internet|download.{0,20}(?:failed|error|timeout)|failed to download|connection|proxy|0x80072|0x800b0109|0x800b010f|failed when searching source|搜索源时失败|网络|连接超时|下载失败|证书/i.test(evidence))return 'network_or_source';
  if(/no package found|找不到匹配的程序包|找不到与输入条件匹配的程序包/i.test(output))return 'package_not_found';
  return 'install_command_failed';
}
function installFailureGuidance(reason:string, os:string) {
  if(os!=='Windows')return '安装命令没有完成。请按下方对应系统步骤安装，再运行 video_setup 检查。';
  switch(reason) {
    case 'integrity_failed': return '安装包校验失败，已停止。请核对软件源和安装包完整性，不要跳过校验。';
    case 'interaction_required': return '软件源或安装包需要人工确认。请在 PowerShell 运行下方交互命令，阅读条款后自行决定是否接受。完成后再检查环境。';
    case 'package_manager_missing': return '系统未识别 winget。请打开 Microsoft Store，搜索并安装 App Installer；安装后关闭并重新打开 PowerShell，再重试 winget 命令。';
    case 'permission_denied': return '安装被 Windows 权限或组织策略拦截。若出现 UAC 确认，请核对安装来源后允许；设备受组织管理时联系管理员，不要关闭安全策略。';
    case 'network_or_source': return 'winget 下载或软件源访问失败。检查网络/代理后，在 PowerShell 运行 winget source update --name winget，再重试安装命令。';
    case 'already_installed_unresolved': return '软件包已登记或没有可用升级，但尚未验证到可运行的 ffmpeg。不要重复安装。请新开 PowerShell 运行 where.exe ffmpeg 和 ffmpeg -version，确认后在设置中保存完整路径，并用原 resume 恢复合并。';
    case 'package_not_found': return 'winget 软件源没有返回该包。先运行 winget search --id Gyan.FFmpeg --source winget 检查结果；若已安装 Chocolatey，可使用下方备用命令。';
    case 'install_not_found_after_install': return '安装命令结束后仍未找到 ffmpeg。关闭并重新打开 PowerShell，运行 where.exe ffmpeg；若能找到，将返回的 ffmpeg.exe 完整路径填入插件设置的「ffmpeg 路径」。';
    default: return '安装命令未成功。请按下方步骤手动安装并核对命令输出；无需重跑视频生成任务。';
  }
}
export function manualInstallSteps(os:string, installs:{label:string;command:string}[]) {
  if(os==='Windows' && installs[0]?.command.startsWith('choco '))return [
    '仅适用于已安装 Chocolatey 的 Windows。请先执行 choco --version 核对环境。',
    '安装命令：'+installs[0].command,
    '安装后验证 ffmpeg -version 和 ffprobe -version。使用原 resume 继续合并，不重新生成。',
  ];
  if(os==='Windows')return [
    '适用于 Windows 10/11 x64 与 ARM64：打开 Windows Terminal 或 PowerShell；winget 仅在软件源提供匹配架构时可直接安装。',
    `首选安装命令：${installs[0]?.command.replace(' --disable-interactivity','')||''}`,
    '若提示找不到 winget：在 Microsoft Store 搜索并安装 App Installer，然后重新打开 PowerShell。',
    `备用命令（仅当已安装 Chocolatey）：${installs[1]?.command||''}`,
    '也支持 Scoop 或手动安装的 FFmpeg。安装后运行 ffmpeg -version 和 ffprobe -version 验证；若命令找不到，运行 where.exe ffmpeg，或把 ffmpeg.exe 完整路径填入插件设置的「ffmpeg 路径」。',
  ];
  if(os==='macOS')return [
    '适用于 Intel 与 Apple 芯片（M 系列）的 macOS；Homebrew 会安装当前系统架构对应的版本。',
    ...installs.map(item=>`${item.label}：${item.command}`),
    '安装后运行 ffmpeg -version 和 ffprobe -version 验证；若命令找不到，把 ffmpeg 的绝对路径填入插件设置的「ffmpeg 路径」。',
  ];
  return installs.map(item=>`${item.label}：${item.command}`);
}

/**
 * `video_setup` —— 检查本机跑不跑得动 ffmpeg，缺了就由插件来装。
 *
 * 存在的意义：长视频合并要 ffmpeg，而「在对话框里问一句要不要装」光靠模型没法落地
 * （模型不一定有终端工具、也不一定敢自己跑安装命令）。所以给一个工具：
 * 用户同意后由插件执行安装（install=true 会走审批卡口，让用户先看到完整命令），
 * 安装完成验证工具；已有任务按原resume恢复，新任务仍须生成费用确认。
 */
export function setupTool(config) {
  return {
    name: 'video_setup',
    description:
      '检查本机有没有 ffmpeg（生成超过模型单次上限的视频时，合并成一条要用它），缺了就装。'
      + 'install=true 表示「用户已经同意安装」，插件会执行安装命令并验证——'
      + '命令会先拿给用户确认，用户点了允许才执行。'
      + '装不上（例如本机连包管理器都没有）会返回手动安装步骤和一个 nextStep。'
      + '用户说「帮我装 ffmpeg」「检查一下环境」时用它；只有确实要装才传 install=true。',
    parameters: {
      type: 'object',
      properties: {
        install: {
          type: 'boolean',
          description: '是否执行安装，默认 false（只检查、只汇报，不动本机）。',
        },
        target: {
          type: 'string',
          enum: ['ffmpeg', 'package-manager', 'chocolatey'],
          description: 'install=true 时装什么：ffmpeg（默认）或先装包管理器（macOS 的 Homebrew）。Windows 仅在已安装 Chocolatey 且用户明确选择备用方案时传 chocolatey，必须另行审批。',
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          status: { type: 'string' },
          errorCode: { type: 'string' },
          failureReason: { type: 'string' },
          installExitCode: { type: 'integer' },
          os: { type: 'string' },
          ffmpegVersion: { type: 'string' },
          ffmpegPath: { type: 'string' },
          requiresConfiguration: { type: 'boolean' },
          ffprobeVersion: { type: 'string' },
          ffprobePath: { type: 'string' },
          installCommand: { type: 'string' },
          manualSteps: { type: 'array', items: { type: 'string' } },
          output: { type: 'string' },
          note: { type: 'string' },
        },
      },
      render(_args, value) {
        const {
          status, os, ffmpegVersion, ffmpegPath, ffprobeVersion, installCommand, manualSteps, output, note,
        } = value || {};
        const lines = [];
        if (value?.requiresConfiguration && !ffmpegVersion) {
          lines.push('请核对并保存有效的 ffmpeg 路径，再检查环境。');
        } else if (value?.requiresConfiguration) {
          lines.push('已找到 ffmpeg，请先在插件设置中保存下方路径，避免重复安装。');
        } else if (ffmpegVersion && !ffprobeVersion && ['ready','pending','installed'].includes(status)) {
          lines.push('已找到 ffmpeg，但 ffprobe 不可用，暂不能确认分段时长和音轨。');
        } else if (status === 'pending') {
          lines.push('FFmpeg 尚未验证。');
        } else if (status === 'ready') {
          lines.push('本机环境没问题：ffmpeg 已经能用了，长视频可以直接合并成一条。');
        } else if (status === 'installed') {
          lines.push('ffmpeg 装好了，长视频现在可以合并成一条。');
        } else if (status === 'missing') {
          lines.push('本机还没有 ffmpeg：生成超过模型单次上限的视频时只能给分段，没法合并成一条。');
          lines.push(`手动安装（${os || '当前系统'}）：${installCommand?.replace(' --disable-interactivity','') || ''}`);
          if(Array.isArray(manualSteps) && manualSteps[0]?.startsWith('适用于'))lines.push(manualSteps[0]);
          if(os==='Windows' && !installCommand?.startsWith('choco '))lines.push('Windows：在 PowerShell 运行上面的 winget 命令。若没有 winget，请先在 Microsoft Store 安装 App Installer，再重新打开 PowerShell。安装后用 ffmpeg -version 和 ffprobe -version 验证。');
          lines.push('用户同意的话，我可以用 video_setup（install=true）直接帮他装。');
        } else if (status === 'failed') {
          lines.push('ffmpeg 没装成功。按下面步骤处理后再检查，无需重新生成视频。');

          if(Array.isArray(manualSteps))lines.push(...manualSteps.map((step,index)=>`${index+1}. ${step}`));
          else lines.push(`手动步骤：${installCommand || ''}`);
        } else {
          lines.push(`环境检查结果：${status || '未知'}。`);
        }
        if (ffmpegVersion) lines.push(`ffmpeg：${ffmpegVersion}`);
        if (ffmpegPath && ffmpegVersion) lines.push(`ffmpeg 路径：${ffmpegPath}（可以填进插件设置里的「ffmpeg 路径」）`);
        if (ffprobeVersion) lines.push(`ffprobe：${ffprobeVersion}`);
        if (value?.ffprobePath) lines.push(`ffprobe 路径：${value.ffprobePath}`);
        if (note) lines.splice(1,0,note);
        if (output) lines.push(`安装输出（末尾）：${output}`);
        return [{ type: 'text', text: lines.filter(Boolean).join('\n') }];
      },
    },
    // 装 ffmpeg 可能要下载几十 MB，给足时间；装完还要再验证一次。
    timeoutMs: 20 * 60 * 1000,
    isConcurrencySafe(args?:{install?:boolean}) {
      return args?.install === false;
    },
    async execute(args, exec) {
      const signal = exec?.signal;
      const binary = resolveBinary(config, 'ffmpegBinary', 'ffmpeg');
      const probeBinary = resolveBinary(config, 'ffprobeBinary', 'ffprobe');
      const { os, installs, bootstrap } = ffmpegInstallOptions(undefined, args?.target);
      const wantsInstall = args?.install === true;
      const target = String(args?.target || 'ffmpeg');
      const manualSteps = manualInstallSteps(os,installs);
      const installCommand = target === 'package-manager' && bootstrap
        ? bootstrap.command
        : installs[0].command;

      const check=async (name:string, expected='ffmpeg')=>{
        let file=name;
        const version=await probeBinaryVersion(name,signal,actual=>{file=actual;},expected);
        if(signal?.aborted) throw Object.assign(new Error('已取消环境检查。'),{code:'ABORTED'});
        return {version,file};
      };
      const {version:ffmpegVersion,file:ffmpegPath}=await check(binary);
      const {version:ffprobeVersion,file:ffprobePath}=await check(probeBinary,'ffprobe');
      const probeHint = '请在插件设置中核对 ffprobe 路径，运行 ffprobe -version 验证后再检查。已有分段可用原 resume 恢复合并，无需重新生成。';
      const base = {
        os, installCommand, manualSteps,
        ...(typeof ffmpegVersion === 'string' ? { ffmpegVersion } : {}),
        ...(typeof ffprobeVersion === 'string' ? { ffprobeVersion,ffprobePath } : {}),
      };

      // 已经能用了：只汇报，顺便提醒 ffprobe 的情况（分段时长探测用它）
      if (ffmpegVersion) {
        const note = ffprobeVersion
          ? 'ffmpeg 与 ffprobe 都可用，长视频会正常合并成一条。'
          : probeHint;
        return { status: ffprobeVersion ? 'ready' : 'pending', ...base, ffmpegPath, note };
      }

      if ((os === 'Windows' || os === 'macOS') && target !== 'package-manager') {
        const existing = await findInstalledFfmpeg(signal);
        if (existing) {
          const version = await probeBinaryVersion(existing,signal);
          if (version) return {status:'pending', ...base, ffmpegPath:existing, ffmpegVersion:version,
            requiresConfiguration:true, note:'当前配置或 PATH 未命中，未执行安装。请先核对并保存 ffmpeg 路径，再检查环境。'};
        }
      }

      if (signal?.aborted) throw Object.assign(new Error('已取消环境检查。'),{code:'ABORTED'});
      if (os==='Windows' && !/^ffmpeg(?:\.exe)?$/i.test(binary)) {
        return {status:'pending',...base,requiresConfiguration:true,ffmpegPath:binary,
          note:'手动指定的路径无法运行。请改为有效的安装目录、bin 目录或 ffmpeg.exe，也可以清空路径后重新检查。未执行重复安装。'};
      }

      // 只检查：把安装方式交出去，等用户点头
      if (!wantsInstall) {
        return {
          status: 'missing',
          ...base,
          note: `本机 ${binary} 跑不起来。用户同意后可以 install=true 让我来装；`
            + '也有可能是路径不对：已经装过就把绝对路径填进插件设置里的「ffmpeg 路径」。',
        };
      }

      // 用户已经同意：真的执行安装命令，跑完再验证一次
      let installLog = '';
      let installExitCode:number|null=null;
      try {
        const shellCommand = target === 'package-manager' && bootstrap
          ? bootstrap.command
          : (target === 'package-manager' && !bootstrap
            ? null
            : installs[0].command);
        if (!shellCommand) {
          return {
            status: 'failed',
            errorCode: 'PACKAGE_MANAGER_UNAVAILABLE',
            ...base,
            note: `${os} 不需要另外装包管理器，直接用系统自带的包管理器装 ffmpeg 就行。`,
          };
        }
        const result = await runProcess(shellCommand, [], {
          signal,
          shell: true,
          timeoutMs: 18 * 60 * 1000,
        });
        installExitCode=Number.isInteger(result.code)?result.code:null;
        installLog = String(result.stdout || '') + '\n' + String(result.stderr || '');
      } catch (error) {
        installLog = error?.message || String(error);
      }

      const output = tail(installLog, 800);
      if (target === 'package-manager' && bootstrap && installExitCode === 0) {
        return { ...base, status: 'pending', output, installCommand: installs[0].command,
          note: 'Homebrew 安装命令已完成。请先运行 brew --version 验证，再确认是否安装 FFmpeg。' };
      }
      if (signal?.aborted) throw Object.assign(new Error('已停止安装检查。重试前请先检查本机环境。'),{code:'ABORTED'});
      const {version:afterVersion,file:afterPath}=await check(binary);
      if (afterVersion) {
        const probe=await check(resolveBinary(config,'ffprobeBinary','ffprobe'),'ffprobe');
        return {
          status: 'installed',
          ...base,
          ffmpegVersion: afterVersion,
          ffmpegPath: afterPath,
          ffprobePath:probe.version?probe.file:undefined,ffprobeVersion:probe.version||undefined,
          output,
          note: probe.version ? '已验证 ffmpeg 与 ffprobe。已有任务用原resume重试下载或合并，不重新生成。' : probeHint,
        };
      }

      // PATH 还没刷新时，ffmpeg 往往已经落在常见位置里，找出来让用户填配置
      const found = await findInstalledFfmpeg(signal);
      if (found) {
        const foundVersion = await probeBinaryVersion(found, signal);
        if (foundVersion) return {
          status: 'pending',
          ...base,
          ffmpegVersion: foundVersion,
          ffmpegPath: found, requiresConfiguration:true,
          output,
          note: `装好了，但没进 PATH：把 ${found} 填进插件设置里的「ffmpeg 路径」`
            + '，保存后用原resume恢复已有任务。',
        };
      }

      if (signal?.aborted) throw Object.assign(new Error('已取消安装验证，请先重新检查环境。'),{code:'ABORTED'});
      const failureReason=classifyFfmpegInstallFailure(installLog,installExitCode);
      const needsBootstrap = Boolean(bootstrap) && !ffmpegVersion && failureReason==='package_manager_missing';
      return {
        status: 'failed',
        errorCode: 'FFMPEG_INSTALL_FAILED',
        failureReason,
        ...(installExitCode!==null?{installExitCode}:{}),
        ...base,
        installCommand: needsBootstrap ? bootstrap.command : installs[0].command,
        manualSteps: failureReason==='already_installed_unresolved' ? ['检查已安装的版本及安装目录，确认 ffmpeg.exe 和 ffprobe.exe 可用后重新检查环境。'] : failureReason==='integrity_failed' ? ['请向软件源维护方确认文件完整性，或手动选择已有的可信安装目录。'] : needsBootstrap
          ? [`先装包管理器：${bootstrap.command}`, ...manualSteps]
          : os==='Windows' && target!=='chocolatey' && failureReason==='network_or_source'
            ? ['先运行 winget source update --name winget，再检查 winget search --id Gyan.FFmpeg --source winget。若仍不可达，可离线安装后在设置中指定 ffmpeg.exe。', ...manualSteps]
            : manualSteps,
        output,
        note: needsBootstrap
          ? `本机没有 ${os} 的包管理器，得先装它：${bootstrap.command}；装好之后再装 ffmpeg。`
            + '这两步都可以让我来做 —— 说一声就行。'
          : target==='chocolatey' && !['integrity_failed','permission_denied','already_installed_unresolved'].includes(failureReason) ? '请检查 Chocolatey 安装、软件源和权限。原分段仍可使用，勿重新生成。'
          : installFailureGuidance(failureReason,os),
      };
    },
  };
}
