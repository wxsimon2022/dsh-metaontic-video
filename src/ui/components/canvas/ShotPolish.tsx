import { useEffect, useRef, useState } from 'react';
import { videoRequest } from '../../../businesses/canvas/canvas-store.js';
import { dialogueHint, type ShotBrief } from '../../../businesses/canvas/shot-writing.js';

const modes={text:'文生视频',first:'首帧',frames:'首尾帧',references:'多图参考',extend:'续拍'};

export function ShotPolish({brief,apply,close,roles}:{brief:ShotBrief;roles:string[];apply:(prompt:string)=>void;close:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const pending=useRef(false);
  const [ticket,setTicket]=useState<{id:string;model:string}>();
  const [busy,setBusy]=useState(false);
  const [draft,setDraft]=useState<string>();
  const [error,report]=useState('');
  useEffect(()=>{
    dialog.current?.showModal();
    let open=true;
    videoRequest('polish-info').then(t=>{if (open) setTicket(t);}).catch(e=>{if (open) report(e.message);});
    return ()=>{open=false;};
  },[]);
  async function polish() {
    if (!ticket || pending.current) return;
    pending.current=true;
    setBusy(true);
    try {
      const result=await videoRequest('polish-submit',{id:ticket.id,confirmed:true,brief});
      if (roles.some(name=>brief.prompt.includes('@'+name)!==result.prompt.includes('@'+name)))
        throw Error('润色改变了已引用的角色，已保留原稿。');
      setDraft(result.prompt);
    } catch (e) {report(e.message);}
    finally {setTicket(undefined);setBusy(false);pending.current=false;}
  }
  return <dialog ref={dialog} className="mov-canvas-media-dialog mov-planner" aria-label="润色视频描述"
    onCancel={e=>{e.preventDefault();if (!pending.current) close();}}
    onKeyDown={e=>e.stopPropagation()} onPaste={e=>e.stopPropagation()}>
    <h2>润色视频描述</h2>
    <p>{modes[brief.mode]} · {brief.duration} 秒 · {brief.ratio} · {brief.generateAudio?'有声':'无声'}</p>
    <label>原稿<textarea readOnly value={brief.prompt}/></label>
    {draft!==undefined?<><label>润色稿，可继续修改<textarea autoFocus maxLength={5000} value={draft} onChange={e=>setDraft(e.target.value)}/></label>
      <small>{dialogueHint(draft,brief.duration,brief.generateAudio) || '请核对角色名、台词和动作。采用后仍需另行确认视频费用。'}</small></>:
      <p>仅发送原稿和上方参数，不上传素材或角色档案。确认后调用一次{ticket?.model || '文本模型'}，按渠道计费，不生成视频。</p>}
    {error && <p role="alert">{error}</p>}
    <footer><button disabled={busy} onClick={close}>保留原稿</button>
      {draft!==undefined?<button className="mov-canvas-primary" disabled={!draft.trim()} onClick={()=>apply(draft.trim())}>采用润色稿</button>:
        !error && <button className="mov-canvas-primary" disabled={!ticket || busy} onClick={polish}>
          {busy?'正在润色…':ticket?'确认调用文本模型':'读取模型配置…'}</button>}</footer>
  </dialog>;
}
