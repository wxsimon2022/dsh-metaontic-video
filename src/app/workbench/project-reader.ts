import { listChatImages, restoreChatImage } from './image-tasks.js';
import { estimateSegmentCosts } from '../../businesses/video-generation/tools/video-estimate.js';
import { readPauseFile, resumeDirOf } from '../../businesses/video-generation/workflow/resume.js';
import { readOutcome } from '../../businesses/video-generation/workflow/studio-outcome.js';
import { readSegmentProgress } from '../../businesses/video-generation/workflow/segment-review.js';
import { readFile, readdir, lstat } from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from '../../shared/constants/plugin.js';
import { WORKBENCH_PROJECT_ID, WORKBENCH_READ_PATH, WORKBENCH_STAGES } from '../../shared/constants/workbench.js';
import type { WorkbenchProjectKind, WorkbenchProjectRow } from '../../shared/constants/workbench.js';
import { dshHome } from '../../shared/paths/index.js';
import { approvalMaterial } from '../../businesses/film-production/approvals/approval.presenter.js';
import { nextTask } from '../../businesses/film-production/workflows/workflow.engine.js';
import { assertCompiledProduction } from '../../businesses/film-production/production.binding.js';
import { currentProductionApproval, approvedPlanReference } from '../../businesses/video-generation/workflow/project.js';
import { sessionOwner } from '../../businesses/video-generation/workflow/project.repository.js';
import { classifyFeedbackText, createFeedback, saveFeedback } from '../../businesses/feedback/index.js';

const sessionOwnerFor = (id: string) => sessionOwner({ agent: { session: { id } } });

async function entries(directory: string) {
  try { return await readdir(directory, { withFileTypes: true }); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

async function readRecord(file: string) {
  try {
    const info = await lstat(file);
    if (!info.isFile()) return null;
    const data = JSON.parse(await readFile(file, 'utf8'));
    return { data, updatedAt: info.mtimeMs };
  } catch (error) {
    if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

function filmFile(root: string, owner: string, id: string) {
  return path.join(root, 'film-projects', owner, id, 'project.json');
}

function productionFile(root: string, id: string) {
  return path.join(root, 'projects', id + '.json');
}

function filmRecord(record: Awaited<ReturnType<typeof readRecord>>, id: string) {
  return record?.data?.project_id === id && typeof record.data.title === 'string' &&
    Number.isSafeInteger(record.data.revision) && record.data.artifacts && record.data.approvals ? record : null;
}

function productionRecord(record: Awaited<ReturnType<typeof readRecord>>, id: string, owner: string) {
  return record?.data?.version === 1 && record.data.id === id && record.data.owner === owner ? record : null;
}

function imageReference(value: unknown, typed = false) {
  if (typeof value !== 'string' || !value || /[\u0000-\u001f\u007f]/.test(value)) return '';
  if (/^(?:\/(?!\/)|[a-z]:[/\\])/i.test(value)) return /\.(?:png|jpe?g|webp|gif|avif)$/i.test(value) ? value : '';
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return '';
    return typed || /\.(?:png|jpe?g|webp|gif|avif)$/i.test(url.pathname) ? url.href : '';
  } catch { return ''; }
}

function filmCatalogFields(data: any): Pick<WorkbenchProjectRow, 'workType' | 'status' | 'cover'> {
  const spec = data.project_spec;
  const shots = data.artifacts.shots;
  const status = data.status === 'STOPPED' ? 'stopped'
    : ['WAIT_CREATIVE_APPROVAL', 'WAIT_SCRIPT_APPROVAL'].includes(data.status) ? 'review'
      : data.production?.source_revision === data.revision && WORKBENCH_PROJECT_ID.test(data.production?.videoProjectId) ? 'production'
        : ['REQUIREMENT_ANALYSIS', 'SCRIPT_WRITING', 'ASSET_DESIGN', 'ASSETS_READY', 'SHOTS_READY', 'PROMPTS_READY',
          'CREATIVE_REVISE', 'SCRIPT_REVISE', 'ASSETS_REVISE', 'SHOTS_REVISE', 'PROMPTS_REVISE'].includes(data.status) ? 'draft' : undefined;
  const references = Array.isArray(spec?.references) ? spec.references : [];
  const thumbnails = !shots?.stale && Array.isArray(shots?.data?.shots) ? shots.data.shots : [];
  const cover = thumbnails.map(shot => imageReference(shot?.thumbnail_url || shot?.image_url, true)).find(Boolean) ||
    references.map(value => imageReference(value)).find(Boolean);
  return { workType:typeof spec?.work_type === 'string' && spec.work_type || undefined, status, cover };
}

function productionCatalogCover(data: any) {
  const spec = data.approved?.specification;
  if (!spec) return undefined;
  const references = [spec.firstFrameUrl, spec.lastFrameUrl, ...[spec.referenceImages].flat(),
    ...(Array.isArray(spec.characterReferenceImages) ? spec.characterReferenceImages : [])];
  return references.map(value => imageReference(value, true)).find(Boolean);
}

type CatalogSummary = Omit<WorkbenchProjectRow, 'sessionId'> & {
  owner:string; target?:string; plan?:string; source?:string; revision?:number; sourceRevision?:number;
};
type CatalogCache = Map<string, { stamp: string; summary: CatalogSummary | null }>;

async function catalogSummary(cache: CatalogCache, file: string, id: string, kind: WorkbenchProjectKind, filmOwner?: string): Promise<CatalogSummary | null> {
  try {
    const info = await lstat(file);
    if (!info.isFile()) {
      cache.delete(file);
      return null;
    }
    const stamp = [info.ino, info.mtimeMs, info.ctimeMs, info.size].join(':');
    const cached = cache.get(file);
    if (cached?.stamp === stamp) return cached.summary;
    const saved = { data: JSON.parse(await readFile(file, 'utf8')), updatedAt: info.mtimeMs };
    const data = saved.data;
    let summary: CatalogSummary | null = null;
    if (kind === 'film' && filmRecord(saved, id)) {
      summary = { id, kind, owner: filmOwner, title: data.title, updatedAt: saved.updatedAt, ...filmCatalogFields(data),
        seconds:Number.isFinite(data.duration_ms) ? data.duration_ms / 1000 : undefined, revision:data.revision,
        target:data.production?.source_revision === data.revision ? data.production.videoProjectId : undefined };
    }
    if (kind === 'production' && typeof data?.owner === 'string' && productionRecord(saved, id, data.owner) ) {
      summary = { id, kind, owner: data.owner, title: '', updatedAt: saved.updatedAt,
        seconds:data.duration, source:data.filmSource ? data.filmSource.path || "invalid" : undefined, sourceRevision:data.filmSource?.revision,
        plan:data.approved ? approvedPlanReference(data) : undefined, cover: productionCatalogCover(data), status: data.approved ? undefined : 'draft' };
    }
    // Only new projects opt in. Editing an old project must not change its canvas visibility.
    if (summary && data.canvasEligible === true) summary.canvasEligible = true;
    // Keep the cache bounded without evicting every entry on scans larger than the cache.
    if (cached || cache.size < 4096) cache.set(file, { stamp, summary });
    return summary;
  } catch (error) {
    cache.delete(file);
    if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export async function listWorkbenchProjects(root: string, sessionIds: string[], signal?: AbortSignal, cache: CatalogCache = new Map()) {
  if (!sessionIds.length) return [];
  const sessions = new Map(sessionIds.map(id => [sessionOwnerFor(id), id]));
  const projects: WorkbenchProjectRow[] = [];
  const scannedDirectories = new Set<string>();
  const seen = new Set<string>();
  async function add(file: string, id: string, kind: WorkbenchProjectKind, owner?: string) {
    seen.add(file);
    const summary = await catalogSummary(cache, file, id, kind, owner);
    if (!summary) return;
    const { owner:savedOwner, target, plan, source, sourceRevision, revision, ...row } = summary;
    const sessionId = sessions.get(savedOwner);
    if (!sessionId || source) return;
    let production = kind === 'production' ? summary : null;
    if (kind === 'film' && row.status === 'production' && target && WORKBENCH_PROJECT_ID.test(target)) {
      const bound = await catalogSummary(cache, productionFile(root,target), target, 'production');
      if (bound?.owner === savedOwner && bound.source === file && bound.sourceRevision === revision) production = bound;
    }
    if (production?.plan) {
      const result = await readOutcome(root, production, production.plan);
      if (result) {
        row.status = result.status;
        row.video = result.video;
        if (result.versions) row.versions = result.versions;
        row.seconds = result.seconds || row.seconds;
        row.updatedAt = Math.max(row.updatedAt, result.updatedAt);
        row.progress = { completed:result.completed, total:result.total, phase:result.phase, error:result.error };
      }
    }
    projects.push({ ...row, sessionId });
  }
  for (const [owner] of sessions) {
    signal?.throwIfAborted();
    const directory = path.join(root, 'film-projects', owner);
    scannedDirectories.add(directory);
    for (const entry of await entries(directory)) {
      signal?.throwIfAborted();
      if (!entry.isDirectory() || !WORKBENCH_PROJECT_ID.test(entry.name)) continue;
      await add(filmFile(root, owner, entry.name), entry.name, 'film', owner);
    }
  }
  const productionDirectory = path.join(root, 'projects');
  for (const entry of await entries(productionDirectory)) {
    signal?.throwIfAborted();
    const id = entry.name.slice(0, -5);
    if (!entry.isFile() || !entry.name.endsWith('.json') || !WORKBENCH_PROJECT_ID.test(id)) continue;
    await add(productionFile(root, id), id, 'production');
  }
  for (const file of cache.keys()) {
    if (seen.has(file)) continue;
    if (path.dirname(file) === productionDirectory || scannedDirectories.has(path.dirname(path.dirname(file)))) cache.delete(file);
  }
  return projects.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
}

function projectEstimate(data:any) {
  const plan=data.planning;
  if (!plan?.model || !plan.ratio || !plan.resolution || !Array.isArray(plan.steps) || !plan.steps.length ||
      plan.steps.some(s=>!Number.isFinite(s?.seconds) || s.seconds<=0) ||
      data.approved?.name!=='video_generate' || data.approved?.resumeDir || data.approved?.specification?.videoUrl) return;
  try {
    const estimate=estimateSegmentCosts({model:plan.model},plan,plan.steps);
    if (Number.isFinite(estimate.cny)) return estimate.cny;
  } catch { /* Unsupported models and input durations have no reliable price. */ }
}

async function summarizeProduction(root:string, data: any, config: any, sessionId: string, source?: any) {
  const board = data.storyboard;
  const { current } = await currentProductionApproval(config, data, source);
  const result=current && data.approved ? await readOutcome(root,data,approvedPlanReference(data),true) : null;
  let recovery;
  if (result?.resume && ['reference_review','task_pending','delivery_pending'].includes(result.phase)) {
    try {
      const resume=resumeDirOf(result.resume);
      const saved=await readPauseFile(resume);
      if (saved.options?.projectId===data.id && saved.toolName===data.approved.name &&
          ['video_generate','video_extend'].includes(saved.toolName)) {
        recovery={resume,tool:saved.toolName};
      }
    } catch { /* No action for a missing or malformed checkpoint. */ }
  }
  const estimate=current ? projectEstimate(data) : undefined;
  return {
    id: data.id,
    status: current ? 'approved' : 'draft',
    seconds: data.duration,
    ...(estimate!=null?{estimate}:{}),
    ...(result && typeof data.approved?.specification?.prompt==='string'
      ? {originalPrompt:data.approved.specification.prompt.slice(0,80000)} : {}),
    ...(result?.billed?{billed:result.billed}:{}),
    ...(result?{outcome:{...recovery,taskId:result.taskId,phase:result.phase,completed:result.completed,total:result.total,video:result.video}}:{}),
    segmentProgress: await readSegmentProgress(data,{agent:{session:{id:sessionId}}}),
    ...(board?.projectId === data.id && Number.isInteger(board.version) ? {
      storyboard: board.version, storyboardPath: board.path, scriptPath: board.scriptPath,
    } : {}),
  };
}

export async function readWorkbenchProject(root: string, sessionId: string, kind: WorkbenchProjectKind, id: string, config: any) {
  if (!WORKBENCH_PROJECT_ID.test(id)) return null;
  const owner = sessionOwnerFor(sessionId);
  if (kind === 'production') {
    const saved = productionRecord(await readRecord(productionFile(root, id)), id, owner);
    if (!saved || saved.data.filmSource) return null;
    return { film: null, production: await summarizeProduction(root, saved.data, config, sessionId) };
  }

  const file = filmFile(root, owner, id);
  const saved = filmRecord(await readRecord(file), id);
  if (!saved) return null;
  const state = saved.data;
  const task = nextTask(state);
  const artifacts = WORKBENCH_STAGES.flatMap(stage => {
    const artifact = state.artifacts[stage];
    return Number.isInteger(artifact?.revision) ? [{
      stage, revision: artifact.revision, stale: artifact.stale === true,
      approved: state.approvals[stage] === artifact.revision && artifact.stale !== true,
    }] : [];
  });
  const previews = Object.fromEntries(['creative', 'script'].flatMap(stage => {
    const artifact = state.artifacts[stage];
    const content = approvalMaterial(stage, artifact).approval_material?.markdown;
    return content ? [[stage, content]] : [];
  }));
  const shotArtifact = state.artifacts.shots;
  const promptArtifact = state.artifacts.prompts;
  const matchedPrompts = shotArtifact && !shotArtifact.stale && promptArtifact && !promptArtifact.stale &&
    promptArtifact.source_revisions?.shots === shotArtifact.revision;
  const current = state.production;
  let production = null;
  if (current?.source_revision === state.revision && WORKBENCH_PROJECT_ID.test(current?.videoProjectId)) {
    const target = productionRecord(await readRecord(productionFile(root, current.videoProjectId)), current.videoProjectId, owner);
    if (target?.data.filmSource?.path === file) {
      try {
        assertCompiledProduction(target.data, state, current.specification);
        production = await summarizeProduction(root, target.data, config, sessionId, state);
      } catch { /* A partial or mismatched binding is not a current production. */ }
    }
  }

  return {
    film: {
      id, title: state.title, revision: state.revision, seconds: state.duration_ms / 1000,
      ratio: state.project_spec?.aspect_ratio, workType: state.project_spec?.work_type,
      productionId: production?.id || '', action: task.action, stage: task.stage, artifacts,
      tasks: (Array.isArray(state.tasks) ? state.tasks : []).slice(-20).reverse()
        .map(row => ({ key: row.key || row.task_id, stage: row.stage, status: row.status, error: row.error_code })),
    },
    production, previews,
    shots: shotArtifact?.data?.shots,
    prompts: matchedPrompts ? promptArtifact.data?.prompts : undefined,
    assets: state.artifacts.assets?.data,
  };
}

const validSession = (id: unknown): id is string => typeof id === 'string' && id.length > 0 && id.length <= 256;

// Accept only a path re-read from this owner's current catalog. Never launch
// a user-supplied command or rely on shell quoting for filenames.
export function revealCommand(file:string, platform=process.platform) {
  if (platform==='darwin' && /^\/(?!\/)/.test(file)) return ['/usr/bin/open','-R',file];
  if (platform==='win32' && /^[A-Za-z]:[\\/]/.test(file))
    return [path.win32.join(process.env.SystemRoot || 'C:\\Windows','explorer.exe'),'/select,',path.win32.normalize(file)];
  return null;
}

/** Exact Connection routes are dispatched only for the authenticated owner peer. */
export function registerWorkbenchReader(ctx: any, config: any) {
  const fetchRouter = ctx.get?.('connection')?.fetch;
  if (typeof fetchRouter?.register !== 'function') return;
  const root = path.join(dshHome(), DATA_DIR);
  const catalogCache: CatalogCache = new Map();
  return fetchRouter.register({
    path: '/' + WORKBENCH_READ_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request: Request) {
      const headers = { 'Cache-Control': 'no-store' };
      try {
        const body = await request.text();
        if (body.length > 262144) return new Response(null, { status: 413, headers });
        const input = JSON.parse(body);
        if (input?.action==='restoreImage' && validSession(input.sessionId)) {
          const ok=await restoreChatImage(config,input.sessionId,input.taskId,request.signal).catch(()=>false);
          return Response.json({ok},{headers});
        }
        if (['list','chatImages'].includes(input?.action) && Array.isArray(input.sessionIds) && input.sessionIds.length <= 8192 && input.sessionIds.every(validSession)) {
          if (input.action==='chatImages') return Response.json(await listChatImages(input.sessionIds,request.signal),{headers});
          return Response.json(await listWorkbenchProjects(root, input.sessionIds, request.signal, catalogCache), { headers });
        }
        if (input?.action==='reveal' && validSession(input.sessionId) && typeof input.video==='string' &&
            WORKBENCH_PROJECT_ID.test(input.id) && ['film','production'].includes(input.kind)) {
          const rows=await listWorkbenchProjects(root,[input.sessionId],request.signal,catalogCache);
          const row=rows.find(row=>row.id===input.id && row.kind===input.kind);
          const file=[row?.video,...(row?.versions||[])].find(file=>file && file===input.video);
          const command=file && revealCommand(file);
          if (!command) return Response.json({ok:false},{status:404,headers});
          const {spawn}=await import('node:child_process');
          await new Promise<void>((resolve,reject)=>{
            const child=spawn(command[0],command.slice(1),{stdio:'ignore',windowsHide:true,shell:false});
            child.once('error',reject);
            child.once('exit',code=>code===0 || (process.platform==='win32' && code===1)?resolve():reject(Error('reveal')));
          });
          return Response.json({ok:true},{headers});
        }
        if (input?.action === 'read' && validSession(input.sessionId) && typeof input.id === 'string' &&
            WORKBENCH_PROJECT_ID.test(input.id) && ['film', 'production'].includes(input.kind)) {
          const project = await readWorkbenchProject(root, input.sessionId, input.kind, input.id, config);
          return project ? Response.json(project, { headers }) : new Response(null, { status: 404, headers });
        }
        if(input?.action==='feedback'&&validSession(input.sessionId)&&WORKBENCH_PROJECT_ID.test(input.projectId)&&
          typeof input.videoArtifactId==='string'&&input.videoArtifactId.length<=2048&&typeof input.generationTaskId==='string'&&input.generationTaskId.length<=512&&
          ['satisfied','needs_changes','unsatisfied'].includes(input.satisfaction)&&typeof input.userComment==='string'&&input.userComment.length<=4000){
          const project=await readWorkbenchProject(root,input.sessionId,'production',input.projectId,config);
          if(!project?.production)return new Response(null,{status:404,headers});
          let artifactValid=false;
          if(/^(?:\/(?!\/)|[a-z]:[/\\])/i.test(input.videoArtifactId)){
            const info=await lstat(input.videoArtifactId).catch(()=>null);artifactValid=Boolean(info?.isFile()&&/\.(?:mp4|webm|mov|m4v)$/i.test(input.videoArtifactId));
          }else try{const url=new URL(input.videoArtifactId);artifactValid=['https:','http:'].includes(url.protocol)&&!url.username&&!url.password;}catch{}
          if(!artifactValid)return new Response(null,{status:400,headers});
          const allowed=new Set(['INTENT_MISMATCH','STORY_INCOMPLETE','CHARACTER_INCONSISTENCY','PRODUCT_INCONSISTENCY','ACTION_FAILURE','UNNATURAL_PERFORMANCE','CAMERA_FAILURE','LIGHTING_INCONSISTENCY','DIALOGUE_MISSING','DIALOGUE_WRONG','SPEAKER_MISMATCH','PRONUNCIATION_ERROR','LIP_SYNC_ERROR','AUDIO_MISMATCH','PROP_INCONSISTENCY','SCENE_INCONSISTENCY','VISUAL_ARTIFACT','TIMELINE_FAILURE','MODEL_CAPABILITY_LIMITATION']);
          const categories=Array.isArray(input.issueCategories)?input.issueCategories.filter(value=>allowed.has(value)):[];
          const timestamps=[...input.userComment.matchAll(/\b(?:\d{1,2}:)?\d{1,2}:\d{2}\b/g)].map(match=>match[0]).slice(0,20);
          const feedback=createFeedback({projectId:input.projectId,videoArtifactId:input.videoArtifactId,generationTaskId:input.generationTaskId,modelId:typeof input.modelId==='string'?input.modelId:undefined,satisfaction:input.satisfaction,issueCategories:[...new Set([...categories,...classifyFeedbackText(input.userComment)])],issueDescriptions:input.userComment?[input.userComment.slice(0,1000)]:[],timestamps,userComment:input.userComment,preservedRequirements:[],requestedChanges:[],source:'user'});
          return Response.json(await saveFeedback(feedback),{headers});
        }
        return new Response(null, { status: 400, headers });
      } catch {
        return new Response(null, { status: 500, headers });
      }
    },
  });
}
