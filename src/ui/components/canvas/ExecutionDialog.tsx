import { useEffect, useMemo, useRef, useState } from 'react';
import type { CanvasProject, imageRequest } from '../../../businesses/canvas/canvas-store.js';
import { currentStep, nextAction, planExecution, stepStatus, type Execution } from '../../../businesses/canvas/execution.js';
import type { Job, Offer } from '../../../businesses/canvas/workbench.js';
import { BatchDialog } from './BatchDialog.js';

const states={ready:'待执行',running:'运行中',complete:'已完成',failed:'失败',unknown:'待核对',missing:'记录不匹配'};
const kinds={image:'图片',video:'视频',export:'本地合并'};

export function ExecutionDialog({selectedInitially=false,project,save,request,send,merge,query,close}:{
  selectedInitially?:boolean; project:CanvasProject; save:(run?:Execution)=>boolean; request:typeof imageRequest;
  send:(offer:Offer)=>Promise<boolean>; merge:(node:string,clips:string[])=>Promise<boolean>;
  query:(node:string)=>Promise<void>; close:()=>void;
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [selected,setSelected]=useState(selectedInitially);
  const [updates,setUpdates]=useState(false);
  const [active,setActive]=useState(false);
  const [jobs,setJobs]=useState<Job[]>();
  const [error,setError]=useState('');
  const exporting=useRef(false);
  const run=project.execution;
  const [page,setPage]=useState<number>();
  const nodes=useMemo(()=>new Map(project.nodes.map(n=>[n.id,n])),[project.nodes]);
  const numbers=useMemo(()=>new Map(project.nodes.map((n,i)=>[n.id,i+1])),[project.nodes]);
  let plan=run;
  let problem='';
  let step:Execution['steps'][number] | undefined;
  try {
    plan=run || planExecution(project,selected,updates);
    step=currentStep(project,plan,nodes);
  } catch (e) { problem=e.message; }
  const state=step && stepStatus(project,step);
  const done=plan?.steps.filter(s=>stepStatus(project,s,nodes.get(s.node))==='complete').length || 0;
  const pageSize=40;
  const pages=Math.ceil((plan?.steps.length || 0)/pageSize);
  const visible=Math.min(page ?? Math.floor((step?plan.steps.indexOf(step):0)/pageSize),Math.max(0,pages-1));
  useEffect(()=>{dialog.current?.showModal();},[]);

  useEffect(()=>{
    if (!active || jobs || !run || exporting.current) return;
    if (state==='running') return;
    if (problem || state!=='ready') { setActive(false); return; }
    advance(run);
  },[active,jobs,project,problem,state]);

  function advance(execution:Execution) {
    setError('');
    try {
      const action=nextAction(project,execution);
      if (action.kind==='export') {
        if (exporting.current) return;
        exporting.current=true;
        void merge(action.node,action.clips).then(ok=>{
          if (!ok) {setActive(false);setError('未能保存导出步骤，请检查画布存储。');}
        }).catch(e=>{setActive(false);setError(e.message);}).finally(()=>{exporting.current=false;});
      } else setJobs([action]);
    } catch (e) { setActive(false);setError(e.message); }
  }
  function start() {
    if (!plan || problem) return;
    if (!run && !save(plan)) {setError('无法保存执行计划，未提交任务。');return;}
    setPage(undefined);
    setActive(true);
    if (state==='failed') advance(plan);
  }

  return <dialog ref={dialog} aria-label="工作流执行" className="mov-canvas-media-dialog mov-execution"
    onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();close();}}>
    <header><h2>运行工作流</h2><strong>{done} / {plan?.steps.length || 0}</strong></header>
    {!run && <label><input type="checkbox" checked={selected} onChange={e=>{setSelected(e.target.checked);setUpdates(false);setPage(0);}}/>
      只重做所选节点，并补齐缺失的上游素材</label>}
    {!run && <label><input type="checkbox" checked={updates} onChange={e=>{setUpdates(e.target.checked);setSelected(false);setPage(0);}}/>
      只重做待更新结果及必要的上游依赖</label>}
    <p>{updates?'保留原版本，更新计划内引用当前片段的连线，已固定的其他版本不变。':'默认复用已有图片和视频。'}每次付费生成前确认，本地合并自动进行。</p>
    {!run && plan && <p>需生成 {plan.steps.filter(s=>!s.attempt && s.kind!=='export').length} 项 · 复用 {plan.steps.filter(s=>s.reused).length} 项</p>}
    {pages>1 && <header>
      <button disabled={!visible} onClick={()=>setPage(visible-1)}>上一页</button>
      <button onClick={()=>setPage(undefined)}>跟随进度 · {visible+1}/{pages}</button>
      <button disabled={visible+1===pages} onClick={()=>setPage(visible+1)}>下一页</button>
    </header>}
    <ol>{plan?.steps.slice(visible*pageSize,(visible+1)*pageSize).map(s=>{
      const node=nodes.get(s.node);
      const data=node?.data;
      const status=stepStatus(project,s,node);
      const message=data?.pending?.run?.message || data?.videoPending?.run?.message || data?.exportRun?.message;
      return <li key={s.node} aria-current={step===s?'step':undefined}>
        <strong>{node?.data.title || (node?.type==='video-extend'?'续拍':kinds[s.kind])} · 节点 {numbers.get(s.node) || '已移除'}</strong>
        <span>{s.reused && status==='complete'?'复用':states[status]}</span>
        <small>{(status!=='ready' && status!=='complete' && message) || data?.video?.prompt || data?.config?.prompt || data?.exportRun?.localPath}</small>
      </li>;
    })}</ol>
    {(problem || error) && <p role="alert">{problem || error}</p>}
    {state==='missing' && <p>任务记录已变化，请核对原任务后重新规划。</p>}
    {run && !step && !problem && <p role="status">全部步骤已完成，结果保存在对应节点。</p>}
    <footer>
      <button onClick={close}>{run && step?'暂停并返回画布':'返回画布'}</button>
      {run && !active && <button onClick={()=>{if (save(undefined)) setError('');}}>结束计划</button>}
      {state==='unknown' && step && <button onClick={()=>void query(step.node)}>查询原任务</button>}
      {!problem && step && !active && (state==='ready' || state==='failed' || state==='running') &&
        <button className="mov-canvas-primary" onClick={start}>{state==='failed'?'重试当前步骤':run?'继续执行':'开始执行'}</button>}
    </footer>
    <small>暂停后可重新打开继续执行。结束计划会清除执行进度，保留节点结果。两种操作都不会取消已提交的任务。</small>
    {jobs && <BatchDialog jobs={jobs} request={request} send={async item=>{
      const ok=await send(item);
      if (!ok) setActive(false);
      return ok;
    }} close={submitted=>{setJobs(undefined);if (!submitted) setActive(false);}}/>}
  </dialog>;
}
