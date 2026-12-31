import { previewMediaFromBlock, remoteMediaUrl } from './media-preview.js';

import { WORKBENCH_PROJECT_ID, WORKBENCH_STAGES } from '../../../shared/constants/workbench.js';
const FILM_ACTIONS = ['approve', 'submit', 'chapter_plan', 'chapter_submit', 'configure_profile', 'independent_review', 'recheck', 'repair', 'compile', 'scope_required', 'stop'];
const VIDEO_PHASES = ['reference_review', 'task_pending', 'delivery_pending', 'segment_review', 'partial', 'failed', 'complete', 'generated', 'unknown', 'submission_unknown'];

function jsonResult(block: any) {
  const parts = Array.isArray(block.content) ? block.content.filter(part => part.type === 'text') : [];
  if (parts.length !== 1 || typeof parts[0].text !== 'string') return null;
  try { return JSON.parse(parts[0].text); } catch { return null; }
}

/** Project the host conversation snapshot. No project files or credentials are read by the client. */
export function collectProjectWorkbench(chat: any, targetProjectId?: string) {
  let film = null, production = null, video = null;
  const seen = new Set();
  const revisions = new Map<string, number>();
  const scriptRevisions = new Map<string, string>();
  const assetRevisions = new Map<string, ReturnType<typeof workbenchAssets>>();
  const promptRevisions = new Map<string, Map<string, string>>();
  const shotRevisions = new Map<string, ReturnType<typeof workbenchShots>>();
  const materials = new Map<string, { total: number; pages: Map<number, string> }>();
  function visit(block: any) {
    if (!block || seen.has(block)) return;
    seen.add(block);
    const name = block.call?.name || block.name;
    if (block.kind === 'tool-result' && !block.isError) {
      if (name === 'film_project') {
        const result = jsonResult(block);
        const material = result?.approval_material;
        const artifactFor = (stage: string) => result?.artifacts?.[stage] || result?.nextTask?.inputs?.[stage] || (result?.stage === stage ? result.artifact : null);
        const stored = (artifact: any) => WORKBENCH_PROJECT_ID.test(result?.project_id) && Number.isInteger(artifact?.revision);
        const assetArtifact = artifactFor('assets');
        if (stored(assetArtifact) && assetArtifact.data) assetRevisions.set(`${result.project_id}:${assetArtifact.revision}`, workbenchAssets(assetArtifact.data));
        const promptArtifact = artifactFor('prompts');
        if (stored(promptArtifact) && Array.isArray(promptArtifact.data?.prompts)) {
          const shotsRevision = promptArtifact.source_revisions?.shots;
          if (Number.isInteger(shotsRevision)) {
            promptRevisions.set(`${result.project_id}:${promptArtifact.revision}:${shotsRevision}`, new Map(
              promptArtifact.data.prompts.filter(row => typeof row?.shot_id === 'string' && typeof row?.prompt === 'string')
                .map(row => [row.shot_id, row.prompt]),
            ));
          }
        }
        const scriptArtifact = result?.artifacts?.script || result?.nextTask?.inputs?.script || (result?.stage === 'script' ? result.artifact : null);
        if (WORKBENCH_PROJECT_ID.test(result?.project_id) && Number.isInteger(scriptArtifact?.revision) && typeof scriptArtifact?.data?.screenplay === 'string') {
          scriptRevisions.set(`${result.project_id}:${scriptArtifact.revision}`, scriptArtifact.data.screenplay);
        }
        const shotArtifact = result?.artifacts?.shots || result?.nextTask?.inputs?.shots || (result?.stage === 'shots' ? result.artifact : null);
        if (WORKBENCH_PROJECT_ID.test(result?.project_id) && Number.isInteger(shotArtifact?.revision) && Array.isArray(shotArtifact?.data?.shots)) {
          shotRevisions.set(`${result.project_id}:${shotArtifact.revision}`, workbenchShots(shotArtifact.data.shots));
        }
        if (WORKBENCH_PROJECT_ID.test(result?.project_id) && WORKBENCH_STAGES.includes(material?.stage) &&
          Number.isInteger(material.revision) && typeof material.markdown === 'string') {
          const key = [result.project_id, material.stage, material.revision].join(':');
          const total = Number.isInteger(material.parts) && material.parts > 0 ? material.parts : 1;
          const part = material.part ?? 1;
          const entry = materials.get(key) ?? { total, pages: new Map() };
          if (entry.total === total && Number.isInteger(part) && part >= 1 && part <= total) entry.pages.set(part, material.markdown);
          materials.set(key, entry);
        }
        if (WORKBENCH_PROJECT_ID.test(result?.project_id) && Number.isInteger(result.revision) && typeof result.title === 'string' && result.nextTask &&
            result.revision >= (revisions.get(result.project_id) ?? -1)) {
          revisions.set(result.project_id, result.revision);
          const artifacts = result.artifact_summary || result.artifacts || {};
          film = {
            id: result.project_id, title: result.title, revision: result.revision,
            seconds: Number.isFinite(result.duration_ms) && result.duration_ms > 0 ? result.duration_ms / 1000 : null,
            ratio: workbenchText(result.project_spec?.aspect_ratio), workType: workbenchText(result.project_spec?.work_type),
            tasks: (Array.isArray(result.task_summary || result.tasks) ? result.task_summary || result.tasks : [])
              .filter(row => WORKBENCH_STAGES.includes(row?.stage) && ['running', 'completed', 'failed', 'queued', 'pending'].includes(row.status))
              .slice(-20).reverse().map(row => ({
                key: workbenchText(row.key || row.task_id), stage: row.stage, status: row.status,
                error: workbenchText(row.error_code),
              })),
            productionId: WORKBENCH_PROJECT_ID.test(result.production?.videoProjectId) && result.production.source_revision === result.revision ? result.production.videoProjectId : '',
            action: FILM_ACTIONS.includes(result.nextTask.action) ? result.nextTask.action : '',
            stage: WORKBENCH_STAGES.includes(result.nextTask.stage) ? result.nextTask.stage : '',
            artifacts: WORKBENCH_STAGES.filter(stage => Number.isInteger(artifacts[stage]?.revision)).map(stage => ({
              stage, revision: artifacts[stage].revision, stale: artifacts[stage].stale === true,
              approved: result.approvals?.[stage] === artifacts[stage].revision && artifacts[stage].stale !== true,
            })),
          };
        }
      } else if (name === 'video_project') {
        const result = jsonResult(block);
        if (WORKBENCH_PROJECT_ID.test(result?.projectId) && ['draft', 'approved', 'pending', 'prepared', 'blocked'].includes(result.status)) {
          const previous = production?.id === result.projectId ? production : {};
          production = {
            ...previous, id: result.projectId, status: result.status,
            seconds: Number.isFinite(result.duration) && result.duration > 0 ? result.duration : previous.seconds,
            ...(Number.isInteger(result.version) && typeof result.path === 'string' ? {
              storyboard: result.version, storyboardPath: result.path, scriptPath: result.scriptPath,
            } : {}),
          };
        }
        if (video?.phase === 'segment_review' && result?.resumeDir === video.resume && result?.status === 'approved' &&
          Number.isInteger(result.done) && result.done === video.completed) video = { ...video, phase: 'segment_approved' };
      } else if (name === 'video_generate' || name === 'video_extend') {
        const state = block.meta?.metaonticWorkbench;
        if (state?.version === 1 && VIDEO_PHASES.includes(state.phase) &&
          (targetProjectId === undefined || targetProjectId === state.projectId)) {
          video = {
            projectId: WORKBENCH_PROJECT_ID.test(state.projectId) ? state.projectId : '',
            tool: name, phase: state.phase, completed: state.completed,
            media: previewMediaFromBlock(block, name),
            resume: typeof state.resume === 'string' ? state.resume : '',
            remaining: Number.isFinite(state.remaining) ? state.remaining : null,
          };
        }
      }
    }
    for (const child of block.subCalls || []) visit(child);
  }
  for (const node of chat?.nodes?.values?.() ?? []) {
    if (node?.kind === 'tool-call') visit(node.data?.root);
  }
  const previews = Object.fromEntries((film?.artifacts || []).flatMap(item => {
    const entry = materials.get([film.id, item.stage, item.revision].join(':'));
    if (!entry || entry.pages.size !== entry.total) {
      const screenplay = item.stage === 'script' && scriptRevisions.get(`${film.id}:${item.revision}`);
      return screenplay ? [[item.stage, screenplay]] : [];
    }
    return [[item.stage, [...entry.pages].sort(([a], [b]) => a - b).map(([, page]) => page).join('')]];
  }));
  const shotVersion = film?.artifacts.find(item => item.stage === 'shots');
  const rawShots = shotVersion ? shotRevisions.get(`${film.id}:${shotVersion.revision}`) || [] : [];
  const promptVersion = film?.artifacts.find(item => item.stage === 'prompts' && !item.stale);
  const prompts = shotVersion && !shotVersion.stale && promptVersion
    ? promptRevisions.get(`${film.id}:${promptVersion.revision}:${shotVersion.revision}`) : undefined;
  const shots = rawShots.map(shot => ({ ...shot, prompt: prompts?.get(shot.id) || '' }));
  const assetVersion = film?.artifacts.find(item => item.stage === 'assets');
  const assets = assetVersion ? assetRevisions.get(`${film.id}:${assetVersion.revision}`) || [] : [];
  return { film, production, video, previews, shots, assets };
}

export function projectFromRecords(saved: any, chat: any) {
  const target = saved.production?.id || '';
  const { video } = target ? collectProjectWorkbench(chat, target) : { video: null };
  const outcome=saved.production?.outcome;
  const artifact=outcome?.video;
  const sameFile=artifact && video?.media?.find(item=>item.kind==='video' && item.localPath===artifact);
  const prompts = new Map<string, string>((Array.isArray(saved.prompts) ? saved.prompts : [])
    .filter(row => typeof row?.shot_id === 'string' && typeof row?.prompt === 'string')
    .map(row => [row.shot_id, row.prompt]));
  return {
    film: saved.film,
    production: saved.production,
    video: saved.production?.segmentProgress || (outcome ? {
      projectId:target, resume:outcome.resume, tool:outcome.tool, phase:outcome.phase, completed:outcome.completed,
      media:artifact ? [{kind:'video',localPath:artifact,taskId:outcome.taskId || sameFile?.taskId}]
        : outcome.resume && outcome.resume===video?.resume ? video.media : [],
    } : video),
    previews: saved.previews || {},
    shots: (Array.isArray(saved.shots) ? workbenchShots(saved.shots) : [])
      .map(shot => ({ ...shot, prompt: prompts.get(shot.id) || '' })),
    assets: saved.assets ? workbenchAssets(saved.assets) : [],
  };
}

export function workbenchText(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function workbenchAssets(data: any) {
  return [['characters', 'character_id'], ['scenes', 'scene_id'], ['props', 'prop_id']].flatMap(([group, key]) =>
    (Array.isArray(data[group]) ? data[group] : []).filter(row => typeof row?.[key] === 'string').map(row => ({
      group, id: row[key], label: workbenchText(row.name || row.title) || row[key],
    })));
}

const WORKFLOW = [['creative', 'creative'], ['script', 'script'], ['shots', 'storyboard'], ['assets', 'assets'], ['video', 'video']];

export function workbenchSteps(film: any, production: any, video: any) {
  const relatedProduction = !film || film.productionId === production?.id ? production : null;
  const relatedVideo = film ? film.productionId && film.productionId === video?.projectId ? video : null
    : !production || production.id === video?.projectId ? video : null;
  const videoState = relatedVideo?.phase;
  return WORKFLOW.map(([stage, tab]) => {
    const item = film?.artifacts.find(row => row.stage === stage);
    let state = 'waiting';
    if (stage === 'video') {
      if (['complete', 'generated'].includes(videoState)) state = 'done';
      else if (videoState === 'failed') state = 'failed';
      else if (videoState || relatedProduction?.status === 'approved' || film?.action === 'compile') state = 'current';
    } else if (item?.stale) state = 'stale';
    else if (film?.stage === stage) state = 'current';
    else if (item || stage === 'shots' && relatedProduction?.storyboard || stage === 'script' && relatedProduction?.status === 'approved') state = 'done';
    else if (stage === 'script' && !film && relatedProduction) state = 'current';
    return { stage, tab, state };
  });
}

function workbenchShots(rows: any[]) {
  return rows.filter(shot => typeof shot?.shot_id === 'string').map(shot => ({
    id: shot.shot_id,
    seconds: Number.isFinite(shot.duration_ms) && shot.duration_ms > 0 ? shot.duration_ms / 1000 : null,
    title: workbenchText(shot.title || shot.name),
    framing: workbenchText(shot.framing || shot.shot_size),
    movement: workbenchText(shot.camera_movement || shot.camera_move),
    thumbnail: remoteMediaUrl(shot.thumbnail_url || shot.image_url),
    description: [shot.visual_description, shot.visual, shot.description, shot.narrative_purpose].find(value => typeof value === 'string' && value.trim()) || '',
  }));
}

