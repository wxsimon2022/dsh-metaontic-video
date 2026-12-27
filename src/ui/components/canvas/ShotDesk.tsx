import {shotNumbers,shotTitle} from '../../../businesses/canvas/shot-guide.js';
import {useEffect,useRef,useState} from 'react';
import {saveCanvas,videoRequest,type CanvasProject} from '../../../businesses/canvas/canvas-store.js';
import {transcribeClip,visualNotes,localReviewBase} from '../../../businesses/canvas/local-review.js';
import {selectedVideo} from '../../../businesses/canvas/video-flow.js';
import {replaceCutClip,shotList,continuity,cameraDraft,snapshot,restoreCopy,canEditShot} from '../../../businesses/canvas/production.js';
import {screenClip,frameDistance,spokenText,transcriptCheck} from '../../../businesses/canvas/screening.js';
import {dictionReview} from '../../../businesses/video-generation/director/diction.js';
import {duplicateSelection} from '../../../businesses/canvas/video-flow.js';
import {adoptClip} from '../../../businesses/canvas/revisions.js';
import {canvasId} from '../../../businesses/canvas/canvas-id.js';

const css=`
.mov-desk{width:min(1080px,94vw);max-height:90vh;background:var(--mov-bg,Canvas);color:inherit;border:1px solid #8895a544;border-radius:18px;padding:20px;box-shadow:0 20px 80px #10182835;overflow:auto}
.mov-desk::backdrop{background:#121b3066}
.mov-desk header,.mov-desk nav,.mov-desk footer{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:14px}
.mov-desk header strong{font-size:18px;margin-right:auto}
.mov-desk :is(button,select,textarea){font:inherit;color:inherit;background:transparent;border-radius:9px;border:1px solid #8994a955;padding:7px 10px}
.mov-desk button{cursor:pointer}.mov-desk button:hover,.mov-desk [aria-pressed=true]{background:#478af51a;border-color:#478af5}
.mov-desk button:disabled{opacity:.48;cursor:default}
.mov-desk textarea{width:100%;box-sizing:border-box;resize:vertical}
.mov-desk section{padding:14px;border:1px solid #8994a944;border-radius:13px;margin:12px 0;min-width:0}
.mov-desk .frames{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(290px,100%),1fr));gap:12px}
.mov-desk video{width:100%;aspect-ratio:16/9;max-height:35vh;background:#111722;border-radius:10px;object-fit:contain}
.mov-desk p{white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;line-height:1.65}
.mov-desk nav{flex-wrap:nowrap;overflow:auto;gap:3px;padding:3px}
.mov-desk nav button{min-width:92px;text-align:left;border-bottom:3px solid #5299d1;white-space:nowrap}
.mov-desk nav button[aria-pressed=true]{border-bottom-color:#4761ec;background:#4761ec20}
.mov-desk small{opacity:.8}.mov-desk summary{cursor:pointer;margin:10px 0}
@media(prefers-color-scheme:dark){.mov-desk{background:#1e2430;color:#eef2fb}}
`;

type Shot=ReturnType<typeof shotList>[number];
function Check({shot,previous,suggest}:{shot:Shot;previous?:Shot;suggest:(note:string)=>void}) {
  const [notes,show]=useState<string[]>([]);
  const [checking,setChecking]=useState(false);
  const [text,setText]=useState('');
  const [reason,setReason]=useState('');
  const controller=useRef<AbortController | null>(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  const [port,changePort]=useState(''),[model,changeModel]=useState('');
  const [file,setFile]=useState<File>(),[images,setImages]=useState<string[]>([]);
  const [answer,setAnswer]=useState(''),[pending,setPending]=useState(false);
  async function review(vision:boolean) {
    if(checking || pending || !model.trim()) return;
    const token=new AbortController();
    try {
      const address=localReviewBase(port);
      const payload=vision?images.length+' 张抽样图片':'所选文件 '+file?.name;
      if(!window.confirm('仅向 '+address+' 发送'+payload+'，使用 '+model+'。请确认本机服务可信、已获素材授权并了解可能产生的费用。继续？'))return;
      controller.current=token;setPending(true);setAnswer('');
      const options={port,model,signal:AbortSignal.any([token.signal,AbortSignal.timeout(90000)])};
      if(vision) setAnswer(await visualNotes(images,options));
      else if(file) setText(await transcribeClip(file,options));
    } catch (error) {if(!token.signal.aborted)setAnswer('未完成复核，请检查本机服务、跨域许可和媒体格式。'+error.message);}
    finally {if(!token.signal.aborted)setPending(false);}
  }
  const expected=spokenText(shot.clip?.config.prompt||shot.config.prompt);
  async function inspect() {
    if(!shot.clip || checking) return;
    const token=new AbortController();
    controller.current=token;setChecking(true);show([]);setImages([]);setAnswer('');
    try {
      const report=await screenClip(shot.clip.url,shot.clip.config.duration,token.signal);
      const list=report.notes;
      if(previous?.clip) {
        try {
          const last=await screenClip(previous.clip.url,previous.clip.config.duration,token.signal);
          report.images.unshift(last.images[2]);
          if(frameDistance(last.last,report.first)>65) list.push('接缝亮度或颜色变化明显，请对照上镜末帧和本镜首帧，确认是否为计划切镜');
          if(frameDistance(last.first,report.first)<2 && frameDistance(last.last,report.last)<2) list.push('两镜首尾画面均高度相似，检查重复素材');
        } catch {list.push('上一镜无法抽帧，未检查接缝');}
      }
      if(!token.signal.aborted) setImages(report.images);
      if(!token.signal.aborted) show(list.length?list:['九帧抽样未发现明显异常，请继续检查表演、身份、口型和读音。']);
    } catch {if(!token.signal.aborted) show(['无法抽帧，请播放原片检查。']);}
    finally {if(!token.signal.aborted)setChecking(false);}
  }
  return <section><strong>本地审片</strong> · <small>只读取当前版本和上一镜，不上传视频。抽帧结果供回看参考。</small>
    <p><button disabled={!shot.clip||checking||pending} onClick={inspect}>{checking?'正在抽帧…':'检查画面与接缝'}</button></p>
    <div role="status">{notes.map(note=><p key={note}>{note}</p>)}</div>
    {expected && shot.clip?.config.generateAudio && <><p>原台词 · {expected}</p>
      <textarea aria-label="成片转写" placeholder="粘贴实际听到的台词或外部语音识别结果，核对漏词和错字" value={text} onChange={e=>setText(e.target.value)}/>
      {text && <p>{transcriptCheck(expected,text)}</p>}</>}
    <details><summary>可选 · 使用本机语音或视觉模型</summary>
      <p>需要自行运行支持跨域的 OpenAI 兼容服务。只连接 127.0.0.1。视觉复核发送下方抽帧，语音转写发送手动选择的完整文件。操作前会再次确认。</p>
      <fieldset disabled={pending||checking}>
        <label>端口 <input inputMode="numeric" maxLength={5} value={port} onChange={e=>changePort(e.target.value)}/></label>
        <label> 模型 <input maxLength={120} value={model} onChange={e=>changeModel(e.target.value)}/></label>
        <p>{images.map((src,i)=><img key={i} alt={'抽帧 '+(i+1)} width="22%" src={src}/>)}</p>
        <button disabled={!images.length||!model.trim()} onClick={()=>void review(true)}>视觉复核</button>
        {expected && shot.clip?.config.generateAudio && <p><input aria-label="本镜音视频" type="file" accept="audio/*,video/*" onChange={e=>setFile(e.target.files?.[0])}/>
          <button disabled={!file||!model.trim()} onClick={()=>void review(false)}>转写并核对</button></p>}
      </fieldset>
      {pending && <button onClick={()=>{controller.current?.abort();setPending(false);}}>停止等待</button>}
      <p role="status">{pending?'正在复核…':answer}</p>
    </details>
    <p>发现问题可点选加入补拍要求，再补充具体细节。</p>
    {['保持角色面容和服装一致','衔接前镜的道具位置和视线方向','核对说话人、台词发音与口型'].map(item=>
      <button key={item} disabled={reason.includes(item)||reason.length+item.length+1>400}
        onClick={()=>setReason([reason,item].filter(Boolean).join('，'))}>＋ {item}</button>)}
    <textarea aria-label="补拍要求" maxLength={400} value={reason} onChange={e=>setReason(e.target.value)} placeholder="记录具体问题，例如右手的杯子换到了左手"/>
    <button disabled={!reason.trim()} onClick={()=>suggest('补拍要求：'+reason.trim()+'。只调整上述问题，保留原台词、人物身份和其他已确认动作。')}>加入补拍草稿</button>
  </section>;
}

export function ShotDesk({initialVideo,initialCut,openCut,project,workspace,close,commit,locate,prepare}:{
  initialVideo?:string;initialCut?:string;openCut?:(id:string)=>void;project:CanvasProject;workspace:string;close:()=>void;commit:(p:CanvasProject)=>boolean;locate:(id:string)=>void;prepare:(id:string)=>void;
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [cut,setCut]=useState(initialCut||''),[choice,select]=useState(initialVideo||''),[compare,pick]=useState('');
  const [message,notify]=useState(''),[draft,setDraft]=useState('');
  const [fees,setFees]=useState<Record<string,string>>({});
  const [lookup,setLookup]=useState(false);
  const [wall,toggle]=useState(false);
  const [playing,play]=useState(false);
  const player=useRef<HTMLVideoElement>(null);
  const shots=shotList(project,cut);
  const order=shotNumbers(project);
  const shot=shots.find(x=>x.key===choice)||shots[0];
  const index=shots.indexOf(shot),previous=shots[index-1];
  const node=shot?.node,clip=shot?.clip;
  const other=node?.data.clips?.find(v=>v.id===compare && v.id!==clip?.id);
  const historic=!!cut && !!clip && clip.id!==selectedVideo(node)?.id;
  const editable=canEditShot(project,node);
  const key='metaontic-video.review.backup.'+JSON.stringify([workspace,project.id]);
  useEffect(()=>{dialog.current?.showModal();},[]);
  useEffect(()=>{
    if(!playing)return;
    const current=player.current;
    let live=true;
    dialog.current?.querySelector('nav [aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
    current?.play().catch(()=>{if(live){play(false);notify('无法连播，请检查本片段或手动播放。');}});
    return ()=>{live=false;current?.pause();};
  },[playing,shot?.key,clip?.id]);
  function advance(){
    if(!playing)return;
    const next=shots[index+1];
    if(!next?.clip){
      play(false);
      notify(next?'片段 '+(index+2)+' 尚未生成，连播已暂停。':'已播至最后一镜。');
      return;
    }
    select(next.key);
  }
  function mayDiscard(action:string) {
    return !draft || window.confirm(action+'将放弃未保存的补拍草稿，继续？');
  }
  function leave() {
    if(!mayDiscard('退出审片台')) return false;
    close();
    return true;
  }
  function go(id:string) {
    play(false);
    if(id===shot?.key) {toggle(false);return true;}
    if(!mayDiscard('切换镜头')) return false;
    select(id);setDraft('');pick('');notify('');toggle(false);return true;
  }
  function save(next:CanvasProject) {
    if(!commit(next)) {notify('未保存，请检查是否存在版本冲突或存储空间不足。');return false;}
    setDraft('');notify('已保存，可撤销。未提交生成。');return true;
  }
  function append(note:string) {play(false);if(historic)return notify('请先切回当前节点再编辑。');setDraft(old=>[old,note].filter(Boolean).join('\n'));}
  async function cost() {
    if(!clip || lookup)return;
    setLookup(true);
    try {
      const value=await videoRequest('settlement',{id:clip.id});
      setFees(old=>({...old,[clip.id]:typeof value.amount==='number' && value.currency==='CNY'?'已结算 ¥'+value.amount.toFixed(4):value.reason||'待结算'}));
    } catch (e) {setFees(old=>({...old,[clip.id]:e.message}));}
    finally {setLookup(false);}
  }
  function backup(restore=false) {
    try {
      if(!restore){
        if(localStorage.getItem(key) && !window.confirm('替换此画布上一次手动备份？'))return;
        localStorage.setItem(key,JSON.stringify(snapshot(project)));
        notify('已在本机备份画布结构及版本引用，不包括媒体文件。');
      } else {
        const raw=localStorage.getItem(key);
        if(!raw) return notify('当前画布尚无手动备份。');
        const copy=restoreCopy(project,JSON.parse(raw));
        saveCanvas({...copy,workspace},'studio:'+canvasId());
        notify('已恢复为独立副本，请返回工作台画布列表查看。原项目未修改。');
      }
    } catch (e) {notify(e.message);}
  }
  function saveDraft(preflight:boolean){
    const prompt=[node.data.video!.prompt,draft.trim()].filter(Boolean).join('\n');
    if(prompt.length>5000) return notify('合计超过 5000 字，请精简要求。');
    if(save({...project,nodes:project.nodes.map(n=>n.id===node.id?{...n,data:{...n.data,video:{...n.data.video!,prompt}}}:n)})&&preflight){close();prepare(node.id);}
  }
  const spoken=shot?spokenText(shot.config.prompt):'';
  const reading=shot?.config.generateAudio && spoken ? dictionReview(spoken,shot.config.duration):null;
  const gaps=previous?continuity(previous.config.prompt,shot.config.prompt):[];
  return <dialog ref={dialog} className="mov-desk" aria-label="分镜审片台"
    onCancel={event=>{event.preventDefault();leave();}}
    onKeyDown={e=>e.stopPropagation()} onPaste={e=>e.stopPropagation()}>
    <style>{css}</style>
    <header><strong>分镜审片台</strong>
      <button onClick={()=>backup()}>备份</button><button onClick={()=>backup(true)}>恢复为副本</button>
      <button onClick={leave}>关闭</button></header>
    <footer><select aria-label="镜头顺序" value={cut} onChange={e=>{if(go(''))setCut(e.target.value);}}>
      <option value="">全部视频节点 · 创建顺序</option>
      {project.nodes.filter(n=>n.type==='video-merge').map((n,i)=><option key={n.id} value={n.id}>{n.data.title||'合并序列 '+(i+1)}</option>)}</select>
      {cut&&openCut&&<button className="mov-canvas-primary" onClick={()=>{if(leave())openCut(cut);}}>检查并合并</button>}
      <button disabled={!clip||!!draft||wall||!!other} aria-pressed={playing} onClick={()=>{notify('');play(!playing);}}>{playing?'暂停连播':'从当前连播'}</button>
      <button aria-pressed={wall} onClick={()=>{play(false);toggle(!wall);}}>分镜墙</button>
      <small>{shots.length} 镜 · 计划 {shots.at(-1)?.end||0} 秒 · {shots.filter(x=>x.clip).length} 镜已有版本</small></footer>
    {message && <p role="status">{message}</p>}
    {!shot && <p>添加视频节点，或为合并节点连接成片，即可按顺序审片。</p>}
    <nav aria-label="时间轴">{shots.map((s,i)=><button key={s.key} style={{flex:s.config.duration+' 0 0'}} aria-pressed={shot.key===s.key}
      onClick={()=>go(s.key)}>片段 {i+1} · {s.clip?'有片':'待拍'}<br/>{s.start}–{s.end}s</button>)}</nav>
    {wall?<div className="frames">{shots.map((s,i)=><section key={s.key}>
      {s.clip && <video preload="metadata" controls src={s.clip.url}/>}
      <p>{s.config.prompt.slice(0,140)}</p><button onClick={()=>go(s.key)}>查看片段 {i+1} · {s.config.duration}s</button></section>)}</div>:
      shot && <><header><strong>片段 {index+1} · {shotTitle(node,order.get(node.id))||'视频'}</strong>
        <button onClick={()=>{if(leave()) locate(node.id);}}>定位节点</button>
        <button disabled={!editable||!!draft} onClick={()=>{
          const copy=duplicateSelection({...project,nodes:project.nodes.map(n=>({...n,selected:n.id===node.id}))});
          if(save(copy)){setCut('');go(copy.nodes.at(-1)!.id);}
        }}>复制为新镜</button>
        <button disabled={!editable || !!draft || historic} onClick={()=>{if(leave()) prepare(node.id);}}>单镜生成预检</button></header>
      {historic && <p>此序列锁定了历史版本。复制与修改使用当前节点的参数。若要按历史版本重拍，请先回到节点核对并恢复参数。</p>}
      {clip && <><div className="frames">{[clip,other].map(v=>v && <div key={shot.key+v.id}><video ref={v===clip?player:undefined}
        onEnded={v===clip?advance:undefined} onPause={e=>{if(v===clip&&!e.currentTarget.ended)play(false);}} controls preload="metadata" src={v.url}/>
        <p>{v===clip?'当前':'对照'} · {v.config.duration}s · {v.completedAt}</p></div>)}</div>
        <footer><select aria-label="对照版本" value={other?.id||''} onChange={e=>{play(false);pick(e.target.value);}}>
          <option value="">选择其他版本对比</option>{node.data.clips?.filter(v=>v.id!==clip.id).map(v=><option key={v.id} value={v.id}>{v.id===selectedVideo(node)?.id?'节点当前版 · ':''}{v.completedAt}</option>)}</select>
          {cut&&other&&<button disabled={!editable||!!draft} onClick={()=>{
            const next=replaceCutClip(project,cut,shot.key,other.id);
            if(next===project)return notify('当前片段不可修改，请检查任务状态。');
            if(save(next)){pick('');notify('仅替换了此处引用，可撤销。已有成片保留，重新合并后生效。');}
          }}>仅替换当前片段</button>}
          {other && <button disabled={!editable||!!draft} onClick={()=>{if(window.confirm('采用对照版本并同步下游剪辑引用？') && save(adoptClip(project,node.id,other.id)))pick('');}}>采用并同步全部下游</button>}
          <span>本版预估 {clip.estimateCny==null?'未记录':'¥'+clip.estimateCny.toFixed(2)}</span>
          <button disabled={lookup} onClick={cost}>查询实际费用</button><span role="status">{fees[clip.id]}</span></footer></>}
      <section><strong>{cut?'序列镜头':'当前节点'} · 拍摄要求</strong><p>{shot.config.prompt}</p>
        {reading && <p>{reading.summary}</p>}{gaps.map(note=><p key={note}>{note}</p>)}
        <button disabled={!editable} onClick={()=>append(cameraDraft(shot.config.prompt,index,shots.length))}>添加摄影建议</button>
        <p><small>下方修改只追加到当前节点。不会改写历史成片或自动付费。选用前请核对机位、光线与原要求。</small></p>
        <textarea rows={3} aria-label="补拍草稿" maxLength={1600} value={draft} onChange={e=>{play(false);setDraft(e.target.value);}}/>
        <button disabled={!draft.trim()||!editable||historic} onClick={()=>saveDraft(false)}>保存到当前节点</button>
        <button disabled={!draft.trim()||!editable||historic} onClick={()=>saveDraft(true)}>保存并补拍预检</button></section>
      {clip && <div key={shot.key+clip.id}><Check shot={shot} previous={previous} suggest={append}/></div>}</>}
  </dialog>;
}
