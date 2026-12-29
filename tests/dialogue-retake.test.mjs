import './no-network-analytics.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { api } from './module-test-api.mjs';
const execFileAsync=promisify(execFile);

test('实测时间线区分增量和累计，扣除接缝裁剪，边界不明不得猜测',()=>{
  const plan=[{kind:'generate',seconds:15},{kind:'extend',seconds:15},{kind:'extend',seconds:6}];
  const spans=(lengths,duration,cuts=[])=>api.measuredSpans(plan,lengths,cuts,duration);
  assert.deepEqual(spans([15,30,36],36).map(s=>s.end),[15,30,36]);
  assert.deepEqual(spans([15,15,6],35.5,[{index:1,tailSeconds:.25},{index:2,seconds:.25}]).map(s=>s.end),[14.75,29.5,35.5]);
  assert.deepEqual(spans([15,15,6],35),[]);
  assert.deepEqual(spans([15,undefined,6],36),[]);
  assert.deepEqual(spans([15,30,6],35.75,[{index:2,seconds:.25}]),[]);
});

test('对话补拍只替换中段，保留前后画面、声音、原片和审片选择',async t=>{
  for(const bin of ['ffmpeg','ffprobe']) {
    try {await execFileAsync(bin,['-version']);}
    catch(e){if(e.code==='ENOENT')return t.skip(bin+' unavailable');throw e;}
  }
  const root=await mkdtemp(path.join(os.tmpdir(),'补拍 test '));
  const old=process.env.DSH_HOME;
  process.env.DSH_HOME=root;
  t.after(async()=>{if(old===undefined)delete process.env.DSH_HOME;else process.env.DSH_HOME=old;await rm(root,{recursive:true,force:true});});
  const config={connectionMode:'metaontic',model:'doubao-seedance-2-0-mini-260615'};
  const exec={agent:{session:{id:'owner',header:{cwd:root}}}};
  let allow=false,asks=0;
  const service={async ask({questions:[q]}){
    asks++;
    assert.equal(q.id,'retake_review');
    return {answers:[{id:q.id,selected:[q.options[allow?1:0].label]}]};
  }};
  const tool=api.projectTool(config,{get:k=>k==='userQuestions'?service:undefined},{},{},{});
  const call=args=>tool.execute(args,exec);
  async function deliver(id,colors) {
    const videoPath=path.join(root,id+'.mp4');
    const filter=colors.map((color,i)=>'color='+color+':s=160x90:r=12:d=15[c'+i+']').join(';')+';'+
      colors.map((_,i)=>'[c'+i+']').join('')+'concat=n='+colors.length+':v=1:a=0';
    await execFileAsync('ffmpeg',['-v','error','-f','lavfi','-i',filter,'-f','lavfi','-i','sine=frequency=400:duration='+colors.length*15,'-c:v','mpeg4','-c:a','aac',videoPath]);
    const data=await api.readProject(id,exec);
    const scriptPath=path.join(root,id+'.md');
    await writeFile(scriptPath,'分镜'+id);
    const scriptHash=await api.scriptDigest(scriptPath);
    data.storyboard={scriptPath,scriptHash,projectId:id,path:scriptPath,imageHash:scriptHash};
    const specification={prompt:'瓜田',duration:data.duration,segmentSeconds:15,segmentPrompts:colors,ratio:'16:9',resolution:'480p'};
    data.approved={name:'video_generate',scriptPath,scriptHash,specification,reviewedAt:'1',
      fingerprint:api.productionFingerprint(config,'video_generate',specification)};
    await api.writeProject(data);
    await api.recordOutcome(path.join(root,'metaontic-video'),data,api.approvedPlanReference(data),{status:'succeeded',merged:true,videoPath,
      segments:colors.map(()=>({status:'succeeded',durationSeconds:15}))});
    return videoPath;
  }
  const {projectId}=await call({action:'prepare',subjectType:'scenery',duration:45,segmentSeconds:15,ratio:'16:9',resolution:'480p'});
  const original=await deliver(projectId,['red','black','blue']);
  const hash=await api.scriptDigest(original);
  const study=await call({action:'inspect_reference',referencePath:original});
  assert.equal(study.cells.length,6);
  assert.equal(study.status,'reference_study');
  assert.ok(study.sampledSeconds>44);
  await assert.rejects(()=>call({action:'inspect_reference',referencePath:'https://example.invalid/demo.mp4'}),/本地/);
  const review=await call({action:'inspect_film',projectId});
  assert.deepEqual(review.visualReview.cells.map(c=>c.segment),[1,1,2,2,3,3]);
  assert.equal(review.visualReview.cells[2].expectedExcerpt,"black");
  assert.equal(review.visualReview.status,"pending_visual_check");
  assert.ok(review.quality.findings.some(f=>f.issue.includes('黑')&&f.segments.includes(2)));
  const draft=await call({action:'plan_retake',projectId,segmentIndex:2,feedback:'运镜太快，改成缓推'});
  assert.equal(draft.originalPrompt,'black');
  assert.match(draft.prepareDraft.idea,/缓推/);
  await assert.rejects(()=>call({...draft.prepareDraft,sourcePlan:'wrong'}),/版本/);
  await assert.rejects(()=>tool.execute(draft.prepareDraft,{agent:{session:{id:'other'}}}),{code:'INVALID_PROJECT_ID'});
  const child=await call({...draft.prepareDraft,idea:'缓推'});
  assert.notEqual(child.projectId,projectId);
  assert.equal(child.planning.steps.length,1);
  await assert.rejects(()=>call({action:'prepare',projectId:child.projectId,duration:30}),/原段规格/);
  await deliver(child.projectId,['lime']);
  const compose=()=>call({action:'compose_retake',projectId:child.projectId});
  assert.equal((await compose()).status,'paused');
  allow=true;
  const result=await compose();
  assert.equal(result.status,'retake_composed');
  assert.equal((await compose()).videoPath,result.videoPath);
  assert.equal((await call({action:'status',projectId:child.projectId})).retake.videoPath,result.videoPath);
  assert.equal(asks,2);
  assert.equal(await api.scriptDigest(original),hash);
  for(const [i,at] of [5,22,36].entries()){
    const {stdout}=await execFileAsync('ffmpeg',['-v','error','-ss',String(at),'-i',result.videoPath,'-frames:v','1','-vf','scale=1:1','-pix_fmt','rgb24','-f','rawvideo','-'],{encoding:'buffer'});
    assert.ok(stdout[i]>200 && [...stdout].filter(c=>c>100).length===1);
  }
  await writeFile(original,'changed');
  await assert.rejects(compose);
});
