import {videoRequest} from '../../../businesses/canvas/canvas-store.js';
import {shotNumbers,shotTitle} from '../../../businesses/canvas/shot-guide.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CanvasProject, imageRequest } from '../../../businesses/canvas/canvas-store.js';
import { executionSummary,PlanProblem,currentStep, nextAction, planExecution, stepStatus, type Execution } from '../../../businesses/canvas/execution.js';
import type { Job, Offer } from '../../../businesses/canvas/workbench.js';
import { revisions } from '../../../businesses/canvas/revisions.js';
import { CanvasIcon } from './CanvasIcon.js';
import { BatchDialog } from './BatchDialog.js';

const states={ready:'待执行',running:'运行中',complete:'已完成',failed:'失败',unknown:'待核对',missing:'记录不匹配'};
const kinds={image:'图片',video:'视频',export:'本地合并'};

function PlanSummary({summary}: {summary:ReturnType<typeof executionSummary>}){
  const {images,videos,merges,reused,seconds,untouched,resuming,quotes}=summary;
  const key=JSON.stringify(quotes);
  const [price,setPrice]=useState<{key:string;label:string}>();
  useEffect(()=>{
    if(key==='[]')return;
    let live=true;
    const timer=setTimeout(()=>{
      videoRequest('plan-estimate',{items:JSON.parse(key)}).then(value=>{
        if(!Number.isFinite(value.cny))throw Error();
        if(live)setPrice({key,label:'预估 ¥'+value.cny.toFixed(2)+'（价目 '+value.priceDate+'）'});
      }).catch(()=>{if(live)setPrice({key,label:'费用在逐段预检时确认'});});
    },120);
    return ()=>{live=false;clearTimeout(timer);};
  },[key]);
  return <section className="mov-plan-summary">
    <div className="mov-run-stats">
      <strong>{images+videos?'需生成 '+(images+videos)+' 项':merges?'仅本地合并':resuming?'继续已有任务':'无需新生成'}</strong>
      {!!images&&<span>{images} 张图片</span>}
      {!!videos&&<span>{videos} 段视频 · {seconds} 秒</span>}
      {!!merges&&<span>本地合并 {merges} 项</span>}
      {!!resuming&&<span>继续查询 {resuming} 项</span>}
      <span>复用 {reused} 项</span>
    </div>
    {!!untouched&&<small>另有 {untouched} 个已有结果的节点不在本次计划内。</small>}
    {!!quotes.length&&<small>普通视频 {quotes.length} 段 · {price?.key===key?price.label:'正在核对价目…'}</small>}
    {videos>quotes.length&&<small>续拍 {videos-quotes.length} 段另计，核实原片时长后逐段报价。</small>}
    {!!images&&<small>图片按渠道实际用量另计。</small>}
  </section>;
}

export function ExecutionDialog({review,guided,locate,selectedInitially=false,add,updatesCount,project,save,request,send,merge,query,close}:{
  review?:(cut:string)=>void;guided?:'image'|'video';locate?:(id:string)=>void; add:(kind:'image'|'video')=>void; updatesCount:number;
  selectedInitially?:boolean; project:CanvasProject; save:(run?:Execution)=>boolean; request:typeof imageRequest;
  send:(offer:Offer)=>Promise<boolean>; merge:(node:string,clips:string[])=>Promise<boolean>;
  query:(node:string)=>Promise<void>; close:()=>void;
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [mode,setMode]=useState<'all'|'selected'|'updates'>(selectedInitially?'selected':'all');
  const [decision,decide]=useState<'refresh'|'reuse'>();
  const [reviewCut,setReviewCut]=useState<string>();
  const [finished,finish]=useState(false);
  const stale=useMemo(()=>updatesCount?revisions(project):new Map<string,string>(),[project,updatesCount]);
  const targets=project.nodes.filter(n=>n.data.config||n.data.video||n.type==='video-merge');
  const scope=guided?{...project,nodes:project.nodes.map(n=>({...n,selected:guided==='image'?
    !!n.data.config&&!n.data.results?.length:!!n.data.video&&!n.data.clips?.length}))}:project;
  const selection=scope.nodes.filter(n=>n.selected&&(n.data.config||n.data.video||n.type==='video-merge')).length;
  const options=[
    {id:'all',label:'继续生成',hint:'复用已有结果',count:targets.length},
    {id:'selected',label:guided==='image'?'只生成缺少的图片':guided==='video'?'只生成缺少的视频':selectedInitially?'继续所选镜头':'重新生成所选',hint:selection?(selectedInitially?'复用已有结果':'补齐所需素材'):'请先选中生成节点',count:selection},
    {id:'updates',label:'只更新修改内容',hint:updatesCount?'保留旧版本':'暂无待更新结果',count:updatesCount},
  ] as const;
  const [active,setActive]=useState(false);
  const [jobs,setJobs]=useState<Job[]>();
  const [error,setError]=useState('');
  const exporting=useRef(false);
  const run=project.execution;
  const [page,setPage]=useState<number>();
  const nodes=useMemo(()=>new Map(project.nodes.map(n=>[n.id,n])),[project.nodes]);
  const numbers=useMemo(()=>new Map(project.nodes.map((n,i)=>[n.id,i+1])),[project.nodes]);
  let plan=run;
  const order=shotNumbers(project);
  let problem='',problemNode='';
  let step:Execution['steps'][number] | undefined;
  let changed:string[]=[];
  try {
    const scoped=mode==='selected';
    plan=run || planExecution(scope,scoped,mode==='updates',selectedInitially);
    if(!run && mode!=='updates'){
      changed=plan.steps.filter(s=>s.reused && stale.has(s.node)).map(s=>s.node);
      if(changed.length && decision==='refresh')
        plan=planExecution(scope,scoped,false,selectedInitially,new Set(stale.keys()));
    }
    step=currentStep(project,plan,nodes);
  } catch (e) { problem=e.message;if(e instanceof PlanProblem)problemNode=e.node; }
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

  useEffect(()=>{
    if(run && !step && !problem && !jobs && run.steps.length && done===run.steps.length){
      setActive(false);
      if(save(undefined)){
        const videos=new Set(run.steps.filter(s=>s.kind==='video'&&!s.reused).map(s=>s.node));
        const cut=run.steps.find(s=>s.kind==='export')?.node;
        if(videos.size||cut)setReviewCut(cut||project.edges.find(e=>e.targetHandle==='clip'&&videos.has(e.source))?.target||'');
        finish(true);
      }
      else setError('结果已保存，未能结束任务，请重试。');
    }
  },[run,step,problem,jobs,done]);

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
    if (!plan || problem || (changed.length && !decision)) return;
    if (!run && !save(plan)) {setError('无法保存执行计划，未提交任务。');return;}
    setPage(undefined);
    setActive(true);
    if (state==='failed') advance(plan);
  }

  return <dialog ref={dialog} aria-label="工作流执行" className="mov-canvas-media-dialog mov-execution"
    onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();close();}}>
    <header className="mov-run-title">
      <span><CanvasIcon name="run"/></span><h2>运行工作流</h2>
      {run && run.steps.length>0 && <strong aria-live="polite">{done} / {run.steps.length} 已完成</strong>}
      <button aria-label="关闭工作流窗口" title={run&&step?'暂停并返回画布':'返回画布'} onClick={close}><CanvasIcon name="close"/></button>
    </header>
    {finished ? <><p role="status">本次任务已完成，结果保存在对应节点。</p>
      <footer>{review&&reviewCut!==undefined&&<button className="mov-canvas-primary" onClick={()=>review(reviewCut)}>按序审片</button>}
        <button onClick={close}>返回画布查看结果</button></footer></> : <>
    <div className="mov-run-body">
    {!run && !targets.length ? <section className="mov-run-empty">
      <div aria-hidden="true"><CanvasIcon name="prompt"/><i/><CanvasIcon name="image"/><i/><CanvasIcon name="video"/></div>
      <h3>先添加一个生成节点</h3>
      <p>角色、文字和参考图可作为素材。添加节点后，在画布上连接素材并填写描述。</p>
      <div className="mov-run-add">
        <button onClick={()=>add('image')}><CanvasIcon name="image"/>添加图片节点</button>
        <button onClick={()=>add('video')}><CanvasIcon name="video"/>添加视频节点</button>
      </div>
      <small>添加节点不会提交生成任务。</small>
    </section> : <>
    {!run && <fieldset className="mov-run-modes">
      <legend>运行范围</legend>
      {options.map(option=><label key={option.id}>
        <input type="radio" name="executionMode" value={option.id} checked={mode===option.id} disabled={!option.count}
          onChange={()=>{decide(undefined);setMode(option.id);setPage(undefined);setError('');}}/>
        <strong>{option.label}</strong><small>{option.hint}</small>
      </label>)}
    </fieldset>}
    {!!changed.length && <section className="mov-reuse-warning">
      <strong>节点 {changed.map(id=>numbers.get(id)).join('、')} 的参数或素材已变化</strong>
      <small>使用旧版会保留原画面。重新生成只更新本次任务所需的素材，费用逐项确认。</small>
      <div><button aria-pressed={decision==='refresh'} onClick={()=>decide('refresh')}>重新生成变化内容</button>
        <button aria-pressed={decision==='reuse'} onClick={()=>decide('reuse')}>使用旧版</button></div>
    </section>}
    {mode==='updates' && !run && <p>更新计划内引用当前片段的连线，已固定的其他版本保持不变。</p>}
    {run && run.steps.length>0 && <progress aria-label="工作流进度" value={done} max={run.steps.length}/>}
    {!run && plan && <PlanSummary summary={executionSummary(project,plan)}/>}
    {plan&&<details key={run?'active':'preview'} open={!!run||!!problem||!!changed.length}>
      <summary>查看步骤与复用明细 · {plan.steps.length} 项</summary>
    {pages>1 && <header>
      <button disabled={!visible} onClick={()=>setPage(visible-1)}>上一页</button>
      <button onClick={()=>setPage(undefined)}>跟随进度 · {visible+1}/{pages}</button>
      <button disabled={visible+1===pages} onClick={()=>setPage(visible+1)}>下一页</button>
    </header>}
    {plan && <ol>{plan.steps.slice(visible*pageSize,(visible+1)*pageSize).map(s=>{
      const node=nodes.get(s.node);
      const data=node?.data;
      const status=stepStatus(project,s,node);
      const message=data?.pending?.run?.message || data?.videoPending?.run?.message || data?.exportRun?.message;
      return <li key={s.node} data-state={status} aria-current={step===s?'step':undefined}>
        <i><CanvasIcon name={s.kind==='export'?'layout':s.kind}/></i>
        <strong>{(node&&shotTitle(node,order.get(node.id))) || (node?.type==='video-extend'?'续拍':kinds[s.kind])} · 节点 {numbers.get(s.node) || '已移除'}</strong>
        <span>{s.reused && status==='complete'?'复用':states[status]}</span>
        <small>{(status!=='ready' && status!=='complete' && message) || data?.video?.prompt || data?.config?.prompt || data?.exportRun?.localPath}</small>
      </li>;
    })}</ol>}
    </details>}
    {(problem || error) && <p role="alert">{problem || error}</p>}
    {locate&&!active&&(problemNode||step&&(state==='failed'||state==='unknown'||error))&&
      <button onClick={()=>locate(problemNode||step.node)}>定位问题节点</button>}
    {state==='missing' && <p>任务记录已变化，请核对原任务后重新规划。</p>}
    {run && !step && !problem && <p role="status">全部步骤已完成，结果保存在对应节点。</p>}
    {!run && plan && !step && <p role="status">所有结果均可复用，无需再次生成。</p>}
    {run && <small>暂停后可以继续。结束本次任务会清除进度并保留节点结果。已提交的任务不会取消。</small>}
    {!run && plan && step && <small>每次付费生成前都需确认，本地合并自动进行。</small>}
    </>}
    </div>
    <footer>
      <button onClick={close}>{run && step?'暂停并返回画布':'返回画布'}</button>
      {run && !active && <button onClick={()=>{if (save(undefined)) setError('');}}>结束本次任务</button>}
      {state==='unknown' && step && <button onClick={()=>void query(step.node)}>查询原任务</button>}
      {!problem && step && !active && (state==='ready' || state==='failed' || state==='running') &&
        <button className="mov-canvas-primary" disabled={!!changed.length && !decision} onClick={start}>{state==='failed'?'重试当前步骤':run?'继续执行':step.kind==='export'?'开始本地合并':'开始执行 · 逐项预检'}</button>}
    </footer>
    </>}
    {jobs && <BatchDialog jobs={jobs} request={request} send={async item=>{
      const ok=await send(item);
      if (!ok) setActive(false);
      return ok;
    }} close={submitted=>{setJobs(undefined);if (!submitted) setActive(false);}}/>}
  </dialog>;
}
