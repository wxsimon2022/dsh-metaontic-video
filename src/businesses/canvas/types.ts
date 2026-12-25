import type { ImageRatio, ImageQuality } from '../image-spec.js';
export interface ImageRef {
  name: string;
  url: string;
  assetId?: string;
  workspace?: string;
  runId?: string;
}
export interface ImageConfig {
  ratio?: ImageRatio;
  quality?: ImageQuality;
  prompt: string;
  model: string;
  reference?: ImageRef;
}
export interface ImageVersion {
  image: ImageRef;
  config: ImageConfig;
  id?: string;
  taskId?: string;
  completedAt?: string;
  billing?: 'channel';
}
export interface CanvasRun {
  id: string;
  state: 'running' | 'complete' | 'failed' | 'unknown';
  taskId?: string;
  message?: string;
  image?: ImageRef;
  completedAt?: string;
}
export interface CanvasNodeData {
  text?: string;
  config?: ImageConfig;
  asset?: ImageRef;
  results?: ImageVersion[];
  displayVersion?: string;
  pending?: { id: string; config: ImageConfig; run?: CanvasRun };
}

export function versionKey(version: ImageVersion) {
  return version.id || version.image.runId || version.image.url;
}

export function displayedVersion(data: CanvasNodeData) {
  return data.results?.find(version => versionKey(version) === data.displayVersion) || data.results?.[0];
}
