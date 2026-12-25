import { useEffect, useMemo, useRef, useState } from 'react';
import type { CanvasProject } from '../../../businesses/canvas/canvas-store.js';
import { directory, filters, matchingNodes } from '../../../businesses/canvas/navigation.js';

export function NodeNavigator({project,locate,close}:{
  project:CanvasProject; locate:(id:string)=>void; close:()=>void;
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [query,setQuery]=useState('');
  const [filter,setFilter]=useState<typeof filters[number]>('全部');
  const rows=useMemo(()=>directory(project),[project]);
  const matches=matchingNodes(rows,query,filter);
  useEffect(()=>{
    dialog.current?.showModal();
    dialog.current?.querySelector('input')?.focus();
  },[]);
  return <dialog ref={dialog} className="mov-directory" aria-label="节点目录" onCancel={close}
    onKeyDown={event=>{
      event.stopPropagation();
      if (!['ArrowDown','ArrowUp'].includes(event.key) || event.nativeEvent.isComposing) return;
      event.preventDefault();
      const items=Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('section button'));
      const index=items.indexOf(event.target as HTMLButtonElement);
      if (event.key==='ArrowUp' && index<=0) event.currentTarget.querySelector('input')?.focus();
      else items[index+(event.key==='ArrowDown'?1:-1)]?.focus();
    }}>
    <footer><strong>节点目录 · {matches.length} / {rows.length}</strong><button onClick={close}>关闭</button></footer>
    <input type="search" aria-label="查找节点" placeholder="输入节点编号、角色、分组或提示词" value={query}
      onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{
        if (e.key==='Enter' && !e.nativeEvent.isComposing && matches.length) locate(matches[0].id);
      }}/>
    <nav>{filters.map(name=><button key={name} aria-pressed={filter===name} onClick={()=>setFilter(name)}>{name}</button>)}</nav>
    <section>{matches.map(row=><button key={row.id} onClick={()=>locate(row.id)}>
      <span><b>{row.number} · {row.label}</b><small data-state={row.status}>{row.status}</small></span>
      {row.description && <span title={row.description}>{row.description}</span>}
      <small>{row.group && row.group+' · '}上游 {row.inputs}　下游 {row.outputs}</small>
    </button>)}
    {!matches.length && <p>{rows.length?'没有匹配节点，试试其他关键词或筛选条件。':'还没有节点，可从模板开始。'}</p>}</section>
    <small>↑ ↓ 选择　Enter 定位　Esc 关闭</small>
  </dialog>;
}

type Options = ReturnType<typeof import('../../../businesses/canvas/interactions.js').quickLinks>;
export function PortChooser({choices,choose,close}:{
  choices:Options; choose:(link:Options[number]['link'])=>void; close:()=>void;
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{dialog.current?.showModal();},[]);
  return <dialog ref={dialog} className="mov-directory" onCancel={close} aria-label="选择图片用途">
    <footer><strong>这张图片怎么用？</strong><button onClick={close}>取消</button></footer>
    <section>{choices.map(({link,port})=><button key={link.targetHandle} onClick={()=>choose(link)}>
      <b>{port}</b><small>{link.targetHandle==='first'?'作为视频开始时的画面':link.targetHandle==='last'?
        '作为视频结束时的画面':'参考画面中的人物、物品和场景，不固定首尾帧'}</small>
    </button>)}</section>
  </dialog>;
}
