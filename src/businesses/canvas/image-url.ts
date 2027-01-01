import type { ImageRef } from './types.js';

// Keep the persisted reference intact for history, version comparison and submission identity.
export function imageUrl(image: Pick<ImageRef,'url'|'runId'>) {
  if (!image.runId || !/^[a-f0-9-]{36}$/i.test(image.runId)) return image.url;
  return new URL('/metaontic-video/canvas-image?id='+encodeURIComponent(image.runId),document.baseURI).href;
}
