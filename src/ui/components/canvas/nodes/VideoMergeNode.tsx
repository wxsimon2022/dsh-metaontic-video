import { useState } from 'react';
import type { CanvasProject } from '../../../../businesses/canvas/canvas-store.js';
import type { CanvasNodeData } from '../../../../businesses/canvas/types.js';
import { connectedClips } from '../../../../businesses/canvas/video-flow.js';
import type { useCanvasVideo } from '../useCanvasVideo.js';

export function VideoMergeNode({id,data,project,video,move,remove}:{
  id:string; data:CanvasNodeData; project:CanvasProject; video:ReturnType<typeof useCanvasVideo>;
  move:(edge:string,delta:number)=>void; remove:(edge:string)=>void;
}) {
  const items=connectedClips(project,id);
  const clips=items.flatMap(item=>item.clip?[item.clip.id]:[]);
  const running=data.exportRun?.state==='running';
  const history=data.exports || [];
  const [selected,select]=useState('');
  const result=history.find(run=>run.id===selected) || history[0];
  const url=result?.localPath && new URL('api/file?path='+encodeURIComponent(result.localPath),document.baseURI).href;
  return <div className="mov-video-node nodrag nopan nowheel">
    <strong>{items.length} 段 · 约 {items.reduce((sum,item)=>sum+(item.clip?.config.duration || 0),0)} 秒</strong>
    <small>把视频输出连到左侧端口，按下方顺序合并 2–30 段。切换上游版本后需重新连线。</small>
    <div className="mov-cut-list">{items.map(({edge,clip},i)=>
      <div key={edge.id}>
        <details><summary>{i+1}. {clip ? clip.config.duration+' 秒 · '+clip.config.prompt.slice(0,22) : '等待上游视频，可运行工作流'}</summary>
          {clip && <div className="mov-video-screen"><video controls preload="none" src={clip.url}/></div>}
        </details>
        <footer><small>{clip?.id.slice(0,8)}</small>
          <button disabled={running || !i} onClick={()=>move(edge.id,-1)}>上移</button>
          <button disabled={running || i===items.length-1} onClick={()=>move(edge.id,1)}>下移</button>
          <button disabled={running} onClick={()=>remove(edge.id)}>移除</button>
        </footer>
      </div>)}</div>
    <button className="mov-canvas-primary" disabled={running || clips.length!==items.length || clips.length<2 || clips.length>30}
      onClick={()=>{select('');void video.exportClips(id,clips);}}>{running?'导出中…':'本地合并 MP4'}</button>
    {data.exportRun && <small role="status">{data.exportRun.message}</small>}
    {result && url && <>
      <select aria-label="导出历史" value={result.id} onChange={e=>select(e.target.value)}>
        {history.map((run,i)=><option key={run.id} value={run.id}>成片 {history.length-i} · {run.clips.length} 段 · {run.seconds?.toFixed(1)} 秒</option>)}
      </select>
      <div className="mov-video-screen"><video controls playsInline preload="metadata" src={url}/></div>
      <small>{result.localPath}</small><a download href={url}>下载成片</a>
    </>}
  </div>;
}
