export const IMAGE_RATIOS = ['1:1', '4:3', '3:2', '16:9', '3:4', '2:3', '9:16'] as const;
export type ImageRatio = typeof IMAGE_RATIOS[number];
export type ImageQuality = 'preview' | 'high';
const IMAGE_1K: Record<ImageRatio, [number, number]> = {
  '1:1': [1024, 1024], '4:3': [1152, 864], '3:2': [1248, 832],
  '16:9': [1424, 800], '3:4': [864, 1152], '2:3': [832, 1248],
  '9:16': [800, 1424],
};
const IMAGE_2K: Record<ImageRatio, [number, number]> = {
  '1:1': [2048, 2048], '4:3': [2368, 1776], '3:2': [2496, 1664],
  '16:9': [2816, 1584], '3:4': [1776, 2368], '2:3': [1664, 2496],
  '9:16': [1584, 2816],
};
export function imageSize(ratio: ImageRatio, quality: ImageQuality = 'preview') {
  return (quality === 'high' ? IMAGE_2K[ratio] : IMAGE_1K[ratio]).join('x');
}

// Nodes saved before size selection always used 2048 × 2048.
export function canvasSpec(config: { ratio?: ImageRatio; quality?: ImageQuality }) {
  const { ratio = '1:1', quality = 'high' } = config;
  if (!IMAGE_RATIOS.includes(ratio) || !['preview', 'high'].includes(quality)) return undefined;
  return { ratio, quality, size: imageSize(ratio, quality) };
}
