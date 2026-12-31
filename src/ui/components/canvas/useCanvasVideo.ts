import { pollingIds, pollingNode, sameRun, startPolling } from './task-polling.js';
import { canvasId } from '../../../businesses/canvas/canvas-id.js';
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { videoRequest, type CanvasProject } from '../../../businesses/canvas/canvas-store.js';
import { videoConfig, applyVideoRun, taskLocked } from '../../../businesses/canvas/video-flow.js';
import type { CanvasNodeData, VideoInput, VideoRun, ExportRun } from '../../../businesses/canvas/types.js';

export interface VideoOffer {
  compiledPrompt?:string; inputSeconds?:number; id:string; node:string; config:VideoInput; cny:number; priceDate:string; notes:string[];
}

export function useCanvasVideo(current:MutableRefObject<CanvasProject>,
  patch:(id:string,fields:Partial<CanvasNodeData>,attempt?:string,workflowId?:string)=>boolean, report:(error:string)=>void,
  request=videoRequest) {
  const [models,setModels]=useState<string[]>([]);
  const [offer,setOffer]=useState<VideoOffer>();
  const [preparing,setPreparing]=useState('');
  const busy=useRef(new Set<string>());
  const opening=useRef(false);
  const mounted=useRef(false);
  const find=(id:string)=>pollingNode(current.current.nodes, id)?.data;
  function apply(node:string,run:VideoRun) {
    const data=find(node);
    if (!data || data.videoPending?.id!==run.id || sameRun(data.videoPending.run,run)) return;
    patch(node,applyVideoRun(data,run));
  }
  async function query(node:string, resume=false) {
    const pending=find(node)?.videoPending;
    if (!pending || busy.current.has(pending.id)) return;
    busy.current.add(pending.id);
    try {
      const run=await request(resume?'resume':'status',{id:pending.id});
      if (mounted.current) apply(node,run);
    } catch {
      if (!resume && (!pending.run || pending.run.state === 'running')) {
        if (mounted.current) apply(node,{...pending.run,id:pending.id,state:'running',message:'暂时无法查询，正在继续核对原视频任务。'});
        return;
      }
      if (mounted.current) apply(node,{...pending.run,id:pending.id,state:'unknown',message:'查询中断，请查原任务。'});
    } finally { busy.current.delete(pending.id); }
  }
  async function exportClips(node:string, clips?:string[],workflow=false):Promise<boolean> {
    const id=clips ? canvasId() : find(node)?.exportRun?.id;
    if (!id || busy.current.has(id)) return false;
    if (clips) {
      const data=find(node);
      if (!data || taskLocked(data) || !patch(node,{exportRun:{id,clips,state:'running',message:'正在准备导出…'}},undefined,workflow?id:undefined)) return false;
    }
    busy.current.add(id);
    try {
      const run:ExportRun=await request(clips?'export':'export-status',{id,clips});
      const data=find(node);
      if (!mounted.current || data?.exportRun?.id!==id || run.id!==id) return false;
      if (run.state==='complete') {
        patch(node,{exportRun:run,exports:[run,...(data.exports||[]).filter(v=>v.id!==id)]});
      } else if (data.exportRun.message!==run.message || data.exportRun.state!==run.state) {
        patch(node,{exportRun:run});
      }
    } catch (error) {
      const run=find(node)?.exportRun;
      if (!mounted.current || run?.id!==id) return false;
      if (error.rejected) patch(node,{exportRun:{...run,state:'failed',message:error.message}});
      else report('暂时无法核对导出进度，画布会继续查询。');
    } finally { busy.current.delete(id); }
    return true;
  }
  useEffect(()=>{
    mounted.current=true;
    return ()=>{ mounted.current=false; };
  },[]);
  const nodes = current.current.nodes;
  const videoIds = useMemo(() => pollingIds(nodes, 'video'), [nodes]);
  useEffect(() => startPolling(videoIds, 3500, id => {
    const data = find(id);
    if (data?.exportRun?.state === 'running') void exportClips(id);
    const pending = data?.videoPending;
    if (pending && (!pending.run || pending.run.state === 'running')) void query(id);
  }), [request, JSON.stringify(videoIds)]);
  async function reload() {
    try {
      const response=await request('models');
      if (mounted.current) setModels(response.models || []);
    } catch { if (mounted.current) report('视频模型读取失败，请检查插件设置并重试。'); }
  }
  const hasVideo=current.current.nodes.some(n=>n.data.video);
  useEffect(()=>{ if (hasVideo) void reload(); },[request,hasVideo]);
  useEffect(()=>{
    if (models.length) for (const node of current.current.nodes) {
      if (node.data.video && !node.data.video.model) patch(node.id,{video:{...node.data.video,model:models[0]}});
    }
  },[models,hasVideo]);
  async function prepare(node:string) {
    const data=find(node);
    if (opening.current || offer || !data || taskLocked(data)) return;
    opening.current=true;
    setPreparing(node);
    report('');
    try {
      const config=videoConfig(current.current,node);
      const result=await request('prepare',{config});
      if (mounted.current && find(node)) setOffer({...result,node,config});
    } catch (error) { if (mounted.current) report(error.message); }
    finally { opening.current=false; if (mounted.current) setPreparing(''); }
  }
  function cancel() {
    if (offer) void request('cancel',{id:offer.id}).catch(()=>{});
    setOffer(undefined);
  }
  async function submitPrepared(approved:Pick<VideoOffer,'id'|'node'|'config'> & {cny?:number}=offer,workflow=false) {
    if (!approved || busy.current.has(approved.id)) return false;
    const {id,node,config}=approved;
    const data=find(node);
    if (!data || taskLocked(data) || data.clips?.some(clip=>clip.id===id)) return;
    if (!workflow) {
      try {
        if(JSON.stringify(videoConfig(current.current,node))!==JSON.stringify(config)) {
          report('预检后镜头参数已变化，请重新确认费用。');cancel();return false;
        }
      } catch(error) {report(error.message);cancel();return false;}
    }
    // Persist the recovery handle before any paid request can leave the browser.
    if (!patch(node,{videoPending:{id,config,estimateCny:approved.cny}},undefined,workflow?id:undefined)) { cancel(); return; }
    busy.current.add(id);
    setOffer(undefined);
    try { await request('submit',{id,confirmed:true}); return true; }
    catch (error) {
      if (mounted.current && error.rejected) apply(node,{id,state:'failed',message:error.message});
      else if (mounted.current) report('提交回执未收到，正在核对原视频任务。');
    } finally { busy.current.delete(id); }
  }
  async function download(id:string) {
    const result=await request('download',{id});
    return result.localPath as string;
  }
  return {models,offer,preparing,reload,prepare,submit:()=>submitPrepared(),submitPrepared,cancel,query,download,exportClips};
}
