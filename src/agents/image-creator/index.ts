import { role } from './role.js';
import { concept } from './concept.js';
import { composition } from './composition.js';
import { lighting } from './lighting.js';
import { editing } from './editing.js';
import { delivery } from './delivery.js';

import type { AgentDefinition } from '../contracts/agent-definition.js';

export const imageCreator: AgentDefinition = {
  id: 'image-creator',
  name: '图片创作助手',
  businesses: ['image'],
  skills: [],
  icon: 'presets/icons/image-creator.svg',

  prompt: () => [role, concept, composition, lighting, editing, delivery].join(''),
};
