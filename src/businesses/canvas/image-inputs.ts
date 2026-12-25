import type { ImageConfig } from './types.js';

export const maxImageInputs=6;
export function imageInputs(config:ImageConfig) {
  return [...(config.reference?[config.reference]:[]),...(config.castImages || [])];
}
