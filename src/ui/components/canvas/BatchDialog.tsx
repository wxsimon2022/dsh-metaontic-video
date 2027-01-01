import { imageUrl } from '../../../businesses/canvas/image-url.js';
import { imageInputs } from '../../../businesses/canvas/image-inputs.js';
import { useEffect, useRef, useState } from 'react';
import { videoRequest, type imageRequest } from '../../../businesses/canvas/canvas-store.js';
import type { Job, Offer } from '../../../businesses/canvas/workbench.js';

export function BatchDialog({jobs,request,send,close}:{
  jobs:Job[]; request:typeof imageRequest; send:(item:Offer)=>Promise<boolean>; close:(submitted:boolean)=>void;
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [offers,setOffers]=useState<Offer[]>([]);
  const [message,setMessage]=useState('');
  const [sending,setSending]=useState(false);
  const running=useRef(false);
  const submitted=useRef(new Set<string>());
  const started=useRef(false);
  const alive=useRef(false);
  useEffect(()=>{
    dialog.current?.showModal();
    let active=true;
    alive.current=true;
    const prepared:Offer[]=[];
    const cancel=(item:Offer)=>void (item.kind==='image'?request:videoRequest)('cancel',{id:item.id}).catch(()=>{});
    async function prepare() {
      try {
        for (const job of jobs) {
          const result=await (job.kind==='image'?request:videoRequest)('prepare',{config:job.config});
          const item:Offer={...job,id:result.id,compiledPrompt:result.compiledPrompt,cny:result.cny,notes:result.notes,inputSeconds:result.inputSeconds};
          if (!active) { cancel(item); return; }
          prepared.push(item);
          if (!item.id || (item.kind==='video' && !Number.isFinite(item.cny))) throw Error('未取得有效费用预估');
          setOffers([...prepared]);
        }
      } catch (error) {
        if (active) setMessage('第 '+Math.min(prepared.length+1,jobs.length)+' 项预检失败，整批未提交。'+error.message);
      }
    }
    void prepare();
    return ()=>{active=false;alive.current=false;prepared.filter(item=>!submitted.current.has(item.id)).forEach(cancel);};
  },[jobs,request]);
  async function confirm() {
    if (running.current || offers.length!==jobs.length || message) return;
    started.current=true;
    running.current=true;
    setSending(true);
    let count=0;
    try {
      for (const item of offers) {
        if (!alive.current) return;
        setMessage('正在提交 '+(count+1)+' / '+offers.length);
        submitted.current.add(item.id);
        if (!await send(item)) throw Error();
        count++;
      }
      close(true);
    } catch {
      setMessage('已收到 '+count+' 项提交回执。第 '+(count+1)+' 项未确认，请先核对任务中心，后续未提交。');
      setSending(false);
      running.current=false;
    }
  }
  const images=jobs.filter(j=>j.kind==='image').length;
  const ready=offers.length===jobs.length && !message;
  return <dialog ref={dialog} className="mov-canvas-media-dialog mov-batch" aria-label="批量生成确认"
    onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.stopPropagation();e.preventDefault();if (!running.current) close(started.current);}}>
    <h2>批量生成 · {jobs.length} 项</h2>
    {jobs.map(({node,kind,config},i)=><article key={node}>
      <strong>{i+1}. {kind==='image'?'图片':'previousId' in config?'续拍':'视频'} · {config.model} · {config.ratio}</strong>
      <p>{'duration' in config ? [config.resolution,config.duration+' 秒',config.generateAudio?'有声':'无声',
        offers[i]?.inputSeconds?'原片 '+offers[i].inputSeconds+' 秒':'',...config.images.map(v=>v.image.name)].filter(Boolean).join(' · ')
        : [config.quality==='preview'?'1K 预览':'2K 高清',config.reference?.name].filter(Boolean).join(' · ')}</p>
      {'previousId' in config && config.previousId && <small>原片版本 · {config.previousId.slice(0,8)}</small>}
      <div className="mov-video-images">{('images' in config ? config.images.map(v=>v.image) : imageInputs(config))
        .map((image,k)=><img key={k} src={imageUrl(image)} alt={image.name}/>)}</div>
      <blockquote>{offers[i]?.compiledPrompt || config.prompt}</blockquote>
      {offers[i]?.notes?.map((note,k)=><small key={k}>{note}</small>)}
      {offers[i]?.cny!=null && <strong>预估 ¥{offers[i].cny.toFixed(2)}</strong>}
    </article>)}
    <p role="status">{message || (ready?
      [(images?'图片 '+images+' 张按渠道用量另计':''),images<jobs.length?'视频预估合计 ¥'+offers.reduce((s,o)=>s+(o.cny || 0),0).toFixed(2):''].filter(Boolean).join(' · ')
      :'正在预检 '+offers.length+' / '+jobs.length)}</p>
    <p>确认后逐项提交付费任务，按渠道实际结算。已提交的任务无法撤回。</p>
    <footer><button autoFocus disabled={sending} onClick={()=>close(started.current)}>{message?'关闭':'取消'}</button>
      <button className="mov-canvas-primary" disabled={!ready || sending} onClick={confirm}>确认生成 {jobs.length} 项</button></footer>
  </dialog>;
}
