/** media/ffmpeg：从宿主入口拆出的独立职责模块。 */
import { ref } from '../config.js';
import { type RunOptions } from '../providers/types.js';
import { statSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { abortError } from '../utils/errors.js';
import { FFMPEG_INSTALLS } from '../../../shared/constants/plugin.js';

/* ---------------- 分段下载与 ffmpeg 合并 ---------------- */

function localStat(file:string) {
  try { return statSync(file,{throwIfNoEntry:false}); }
  catch { return undefined; }
}

function configuredBinary(config, key, fallback) {
  const value=String(ref(config,key,'')).trim().replace(/^"([^"]+)"$/, '$1');
  return value || fallback;
}

export function resolveBinary(config, key, fallback) {
  const value=configuredBinary(config,key,fallback);
  if (currentPlatform()!=='win32') {
    if (currentPlatform()==='darwin' && key==='ffprobeBinary' && value==='ffprobe') {
      const encoder=configuredBinary(config,'ffmpegBinary','ffmpeg');
      if (path.isAbsolute(encoder)) {
        const sibling=path.join(path.dirname(encoder),'ffprobe');
        if (localStat(sibling)?.isFile()) return sibling;
      }
    }
    return value;
  }
  const win=path.win32;
  // A copied installation folder or bin directory is also a valid manual selection.
  const executable=(input:string,name:string)=>{
    if (!win.isAbsolute(input) || !localStat(input)?.isDirectory()) return input;
    const nested=win.join(input,'bin',name+'.exe');
    return localStat(nested)?.isFile()?nested:win.join(input,name+'.exe');
  };
  if (key==='ffprobeBinary' && /^ffprobe(?:\.exe)?$/i.test(value)) {
    const encoder=executable(configuredBinary(config,'ffmpegBinary','ffmpeg'),'ffmpeg');
    if (win.isAbsolute(encoder)) {
      const sibling=win.join(win.dirname(encoder),'ffprobe.exe');
      if (localStat(sibling)?.isFile()) return sibling;
    }
  }
  return executable(value,fallback);
}

/** Never restart a process that already ran. Only a missing default executable is eligible. */
export async function runProcess(binary:string,args:string[],options:RunOptions={}) {
  try {
    return { ...await runBinary(binary,args,options), executable:binary };
  } catch (error) {
    const tool=/^(ffmpeg|ffprobe)(?:\.exe)?$/i.exec(binary)?.[1].toLowerCase();
    if (currentPlatform()!=='win32' || options.shell || error?.code!=='ffmpeg_missing'
        || !tool || options.signal?.aborted) throw error;
    const budget=AbortSignal.timeout(Math.min(options.timeoutMs || 20000,20000));
    const signal=options.signal?AbortSignal.any([options.signal,budget]):budget;
    const found=await findInstalledFfmpeg(signal,tool,true);
    if (options.signal?.aborted) throw abortError();
    if (!found) throw error;
    return { ...await runBinary(found,args,options), executable:found };
  }
}

async function runBinary(
  binary: string,
  args: string[],
  { signal, timeoutMs = 1800000, shell = false }: RunOptions = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  if (signal?.aborted) throw abortError();
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'pipe'], ...(shell ? { shell: true } : {}) });
    } catch (error) {
      reject(Object.assign(new Error(`${binary} 无法启动：${error?.message || error}`), {
        code: error?.code==='ENOENT'?'ffmpeg_missing':'ffmpeg_failed',
      }));
      return;
    }

    let stdout = '';
    let stderr = '';
    let done = false;

    function cleanup() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
    function settle(error: Error | null = null, value: any = undefined) {
      if (done) return;
      done = true;
      cleanup();
      if (error) reject(error);
      else resolve(value);
    }
    function onAbort() {
      child.kill('SIGKILL');
      settle(abortError());
    }

    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      settle(Object.assign(new Error(`${binary} 执行超时。`), { code: 'ffmpeg_timeout' }));
    }, timeoutMs);

    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    child.on('error', (error) => settle(Object.assign(
      new Error(`${binary} 无法启动：${error.message}`),
      { code: error.code === 'ENOENT' ? 'ffmpeg_missing' : 'ffmpeg_failed' },
    )));
    child.stdout?.on('data', (chunk) => { stdout += chunk; });
    child.stderr?.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (code) => settle(null, { code, stdout, stderr }));
  });
}

/**
 * 本机能不能调用 ffmpeg：不能就不要去合成，直接返回分段列表。
 * 只做一次轻量 `-version`，不缓存结果——用户装好 ffmpeg 后重跑应立即生效。
 */
export async function hasFfmpeg(config, signal) {
  return Boolean(await probeBinaryVersion(resolveBinary(config,'ffmpegBinary','ffmpeg'),signal,undefined,'ffmpeg'));
}

/** 本机操作系统名，只用来挑安装命令；取不到就按 Linux 处理。 */
function currentPlatform(): string {
  try {
    return (typeof process !== 'undefined' && process.platform) || 'linux';
  } catch {
    return 'linux';
  }
}

/** macOS 上连 Homebrew 都没有时的第一步。 */
const HOMEBREW_BOOTSTRAP = FFMPEG_INSTALLS.macosBootstrap.command;

/**
 * 按操作系统给出 ffmpeg 的安装方式。
 * 只给「装一次就完事」的官方渠道：macOS 走 Homebrew，Windows 走 winget（备选 choco），
 * Linux 同时给 Debian 系与 Fedora 系——用户照着抄一行就行。
 */
export function ffmpegInstallOptions(platform = currentPlatform(), target='ffmpeg') {
  if (target==='chocolatey' && platform!=='win32')
    throw Object.assign(new Error('Chocolatey 仅适用于 Windows。'),{code:'TOOL_INPUT_INVALID',diagnosticField:'target'});
  if (platform === 'darwin') {
    return {
      os: 'macOS',
      installs: [
        FFMPEG_INSTALLS.macos,
        {
          label: 'macOS（还没装 Homebrew 就先装它）',
          command: HOMEBREW_BOOTSTRAP,
        },
      ],
      // 连包管理器都没有时的前置步骤（macOS 才有）
      bootstrap: { label: 'macOS（先装 Homebrew）', command: HOMEBREW_BOOTSTRAP },
    };
  }
  if (platform === 'win32') {
    return {
      os: 'Windows',
      installs: target==='chocolatey'
        ? [FFMPEG_INSTALLS.windowsChoco, FFMPEG_INSTALLS.windows]
        : [FFMPEG_INSTALLS.windows, FFMPEG_INSTALLS.windowsChoco],
      bootstrap: null,
    };
  }
  return {
    os: 'Linux',
    installs: [
      FFMPEG_INSTALLS.linux,
      FFMPEG_INSTALLS.linuxDnf,
    ],
    bootstrap: null,
  };
}

/**
 * ffmpeg 安装后 PATH 可能尚未刷新；检查各平台常见安装目录。
 * Windows 路径从系统环境变量构造，避免假设用户名、系统盘符或安装目录固定。
 */
export function commonFfmpegPaths(platform = currentPlatform(), env: NodeJS.ProcessEnv = process.env) {
  if (platform === 'darwin') return ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/opt/homebrew/opt/ffmpeg/bin/ffmpeg', '/usr/local/opt/ffmpeg/bin/ffmpeg'];
  if (platform === 'win32') {
    const candidates = new Set<string>();
    const add = (base: string | undefined, ...parts: string[]) => {
      if (base?.trim()) candidates.add(path.win32.join(base, ...parts));
    };

    add(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe');
    add(env.ProgramFiles, 'WinGet', 'Links', 'ffmpeg.exe');
    add(env['ProgramFiles(x86)'], 'WinGet', 'Links', 'ffmpeg.exe');
    add(env.ChocolateyInstall || env.ProgramData && path.win32.join(env.ProgramData, 'chocolatey'), 'bin', 'ffmpeg.exe');
    const scoop = env.SCOOP || env.USERPROFILE && path.win32.join(env.USERPROFILE, 'scoop');
    const globalScoop = env.SCOOP_GLOBAL || env.ProgramData && path.win32.join(env.ProgramData, 'scoop');
    for (const root of [scoop,globalScoop]) {
      add(root,'apps','ffmpeg','current','bin','ffmpeg.exe');
      add(root,'shims','ffmpeg.exe');
    }
    add(env.LOCALAPPDATA, 'Programs', 'FFmpeg', 'bin', 'ffmpeg.exe');
    add(env.ProgramW6432, 'WinGet', 'Links', 'ffmpeg.exe');
    add(env.ProgramW6432, 'FFmpeg', 'bin', 'ffmpeg.exe');

    // 常见的手动安装目录；仅探测，不扫描任意磁盘或目录。
    add(env.SystemDrive || 'C:', 'ffmpeg', 'bin', 'ffmpeg.exe');
    add(env.ProgramFiles, 'FFmpeg', 'bin', 'ffmpeg.exe');
    add(env['ProgramFiles(x86)'], 'FFmpeg', 'bin', 'ffmpeg.exe');
    return [...candidates];
  }
  return ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/snap/bin/ffmpeg'];
}

/** 探一次可执行文件版本，返回首行（拿不到返回 null）。 */
export async function probeBinaryVersion(binary, signal, resolved?:(file:string)=>void, expected?:string) {
  try {
    const { code, stdout, stderr, executable } = await runProcess(binary, ['-version'], { signal, timeoutMs: 20000 });
    if (code !== 0) return null;
    const line = String(stdout || stderr).split('\n').map((item) => item.trim()).filter(Boolean)[0];
    const kind=expected || (/^ffprobe(?:\.exe)?$/i.test(path.basename(binary))?'ffprobe':'ffmpeg');
    if (!line?.toLowerCase().startsWith(kind+' version ')) return null;
    resolved?.(executable);
    return line;
  } catch {
    return null;
  }
}

/** WinGet 的便携包可能只有版本目录，且安装时没有创建 Links。只检查指定包的 bin。 */
export async function wingetFfmpegPaths(env: NodeJS.ProcessEnv, list = (dir:string)=>readdir(dir,{withFileTypes:true})) {
  const paths = new Set<string>();
  const win = path.win32;
  for (const base of new Set([env.LOCALAPPDATA && win.join(env.LOCALAPPDATA,'Microsoft'), env.ProgramFiles, env.ProgramW6432, env['ProgramFiles(x86)']])) {
    if (!base || !win.isAbsolute(base)) continue;
    const root = win.join(base,'WinGet','Packages');
    const dirs = async (dir:string, pattern:RegExp) => {
      try {
        return (await list(dir)).filter(entry=>entry.isDirectory() && pattern.test(entry.name))
          .map(entry=>entry.name).sort((a,b)=>b.localeCompare(a,'en',{numeric:true})).slice(0,6);
      } catch { return []; }
    };
    for (const name of await dirs(root,/^Gyan\.FFmpeg(?:\.Essentials)?_Microsoft\.Winget\.Source_[a-z0-9]+$/i)) {
      const pkg=win.join(root,name);
      for (const folder of await dirs(pkg,/^(?:ffmpeg-[a-z0-9._-]+|bin)$/i)) {
        paths.add(folder.toLowerCase()==='bin' ? win.join(pkg,folder,'ffmpeg.exe') : win.join(pkg,folder,'bin','ffmpeg.exe'));
      }
    }
  }
  return [...paths];
}

export async function findInstalledFfmpeg(signal, tool='ffmpeg', automatic=false) {
  const windows=currentPlatform()==='win32';
  const check=async (candidates:string[])=>{
    for (const pathName of candidates) {
      if (signal?.aborted) return null;
      if (windows && !path.win32.isAbsolute(pathName)) continue;
      // A drive-root manual installation should be explicitly selected, not silently trusted.
      if (automatic && /^[a-z]:\\ffmpeg\\bin\\/i.test(pathName)) continue;
      const file=tool==='ffprobe'
        ? windows ? path.win32.join(path.win32.dirname(pathName),'ffprobe.exe') : path.join(path.dirname(pathName),'ffprobe')
        : pathName;
      if (windows && !localStat(file)?.isFile()) continue;
      const version=await probeBinaryVersion(file,signal,undefined,tool);
      if (version) return file;
    }
    return null;
  };
  const common=await check(commonFfmpegPaths());
  if (common || !windows || signal?.aborted) return common;
  return check(await wingetFfmpegPaths(process.env));
}

/**
 * ffmpeg 缺失时给用户看的引导：为什么需要它、现在该怎么装、装完怎么让合并生效。
 * 结果里的 installHint 会原样带进工具返回值，让模型照着念给用户听，
 * 不是只说一句「已跳过合并」——这一步的目的就是把人引到安装上。
 */
export function ffmpegInstallHint(config) {
  const binary = resolveBinary(config, 'ffmpegBinary', 'ffmpeg');
  const { os, installs } = ffmpegInstallOptions();
  const platformGuidance = os === 'macOS'
    ? '适用于 Intel 与 Apple 芯片（M 系列）；Homebrew 会使用对应架构的默认安装目录。'
    : os === 'Windows'
      ? '适用于 Windows x64 与 ARM64；若软件源没有提供当前架构的安装包，可安装匹配架构的 FFmpeg，并在插件设置中填写 ffmpeg.exe 完整路径。'
      : 'Linux 优先使用发行版包管理器，安装包由系统选择适配当前架构的版本。';
  const lines = [
    `本机没有找到可用的 ffmpeg（${binary}），所以「把多段合并成一条」这步暂时没做，`
      + '已生成结果以返回的分段列表为准；本地文件是否齐全请核对各段路径。',
    `装一下 ffmpeg 就能合并（你当前是 ${os}）：`,
    platformGuidance,
    ...installs.map((item) => `  · ${item.label}：${item.command}`),
    '装好后使用原resume恢复已有任务的下载或合并，不重新提交生成任务；'
      + '如果 ffmpeg 已经装了但不在默认位置，把它的绝对路径填到插件设置里的「ffmpeg 路径」也一样管用。',
    '用 video_setup 验证 ffmpeg 与 ffprobe；Windows 可以填写解压目录、bin 目录或 ffmpeg.exe 的完整路径。',
    '想让我来装就说一声 —— 我会用 video_setup 执行安装（执行前宿主会先让你确认命令）。',
  ];
  return { binary, os, installs, hint: lines.join('\n') };
}

/** 探测分段的时长/尺寸；ffprobe 缺失或失败都返回 null，不影响主流程。 */
export async function probeMedia(file, config, signal) {
  try {
    const { code, stdout } = await runProcess(resolveBinary(config, 'ffprobeBinary', 'ffprobe'), [
      '-v', 'error',
      '-show_entries', 'format=duration:stream=codec_type,width,height,r_frame_rate,duration',
      '-of', 'json',
      file,
    ], { signal, timeoutMs: 60000 });
    if (code !== 0) return null;
    const parsed = JSON.parse(stdout);
    const streams = Array.isArray(parsed?.streams) ? parsed.streams : [];
    const video = streams.find((stream) => stream.codec_type === 'video') || {};
    const audio = streams.find((stream) => stream.codec_type === 'audio') || {};
    const [num, den] = String(video.r_frame_rate || '').split('/').map(Number);
    const duration = Number(parsed?.format?.duration);
    const videoDuration = Number(video.duration);
    const audioDuration = Number(audio.duration);
    return {
      durationSeconds: Number.isFinite(duration) && duration > 0 ? duration : 0,
      videoDurationSeconds: Number.isFinite(videoDuration) && videoDuration > 0 ? videoDuration : 0,
      audioDurationSeconds: Number.isFinite(audioDuration) && audioDuration > 0 ? audioDuration : 0,
      width: Number(video.width) || 0,
      height: Number(video.height) || 0,
      fps: Number.isFinite(num) && Number.isFinite(den) && den > 0 ? num / den : 0,
      hasAudio: streams.some((stream) => stream.codec_type === 'audio'),
    };
  } catch {
    return null;
  }
}
