import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { creativeProfileCases } from '../src/agents/examples/creative-profile-cases.mjs';

const { outputFiles } = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export { resolveCreativeProfile, creativeProfileRules, CREATIVE_PROFILE_OPTIONS } from './src/agents/core/creative-profile.ts';
    export { scriptPrompt, writeScript } from './src/businesses/video-generation/providers/text.ts';
    export { createProjectSpec, configureProfile } from './src/businesses/film-production/projects/project.service.ts';
    export { roleInstructions } from './src/businesses/film-production/roles/index.ts';
    export { hasContentProfile } from './src/businesses/film-production/profiles/profile.resolver.ts';
  ` },
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const api = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));

for (const fixture of creativeProfileCases) {
  test(`consistent input and distinct profile projections: ${fixture.id}`, () => {
    const results = fixture.choices.map(choice => api.scriptPrompt({
      idea: fixture.idea,
      totalSeconds: fixture.seconds,
      ratio: '9:16',
      plan: [{ kind: 'generate', seconds: fixture.seconds }],
      creative_profile: { ...fixture.common, ...choice },
    }));
    assert.equal(new Set(results).size, fixture.choices.length);
    for (const [index, prompt] of results.entries()) {
      assert.ok(prompt.includes(fixture.idea));
      assert.ok(prompt.includes(`第1段 ${fixture.seconds} 秒`));
      assert.match(prompt, /不默认慢推、浅景深、夕阳/);
      assert.equal(prompt.split('【创作配置 8.2.0】').length, 2);
      for (const sibling of fixture.choices.filter((_, n) => n !== index))
        for (const id of Object.values(sibling)) assert.doesNotMatch(prompt, new RegExp(`【[^】]* ${id}】`));
    }
  });
}

test('compose all five axes with bounded selections, traceable version and no invented preference', () => {
  const profile = api.resolveCreativeProfile({
    genres: ['short_drama', 'comedy'], styles: ['nostalgic', 'minimalist'], narrative: 'linear',
    cinematography: ['fixed', 'fixed'], mood: 'humorous',
  }, { durationMs: 5000, hardConstraints: ['原对白照录'] });
  assert.deepEqual(profile.selected.cinematography, ['fixed']);
  assert.deepEqual(profile.genre, ['short_drama', 'comedy']);
  assert.equal(profile.richness, 'simple');
  const quick = api.creativeProfileRules(profile, 'quick');
  for (const tag of ['类型 short_drama', '视觉风格 minimalist', '叙事 linear', '摄影 fixed', '情绪 humorous'])
    assert.ok(quick.includes('【' + tag + '】'));
  assert.match(quick, /原对白照录/);
  assert.doesNotMatch(api.creativeProfileRules(profile, 'screenwriter'), /摄影 fixed|视觉风格 minimalist/);
  const legacy = api.resolveCreativeProfile(undefined, { workType: 'COMMERCIAL', durationMs: 90000 });
  assert.deepEqual(legacy.style, []);
  assert.equal(legacy.richness, 'deep');
  assert.equal(api.resolveCreativeProfile(undefined).richness, 'standard');
  assert.equal(api.resolveCreativeProfile(undefined).genre[0], 'free');
  assert.deepEqual(api.resolveCreativeProfile(undefined, { workType: 'DOCUMENTARY' }).genre, ['DOCUMENTARY']);
  assert.equal(api.CREATIVE_PROFILE_OPTIONS.genres.length, 18);
});

test('certain camera and primary-style conflicts block the actual text request before fetch', async () => {
  let calls = 0;
  const config = { connectionMode: 'metaontic', metaonticApiKey: 'fixture', textModel: 'mock' };
  const submit = (creative_profile, opts = {}) => api.writeScript(config, {
    idea: '保持人物与动作。', totalSeconds: 15, creative_profile, ...opts,
  }, { fetcher: async () => { calls++; throw Error('Unexpected call'); } });
  await assert.rejects(submit({ cinematography: ['fixed', 'orbit'] }), /固定机位与移动运镜/);
  await assert.rejects(submit({ cinematography: 'single_take', narrative: 'montage' }), /一镜到底与需剪辑/);
  await assert.rejects(submit({ cinematography: 'single_take' }, {
    plan: [{ kind: 'generate', seconds: 10 }, { kind: 'extend', seconds: 5 }],
  }), /需要多次生成/);
  await assert.rejects(submit({ styles: 'commercial' }, { style_profile: 'minimalist' }), /主视觉风格/);
  assert.throws(() => api.resolveCreativeProfile({ cinematography: 'tracking' }, { hardConstraints: ['不运镜'] }), /锁定固定机位/);
  assert.equal(calls, 0);
});

test('professional profile edits retain approved story for mood/camera, and ignore unrelated legacy state', () => {
  const spec = api.createProjectSpec('测试', '两人递伞', 15000, {
    creative_profile: { genres: 'short_drama', styles: 'cinematic' },
  });
  const state = {
    revision: 3, duration_ms: 15000, project_spec: spec, approvals: { creative: 1, script: 2 },
    artifacts: { creative: { revision: 1 }, script: { revision: 2 }, assets: { revision: 3 }, shots: { revision: 3 } },
  };
  assert.equal(api.hasContentProfile(spec), true);
  assert.equal(api.hasContentProfile({ creative_profile: { styles: ['cinematic'] } }), false);
  const changed = api.configureProfile(state, { creative_profile: { mood: 'calm', cinematography: 'fixed' } }, 3);
  assert.deepEqual(changed.approvals, state.approvals);
  assert.equal(changed.artifacts.assets.stale, undefined);
  assert.equal(changed.artifacts.shots.stale, true);
  assert.deepEqual(changed.project_spec.creative_profile.genres, ['short_drama']);
  assert.match(api.roleInstructions(changed, 'storyboard'), /【摄影 fixed】/);
  assert.doesNotMatch(api.roleInstructions(changed, 'screenwriter'), /【摄影 fixed】/);
  const fresh = api.configureProfile(changed, { creative_profile: { styles: 'fresh' }, change_scope: 'visual_only' }, 4);
  assert.deepEqual(fresh.approvals, state.approvals);
  assert.equal(fresh.artifacts.assets.stale, true);
  const story = api.configureProfile(fresh, { creative_profile: { narrative: 'montage' } }, 5);
  assert.deepEqual(story.approvals, {});
  assert.equal(story.artifacts.script.stale, true);
});

test('new documentary presets retain the existing factual-provenance gate', () => {
  assert.throws(() => api.createProjectSpec('测试', '记录乡村生活', 15000, {
    creative_profile: { genres: 'rural_documentary' }, narrative_mode: 'FICTION',
  }), /PROFILE_CONFLICT/);
});

test('valid five-axis configuration is sent in one Mock text request', async () => {
  let calls = 0;
  const config = { connectionMode: 'metaontic', metaonticApiKey: 'fixture', textModel: 'mock' };
  const result = await api.writeScript(config, {
    idea: '两人递伞，保留原动作。', totalSeconds: 15,
    creative_profile: { genres: 'short_drama', styles: 'minimalist', narrative: 'single_event', cinematography: 'fixed', mood: 'warm' },
  }, {
    stream: false,
    fetcher: async (_url, request) => {
      calls++;
      const prompt = JSON.parse(request.body).messages[1].content;
      assert.match(prompt, /【视觉风格 minimalist】/);
      assert.match(prompt, /【摄影 fixed】/);
      assert.match(prompt, /两人递伞，保留原动作/);
      return Response.json({ choices: [{ message: { content: '# 递伞\n\n两人递伞。' }, finish_reason: 'stop' }] });
    },
  });
  assert.match(result.script, /两人递伞/);
  assert.equal(calls, 1);
});

test('一次报告所有超限的创作配置，重复 ID 不占多个名额', () => {
  assert.throws(() => api.resolveCreativeProfile({
    styles: ['cinematic', 'realistic', 'minimalist'],
    narrative: ['linear', 'interview'],
    cinematography: ['tracking', 'macro', 'reaction'],
    mood: ['warm', 'calm'],
  }), /INVALID_CREATIVE_SELECTION:styles.*narrative.*cinematography.*mood/);
  assert.throws(()=>api.resolveCreativeProfile({narrative:'linear',Narrative:'interview'}),/INVALID_CREATIVE_SELECTION/);
  assert.deepEqual(api.resolveCreativeProfile({ narrative: ['linear', ' LINEAR ', 'linear'] }).selected.narrative, ['linear']);
});

test('创作选项兼容空格和连字符，仍拒绝未知值与冲突', () => {
  assert.deepEqual(api.resolveCreativeProfile({genres:['Short-Drama','short drama'], narrative:'First Person'}),
    api.resolveCreativeProfile({genres:'short_drama', narrative:'first_person'}));
  assert.throws(()=>api.resolveCreativeProfile({genres:'unknown-type'}),/INVALID_CREATIVE_SELECTION/);
  assert.throws(()=>api.resolveCreativeProfile({cinematography:'single-take',narrative:'montage'}),/CREATIVE_PROFILE_CONFLICT/);
});
