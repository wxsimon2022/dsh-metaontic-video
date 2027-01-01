import { imageUrl } from '../../../businesses/canvas/image-url.js';
import type { CanvasProject } from '../../../businesses/canvas/canvas-store.js';
import { characterCover } from '../../../businesses/canvas/characters.js';
import { resolveCast } from '../../../businesses/canvas/cast.js';

export function CastPicker({project,id,prompt,board,add,remove,library,convertFrames}:{
  project:CanvasProject;id:string;prompt:string;board:boolean;
  convertFrames:()=>void;add:(source:string)=>void;remove:(edge:string)=>void;library:()=>void;
}) {
  const cast=resolveCast(project,id,prompt);
  const choices=project.nodes.filter(n=>n.data.character && !cast.actors.includes(n));
  const conflict=cast.actors.some(n=>characterCover(n.data)) &&
    project.edges.some(e=>e.target===id && (e.targetHandle==='first' || e.targetHandle==='last'));
  return <div className="mov-cast-picker nodrag nopan nowheel">
    <div>
      <strong>{board?'全分镜角色':'出镜角色'}</strong>
      <select aria-label="添加出镜角色" value="" onChange={e=>{
        if (e.target.value==='library') library();
        else if (e.target.value) add(e.target.value);
      }}>
        <option value="" disabled>＋ 选角色</option>
        {choices.map(n=><option key={n.id} value={n.id} disabled={!n.data.character.profile.name.trim()}>
          {n.data.character.profile.name || '未命名'} · 节点 {project.nodes.indexOf(n)+1}
        </option>)}
        <option value="library">打开角色库…</option>
      </select>
    </div>
    {cast.actors.map(actor=>{
      const edge=project.edges.find(e=>e.target===id && e.source===actor.id && e.targetHandle==='cast');
      const ref=characterCover(actor.data)?.image;
      return <div key={actor.id}>
        {ref && <img src={imageUrl(ref)} alt="" draggable={false}/>}
        <span>{actor.data.character.profile.name || '未命名'} · {ref?actor.data.character.lockedId?'已锁定':'当前形象':'仅文字'}</span>
        {edge?<button onClick={()=>remove(edge.id)}>断开</button>:<small>来自描述或分镜</small>}
      </div>;
    })}
    {conflict && <div>
      <small>角色图和首尾帧不能混用。切换后保留图片，但不再指定开头和结尾。</small>
      <button onClick={convertFrames}>切换到多图参考</button>
    </div>}
    <small>{cast.error || (board?'以上角色用于所有镜头。单镜头可在描述中写 @角色名。':'也可在描述中写 @角色名，自动引用画布中的角色。')}</small>
  </div>;
}
