import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const { outputFiles } = await build({
  stdin: { contents: "export * from './src/app/workbench/project-reader.ts';export {approvedPlanReference,productionFingerprint} from './src/businesses/video-generation/workflow/project.ts';export {recordOutcome} from './src/businesses/video-generation/workflow/studio-outcome.ts';", resolveDir: process.cwd() },
  bundle: true, platform: 'node', format: 'esm', write: false,
});
const { approvedPlanReference, productionFingerprint, recordOutcome, listWorkbenchProjects, readWorkbenchProject, registerWorkbenchReader } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
const ownerOf = id => createHash('sha256').update(id).digest('hex');
async function writeRecord(root, parts, data) {
  const file = path.join(root, ...parts);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(data));
  return file;
}

test('workbench reads distinct saved projects from one visible session without chat history', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), '工作台 project '));
  t.after(() => rm(root, { recursive: true, force: true }));
  const sessionId = 'original-session';
  const owner = ownerOf(sessionId);
  const ids = [randomUUID(), randomUUID()];
  for (const [index, id] of ids.entries()) {
    await writeRecord(root, ['film-projects', owner, id, 'project.json'], {
      project_id: id, ...(index ? {canvasEligible:true} : {}), title: '项目 ' + index, revision: 2, duration_ms: 15000, status: 'STOPPED',
      project_spec: { work_type: 'DRAMA', references: ['创作方向', '/tmp/reference.png'] },
      artifacts: {
        script: { revision: 2, data: { screenplay: '已保存的剧本 ' + index } },
      },
      approvals: { script: 2 },
    });
  }
  const standalone = randomUUID();
  await writeRecord(root, ['projects', standalone + '.json'], { version: 1, owner, id: standalone, canvasEligible:true, duration: 15 });
  const orphan = randomUUID();
  await writeRecord(root, ['projects', orphan + '.json'], { version: 1, owner, id: orphan, filmSource: { revision: 0 } });
  const rows = await listWorkbenchProjects(root, [sessionId]);
  assert.deepEqual(new Set(rows.map(row => row.id)), new Set([...ids, standalone]));
  assert.deepEqual(new Set(rows.filter(row=>row.canvasEligible).map(row=>row.id)),new Set([ids[1],standalone]));
  assert.equal(rows.find(row => row.id === ids[0]).workType, 'DRAMA');
  assert.equal(rows.find(row => row.id === ids[0]).cover, '/tmp/reference.png');
  assert.equal(rows.find(row => row.id === ids[0]).status, 'stopped');
  assert.equal(rows.find(row => row.id === standalone).workType, undefined);
  assert.deepEqual(await listWorkbenchProjects(root, ['another-session']), []);
  const project = await readWorkbenchProject(root, sessionId, 'film', ids[0], {});
  assert.equal(project.film.id, ids[0]);
  assert.equal(project.film.artifacts[0].approved, true);
  assert.match(project.previews.script, /已保存的剧本 0/);
  assert.equal(await readWorkbenchProject(root, 'another-session', 'production', standalone, {}), null);
  assert.equal(await readWorkbenchProject(root, sessionId, 'production', orphan, {}), null);
});

test('catalog caches summaries, refreshes changed records and still checks session visibility', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), '工作台 cache '));
  t.after(() => rm(root, { recursive: true, force: true }));
  const id = randomUUID();
  const parts = ['film-projects', ownerOf('original'), id, 'project.json'];
  const project = { project_id: id, title: 'original', revision: 1, artifacts: {}, approvals: {} };
  const file = await writeRecord(root, parts, project);
  const cache = new Map();
  const list = (sessions = ['original']) => listWorkbenchProjects(root, sessions, undefined, cache);
  assert.equal((await list())[0].title, 'original');
  const recorded = cache.get(file);
  assert.equal((await list())[0].title, 'original');
  assert.equal(cache.get(file), recorded);
  assert.deepEqual(await list(['other']), []);
  await writeRecord(root, parts, { ...project, title: 'changed title', revision: 2 });
  assert.equal((await list())[0].title, 'changed title');
  assert.notEqual(cache.get(file), recorded);
  await rm(file);
  assert.deepEqual(await list(), []);
  assert.equal(cache.has(file), false);
});

test('工作台在没有会话历史时从同项目断点恢复待确认片段', async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'工作台 暂停记录 '));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const sessionId='segment-owner';
  const owner=ownerOf(sessionId);
  const id=randomUUID();
  const resume=path.join(root,'完成的片段');
  await writeRecord(root,['projects',id+'.json'],{version:1,owner,id,duration:30,segmentResume:resume});
  const state={version:1,plugin:'metaontic-video',toolName:'video_generate',options:{projectId:id},
    done:1,plan:[{kind:'generate',seconds:15},{kind:'extend',seconds:15}],
    steps:[{index:1,kind:'generate',taskId:'local-task',videoUrl:'https://example.invalid/1.mp4'}]};
  const file=await writeRecord(resume,['paused-plan.json'],state);
  await writeFile(path.join(resume,'01-generate.mp4'),'test fixture');
  const read=()=>readWorkbenchProject(root,sessionId,'production',id,{});
  const first=(await read()).production.segmentProgress;
  assert.equal(first.phase,'segment_review');
  assert.equal(first.completed,1);
  assert.equal(first.remaining,15);
  assert.equal(first.media[0].localPath,path.join(resume,'01-generate.mp4'));
  assert.equal(await readWorkbenchProject(root,'unknown-session','production',id,{}),null);
  await writeRecord(resume,['segment-review.json'],{version:1,owner,approved:true,key:'1:local-task'});
  assert.equal((await read()).production.segmentProgress.phase,'segment_approved');
  await writeFile(file,JSON.stringify({...state,options:{projectId:randomUUID()}}));
  assert.equal((await read()).production.segmentProgress,null);
  await writeFile(file,JSON.stringify({...state,pendingTask:{taskId:'working',index:2}}));
  assert.equal((await read()).production.segmentProgress,null);
});

test('workbench saves the full supported feedback comment through the host route', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'mov-feedback-route-'));
  const original = process.env.DSH_HOME;
  process.env.DSH_HOME = root;
  t.after(async () => {
    if (original === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = original;
    await rm(root, { recursive:true, force:true });
  });
  const sessionId = 'feedback-session';
  const projectId = randomUUID();
  await writeRecord(root, ['metaontic-video','projects',projectId+'.json'], {
    version:1, owner:ownerOf(sessionId), id:projectId, duration:30,
  });
  const route = registerWorkbenchReader({
    get:() => ({fetch:{register: handler => handler}}),
  }, {});
  const comment = '字'.repeat(4000);
  const response = await route.fetch(new Request('http://localhost/workbench',{
    method:'POST',body:JSON.stringify({action:'feedback',sessionId,projectId,
      videoArtifactId:'https://example.invalid/clip.mp4',generationTaskId:'task',
      satisfaction:'needs_changes',userComment:comment}),
  }));
  assert.equal(response.status,200);
  const saved = await response.json();
  assert.equal(saved.userComment,comment);
  assert.equal(saved.issueDescriptions[0].length,1000);
});

test('workbench shows current approved estimates and billed segments without leaking a stale recovery target', async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'workbench-cost-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const id=randomUUID(), session='owner', name='video_generate';
  const config={model:'doubao-seedance-2-0-fast',connectionMode:'metaontic'};
  const scriptPath=path.join(root,'script.md');
  await writeFile(scriptPath,'approved');
  const specification={projectId:id,prompt:'清晨的湖面',duration:15,resolution:'720p',ratio:'16:9'};
  const project={version:1,id,owner:ownerOf(session),duration:15,
    planning:{model:config.model,resolution:'720p',ratio:'16:9',steps:[{kind:'generate',seconds:15}]},
    approved:{name,scriptPath,scriptHash:ownerOf('approved'),specification,
      fingerprint:productionFingerprint(config,name,specification)}};
  await writeRecord(root,['projects',id+'.json'],project);
  const videoPath=path.join(root,'clip.mp4');
  await writeFile(videoPath,'content');
  await recordOutcome(root,project,approvedPlanReference(project),{status:'succeeded',videoPath,
    segments:[{index:1,status:'succeeded',taskId:'task',localPath:videoPath}],
    actualCost:{source:'relay_settlement',currency:'CNY',tasks:[{taskId:'task',status:'settled',quota:123,amount:1.25}]}});
  const read=async()=> (await readWorkbenchProject(root,session,'production',id,config)).production;
  const result=await read();
  assert.ok(result.estimate>0);
  assert.equal(result.billed.cny,1.25);
  assert.equal(result.outcome.video,videoPath);
  assert.equal(result.originalPrompt,specification.prompt);
  await writeFile(scriptPath,'modified');
  const stale=await read();
  assert.equal(stale.billed,undefined);
  assert.equal(stale.estimate,undefined);
  assert.equal(stale.outcome,undefined);
  assert.equal(stale.originalPrompt,undefined);
});

test('reveal rejects an arbitrary client-supplied local path',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'reveal-'));
  const old=process.env.DSH_HOME;
  process.env.DSH_HOME=dir;
  t.after(async()=>{if(old===undefined)delete process.env.DSH_HOME;else process.env.DSH_HOME=old;await rm(dir,{recursive:true,force:true});});
  const file=path.join(dir,'other.mp4');
  await writeFile(file,'private');
  const route=registerWorkbenchReader({get:()=>({fetch:{register:x=>x}})},{});
  const response=await route.fetch(new Request('http://localhost/workbench',{method:'POST',body:JSON.stringify({
    action:'reveal',sessionId:'other',id:randomUUID(),kind:'production',video:file,
  })}));
  assert.equal(response.status,404);
});
