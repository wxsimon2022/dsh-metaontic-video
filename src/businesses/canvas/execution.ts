import type { CanvasNode, CanvasProject } from './canvas-store.js';
import { displayedVersion, versionKey } from './types.js';
import { connectedClips, selectedVideo, taskLocked, videoConfig, preflightVideo } from './video-flow.js';
import { revisions } from './revisions.js';
import { generationConfig } from './workflow.js';
import type { Job } from './workbench.js';

export class PlanProblem extends Error {
  readonly node:string;
  constructor(node:string,message:string){super(message);this.node=node;}
}

export interface Step {
  node:string;
  kind:'image'|'video'|'export';
  attempt?:string;
  reused?:boolean;
}
export interface Execution { steps:Step[]; topology:string; refreshEdges?:string[] }
export type Action=Job | {kind:'export';node:string;clips:string[]};

function kind(n:CanvasNode):Step['kind'] | undefined {
  return n.data.config?'image':n.data.video?'video':n.type==='video-merge'?'export':undefined;
}

function topology(project:CanvasProject,steps:Step[],nodes:Map<string,CanvasNode>) {
  const ids=new Set(steps.map(s=>s.node));
  return JSON.stringify([
    steps.map(s=>nodes.get(s.node)?.type),
    project.edges.filter(e=>ids.has(e.target)).map(e=>[e.id,e.source,e.target,e.targetHandle]),
  ]);
}

export function planExecution(project:CanvasProject,selectedOnly=false,updatesOnly=false,continueSelection=false,refresh?:ReadonlySet<string>):Execution {
  const updates=updatesOnly ? revisions(project) : undefined;
  if (updates && !updates.size) throw Error('没有待更新的结果。');
  const nodes=new Map(project.nodes.map(n=>[n.id,n]));
  const targets=project.nodes.filter(n=>kind(n) && (updates ? updates.has(n.id) : !selectedOnly || n.selected));
  if (!targets.length) throw Error('请先添加或选中生成、续拍或合并节点。');
  const forced=new Set((selectedOnly && !continueSelection) || updatesOnly ? targets.map(n=>n.id):[]);
  for(const id of refresh || [])forced.add(id);
  const steps:Step[]=[];
  const visiting=new Set<string>();
  const done=new Set<string>();
  const inputs=new Map<string,CanvasProject['edges']>();
  for (const edge of project.edges) {
    if (!inputs.has(edge.target)) inputs.set(edge.target,[]);
    inputs.get(edge.target)!.push(edge);
  }
  // Explicit postorder traversal preserves cut order even on very deep chains.
  const stack:{node:CanvasNode;finish?:Step}[]=targets.map(node=>({node})).reverse();
  while (stack.length) {
    const {node,finish}=stack.pop()!;
    const {id,data}=node;
    if (finish) {
      steps.push(finish);
      done.add(id);
      visiting.delete(id);
      continue;
    }
    const type=kind(node);
    if (!type || done.has(id)) continue;
    if (visiting.has(id)) throw new PlanProblem(id,'工作流存在循环依赖，请检查连线。');
    visiting.add(id);
    const pending=data.pending || data.videoPending || data.exportRun;
    const image=displayedVersion(data);
    const cached=image?versionKey(image):selectedVideo(node)?.id;
    const step:Step={node:id,kind:type};
    stack.push({node,finish:step});
    if (pending && taskLocked(data)) step.attempt=pending.id;
    else if (cached && !forced.has(id)) { step.attempt=cached;step.reused=true; }
    else {
      const incoming=inputs.get(id) || [];
      if (type==='export') {
        const count=incoming.filter(e=>e.targetHandle==='clip').length;
        if (count<2 || count>30) throw new PlanProblem(id,'合并节点需要连接 2–30 段视频。');
      }
      if (node.type==='video-extend' && !incoming.some(e=>e.targetHandle==='previous')) throw new PlanProblem(id,'续拍节点缺少原片连线。');
      for (let i=incoming.length-1;i>=0;i--) {
        const source=nodes.get(incoming[i].source);
        if (!source) throw new PlanProblem(id,'找不到上游节点，请检查连线。');
        stack.push({node:source});
      }
    }
  }
  // Catch incomplete downstream descriptions before the first upstream charge.
  const scheduled=new Set(steps.filter(s=>!s.reused).map(s=>s.node));
  for (const step of steps) {
    if (step.attempt || step.kind==='export') continue;
    const node=nodes.get(step.node)!;
    const settings=node.data.video || node.data.config;
    const shared=inputs.get(node.id)?.find(e=>e.targetHandle==='prompt');
    const prompt=[shared && nodes.get(shared.source)?.data.text?.trim(),settings?.prompt?.trim()].filter(Boolean).join('\n\n');
    if (!settings?.model || !prompt || prompt.length>5000)
      throw new PlanProblem(node.id,'请检查节点 '+(project.nodes.indexOf(node)+1)+' 的模型和描述（1–5000 字）。');
    try {
      if (node.data.config) generationConfig(project,node.id);
      else preflightVideo(project,node.id,scheduled);
    } catch(error) { throw new PlanProblem(node.id,error.message); }
  }
  // Reuse the visible export only when every cut and its order are unchanged.
  const rendered=new Set(steps.filter(s=>s.kind==='video' && !s.reused).map(s=>s.node));
  for(const step of steps) {
    if(step.kind!=='export' || step.attempt || forced.has(step.node))continue;
    const output=nodes.get(step.node)?.data.exports?.[0];
    if(output?.state!=='complete' || !output.localPath)continue;
    const clips=connectedClips(project,step.node);
    if(clips.length===output.clips?.length && clips.every(({edge,clip},i)=>clip && !rendered.has(edge.source) && clip.id===output.clips[i])){
      step.attempt=output.id;step.reused=true;
    }
  }
  const plan:Execution={steps,topology:topology(project,steps,nodes)};
  if (updates || refresh) {
    const changing=updates || new Set(steps.filter(s=>!s.reused).map(s=>s.node));
    // Follow only cuts that referenced the adopted clip when the user approved the update.
    plan.refreshEdges=project.edges.filter(e=>changing.has(e.target) && changing.has(e.source) &&
      e.sourceHandle==='video' && (!e.data?.clipId || e.data.clipId===selectedVideo(nodes.get(e.source))?.id)).map(e=>e.id);
  }
  return plan;
}

export function stepStatus(project:CanvasProject,step:Step,node=project.nodes.find(n=>n.id===step.node)) {
  const data=node?.data;
  if (!data) return 'missing';
  const id=step.attempt;
  if (!id) return taskLocked(data)?'missing':'ready';
  if (data.results?.some(r=>versionKey(r)===id) || data.clips?.some(c=>c.id===id) ||
      data.exports?.some(r=>r.id===id && r.state==='complete')) return 'complete';
  const pending=data.pending || data.videoPending;
  if (pending?.id===id) return pending.run?.state==='complete'?'missing':pending.run?.state || 'running';
  if (data.exportRun?.id===id) return data.exportRun.state;
  return 'missing';
}

export function currentStep(project:CanvasProject,run:Execution,nodes=new Map(project.nodes.map(n=>[n.id,n]))) {
  if (topology(project,run.steps,nodes)!==run.topology) throw Error('节点或连线已变化，请结束当前计划后重新规划。');
  return run.steps.find(step=>stepStatus(project,step,nodes.get(step.node))!=='complete');
}

// Resolve against exact completed attempts without mutating manual version selections or pinned cuts.
export function nextAction(project:CanvasProject,run:Execution):Action {
  const step=currentStep(project,run);
  if (!step || !['ready','failed'].includes(stepStatus(project,step))) throw Error('当前步骤不可提交，请先核对任务。');
  const byId=new Map(run.steps.map(s=>[s.node,s]));
  const snapshot:CanvasProject={...project,
    nodes:project.nodes.map(n=>{
      const source=byId.get(n.id);
      return source?.kind==='image' && source.attempt ?
        {...n,data:{...n.data,displayVersion:source.attempt}} : n;
    }),
    edges:project.edges.map(e=>{
      const source=byId.get(e.source);
      if (run.refreshEdges && e.data?.clipId && !run.refreshEdges.includes(e.id)) return e;
      if (e.target!==step.node || source?.kind!=='video' || (source.reused && e.data?.clipId)) return e;
      return {...e,data:{...e.data,clipId:source.attempt}};
    }),
  };
  const {node,kind}=step;
  if (kind==='export') {
    const clips=connectedClips(snapshot,node).map(({clip})=>{
      if (!clip) throw Error('缺少合并片段，请检查视频版本。');
      return clip.id;
    });
    return {node,kind,clips};
  }
  if (kind==='video') return {node,kind,config:videoConfig(snapshot,node)};
  const edge=snapshot.edges.find(e=>e.target===node && e.targetHandle==='reference');
  const upstream=edge && snapshot.nodes.find(n=>n.id===edge.source)?.data;
  const reference=upstream && (upstream.asset || displayedVersion(upstream)?.image);
  if (edge && !reference) throw Error('未取得上游参考图。');
  // Number cast references only after resolving the actual upstream attempt.
  const config=generationConfig(snapshot,node,reference);
  if (!config?.prompt.trim() || !config.model) throw Error('请填写图片描述并选择模型。');
  return {node,kind,config};
}

export function recordAttempt(project:CanvasProject,node:string,id:string):Execution {
  const run=project.execution;
  const step=run && currentStep(project,run);
  if (!step || step.node!==node || !['ready','failed'].includes(stepStatus(project,step))) throw Error('工作流步骤已变化。');
  return {...run,steps:run.steps.map(s=>s===step?{...s,attempt:id}:s)};
}

// Summarize the actual plan, excluding cached outputs and existing submissions.
export function executionSummary(project:CanvasProject,plan:Execution){
  const nodes=new Map(project.nodes.map(n=>[n.id,n]));
  const totals={images:0,videos:0,seconds:0,merges:0,reused:0,resuming:0,untouched:0,
    quotes:[] as {model:string;ratio:string;resolution:string;duration:number}[]};
  const seen=new Set<string>();
  for(const step of plan.steps){
    seen.add(step.node);
    if(step.reused){totals.reused++;continue;}
    if(step.attempt){totals.resuming++;continue;}
    if(step.kind==='image')totals.images++;
    if(step.kind==='export')totals.merges++;
    if(step.kind==='video'){
      const node=nodes.get(step.node);
      if(!node?.data.video)continue;
      const {model,resolution,ratio,duration}=node.data.video;
      totals.videos++;
      totals.seconds+=duration;
      // Extensions require a verified input duration from the original clip.
      if(node.type==='video-generation')totals.quotes.push({model,resolution,ratio,duration});
    }
  }
  totals.untouched=project.nodes.filter(n=>!seen.has(n.id)&&kind(n)&&
    (n.data.results?.length||n.data.clips?.length||n.data.exports?.length)).length;
  return totals;
}
