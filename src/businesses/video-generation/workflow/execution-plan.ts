import { shotMaterials } from './shot-materials.js';
import { isOmniExtendModel, resolveModel } from '../providers/connection.js';
import { reviewedSegmentAudio } from '../providers/seedance-prompt.js';
import { buildSegmentExecutionPrompt } from '../prompts/generation.js';
import { validateImageRoles } from '../media/references.js';

// This projection never reads files or submits requests. A narrative cut does not
// create a billable step. Only the approved plan controls position and duration.
export function segmentInputs(config, args, step, position, count, cursor, characters, standalone = false) {
  const supplied = args.segmentPrompts?.[position]?.trim();
  const independent = args.productionStrategy === 'independent_shots';
  const prompt = standalone || !supplied ? args.prompt
    : independent
      ? `【独立镜头 ${position+1}/${count}】只执行本镜动作与对白，不引用或重演其他镜头，不假设存在视频1。镜头之间以剪辑衔接。\n${supplied}`
      : buildSegmentExecutionPrompt({ prompt: supplied, kind: step.kind, index: position, count });
  const input = {
    ...args, characterReferences: characters, duration: step.seconds, prompt,
    generateAudio: standalone ? args.generateAudio : reviewedSegmentAudio(supplied, args.generateAudio),
    direction: standalone ? args.direction : 'backward',
    startAt: standalone || (step.kind === 'extend' && isOmniExtendModel(resolveModel(config))) ? cursor : undefined,
  };
  if (step.kind === 'extend') return input;
  const selected = shotMaterials(input, position, count);
  if (characters.length) {
    if (!selected.firstFrameUrl && !selected.lastFrameUrl && (!selected.referenceImages || args.characterReferenceImages === undefined))
      selected.referenceImages = characters.map(item => item.image_url.url);
    else if (!independent && selected.firstFrameUrl && args.characterReferenceImages === undefined)
      selected.firstFrameUrl = characters[0].image_url.url;
  }
  validateImageRoles(selected, resolveModel(config));
  return selected;
}

export function characterSources(config, args) {
  const refs = Array.isArray(args.referenceImages) ? args.referenceImages : args.referenceImages ? [args.referenceImages] : [];
  const source = args.characterReferenceImages ?? (refs.length ? refs : args.productionStrategy !== 'independent_shots' && args.firstFrameUrl ? [args.firstFrameUrl] : []);
  return validateImageRoles({ referenceImages: source }, resolveModel(config)).refs;
}
