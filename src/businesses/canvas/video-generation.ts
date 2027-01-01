import { canvasOriginal } from './image-original.js';
import { saveCheckpoint } from '../../shared/utils/checkpoint.js';
import { checkpointWarning } from './checkpoint.js';
import { MAX_VIDEO_SECONDS } from '../../shared/constants/limits.js';
import { fetchActualCost } from '../video-generation/workflow/actual-cost.js';
import { createPlanner } from './ai-planner.js';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { createVersionGuard } from '../../platform/installation/update-policy.js';
import { DATA_DIR, VIDEO_MODEL_OPTIONS } from '../../shared/constants/plugin.js';
import { dshHome } from '../../shared/paths/index.js';
import { resolveAssetWorkspace, findLibraryUpload } from '../media/assets/storage.js';
import { assertConfigured, resolveApiKey, resolveSubmitPath, snapshotConfig } from '../media/providers/connection.js';
import { extractTaskId } from '../media/providers/response.js';
import { guardedSubmit, finishKnownTask, readSubmission, submissionIdentity, submissionRecordId } from '../media/providers/submissions.js';
import { waitForCompletion } from '../media/providers/transport.js';
import { createVideoExports, measureClip, validId } from './video-export.js';
import { buildGenerationBody, buildRequestBody } from '../video-generation/providers/seedance.js';
import { downloadFile } from '../video-generation/media/download.js';
import { ref } from '../../platform/settings/value.js';
import { estimateSegmentCosts } from '../video-generation/tools/video-estimate.js';
import { videoCapabilities } from '../video-generation/providers/capabilities.js';
import { registerCanvasEndpoint } from './endpoint.js';
import { validateVideo } from './video-validation.js';
import type { ImageRef, VideoInput, VideoRun } from './types.js';

type Checkpoint = VideoRun & { identity:string; submission:string };
type Offer = { config:ReturnType<typeof snapshotConfig>; body:Record<string,unknown>; expires:number; bytes:number };
const reply=(value:object,status=200)=>Response.json(value,{status});
const reject=(message:string,status=400)=>reply({message,rejected:true},status);

export function registerCanvasVideos(ctx,config) {
  return registerCanvasEndpoint(ctx,'/metaontic-video/canvas-video',scope=>createCanvasVideoService(scope,config));
}

export function createCanvasVideoService(ctx,liveConfig) {
  const root=path.join(dshHome(),'state',DATA_DIR);
  const dir=path.join(root,'canvas-videos');
  const file=(id:string)=>path.join(dir,id+'.json');
  const offers=new Map<string,Offer>();
  const active=new Set<string>();
  const accepting=new Set<string>();
  const downloads=new Map<string,Promise<string>>();
  function outputFolder() {
    const configured=String(ref(liveConfig,'outputDir','')).trim();
    return configured ? path.resolve(configured) : path.join(dshHome(),DATA_DIR);
  }
  async function sourceClip(id:string) {
    if (!validId(id)) throw Error('invalid id');
    const run:Checkpoint=JSON.parse(await readFile(file(id),'utf8'));
    if (run.state!=='complete' || !run.url || run.id!==id) throw Error('no result');
    return run;
  }
  async function download(id:string) {
    const run=await sourceClip(id);
    const dest=path.join(outputFolder(),'videos','canvas-'+id+'.mp4');
    if ((await stat(dest).catch(()=>null))?.isFile()) return dest;
    return downloadFile(run.url,dest);
  }
  function localClip(id:string) {
    if (!downloads.has(id)) downloads.set(id,download(id).finally(()=>downloads.delete(id)));
    return downloads.get(id)!;
  }
  const planner=createPlanner(ctx,liveConfig);
  const exportVideo=createVideoExports(root,outputFolder,liveConfig,localClip,checkpointWarning(ctx, 'export'));
  const guard=createVersionGuard();
  const expire=()=>{ for (const [id,item] of offers) if (item.expires<=Date.now()) offers.delete(id); };
  const timer=setInterval(expire,30000);
  timer.unref?.();
  const models=()=>[...new Set([snapshotConfig(liveConfig).model,...VIDEO_MODEL_OPTIONS])]
    .filter(model=>videoCapabilities(model).seedance_family);

  async function resolveSource(image:ImageRef) {
    // Only resolve handles issued by the local asset library or a completed canvas run.
    if (typeof image.assetId==='string' && image.assetId && !image.runId) {
      const workspace=await resolveAssetWorkspace(ctx,image.workspace || '');
      const asset=await findLibraryUpload(workspace,image.assetId);
      if (asset?.kind==='image') return asset.localPath;
    } else if (validId(image.runId) && !image.assetId) {
      const record=JSON.parse(await readFile(path.join(root,'canvas-images',image.runId+'.json'),'utf8'));
      if (record.state==='complete' && record.image?.url===image.url && /^https?:\/\//i.test(record.image.url)) {
        return (await canvasOriginal(path.join(root,'canvas-images'),image.runId,record,liveConfig)).file;
      }
    }
    throw Error('invalid reference');
  }

  const save = (run: Checkpoint) => saveCheckpoint(file(run.id), run);

  // A resumed task can only poll. A paid request always needs an unconsumed, confirmed offer.
  async function work(run:Checkpoint, config:Offer['config'], body?:Offer['body']) {
    if (active.has(run.id)) return;
    active.add(run.id);
    try {
      run.state='running';
      delete run.message;
      if (body) {
        const result=await guardedSubmit(config,resolveSubmitPath(config),body,undefined,run.id);
        run.taskId=extractTaskId(result);
      }
      if (!run.taskId) throw Error('missing task id');
      await save(run);
      const result=await waitForCompletion(config,run.taskId,undefined);
      if (result.status==='succeeded' && result.videoUrl && /^https?:\/\//i.test(result.videoUrl)) {
        run.state='complete';
        run.url=result.videoUrl;
        run.completedAt=new Date().toISOString();
      } else if (['failed','cancelled'].includes(result.status)) {
        run.state='failed';
        run.message=result.status==='cancelled' ? '渠道已取消任务。' : '视频生成失败，请核对渠道任务记录和素材。';
      } else throw Error('query interrupted');
      await save(run);
      await finishKnownTask(config,run.taskId).catch(checkpointWarning(ctx, 'submission'));
    } catch (error) {
      const refused=!run.taskId && (error.code==='request_too_large' || (error.status>=400 && error.status<500 && error.status!==408));
      run.state=refused?'failed':'unknown';
      run.message=refused?'视频提交被拒，请检查模型权限、余额或输入素材。'
        :run.taskId?'等待中断，请查询原任务，不会重复提交。':'提交状态待核对，请使用 media_submission 查询记录 '+run.submission;
      await save(run);
    } finally { active.delete(run.id); }
  }

  async function prepare(input:VideoInput) {
    try { validateVideo(input); } catch (error) { return reject(error.message); }
    if (!models().includes(input.model)) return reject('请选择设置中的可用视频模型。');
    const config=Object.freeze({...snapshotConfig(liveConfig),model:input.model});
    try {
      assertConfigured(config,resolveApiKey(config));
      await guard(input.previousId ? 'video_extend' : 'video_generate',{});
    } catch (error) { return reject(error.message,409); }
    const args={prompt:input.prompt.trim(),duration:input.duration,ratio:input.ratio,resolution:input.resolution,
      generateAudio:input.generateAudio,firstFrameUrl:undefined,lastFrameUrl:undefined,referenceImages:[] as string[]};
    try {
      for (const {role,image} of input.images) {
        const source=await resolveSource(image);
        if (role==='first') args.firstFrameUrl=source;
        else if (role==='last') args.lastFrameUrl=source;
        else args.referenceImages.push(source);
      }
    } catch { return reject('图片来源不可用，请重新上传原图或选择工作区素材。'); }
    let source:Checkpoint | undefined;
    let inputSeconds:number | undefined;
    if (input.previousId) {
      try {
        source=await sourceClip(input.previousId);
        if (source.identity!==submissionIdentity(config)) return reject('请切回生成原片时的渠道和密钥，再进行续拍。');
        inputSeconds=await measureClip(await localClip(source.id),config);
        if (inputSeconds + input.duration > MAX_VIDEO_SECONDS) return reject(`原片与续拍合计不能超过${MAX_VIDEO_SECONDS}秒。`);
      } catch { return reject('无法核实原片时长，请检查视频版本、下载地址和 FFprobe。未提交续拍。'); }
    }
    let prepared:Awaited<ReturnType<typeof buildGenerationBody>> | ReturnType<typeof buildRequestBody>;
    let estimate:ReturnType<typeof estimateSegmentCosts>;
    try {
      estimate=estimateSegmentCosts(config,args,[{kind:source?'extend':'generate',seconds:input.duration,inputSeconds}]);
      prepared=source ? buildRequestBody(config,args,source.url) : await buildGenerationBody(config,args,input.duration);
    } catch (error) {
      return reject(error.code==='MODEL_PRICE_UNKNOWN' || /^SEEDANCE_/.test(error.code) ? error.message :
        '视频参数或素材预检失败，请检查提示词、音频、图片格式与 FFmpeg 配置。');
    }
    const content=prepared.body.content;
    const compiledPrompt=Array.isArray(content) && content.find(item=>item.type==='text')?.text;
    if (typeof compiledPrompt!=='string' || !compiledPrompt.trim()) return reject('未取得最终视频提示词，请核对镜头。');
    const bytes=Buffer.byteLength(JSON.stringify(prepared.body));
    expire();
    if (offers.size>=12 || [...offers.values()].reduce((sum,x)=>sum+x.bytes,bytes)>64*1024*1024)
      return reject('待确认素材过大，请减少参考图或稍后再试。',413);
    const id=randomUUID();
    offers.set(id,{config,body:prepared.body,expires:Date.now()+120000,bytes});
    return reply({id,compiledPrompt,inputSeconds,cny:estimate.cny,priceDate:estimate.priceDate,notes:prepared.notes});
  }

  return {
    dispose() { clearInterval(timer); offers.clear(); planner.dispose(); },
    async fetch(request:Request) {
      try {
        const origin=request.headers.get('origin');
        if (request.method!=='POST' || request.headers.get('content-type')?.split(';')[0].trim()!=='application/json' ||
            (origin!=='dsh-app://app' && (request.headers.get('sec-fetch-site')==='cross-site' || origin && origin!==new URL(request.url).origin)))
          return reject('请从工作台打开视频画布。',403);
        const input=await request.json();
        const {id,action}=input;
        if (['plan-info','plan-submit','polish-info','polish-submit'].includes(action)) return await planner.handle(input);
        if (action==='models') return reply({models:models()});
        // Read the local price table only. No media resolution, offers or task submission.
        if(action==='plan-estimate'){
          if(!Array.isArray(input.items)||!input.items.length||input.items.length>100)return reject('预估范围无效。');
          const available=models();
          let cny=0,priceDate='';
          for(const item of input.items){
            if(!item||!available.includes(item.model))return reject('没有匹配的模型价目。');
            const {model,ratio,resolution,duration}=item;
            try{
              validateVideo({model,ratio,resolution,duration,prompt:'预估',generateAudio:false,images:[]});
              const quote=estimateSegmentCosts({...snapshotConfig(liveConfig),model},{ratio,resolution},[{kind:'generate',seconds:duration}]);
              cny+=quote.cny;priceDate=quote.priceDate;
            }catch{return reject('缺少可靠价目。');}
          }
          return reply({cny,priceDate});
        }
        if (action==='prepare') {
          if (ctx.get?.('approval')?.config?.policy==='never') return reject('当前权限策略无法确认视频费用。',403);
          return await prepare(input.config);
        }
        if (!validId(id)) return reject('无效的视频记录。');
        if (action==='export' || action==='export-status') return await exportVideo(action,id,input.clips);
        if (action==='download') {
          try { return reply({localPath:await localClip(id)}); }
          catch { return reject('本地下载未完成，请检查磁盘空间和视频地址，或打开原片。',502); }
        }
        if (action==='cancel') { offers.delete(id); return reply({cancelled:true}); }
        if (action==='submit' && input.confirmed===true) {
          const offer=offers.get(id);
          if (accepting.has(id)) return reply({message:'正在核对原任务。'},409);
          if (!offer || offer.expires<=Date.now()) {
            if (await stat(file(id)).catch(error=>{if (error.code!=='ENOENT') throw error;return null;})) return reply({message:'已提交，请核对原任务。'},409);
            return reject('确认已失效，请重新预估费用。',409);
          }
          offers.delete(id);
          if (ctx.get?.('approval')?.config?.policy==='never') return reject('当前权限策略无法确认视频费用。',403);
          const {config,body}=offer;
          if (submissionIdentity(config)!==submissionIdentity(snapshotConfig(liveConfig))) return reject('连接设置已变化，请重新确认费用。',409);
          accepting.add(id);
          try {
            await mkdir(dir,{recursive:true,mode:0o700});
            const run:Checkpoint={id,state:'running',identity:submissionIdentity(config),submission:submissionRecordId(config,resolveSubmitPath(config),body)};
            await saveCheckpoint(file(id), run, 'create');
            void work(run,config,body).catch(checkpointWarning(ctx, 'video'));
            return reply({id,state:'running'});
          } finally { accepting.delete(id); }
        }
        if(action==='settlement') {
          const run=await sourceClip(id);
          const config=snapshotConfig(liveConfig);
          if(run.identity!==submissionIdentity(config)) return reject('请切回生成时的连接后再查费用。');
          if(run.state!=='complete'||!run.taskId) return reject('视频任务尚未完成。');
          const cost=await fetchActualCost(config,[run.taskId],request.signal);
          return reply({amount:cost?.amount??null,currency:cost?.currency??null,reason:cost?.reason || (cost?'待结算':'直连请查看渠道账单')});
        }
        if (!['resume','status'].includes(action)) return reject('无效操作。');
        if (accepting.has(id)) return reply({id,state:'running'});
        const load=async ():Promise<Checkpoint>=>JSON.parse(await readFile(file(id),'utf8'));
        let run=await load().catch(error=>{ if (error.code!=='ENOENT') throw error; return null; });
        if (!run) return reply({id,state:'unknown',message:'未找到本地记录，请核对渠道提交结果。'});
        if (!active.has(id) && run.state==='running') run=await load();
        if (!active.has(id) && (run.state==='running' || (action==='resume' && run.state==='unknown'))) {
          const config=snapshotConfig(liveConfig);
          if (submissionIdentity(config)!==run.identity) return reply({id,state:'unknown',message:'请恢复原视频连接后再查询。'});
          if (!run.taskId) {
            const record=await readSubmission(run.submission).catch(error=>{if (error.code!=='ENOENT') throw error;return null;});
            if (record?.scope===id && record.identity===run.identity) run.taskId=record.taskId;
            if (!record && !active.has(id)) return reply({id,state:'failed',message:'没有有效的提交记录，请核对后重新确认。'});
          }
          if (run.taskId) void work(run,config).catch(checkpointWarning(ctx, 'video'));
          else return reply({id,state:'unknown',message:'请用 media_submission 核对提交记录 '+run.submission});
        }
        const {taskId,url,completedAt,message}=run;
        return reply({id,state:active.has(id)?'running':run.state,taskId,url,completedAt,message});
      } catch { return reply({message:'视频服务请求未完成，请先查询原任务。'},500); }
    },
  };
}
