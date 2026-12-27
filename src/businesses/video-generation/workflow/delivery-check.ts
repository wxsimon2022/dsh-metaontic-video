import { mkdir, open, rm, statfs } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { hasFfmpeg } from '../media/ffmpeg.js';

export async function deliveryCheck(config, dir, merge, signal) {
  await mkdir(dir, {recursive:true});
  const probe = path.join(dir, '.write-check-' + randomUUID());
  const handle = await open(probe, 'wx', 0o600);
  try { await handle.close(); } finally { await rm(probe); }
  const disk = await statfs(dir).catch(() => null);
  const warnings = [];
  if (disk && disk.bavail === 0) throw Object.assign(new Error('输出目录磁盘已满，请先释放空间。'), {code:'ENOSPC'});
  if (disk && disk.bavail * disk.bsize < 512 * 1024 * 1024) warnings.push('输出目录剩余空间不足 512 MB，建议先清理磁盘。');
  if (merge && !await hasFfmpeg(config, signal)) warnings.push('未检测到 FFmpeg，可先交付分段，安装后再合并。');
  return warnings.join('');
}

export function mediaWarnings(media, expectedSeconds?: number) {
  if (!media) return ['无法读取媒体信息，请手动检查播放效果。'];
  const warnings = [];
  if (!media.width || !media.height) warnings.push('未确认有效视频画面。');
  if (!media.durationSeconds) warnings.push('无法确认视频时长。');
  else if (expectedSeconds && Math.abs(media.durationSeconds - expectedSeconds) > Math.max(1, expectedSeconds * .05))
    warnings.push('实测时长与预计时长偏差较大，请检查接缝和结尾。');
  if (media.videoDurationSeconds && media.audioDurationSeconds &&
      Math.abs(media.videoDurationSeconds - media.audioDurationSeconds) > .5)
    warnings.push('音视频轨时长相差超过 0.5 秒，请检查片尾。');
  return warnings;
}
