import type { BusinessModule } from '../../app/bootstrap.js';
import { jsonSafeTool } from '../../shared/utils/json.js';
import { registerCanvasImages } from '../canvas/image-generation.js';
import { mediaRuntime } from '../media/runtime.js';
import { resolveOutputDir } from '../media/utils/files.js';
import { preflightImage } from './approval.js';
import { prepareImageTool } from './tools/prepare-image.js';

export const imageBusiness: BusinessModule = {
  id: 'image',
  apply(runtime) {
    const { config, ctx, defer } = runtime;
    const media = mediaRuntime(runtime);
    media.setImageGuard((host, exec) => preflightImage(host, exec, config));
    // Keep the public tool name for historical sessions and video reference generation.
    media.register('image', jsonSafeTool(prepareImageTool(config, {}, exec => resolveOutputDir(config, exec, media.deps))));
    defer(registerCanvasImages(ctx, config));
  },
};
