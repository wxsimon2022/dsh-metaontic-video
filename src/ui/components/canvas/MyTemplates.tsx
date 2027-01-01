import { imageUrl } from '../../../businesses/canvas/image-url.js';
import { useEffect, useRef, useState } from 'react';
import type { CanvasProject } from '../../../businesses/canvas/canvas-store.js';
import type { ImageRef } from '../../../businesses/canvas/types.js';
import { captureTemplate, listTemplates, maxTemplateBytes, parseTemplate, saveTemplate,
  type CustomInput, type CustomTemplate } from '../../../businesses/canvas/custom-templates.js';

function slotDescription(template:CustomTemplate,index:number) {
  const labels:Record<string,string>={first:'首帧',last:'尾帧',reference:'参考图',references:'多图参考',shot:'分镜'};
  return template.edges.filter(e=>e.from===index).map(e=>{
    const target=template.nodes[e.to].data;
    const text=target.video?.prompt || target.config?.prompt || e.note;
    return '节点 '+(e.to+1)+' · '+labels[e.port]+(text?' · '+text.slice(0,30):'');
  }).join(' / ');
}

export function MyTemplates({project,images,workspace,upload,apply,busy,lock}:{
  project:CanvasProject; images:ImageRef[]; workspace:string; upload:(file:File)=>Promise<ImageRef>;
  apply:(input:CustomInput,review:boolean)=>void;busy:boolean;lock:(value:boolean)=>void;
}) {
  const [items,setItems]=useState<ReturnType<typeof listTemplates>>([]);
  const [key,select]=useState('');
  const [name,setName]=useState('');
  const [selected,setSelected]=useState(project.nodes.some(n=>n.selected));
  const [bindings,bind]=useState<Record<number,ImageRef>>({});
  const [error,report]=useState('');
  const [message,notify]=useState('');
  const [deleting,confirmDelete]=useState(false);
  const [raw,setRaw]=useState('');
  const picker=useRef<HTMLInputElement>(null);
  const current=items.find(item=>item.key===key)?.template;
  const slots=current?.nodes.map((n,i)=>n.type==='image-asset'?i:-1).filter(i=>i>=0) || [];
  function choose(id:string) {
    select(id);bind({});report('');notify('');confirmDelete(false);
  }
  function refresh(preferred?:string) {
    const list=listTemplates();
    setItems(list);choose(preferred || list[0]?.key || '');
  }
  useEffect(()=>{try {refresh();} catch {report('本地模板存储不可用。');}},[]);
  function save(template:CustomTemplate) {
    refresh(saveTemplate(template));
    notify('已保存到当前浏览器，可在其他画布中复用。');
    setRaw('');setName('');
  }
  async function handle(action:()=>void | Promise<void>) {
    report('');notify('');lock(true);
    try {await action();}
    catch (e) {report(e.name==='QuotaExceededError'?'模板存储空间不足，请先导出并清理旧模板。':e.message);}
    finally {lock(false);}
  }
  async function share(download:boolean) {
    if (!current) return;
    const data=JSON.stringify(current);
    const filename=current.name.replace(/[^\p{L}\p{N}_-]/gu,'_')+'.canvas.json';
    const file=new File([data],filename,{type:'application/json'});
    if (!download && navigator.canShare?.({files:[file]})) {
      try {await navigator.share({files:[file],title:current.name});return;}
      catch (e) {if (e.name==='AbortError') return;}
    }
    if (!download) {
      try {await navigator.clipboard.writeText(data);notify('已复制模板 JSON，可发送给对方粘贴导入。');return;}
      catch {setRaw(data);notify('当前环境无法直接分享，请复制下方 JSON 或导出文件。');return;}
    }
    const link=document.createElement('a');
    link.href=URL.createObjectURL(file);link.download=filename;
    link.click();window.setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  }
  function insert(review:boolean) {
    if (current) void handle(()=>apply({template:current,images:slots.map(i=>bindings[i])},review));
  }
  const unbound=slots.filter(i=>!bindings[i]).length;
  const ready=unbound===0;
  return <div className="mov-my-templates">
    <fieldset disabled={busy}>
      {project.nodes.some(n=>n.data.character) && <p>模板不包含角色档案和形象，请在角色节点中单独保存到角色库。</p>}
      <form onSubmit={e=>{e.preventDefault();void handle(()=>save(captureTemplate(project,name,selected)));}}>
        <input aria-label="模板名称" placeholder="模板名称" maxLength={64} required value={name} onChange={e=>setName(e.target.value)}/>
        <select aria-label="保存范围" value={selected?'selection':'all'} onChange={e=>setSelected(e.target.value==='selection')}>
          <option value="all">整个画布</option><option value="selection">选中节点（{project.nodes.filter(n=>n.selected).length}）</option>
        </select>
        <button className="mov-canvas-primary" disabled={!project.nodes.length || !name.trim()}>保存模板</button>
      </form>
      <div className="mov-template-row">
        <input hidden type="file" accept=".json,application/json" ref={picker} onChange={e=>{
          const file=e.target.files?.[0];e.target.value='';
          if (file) void handle(async()=>{
            if (file.size>maxTemplateBytes) throw Error('模板不能超过 1 MB。');
            save(parseTemplate(await file.text()));
          });
        }}/>
        <button onClick={()=>picker.current?.click()}>导入 JSON 文件</button>
        <small>只保存在当前浏览器。清除网站数据前请先导出。</small>
      </div>
      <details open={Boolean(raw) || undefined}>
        <summary>粘贴或复制模板 JSON</summary>
        <textarea aria-label="模板 JSON" value={raw} maxLength={maxTemplateBytes} onChange={e=>setRaw(e.target.value)}/>
        <button disabled={!raw.trim()} onClick={()=>void handle(()=>save(parseTemplate(raw)))}>导入文本</button>
      </details>
      {current ? <>
        <select aria-label="已保存模板" value={key} onChange={e=>choose(e.target.value)}>
          {items.map(({key:id,template},i)=><option key={id} value={id}>{i+1}. {template.name}</option>)}
        </select>
        <p>{current.nodes.length} 个节点 · {current.edges.length} 条连线 · {unbound} 张图片待指定</p>
        {slots.map((index,i)=><div className="mov-template-row" key={index}>
          <strong>图片 {i+1}</strong>
          <small>{slotDescription(current,index)}</small>
          {bindings[index] && <img src={imageUrl(bindings[index])} alt={bindings[index].name}/>}
          <select aria-label={'图片 '+(i+1)} value={bindings[index] && !images.some(img=>img.url===bindings[index].url)?-2:images.findIndex(img=>img.url===bindings[index]?.url)}
            onChange={e=>bind({...bindings,[index]:images[Number(e.target.value)]})}>
            <option value="-1">选择画布图片</option>
            {bindings[index] && !images.some(img=>img.url===bindings[index].url) && <option value="-2" disabled>{bindings[index].name}</option>}
            {images.map((img,k)=><option key={img.url} value={k}>{k+1}. {img.name}</option>)}
          </select>
          {workspace && <label className="mov-canvas-file">导入本地图片<input type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif" onChange={e=>{
            const file=e.target.files?.[0];e.target.value='';
            if (file) void handle(async()=>{const image=await upload(file);bind(old=>({...old,[index]:image}));});
          }}/></label>}
        </div>)}
        {!ready && !workspace && <small>请先生成画布图片，或在已登记工作区内导入图片。</small>}
        <details><summary>检查分享内容</summary><pre>{JSON.stringify(current,null,2)}</pre></details>
        <p>包含提示词、模型参数和分镜备注。原图、视频及任务记录不会打包。分享前请检查文字中的敏感信息。</p>
        <div className="mov-template-row">
          <button onClick={()=>void handle(()=>share(true))}>导出 JSON</button>
          <button onClick={()=>void handle(()=>share(false))}>分享模板</button>
          {deleting?<><button onClick={()=>void handle(()=>{localStorage.removeItem(key);refresh();notify('已删除模板，画布不受影响。');})}>确认删除</button>
            <button onClick={()=>confirmDelete(false)}>取消</button></>:<button onClick={()=>confirmDelete(true)}>删除</button>}
        </div>
        {project.execution && <p>当前已有计划，结束原计划后才能规划新增节点。</p>}
        <footer><button disabled={!ready} onClick={()=>insert(false)}>仅添加到画布</button>
          <button className="mov-canvas-primary" disabled={!ready || !!project.execution} onClick={()=>insert(true)}>添加并查看计划</button></footer>
      </>:<p>暂无模板，可保存当前工作流或导入他人分享的模板。</p>}
    </fieldset>
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
  </div>;
}
