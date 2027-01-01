import { imageUrl } from '../../../businesses/canvas/image-url.js';
import { CanvasIcon } from './CanvasIcon.js';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { CanvasNode } from '../../../businesses/canvas/canvas-store.js';
import { versionKey, displayedVersion, type CanvasNodeData } from '../../../businesses/canvas/types.js';
import { selectedVideo } from '../../../businesses/canvas/video-flow.js';

export function NodeInspector({node,patch,sync,close,children,locked,downstream}:{
  node:CanvasNode; patch:(fields:Partial<CanvasNodeData>)=>void; sync:(clip:string)=>void;
  close:()=>void; children:ReactNode; locked:boolean; downstream:number;
}) {
  const {data}=node;
  const image=displayedVersion(data);
  const current=image ? versionKey(image) : selectedVideo(node)?.id;
  const versions=data.video ? (data.clips || []).map(v=>({id:v.id,url:v.url,prompt:v.config.prompt}))
    : (data.results || []).map(v=>({id:versionKey(v),url:imageUrl(v.image),prompt:v.config.prompt}));
  const [left,setLeft]=useState(current);
  const [right,setRight]=useState(versions.find(v=>v.id!==current)?.id);
  const [compare,setCompare]=useState(false);
  const favorites=data.favorites || [];
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{ if (compare) dialog.current?.showModal(); },[compare]);
  function column(id:string,set:(id:string)=>void,side:string) {
    const v=versions.find(item=>item.id===id);
    if (!v) return null;
    return <section>
      <select aria-label={side+'侧版本'} value={id} onChange={event=>set(event.target.value)}>
        {versions.map((item,i)=><option key={item.id} value={item.id}>
          V{versions.length-i}{item.id===current?' · 当前':''}{favorites.includes(item.id)?' ★':''}
        </option>)}
      </select>
      {data.video?<video controls preload="metadata" src={v.url}/>:<img src={v.url} alt={side+'侧结果'}/>}
      <footer>
        <button aria-pressed={favorites.includes(id)} onClick={()=>patch({favorites:favorites.includes(id)?
          favorites.filter(k=>k!==id):[...favorites,id]})}>{favorites.includes(id)?'取消收藏':'收藏'}</button>
        <button disabled={locked || current===id} onClick={()=>patch(data.video?{selectedClip:id}:{displayVersion:id})}>
          {current===id?'当前版本':data.video?'设为当前预览':'采用此版'}</button>
        {data.video && downstream>0 && <button className="mov-canvas-primary" disabled={locked}
          onClick={()=>{sync(id);setCompare(false);}}>采用并同步下游（{downstream} 条连线）</button>}
      </footer>
      {data.video && <button disabled={locked} onClick={()=>{
        const {duration,model,ratio,resolution,generateAudio}=data.clips.find(clip=>clip.id===id)!.config;
        patch({video:{...data.video,duration,model,ratio,resolution,generateAudio}});
        setCompare(false);
      }}>恢复规格，保留当前提示词和连线</button>}
      <p>{v.prompt}</p>
    </section>;
  }
  return <section className="mov-inspector" aria-label="节点属性" onKeyDown={event=>{
    event.stopPropagation();
    if (event.key==='Escape' && !compare && !event.nativeEvent.isComposing) close();
  }}>
    <footer><strong><CanvasIcon name="settings"/>节点属性</strong><button aria-label="关闭节点属性" title="关闭" onClick={close}><CanvasIcon name="close"/></button></footer>
    <label>节点名称<input maxLength={60} value={data.title || ''} placeholder="输入自定义名称"
      onChange={e=>patch({title:e.target.value})}/></label>
    {versions.length>1 && <button onClick={()=>{
      setLeft(current);setRight(versions.find(v=>v.id!==current)?.id);setCompare(true);
    }}>对比版本 · {versions.length}</button>}
    {compare && <dialog className="mov-compare" aria-label="版本对比" ref={dialog} onCancel={()=>setCompare(false)}>
      <footer><strong>版本对比</strong><button onClick={()=>setCompare(false)}>完成</button></footer>
      <p>{locked?'任务或执行计划进行中，仅可查看和收藏。':data.video?'预览不影响剪辑。同步会替换本节点所有续拍和合并连线的引用。':
        data.character?.lockedId?'当前只切换预览，已锁定的主形象保持不变。':'采用后将作为下游参考，已有结果不会被删除或自动重做。'}</p>
      <div>{column(left,setLeft,'左')}{column(right,setRight,'右')}</div>
    </dialog>}
    {children}
  </section>;
}
