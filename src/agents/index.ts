import { createAgentRegistry } from '../app/registry/agent.registry.js';
import { videoDirector } from './video-director/index.js';
import { creativeVideoDesigner } from './creative-video-designer/index.js';
import { imageCreator } from './image-creator/index.js';
export const agents = [videoDirector, imageCreator];
// Preserve the original tool restrictions for historical sessions only.
export const retiredPresets = [creativeVideoDesigner];
export const agentRegistry = createAgentRegistry(agents, retiredPresets);
