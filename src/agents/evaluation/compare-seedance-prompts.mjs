import { build } from 'esbuild';
import { writeFile } from 'node:fs/promises';
import { materializeSeedanceCase, seedanceCases } from '../examples/seedance-cases.mjs';

const { outputFiles } = await build({
  stdin: {
    contents: `
export { compileSeedancePrompt, SEEDANCE_PROMPT_REVISION } from './src/businesses/video-generation/providers/seedance-prompt.ts';
export { buildGenerationPrompt, buildExtensionPrompt } from './src/businesses/video-generation/prompts/generation.ts';
export { videoCapabilities } from './src/businesses/video-generation/providers/capabilities.ts';
`,
    resolveDir: process.cwd(),
  },
  platform: 'node', format: 'esm', bundle: true, write: false,
});
const api = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
const cases = seedanceCases.map(fixture => {
  const specs = materializeSeedanceCase(fixture);
  const stages = specs.map(spec => {
    // These renderer functions are unchanged from the pre-V8.3 builder. Compare the same segment and arguments.
    const args = { prompt: spec.creativeIntent, ...spec, hasImageReference: spec.referenceAssets.length > 0 };
    const before = spec.mode === 'extend' ? api.buildExtensionPrompt(args) : api.buildGenerationPrompt(args);
    const result = api.compileSeedancePrompt(spec);
    const authoredLines = spec.creativeIntent.replace(/^\[\d+–\d+ms\] /gm, '').split('\n');
    const blocked = result.issues.some(issue => issue.level === 'ERROR');
    return {
      specification: spec,
      before,
      after: blocked ? null : result.prompt,
      modelEvidence: { local: api.videoCapabilities(spec.model), requestRatio: result.requestRatio },
      userConstraints: {
        authoredContentRetained: authoredLines.every(line => result.prompt.includes(line)),
        explicitConstraintsRetained: (spec.lockedConstraints || []).every(line => result.prompt.includes(line)),
      },
      timeline: {
        seconds: spec.seconds, explicitRanges: result.timeline.map(({ start, end }) => ({ start, end })),
        status: result.issues.some(issue => issue.code === 'SEEDANCE_TIMELINE') ? 'ERROR' : result.timeline.length ? 'CHECKED' : 'NO_STRUCTURED_RANGES',
      },
      actionCheck: result.issues.filter(issue => ['SEEDANCE_ACTION_DENSITY', 'SEEDANCE_ACTION_COMPLEXITY', 'SEEDANCE_CAMERA_CONFLICT'].includes(issue.code)),
      findings: result.issues,
      promptChanged: !blocked && before !== result.prompt,
      status: blocked ? 'LOCAL_BLOCKED' : 'LOCAL_COMPILED',
      modelCalls: 0,
    };
  });
  return { id: fixture.id, originalInput: fixture.input, stages };
});
await writeFile('docs/prompts/V8.3-SEEDANCE-CASE-RESULTS.json', JSON.stringify({
  version: api.SEEDANCE_PROMPT_REVISION, scope: '本地编译与校验，未调用模型；被阻断的方案没有可提交的提示词。', cases,
}, null, 2) + '\n');
console.log(`${cases.length} cases, ${cases.flatMap(item => item.stages).length} segment projections`);
