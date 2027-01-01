import { imageUrl } from '../../../businesses/canvas/image-url.js';
import { MyTemplates } from './MyTemplates.js';
import type { CustomInput } from '../../../businesses/canvas/custom-templates.js';
import { useEffect, useRef, useState } from 'react';
import { templates, templateSummary, type TemplateInput } from '../../../businesses/canvas/templates.js';
import type { CanvasProject } from '../../../businesses/canvas/canvas-store.js';
import type { ImageRef } from '../../../businesses/canvas/types.js';

const icons={
  image:'M3 4h18v16H3z M3 16l6-6 5 5 3-3 4 4 M16 8h.5',
  animate:'M3 4h18v16H3z M10 8l6 4-6 4z',
  product:'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10 M8 4.5l9 5',
  story:'M2 4h20v16H2z M2 8h20 M2 16h20 M9 8v8 M15 8v8',
};

export function TemplateCenter({project,workspace,upload,apply,close}:{
  project:CanvasProject;workspace:string; upload:(file:File)=>Promise<ImageRef>;
  apply:(input:TemplateInput | CustomInput,review:boolean)=>void;close:()=>void;
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const pending=useRef(false);
  const fileInput=useRef<HTMLInputElement>(null);
  const [mine,setMine]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [id,select]=useState<TemplateInput['id']>('image');
  const [drafts,setDrafts]=useState<Partial<Record<TemplateInput['id'],string>>>({});
  const [ratio,setRatio]=useState<TemplateInput['ratio']>('16:9');
  const [asset,setAsset]=useState<ImageRef>();
  const [file,setFile]=useState<File>();
  const [preview,setPreview]=useState('');
  const images=[...new Map(project.nodes.flatMap(n=>[
    ...(n.data.asset?[n.data.asset]:[]),...(n.data.results || []).map(r=>r.image)
  ]).map(i=>[i.url,i])).values()];
  const template=templates.find(t=>t.id===id)!;
  const subject=drafts[id] ?? template.sample;
  const withImage=id==='animate' || id==='product';
  const ready=subject.trim() && (id!=='animate' || file || asset);
  useEffect(()=>{dialog.current?.showModal();},[]);
  useEffect(()=>{
    if (!file) {setPreview('');return;}
    const url=URL.createObjectURL(file);
    setPreview(url);
    return ()=>URL.revokeObjectURL(url);
  },[file]);
  async function insert(review:boolean) {
    if (!ready || pending.current) return;
    pending.current=true;setBusy(true);setError('');
    try {
      const source=withImage?(file?await upload(file):asset):undefined;
      if (dialog.current?.open) apply({id,subject,ratio,asset:source},review);
    } catch (e) { setError(e.message); }
    finally {pending.current=false;setBusy(false);}
  }
  return <dialog ref={dialog} className="mov-canvas-media-dialog mov-templates" aria-label="模板中心"
    onCancel={e=>{e.preventDefault();if (!pending.current && !busy) close();}} onKeyDown={e=>e.stopPropagation()} onPaste={e=>e.stopPropagation()}>
    <header><h2>模板中心</h2><button disabled={busy} onClick={close}>关闭</button></header>
    <nav className="mov-template-row">
      <button disabled={busy} aria-pressed={!mine} onClick={()=>setMine(false)}>内置模板</button>
      <button disabled={busy} aria-pressed={mine} onClick={()=>setMine(true)}>我的模板</button>
    </nav>
    {mine?<MyTemplates project={project} workspace={workspace} images={images} upload={upload} apply={apply} busy={busy} lock={setBusy}/>:<>
    <fieldset disabled={busy}>
      <div className="mov-template-list">{templates.map(t=><button key={t.id} aria-pressed={id===t.id}
        onClick={()=>{if (id!==t.id) {setAsset(undefined);setFile(undefined);}select(t.id);setError('');}}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={icons[t.id]}/></svg>
        <strong>{t.title}</strong><small>{t.summary}</small>
      </button>)}</div>
      <p className="mov-template-summary">{templateSummary(id,Boolean(file || asset))}</p>
      <label>创作描述<textarea maxLength={3600} value={subject} onChange={e=>setDrafts({...drafts,[id]:e.target.value})}/></label>
      <div className="mov-template-row">画幅
        {(['16:9','9:16'] as const).map(value=><button key={value} aria-pressed={ratio===value} onClick={()=>setRatio(value)}>{value}</button>)}
        <button onClick={()=>setDrafts({...drafts,[id]:template.sample})}>恢复示例</button>
      </div>
      {withImage && <>
        <p>{id==='animate'?'选择首帧图片（必选）':'商品图可选，留空将生成首帧'}</p>
        <div className="mov-template-assets">
          {images.map((image,i)=><button key={image.url} title={image.name} aria-pressed={asset?.url===image.url}
            onClick={()=>{setFile(undefined);setAsset(image);}}>
            <img loading="lazy" src={imageUrl(image)} alt={image.name+' '+(i+1)}/></button>)}
          {preview && <img src={preview} alt="待导入图片"/>}
        </div>
        <div className="mov-template-row">
          {workspace?<><button onClick={()=>fileInput.current?.click()}>从本地导入</button>
            <small>{file?.name || asset?.name || 'PNG、JPEG、WebP、GIF · 最大 20 MB'}</small>
            <input hidden ref={fileInput} aria-label="从本地导入" type="file" accept="image/png,image/jpeg,image/webp,image/gif"
            onChange={e=>{const picked=e.target.files?.[0];if (picked) {setAsset(undefined);setFile(picked);setError('');}e.target.value='';}}/></>:
            <small>本地导入需要打开工作区。也可以使用画布上的图片。</small>}
          {(file || asset) && <button onClick={()=>{setFile(undefined);setAsset(undefined);}}>清除图片</button>}
        </div>
      </>}
    </fieldset>
    <small>套用后会新增独立分组，可撤销。示例描述可编辑，付费生成需另行确认。</small>
    {project.execution && <p>已有工作流计划。可先添加模板，结束原计划后再规划新任务。</p>}
    {error && <p role="alert">{error}</p>}
    <footer>
      <button disabled={!ready || busy} onClick={()=>insert(false)}>仅添加到画布</button>
      <button className="mov-canvas-primary" disabled={!ready || busy || !!project.execution} onClick={()=>insert(true)}>添加并查看计划</button>
    </footer>
    </>}
  </dialog>;
}
