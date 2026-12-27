import type { Character } from './characters.js';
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
  castImages?: ImageRef[];
  sourcePrompt?: string;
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
export type VideoRole = 'first' | 'last' | 'references';
export interface VideoSettings {
  model: string;
  prompt: string;
  ratio: '16:9' | '9:16';
  resolution: '480p' | '720p';
  duration: number;
  generateAudio: boolean;
}
export interface VideoInput extends VideoSettings {
  previousId?: string;
  images: { role: VideoRole; image: ImageRef }[];
}
export interface VideoRun {
  id: string;
  state: CanvasRun['state'];
  taskId?: string;
  url?: string;
  completedAt?: string;
  message?: string;
}
export interface VideoVersion {
  estimateCny?:number;
  id: string;
  taskId: string;
  url: string;
  completedAt: string;
  config: VideoInput;
}
export interface ExportRun {
  id:string;
  clips:string[];
  state:'running'|'complete'|'failed';
  message:string;
  localPath?:string;
  seconds?:number;
}
export interface CanvasNodeData {
  title?:string;
  collapsed?:boolean;
  expandedShots?:boolean;
  shotLink?:{edge:string;prompt:string;duration:number};
  cutBoard?:string;
  favorites?:string[];
  character?:Character;
  group?: {id:string;name:string};
  exportRun?:ExportRun;
  exports?:ExportRun[];
  video?: VideoSettings;
  videoPending?: { estimateCny?:number; id: string; config: VideoInput; run?: VideoRun };
  clips?: VideoVersion[];
  selectedClip?: string;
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
