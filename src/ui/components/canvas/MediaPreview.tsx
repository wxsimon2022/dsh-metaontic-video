import { imageUrl } from '../../../businesses/canvas/image-url.js';
import { useEffect, useRef, useState } from 'react';
import type { ImageRef } from '../../../businesses/canvas/types.js';

export function MediaImage({ image, large = false }: { image: ImageRef; large?: boolean }) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  return <span className={large ? 'mov-canvas-media mov-canvas-media-large' : 'mov-canvas-media'}>
    {!ready && <span role="status">{failed ? '图片无法加载，请重新上传原图' : '正在加载图片…'}</span>}
    {!failed && <img src={imageUrl(image)} alt={image.name} draggable={false} loading={large ? 'eager' : 'lazy'}
      onLoad={() => setReady(true)} onError={() => setFailed(true)} />}
  </span>;
}

export function ImagePreview({ image, preview }: { image: ImageRef; preview: (image: ImageRef) => void }) {
  return <button className="mov-canvas-preview nodrag nopan" onClick={() => preview(image)} aria-label={'查看大图 · ' + image.name}>
    <MediaImage key={image.url} image={image} />
  </button>;
}

export function ImageDownload({ image }: { image: ImageRef }) {
  return <a href={imageUrl(image)} target="_blank" rel="noreferrer" download={image.name}>下载／打开原图</a>;
}

export type PreviewItem=ImageRef & {video?:boolean};

export function MediaDialog({image,items,close}:{image:PreviewItem;items:PreviewItem[];close:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [gallery]=useState(()=>[...new Map([image,...items].map(item=>[item.url,item])).values()]);
  const [index,setIndex]=useState(0);
  const [zoom,setZoom]=useState(1);
  const stage=useRef<HTMLDivElement>(null);
  const item=gallery[index];
  useEffect(()=>{dialog.current?.showModal();},[]);
  function step(delta:number) {
    setIndex(i=>(i+delta+gallery.length)%gallery.length);
    setZoom(1);
  }
  function scale(delta:number) { setZoom(z=>Math.min(4,Math.max(1,z+delta))); }
  useEffect(()=>{
    const el=stage.current;
    if (el) {el.scrollLeft=(el.scrollWidth-el.clientWidth)/2;el.scrollTop=(el.scrollHeight-el.clientHeight)/2;}
  },[index,zoom]);
  return <dialog ref={dialog} className="mov-canvas-media-dialog mov-gallery" data-expanded="true"
    aria-label="素材预览" onCancel={e=>{e.preventDefault();close();}}
    onKeyDown={e=>{
      e.stopPropagation();
      if ((e.target as HTMLElement).tagName==='VIDEO') return;
      if (e.key==='ArrowLeft' || e.key==='ArrowRight') {e.preventDefault();step(e.key==='ArrowLeft'?-1:1);}
      if (!item.video && e.key==='+') scale(.25);
      if (!item.video && e.key==='-') scale(-.25);
    }} onWheel={e=>e.stopPropagation()}>
    <header><strong>{index+1} / {gallery.length}</strong><span>{item.name}</span><button autoFocus onClick={close}>关闭</button></header>
    <div className="mov-gallery-stage" ref={stage}>
      {item.video?<video key={item.url} src={item.url} controls playsInline/>:
        <div style={{width:zoom*100+'%',height:zoom*100+'%'}} onDoubleClick={()=>setZoom(zoom===1?2:1)}>
          <MediaImage key={item.url} image={item} large/>
        </div>}
    </div>
    <footer>
      <button disabled={gallery.length<2} onClick={()=>step(-1)}>← 上一个</button>
      {!item.video && <>
        <button aria-label="缩小图片" disabled={zoom<=1} onClick={()=>scale(-.25)}>−</button>
        <button title="恢复适应窗口" onClick={()=>setZoom(1)}>{Math.round(zoom*100)}%</button>
        <button aria-label="放大图片" disabled={zoom>=4} onClick={()=>scale(.25)}>＋</button>
      </>}
      <a href={item.video ? item.url : imageUrl(item)} target="_blank" rel="noreferrer" download>打开原件</a>
      <button disabled={gallery.length<2} onClick={()=>step(1)}>下一个 →</button>
    </footer>
  </dialog>;
}
