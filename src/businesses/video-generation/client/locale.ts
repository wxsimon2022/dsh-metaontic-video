import { studio } from './locale-studio.js';
import { workspace } from './locale-workspace.js';
import { settings } from './locale-settings.js';

export function createDictionaries() {
  return {
    zh: { ...studio.zh, ...workspace.zh, ...settings.zh },
    en: { ...studio.en, ...workspace.en, ...settings.en },
  };
}
