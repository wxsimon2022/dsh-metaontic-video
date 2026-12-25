import { resolve } from 'node:path';

export function artifactLink(label, localPath, videoUrl) {
  // Prefer the provider's real HTTPS media URL for inline/browser playback. A local
  // filesystem path remains available separately as the durable download artifact.
  const remote = (() => {
    try {
      const url = new URL(String(videoUrl || ''));
      return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
    } catch { return ''; }
  })();
  const target = remote || (localPath ? resolve(localPath) : '');
  if (!target) return '';
  return `[${label}](<${String(target).replace(/</g, '%3C').replace(/>/g, '%3E')}>)`;
}
