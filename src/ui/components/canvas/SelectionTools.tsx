import { NodeToolbar, Position, useViewport, type Connection } from '@xyflow/react';
import { quickLinks, type Guides } from '../../../businesses/canvas/interactions.js';
import type { CanvasProject } from '../../../businesses/canvas/canvas-store.js';

export function AlignmentLines({guides}:{guides:Guides}) {
  const {x,y,zoom}=useViewport();
  return <>
    {guides.x!==undefined && <i className="mov-guide" style={{left:x+guides.x*zoom,width:1,top:0,bottom:0}}/>}
    {guides.y!==undefined && <i className="mov-guide" style={{top:y+guides.y*zoom,height:1,left:0,right:0}}/>}
  </>;
}

export function SelectionTools({project,models,connect,group,copy,selectGroup,preview}:{
  project:CanvasProject; models:string[]; connect:(link:Connection)=>void; group:(name?:string)=>void;
  copy:()=>void; selectGroup:(id:string)=>void; preview:()=>void;
}) {
  const {y,zoom}=useViewport();
  const selected=project.nodes.filter(n=>n.selected);
  if (!selected.length || selected.some(n=>n.dragging)) return null;
  const first=selected[0];
  const shared=first.data.group && selected.every(n=>n.data.group?.id===first.data.group.id) ? first.data.group : undefined;
  const options=selected.length===1?quickLinks(project,first,models):[];
  const media=first.data.asset || first.data.results?.length || first.data.clips?.length || first.data.exports?.length;
  const tools=<div className="mov-selection nodrag nopan nowheel" role="toolbar" aria-label="选中节点操作">
      <strong>{selected.length===1?'节点 '+(project.nodes.indexOf(first)+1):'已选 '+selected.length}</strong>
      {shared && <button onClick={()=>selectGroup(shared.id)}>选中整组</button>}
      {(selected.length>1 || shared) && <form key={shared?.id || selected.map(n=>n.id).join()} onSubmit={e=>{
        e.preventDefault();
        const name=String(new FormData(e.currentTarget).get('name')).trim();
        if (name) group(name);
      }}>
        <input name="name" aria-label="分组名称" defaultValue={shared?.name || '新分组'} maxLength={32} required/>
        <button>{shared?'改名':'编组'}</button>
      </form>}
      {shared && <button onClick={()=>group()}>解组</button>}
      {options.length>0 && <select aria-label="快捷连线" value="" onChange={e=>{
        const option=options[Number(e.target.value)];
        if (e.target.value && option) connect(option.link);
      }}>
        <option value="">快捷连线…</option>
        {options.map(({label},i)=><option key={i} value={i}>{label}</option>)}
      </select>}
      {selected.length===1 && Boolean(media) && <button onClick={preview}>预览</button>}
      <button onClick={copy}>复制</button>
    </div>;
  // Keep controls reachable when the selection extends above the visible canvas.
  if (y+Math.min(...selected.map(n=>n.position.y))*zoom<130)
    return <div className="mov-selection-dock">{tools}</div>;
  return <NodeToolbar nodeId={selected.map(n=>n.id)} isVisible position={Position.Top} offset={12}>
    {tools}
  </NodeToolbar>;
}
