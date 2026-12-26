import { dialogueHint, speechChanged } from '../../../businesses/canvas/shot-writing.js';
import { useEffect, useRef, useState } from 'react';
import { videoRequest } from '../../../businesses/canvas/canvas-store.js';
import { planSummary, readPlan, type Plan, type PlanBrief } from '../../../businesses/canvas/ai-plan.js';

const modes={auto:'自动判断',image:'单张图片',story:'独立分镜',continuous:'连续续拍'};
type Ticket={id:string;model:string};
export function AiPlanner({apply,close,hasRun,seed,actor,story,ratio}:{seed?:string;
  actor?:string;story?:boolean;ratio?:PlanBrief['ratio'];
  apply:(plan:Plan,review:boolean,framesOnly:boolean)=>void;close:()=>void;hasRun:boolean;
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const pending=useRef(false);
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(true);
  const [ticket,setTicket]=useState<Ticket>();
  const [error,report]=useState('');
  const [brief,update]=useState<PlanBrief>({idea:seed || '',mode:story?'story':'auto',ratio:ratio||'auto',count:0});
  const [plan,setPlan]=useState<Plan>();
  const [framesOnly,setFramesOnly]=useState(true);
  const staged=plan?.mode==='story' && framesOnly;
  const [original,setOriginal]=useState('');
  const [editing,setEditing]=useState(false);
  useEffect(()=>{
    dialog.current?.showModal();
    let open=true;
    videoRequest('plan-info').then(result=>{if (open) setTicket(result);})
      .catch(e=>{if (open) report(e.message);}).finally(()=>{if (open) setLoading(false);});
    return ()=>{open=false;};
  },[]);
  useEffect(()=>{if (error) dialog.current?.querySelector('[role=alert]')?.scrollIntoView({block:'nearest'});},[error]);
  async function generate() {
    if (pending.current) return;
    pending.current=true;setBusy(true);report('');
    try {
      if (!ticket) {setTicket(await videoRequest('plan-info'));return;}
      setTicket(undefined);
      const result=await videoRequest('plan-submit',{id:ticket.id,brief,confirmed:true});
      setOriginal(brief.idea);
      setPlan(readPlan(result.plan,brief));
      setEditing(false);
    } catch (e) {report(e.message || '未取得方案，请核对原请求。');}
    finally {pending.current=false;setBusy(false);}
  }
  function insert(review:boolean) {
    try {apply(readPlan(plan),review,staged);} catch (e) {report(e.message);}
  }
  function changeShot(i:number,patch:Partial<Plan['shots'][number]>) {
    setPlan({...plan,shots:plan.shots.map((shot,k)=>i===k?{...shot,...patch}:shot)});
  }
  function move(i:number,direction:number) {
    const shots=[...plan.shots];
    [shots[i],shots[i+direction]]=[shots[i+direction],shots[i]];
    setPlan({...plan,shots});
  }
  return <dialog ref={dialog} className="mov-canvas-media-dialog mov-planner" aria-label="AI 智能编排"
    onCancel={e=>{e.preventDefault();if (!pending.current) close();}}
    onKeyDown={e=>e.stopPropagation()} onPaste={e=>e.stopPropagation()}>
    <header><h2>AI 智能编排</h2><button disabled={busy} onClick={close}>关闭</button></header>
    {actor && <p>主角 · {actor}　添加到画布时关联角色，视频使用多图参考。编排时不发送角色图片。</p>}
    {!plan || editing ? <>
      {brief.idea.length>3000 && <p role="alert">当前有 {brief.idea.length} 字，请精简至 3000 字以内。原节点内容不变。</p>}
      <fieldset disabled={busy}>
        <label>创作需求<textarea autoFocus maxLength={3000} value={brief.idea}
          placeholder="例如，拍一条 15 秒的民勤白兰瓜宣传片，从沙漠绿洲切到瓜田，最后特写切开的果肉。"
          onChange={e=>update({...brief,idea:e.target.value})}/></label>
        <div className="mov-template-row">
          <label>类型<select value={brief.mode} onChange={e=>{
            const mode=e.target.value as PlanBrief['mode'];
            update({...brief,mode,count:mode==='image'?0:brief.count});
          }}>{Object.entries(modes).map(([value,name])=><option key={value} value={value}>{name}</option>)}</select></label>
          <label>画幅<select value={brief.ratio} onChange={e=>update({...brief,ratio:e.target.value as PlanBrief['ratio']})}>
            <option value="auto">自动判断</option><option>16:9</option><option>9:16</option>
          </select></label>
          {brief.mode!=='image' && <label>镜头<select value={brief.count} onChange={e=>update({...brief,count:Number(e.target.value)})}>
            <option value={0}>自动拆分</option>
            {[1,2,3,4,5,6].map(n=><option key={n} value={n}>{n} 镜 · {n*5} 秒</option>)}
          </select></label>}
        </div>
      </fieldset>
      <p>视频每镜 5 秒，最多 6 镜。独立分镜逐镜出图，连续续拍只生成一张首帧。</p>
      <small>{ticket?.model || '文本模型'} · 仅发送本次需求与参数。编排调用一次文本模型，按渠道计费，不提交图片或视频生成。</small>
      {busy && <p role="status">正在请求文本模型，请勿重复提交…</p>}
      <footer>
        {plan && <button disabled={busy} onClick={()=>{setEditing(false);report('');}}>返回原方案</button>}
        <button className="mov-canvas-primary" disabled={loading || busy || brief.idea.length>3000 || Boolean(ticket && !brief.idea.trim())}
          onClick={generate}>{loading?'读取模型中…':ticket?'确认调用文本模型编排':'读取模型配置'}</button>
      </footer>
    </>:<>
      <div className="mov-template-row">
        <input aria-label="方案名称" maxLength={32} value={plan.title} onChange={e=>setPlan({...plan,title:e.target.value})}/>
        <strong>{modes[plan.mode]} · {plan.ratio}</strong>
      </div>
       {plan.mode==='story' && <label>添加到画布
        <select value={framesOnly?'frames':'all'} onChange={e=>setFramesOnly(e.target.value==='frames')}>
          <option value="frames">先出分镜图，审图后转视频</option>
          <option value="all">完整流程 · 图片、视频{plan.shots.length>1?'与合并':''}</option>
        </select>
      </label>}
      <p className="mov-template-summary">{staged?
        plan.shots.length+' 张分镜图 → 预览与调整 → 在分镜节点点击「分镜转视频」。本次保留视频提示词，仅安排出图。':planSummary(plan)}</p>
      {plan.mode!=='image' && speechChanged(original,plan.shots.map(s=>s.motion).join('\n')) &&
        <p role="alert">方案中的标注对白与需求不一致，请核对说话人、原话和顺序。<br/>{original}</p>}
      <label>共享提示词<textarea maxLength={1000} value={plan.style} onChange={e=>setPlan({...plan,style:e.target.value})}/></label>
      {plan.shots.map((shot,i)=><article key={i}>
        <header><strong>镜头 {i+1}{plan.mode!=='image' && ' · '+i*5+'–'+(i+1)*5+' 秒'}</strong>
          {plan.mode==='story' && plan.shots.length>1 && <div>
            <button disabled={!i} onClick={()=>move(i,-1)}>上移</button>
            <button disabled={i===plan.shots.length-1} onClick={()=>move(i,1)}>下移</button>
          </div>}
        </header>
        {(plan.mode!=='continuous' || !i) && <label>画面提示词<textarea maxLength={1800} value={shot.frame}
          onChange={e=>changeShot(i,{frame:e.target.value})}/></label>}
        {plan.mode!=='image' && <label>{plan.mode==='continuous' && i>0?'续拍':'视频'}提示词<textarea maxLength={2000} value={shot.motion}
          onChange={e=>changeShot(i,{motion:e.target.value})}/></label>}
        {plan.mode!=='image' && <small>{dialogueHint(shot.motion,5,true)}</small>}
      </article>)}
      <small>添加后可整组撤销。执行时逐项确认生成费用。{hasRun?'已有工作流计划，请先结束原计划再规划新增节点。':''}</small>
      <footer>
        <button onClick={()=>{setEditing(true);report('');}}>修改需求</button>
        <button onClick={()=>insert(false)}>仅添加到画布</button>
        <button disabled={hasRun} className="mov-canvas-primary" onClick={()=>insert(true)}>添加并查看计划</button>
      </footer>
    </>}
    {error && <p role="alert">{error}</p>}
  </dialog>;
}
