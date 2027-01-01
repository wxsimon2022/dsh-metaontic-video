import { imageUrl } from '../../../../businesses/canvas/image-url.js';
import { ShotPolish } from '../ShotPolish.js';
import { dialogueHint } from '../../../../businesses/canvas/shot-writing.js';
import { resolveCast } from '../../../../businesses/canvas/cast.js';
import { characterCover } from '../../../../businesses/canvas/characters.js';
import { useEffect, useRef, useState } from 'react';
import { videoCapabilities } from '../../../../businesses/video-generation/providers/capabilities.js';
import { connectedClips, videoInputs, taskLocked } from '../../../../businesses/canvas/video-flow.js';
import type { CanvasNodeData, VideoSettings } from '../../../../businesses/canvas/types.js';
import type { CanvasProject } from '../../../../businesses/canvas/canvas-store.js';
import type { VideoOffer, useCanvasVideo } from '../useCanvasVideo.js';

const labels={first:'首帧',last:'尾帧',references:'参考图'};
const modelLabel=(model:string)=>model.replace(/^doubao-seedance-2-(\d)/,'Seedance 2.$1').replace(/-\d{6}$/,'').replaceAll('-',' ');
const summary=(c:VideoSettings)=>[modelLabel(c.model),c.ratio,c.resolution,c.duration+' 秒',c.generateAudio?'有声':'无声'].join(' · ');

export function VideoApproval({offer,submit,cancel,stale}:{stale?:boolean;offer:VideoOffer;submit:()=>void;cancel:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [acknowledged,acknowledge]=useState(false);
  useEffect(()=>{dialog.current?.showModal();},[]);
  return <dialog ref={dialog} className="mov-canvas-media-dialog mov-video-approval" aria-label="确认视频生成费用"
    onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();cancel();}}>
    <h2>{offer.config.previousId?'确认续拍 1 段视频':'确认生成 1 段视频'}</h2>
    {offer.config.previousId && <p>预估包含原片 {offer.inputSeconds} 秒和新增 {offer.config.duration} 秒。续拍结果单独保存，可再合并。</p>}
    <p>{summary(offer.config)}</p>
    {stale && <label className="mov-reuse-warning"><input type="checkbox" checked={acknowledged} onChange={e=>acknowledge(e.target.checked)}/>
      素材已修改，确认仍使用下方旧版。要更新素材，请取消并运行工作流。</label>}
    <div className="mov-video-images">{offer.config.images.map(({image,role},i)=>
      <figure key={i}><img src={imageUrl(image)} alt={image.name}/><figcaption>{labels[role]}{role==='references'?i+1:''}</figcaption></figure>)}</div>
    <p>本次提交的提示词</p>
    <blockquote>{offer.compiledPrompt || offer.config.prompt}</blockquote>
    {offer.notes?.map((note,i)=><p key={i}>{note}</p>)}
    <strong>预估 ¥{offer.cny.toFixed(2)}</strong>
    <p>按 {offer.priceDate} 参考价估算，实际以渠道结算为准。确认后将提交一次付费生成。</p>
    <footer><button autoFocus onClick={cancel}>取消</button><button className="mov-canvas-primary" disabled={stale && !acknowledged} onClick={submit}>确认并生成</button></footer>
  </dialog>;
}

export function VideoGenerationNode({id,data,project,patch,shared,video,unlink,derive}:{
  id:string; data:CanvasNodeData; project:CanvasProject; patch:(patch:Partial<CanvasNodeData>)=>void;
  derive:(id:string,merge:boolean)=>void; shared?:string; video:ReturnType<typeof useCanvasVideo>; unlink:(id:string)=>void;
}) {
  const c=data.video!;
  const update=(fields:Partial<VideoSettings>)=>patch({video:{...c,...fields}});
  const max=(model:string)=>(videoCapabilities(model).supported_durations_ms?.max || 15000)/1000;
  const extending=project.nodes.find(node=>node.id===id)?.type==='video-extend';
  const previous=extending ? connectedClips(project,id)[0] : undefined;
  const inputs=videoInputs(project,id);
  const pending=data.videoPending;
  const run=pending?.run;
  const clips=data.clips || [];
  const clip=clips.find(item=>item.id===data.selectedClip) || clips[0];
  const [saved,setSaved]=useState<{id:string;message:string}>();
  const [downloading,setDownloading]=useState(false);
  async function download() {
    if (downloading || !clip) return;
    setDownloading(true);
    try {
      const path=await video.download(clip.id);
      setSaved({id:clip.id,message:'已保存到 '+path});
    } catch (error) { setSaved({id:clip.id,message:error.message}); }
    finally { setDownloading(false); }
  }
  const [expanded,setExpanded]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const player=useRef<HTMLVideoElement>(null);
  useEffect(()=>{if (expanded) dialog.current?.showModal();},[expanded]);
  const waiting=video.preparing===id;
  const [polishing,setPolishing]=useState(false);
  const description=[shared,c.prompt].filter(Boolean).join('\n');
  const hint=dialogueHint(description,c.duration,c.generateAudio);
  const hasRoles=polishing && resolveCast(project,id,description).actors.some(a=>characterCover(a.data));
  return <div className="mov-video-node nodrag nopan nowheel">
    <div className="mov-video-screen">
      {clip ? <video key={clip.id} ref={player} src={clip.url} controls playsInline preload="metadata"/> :
        <span>{extending?'续拍':inputs.length ? '图生视频' : '文生视频'} · {c.duration} 秒</span>}
    </div>
    {clip && <>
      <footer>
        <select aria-label="视频版本" value={clip.id} onChange={e=>patch({selectedClip:e.target.value})}>
          {clips.map((item,index)=><option value={item.id} key={item.id}>版本 {clips.length-index} · {item.config.duration}s · {item.config.resolution}</option>)}
        </select>
        <button onClick={()=>{player.current?.pause();setExpanded(true);}}>全屏</button>
        <button disabled={downloading} onClick={download}>{downloading?'下载中…':'下载'}</button>
        <a href={clip.url} target="_blank" rel="noreferrer">原片</a>
      </footer>
      {saved?.id===clip.id && <small role="status">{saved.message}</small>}
      <details><summary>查看生成参数</summary><p>{summary(clip.config)}</p><p>{clip.config.prompt}</p><small>任务 {clip.taskId}</small></details>
      {expanded && <dialog aria-label="视频全屏预览" ref={dialog} data-expanded="true" className="mov-canvas-media-dialog mov-clip-dialog"
        onKeyDown={e=>e.stopPropagation()} onCancel={()=>setExpanded(false)}>
        <video controls autoPlay playsInline src={clip.url}/><footer><button autoFocus onClick={()=>setExpanded(false)}>退出全屏</button></footer>
      </dialog>}
    </>}
    {clip && <footer><button onClick={()=>derive(id,false)}>续拍</button><button onClick={()=>derive(id,true)}>合并导出</button></footer>}
    {extending ? previous?.clip ? <details>
      <summary>原片 · {previous.clip.config.duration} 秒 · {previous.clip.id.slice(0,8)}</summary>
      <div className="mov-video-screen"><video controls preload="metadata" src={previous.clip.url}/></div>
      <button onClick={()=>unlink(previous.edge.id)}>断开原片</button>
    </details> : <small>{previous?'等待原片，可运行工作流':'请连接视频到左侧原片端口'}
      {previous && <button onClick={()=>unlink(previous.edge.id)}>断开原片</button>}</small> : <div className="mov-video-ports"><span>文字</span><span>首帧</span><span>尾帧</span><span>多图参考</span></div>}
    {inputs.length>0 && <div className="mov-video-images">{inputs.map(({edge,image},index)=>
      <button key={edge.id} onClick={()=>unlink(edge.id)} title="移除连接">
        {image ? <img src={imageUrl(image)} alt={image.name}/> : '待出图'}
        <small>{labels[edge.targetHandle]}{edge.targetHandle==='references'?index+1:''} ×</small>
      </button>)}</div>}
    {shared && <div className="mov-shared">{shared}</div>}
    <textarea aria-label="视频描述" maxLength={5000} placeholder="例如，女孩转身微笑，镜头缓慢推近。写好后点「预估费用」…" value={c.prompt}
      onChange={e=>update({prompt:e.target.value})}/>
    <footer>
      <small>{hint || '写清谁在做什么、镜头怎么走、最后停在哪里。'}</small>
      <button disabled={!c.prompt.trim() || waiting || taskLocked(data)} onClick={()=>setPolishing(true)}>AI 润色</button>
    </footer>
    {polishing && <ShotPolish roles={project.nodes.map(n=>n.data.character?.profile.name.trim()).filter(Boolean)}
      brief={{prompt:c.prompt,duration:c.duration,ratio:c.ratio,generateAudio:c.generateAudio,
      mode:extending?'extend':inputs.some(i=>i.edge.targetHandle==='last')?'frames':inputs.some(i=>i.edge.targetHandle==='first')?'first':
        inputs.length || hasRoles?'references':'text'}}
      close={()=>setPolishing(false)} apply={prompt=>{update({prompt});setPolishing(false);}}/>}
    <div className="mov-video-spec">
      <label>模型<select value={c.model} onChange={e=>update({model:e.target.value,duration:Math.min(c.duration,max(e.target.value))})}>
        {!video.models.includes(c.model) && <option value={c.model}>请选择模型</option>}
        {video.models.map(m=><option key={m} value={m}>{modelLabel(m)}</option>)}
      </select></label>
      <label>画幅<select value={c.ratio} onChange={e=>update({ratio:e.target.value as VideoSettings['ratio']})}>
        <option>16:9</option><option>9:16</option></select></label>
      <label>分辨率<select value={c.resolution} onChange={e=>update({resolution:e.target.value as VideoSettings['resolution']})}>
        <option>480p</option><option>720p</option></select></label>
      <label>时长<select value={c.duration} onChange={e=>update({duration:Number(e.target.value)})}>
        {Array.from({length:max(c.model)-3},(_,i)=><option key={i} value={i+4}>{i+4} 秒</option>)}
      </select></label>
    </div>
    <footer><label><input type="checkbox" checked={c.generateAudio} onChange={e=>update({generateAudio:e.target.checked})}/> 生成声音</label>
      {!video.models.length && <button onClick={video.reload}>刷新模型</button>}
      {run?.state==='unknown' ? <button onClick={()=>video.query(id,true)}>查询原任务</button> :
        <button className="mov-canvas-primary" disabled={(extending && !previous?.clip) || waiting || taskLocked(data) || !video.models.includes(c.model) || (!shared && !c.prompt.trim())}
          onClick={()=>video.prepare(id)}>{waiting?'正在预检…':taskLocked(data)?'生成中…':'预估费用'}</button>}
    </footer>
    {pending && <small role="status">{run?.message || (run?.taskId?'正在生成视频':'正在核对提交状态')} {run?.taskId}</small>}
  </div>;
}
