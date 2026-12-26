import { useRef, useState } from 'react';
import { characterCover, outfits, selectOutfit, characterSet, essentials, designViews, essentialView, canAnchor, characterModel, profileFields, views, type Character } from '../../../../businesses/canvas/characters.js';
import { displayedVersion, versionKey, type CanvasNodeData, type ImageRef } from '../../../../businesses/canvas/types.js';
import { ImageDownload, ImagePreview } from '../MediaPreview.js';
import { imageModelLabel } from './ImageGenerationNode.js';

export function CharacterNode({data,patch,models,preview,upload,choose,generate,resume,save,waiting,reload}:{
  data:CanvasNodeData;patch:(fields:Partial<CanvasNodeData>)=>void;models:string[];
  preview:(image:ImageRef)=>void;upload:(files:File[])=>void;choose:()=>void;generate:()=>void;
  resume:()=>void;save:(asNew:boolean)=>boolean;waiting:boolean;reload:()=>void;
}) {
  const c=data.character!;
  const shown=displayedVersion(data);
  const cover=characterCover(data);
  const {images,count}=characterSet(data);
  const view=essentialView(c.view);
  const blocked=view!=='portrait' && !images.portrait;
  const versions=data.results || [];
  const busy=waiting || Boolean(data.pending && data.pending.run?.state!=='failed');
  const file=useRef<HTMLInputElement>(null);
  const [saved,setSaved]=useState('');
  const model=characterModel(c,models);
  const update=(next:Partial<Character>)=>patch({character:{...c,...next}});
  const field=(key:keyof Character['profile'])=><label key={key}>{profileFields[key]}
    <input maxLength={key==='name'?48:240} value={c.profile[key]} onChange={e=>update({profile:{...c.profile,[key]:e.target.value}})}/>
  </label>;
  const saveEntry=(asNew:boolean)=>{
    if (save(asNew)) setSaved('上次保存到角色库 · '+new Date().toLocaleTimeString());
  };
  return <div className="mov-role nodrag nopan nowheel">
    {shown?<ImagePreview key={shown.image.url} image={shown.image} preview={preview}/>:
      <div className="mov-cast-blank">填写档案生成设定图，或导入角色图片</div>}
    <fieldset disabled={busy}>
      <div className="mov-role-row">
        <button onClick={()=>file.current?.click()}>导入图片</button>
        <input hidden ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={e=>{
          if (e.target.files?.length) upload([e.target.files[0]]);e.target.value='';
        }}/>
        <button onClick={choose}>从素材库选</button>
        {shown && <ImageDownload image={shown.image}/>}
      </div>
      {shown && <>
        <div className="mov-role-row">
          <select aria-label="形象版本" value={versionKey(shown)} onChange={e=>patch({displayVersion:e.target.value})}>
            {versions.map((v,i)=><option key={versionKey(v)} value={versionKey(v)}>
              V{versions.length-i} · {v.config.model?v.config.prompt.split('\n')[0].replace('短剧角色设定图 · ',''):'导入形象'}{c.lockedId===versionKey(v)?' · 已锁定':''}
            </option>)}
          </select>
          <button disabled={!c.lockedId && !canAnchor(shown)} onClick={()=>update({outfitId:undefined,lockedId:c.lockedId?undefined:versionKey(shown),view:c.lockedId?'portrait':'full'})}>{c.lockedId?'解除锁定':'锁定当前形象'}</button>
        </div>
        {cover && <small>生成参考 · {c.lockedId?'锁定版本':'当前预览'} V{versions.length-versions.indexOf(cover)}</small>}
      </>}
      {images.portrait && <label>出镜造型<select value={c.outfitId||''} onChange={e=>patch(selectOutfit(data,e.target.value))}>
        <option value="">跟随最新全身照</option>
        {outfits(data).map(v=><option key={versionKey(v)} value={versionKey(v)}>V{versions.length-versions.indexOf(v)} · {v.config.prompt.match(/^服装与配饰：(.+)$/m)?.[1]||v.image.name}</option>)}
      </select></label>}
      <small>必备角色图 {count}/{essentials.length} · {images.portrait ? essentials.filter(k=>images[k]).map(k=>views[k][0]).join('、') : '先锁定单人正脸特写，再生成全身照'}</small>
      <div className="mov-role-fields">{field('name')}{field('role')}</div>
      <details open={!shown}><summary>外貌、服装与声音</summary>
        <div className="mov-role-fields">{(Object.keys(profileFields) as (keyof Character['profile'])[]).slice(2).map(field)}
          {(['accent','pace','emotion'] as const).map((k,i)=><label key={k}>{['口音','语速','情绪基调'][i]}
            <input maxLength={48} value={c.speech?.[k]||''} onChange={e=>update({speech:{...c.speech,[k]:e.target.value}})}/></label>)}</div>
      </details>
      <div className="mov-role-fields">
        <label>设定图<select value={view} onChange={e=>update({view:e.target.value as Character['view']})}>
          {designViews.map(key=><option disabled={key!=='portrait' && !images.portrait} value={key} key={key}>{views[key][0]}{key==='turnaround'?'（选做，仅供设计）':''} · {views[key][1]}</option>)}
        </select></label>
        <label>清晰度<select value={c.quality} onChange={e=>update({quality:e.target.value as Character['quality']})}>
          <option value="preview">1K 预览</option><option value="high">2K 高清</option>
        </select></label>
      </div>
      <div className="mov-role-row">
        <select aria-label="角色图片模型" value={model} onChange={e=>update({model:e.target.value})}>
          {!models.includes(model) && <option value={model}>请选择模型</option>}
          {models.map(m=><option key={m} value={m}>{imageModelLabel(m)}</option>)}
        </select>
        {!models.length && <button onClick={reload}>检查模型</button>}
        <button className="mov-canvas-primary" disabled={blocked || !models.includes(model) || !c.profile.name.trim()} onClick={generate}>生成设定图</button>
      </div>
      <footer>
        <button disabled={!c.profile.name.trim()} onClick={()=>saveEntry(false)}>{c.saved?'更新角色库':'保存到角色库'}</button>
        {c.saved && <button onClick={()=>saveEntry(true)}>另存为新角色</button>}
      </footer>
    </fieldset>
    {data.pending && <small role="status">{data.pending.run?.message || '正在生成角色设定图…'}</small>}
    {data.pending?.run?.state==='unknown' && <button onClick={resume}>查询原任务</button>}
    {saved && <small role="status">{saved}</small>}
  </div>;
}
