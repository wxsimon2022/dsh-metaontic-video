import { useEffect, useRef, useState } from 'react';
import { characterCover, listCharacters, newCharacter, removeCharacter, type CharacterEntry } from '../../../businesses/canvas/characters.js';
import type { CanvasNodeData } from '../../../businesses/canvas/types.js';
import { MediaImage } from './MediaPreview.js';

export function CharacterLibrary({add,close}:{add:(data:CanvasNodeData)=>void;close:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [entries,setEntries]=useState<CharacterEntry[]>([]);
  const [search,setSearch]=useState('');
  const [deleting,setDeleting]=useState('');
  const [error,report]=useState('');
  useEffect(()=>{
    dialog.current?.showModal();
    try {setEntries(listCharacters());} catch {report('无法读取本地角色库。');}
  },[]);
  const visible=entries.filter(e=>{
    const p=e.data.character.profile;
    return [p.name,p.role,p.costume].join(' ').toLowerCase().includes(search.trim().toLowerCase());
  });
  return <dialog ref={dialog} className="mov-canvas-media-dialog mov-cast" aria-label="角色库"
    onKeyDown={e=>e.stopPropagation()} onPaste={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();close();}}>
    <header><h2>角色库 · {entries.length}</h2><button onClick={close}>关闭</button></header>
    <div className="mov-template-row">
      <input type="search" aria-label="搜索角色" placeholder="搜索姓名、身份或服装" value={search} onChange={e=>setSearch(e.target.value)}/>
      <button className="mov-canvas-primary" onClick={()=>add({character:newCharacter()})}>＋ 新建角色</button>
    </div>
    <p>在角色节点中填写档案，导入图片或生成设定图，再保存到角色库。锁定形象后可用同一参考图生成其他视角。</p>
    {error && <p role="alert">{error}</p>}
    {!visible.length && <p>{entries.length?'未找到匹配角色。':'还没有角色，先创建你的第一位短剧演员。'}</p>}
    <div className="mov-cast-grid">{visible.map(entry=>{
      const {character,results}=entry.data;
      const image=characterCover(entry.data)?.image;
      return <article key={entry.id}>
        {image?<MediaImage image={image}/>:<div className="mov-cast-blank">{character.profile.name.slice(0,1)}</div>}
        <strong>{character.profile.name}</strong>
        <small>{character.profile.role || '未填身份'}</small>
        <small>{character.lockedId?'已锁定':'未锁定'} · {results?.length || 0} 个形象</small>
        <footer>{deleting===entry.id?<>
          <button onClick={()=>setDeleting('')}>取消</button>
          <button onClick={()=>{
            try {removeCharacter(entry);setEntries(listCharacters());setDeleting('');}
            catch (e) {report(e.message);}
          }}>确认从库中删除</button>
        </>:<>
          <button onClick={()=>add({...entry.data,pending:undefined})}>加入画布</button>
          <button disabled={Boolean(entry.data.pending && entry.data.pending.run?.state!=='failed')} onClick={()=>setDeleting(entry.id)}>删除</button>
        </>}</footer>
      </article>;
    })}</div>
    <p>仅保存在当前浏览器。图片沿用工作区文件或生成链接，链接可能过期，请另存重要原图。删除库中档案不会删除画布节点。</p>
  </dialog>;
}
