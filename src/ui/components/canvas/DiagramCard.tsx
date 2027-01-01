import { imageUrl } from '../../../businesses/canvas/image-url.js';
import {orderProps} from './ShotOrder.js';
import {cameraTags} from '../../../businesses/canvas/production.js';
import {shotTitle} from '../../../businesses/canvas/shot-guide.js';
import {ImageDownload} from './MediaPreview.js';
import {useLayoutEffect,useRef,useState} from 'react';
import {Handle,Position,useUpdateNodeInternals} from '@xyflow/react';
import {clipPort,diagramHeight,shotPort,slotTop} from '../../../businesses/canvas/diagram.js';
import {shotsFor} from '../../../businesses/canvas/workflow.js';
import {connectedClips,selectedVideo,videoInputs} from '../../../businesses/canvas/video-flow.js';
import {displayedVersion,versionKey} from '../../../businesses/canvas/types.js';
import {characterCover} from '../../../businesses/canvas/characters.js';
import type {CanvasNode} from '../../../businesses/canvas/canvas-store.js';
import type {CanvasActions} from './CanvasWorkspace.js';
import {CanvasIcon} from './CanvasIcon.js';

const no=(i:number)=>String(i+1).padStart(2,'0');
export function DiagramCard({id,type,data,actions}:Pick<CanvasNode,'id'|'type'|'data'> & {actions:CanvasActions}){
  const {project,diagram,ports}=actions;
  const connected=(port:string)=>ports.has(id+':'+port);
  const node=project.nodes.find(n=>n.id===id);
  const board=type==='storyboard',text=type==='prompt',merge=type==='video-merge',extend=type==='video-extend';
  const shots=board?shotsFor(project,id):[];
  const cuts=merge?connectedClips(project,id):[];
  const clip=selectedVideo(node);
  const source=merge?cuts[0]?.edge.source:id;
  const frame=!clip&&!data.exports?.length&&(merge||data.video) && source ? videoInputs(project,source).find(v=>v.image)?.image:undefined;
  const image=data.asset || (data.character?characterCover(data):displayedVersion(data))?.image;
  const cover=image||frame;
  const [size,setSize]=useState<{url:string;label:string}>();
  const [playback,setPlayback]=useState<{url:string;seconds:number;progress:number}>();
  const versions=data.video?data.clips?.map(v=>v.id):data.config?data.results?.map(versionKey):undefined;
  const current=versions?.indexOf(clip?.id|| (displayedVersion(data)&&versionKey(displayedVersion(data))))??-1;
  const spec=clip?.config||data.video;
  const videoLabel=spec?.model?.replace(/^doubao-seedance-2-(\d)/,'Seedance 2.$1').replace(/-\d{6}$/,'').replaceAll('-',' ');
  const cutIds=cuts.map(c=>c.edge.id);
  const shotIds=shots.map(s=>s.id);
  const locked=actions.locked(id);
  const dimensions=cover&&size?.url===cover.url?size.label:'';
  const imageRatio=displayedVersion(data)?.config.ratio||data.config?.ratio;
  const result=data.exports?.[0];
  const url=result?.localPath?new URL('api/file?path='+encodeURIComponent(result.localPath),document.baseURI).href:clip?.url;
  const idx=actions.sequence.get(id);
  const suffix=idx===undefined?'':' '+no(idx);
  const title=(node&&shotTitle(node,idx)) || (board?'分镜脚本':text?'创作想法':merge?'合并成片':extend?'续拍':
    data.character?.profile.name || (data.character?'角色设计':data.video?'视频'+suffix:data.asset?.name||'分镜图'+suffix));
  const open=()=>actions.inspect(id);
  const player=useRef<HTMLVideoElement>(null);
  const stop=()=>{
    const el=player.current;
    if(el){el.pause();if(el.readyState)el.currentTime=0;}
  };
  const play=()=>{
    const el=player.current;
    if(el&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
      el.muted=true;
      void el.play().catch(()=>{}); // Explicit preview remains available if autoplay is blocked.
    }
  };
  const preview=()=>{
    stop();
    if(url)actions.preview({url,name:title,video:true});
    else if(image)actions.preview(image);
    else open();
  };
  const generate=()=>data.video?actions.video.prepare(id):actions.prepare(id);
  const pending=data.videoPending || data.pending;
  const state=pending?.run?.state || (pending?'running':data.exportRun?.state);
  const stale=actions.stale.get(id);
  const status=state==='failed'?'生成失败':state==='unknown'?'待核对':state==='running'?'进行中':stale?'待更新':
    url||image?'已完成':merge?'待合并':data.character?'待设计':'待生成';
  const expanded=data.expandedShots&&!data.collapsed;
  const rows=expanded?shots:shots.slice(0,3);
  const height=diagramHeight({data,type},shots.length);
  const update=useUpdateNodeInternals();
  const style=connected('style'),scene=connected('scene');
  useLayoutEffect(()=>{update(id);},[update,id,shots.length,cuts.length,height,type,diagram,style,scene]);
  if(!node)return null;
  const outlet=(port:string,label:string)=><Handle type="source" position={Position.Right} id={port}
    title={data.character?'拖到图片、视频或分镜添加角色':label+' · 点击添加下一步，拖动连线'} className="mov-outlet"
    onClick={e=>{e.stopPropagation();actions.next(id,e.clientX,e.clientY);}}/>;
  const input=(port:string,label:string,top:number,extra=false)=><Handle type="target" position={Position.Left}
    id={port} title={label} style={{top:top+'%'}} className={extra&&!connected(port)?'mov-extra-port':''}/>;
  return <article className="mov-canvas-card mov-diagram-card" data-kind={type} data-run={state} style={{height}}
    data-link-hint={actions.hints.get(id)} data-selected={actions.inspecting===id}>
    {data.character?outlet('cast','添加出镜角色'):text?outlet('text','共享提示词'):data.video?outlet('video','续拍或合并'):
      (data.config||data.asset)?outlet('image','引用图片'):null}
    {(board||data.config||type==='video-generation') && input('cast','出镜角色',13,true)}
    {board && <>
      {input('shot','接入图片',76,true)}
      {style&&<Handle id="style" type="target" position={Position.Left} isConnectable={false} title="整组共用的创意，切到详细连线可分别调整"/>}
      {diagram&&rows.map((s,i)=><Handle key={s.id} type="source" position={Position.Right} id={shotPort(i)} isConnectable={false}
        className="mov-scene-port" style={{top:data.collapsed?(i+1)*100/(Math.min(4,shots.length)+1)+'%':94+i*84}}
        title={'镜头 '+no(i)+' · 编辑分镜'} onClick={open}/>)}
      {diagram&&!expanded&&shots.length>3&&<Handle type="source" position={Position.Right} id={shotPort(3)}
        className="mov-scene-port" isConnectable={false} style={{top:data.collapsed?'80%':321}}
        title={'其余 '+(shots.length-3)+' 镜 · 展开查看'}/>}
    </>}
    {scene && <Handle type="target" position={Position.Left} id="scene" isConnectable={false} title="所属分镜"/>}
    {data.config && <>{input('prompt','共享提示词',30,true)}{input('reference','图片参考',73,true)}</>}
    {data.video && <>{input('prompt','共享提示词',29,true)}
      {extend?input('previous','续拍原片',50):<>
        {input('first','首帧',50)}{input('last','尾帧',71,true)}{input('references','多图参考',87,true)}
      </>}</>}
    {merge && <>{input('clip','接入视频',50,diagram&&!!cuts.length)}
      {diagram&&cuts.map(({edge},i)=><Handle key={edge.id} type="target" position={Position.Left} id={clipPort(i)}
        title={'片段 '+no(i)} isConnectable={false} style={{top:slotTop(i,cuts.length,true)+'%'}}/>)}</>}
    <header title={data.group?.name || title}>
      <span className="mov-kind-icon"><CanvasIcon name={board?'storyboard':text?'prompt':merge?'layout':data.video?'video':data.character?'character':'image'}/></span>
      <strong>{title}</strong>
      {shots.length>3&&!data.collapsed&&<button className="nodrag mov-fold" aria-expanded={!!expanded}
        onClick={()=>actions.patch(id,{expandedShots:!expanded})}>{expanded?'收起':'展开 '+shots.length+' 镜'}</button>}
      <details className="nodrag nopan" onBlur={event=>{
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open=false;
      }} onKeyDown={event=>{
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        event.currentTarget.open=false;
        event.currentTarget.querySelector('summary')?.focus();
      }}><summary aria-label="节点操作">···</summary>
        <div className="mov-canvas-node-menu">
          <button onClick={e=>{e.currentTarget.closest('details').open=false;open();}}>编辑节点</button>
          <button onClick={e=>{e.currentTarget.closest('details').open=false;actions.patch(id,{collapsed:!data.collapsed});}}>{data.collapsed?'展开节点':'折叠节点'}</button>
          <button onClick={event=>{event.currentTarget.closest('details').open=false;actions.copy(id);}}>复制节点</button>
          {image && <ImageDownload image={image}/>}
          {clip && <a href={clip.url} target="_blank" rel="noreferrer" download>打开原片</a>}
          <button disabled={actions.locked(id)} onClick={() => actions.remove(id)}>删除节点</button>
        </div>
      </details></header>
    <div className="mov-node-fast nodrag nopan" role="toolbar" aria-label="快捷操作">
      {(url||image)&&<button onClick={preview}>预览</button>}
      {image&&!data.character&&<>
        <button disabled={locked} title="新建视频草稿，使用当前图片作首帧" onClick={()=>actions.animate(id,'first')}>作首帧</button>
        <button disabled={locked} title="新建视频草稿，使用当前图片作参考图" onClick={()=>actions.animate(id,'references')}>作参考</button>
      </>}
      {clip&&<>
        <button disabled={locked} onClick={()=>actions.derive(id,false)}>续拍</button>
        <button onClick={()=>actions.reviewVideo(id)}>审片补拍</button>
      </>}
      <button onClick={()=>actions.copy(id)}>复制</button>
      {(data.config || data.character || data.video) && <button disabled={actions.locked(id) || !!actions.project.execution}
        onClick={generate}>{state==='failed'?'重试':'生成预检'}</button>}
      <button className="mov-delete" disabled={actions.locked(id)} onClick={()=>actions.remove(id)}>删除</button>
    </div>
    {data.collapsed?<button className="nodrag" onClick={()=>actions.patch(id,{collapsed:false})}>展开节点</button>:
      text?<><p className="mov-idea-copy">{data.text||'点击写下你的创作想法…'}</p>
        <footer><small>共享提示词</small><button className="nodrag" disabled={!data.text?.trim()} onClick={()=>actions.plan(id)}>拆成分镜 →</button></footer></>:
      board?<><div className="mov-scene-rows">
        {rows.map((s,i)=><button className="mov-scene-row nodrag" key={s.id} {...orderProps(shotIds,i,actions.moveShot,locked)} title={'定位镜头 '+no(i)+' 的图片和视频'} onClick={()=>actions.focusShot(s.id)}>
          {s.image?<img draggable={false} loading="lazy" src={imageUrl(s.image)} alt=""/>:<span><CanvasIcon name="image"/></span>}
          <div><small>{no(i)} · {s.seconds}s　{cameraTags(s.note)}</small><strong>{s.note||'待填写描述'}</strong></div>
        </button>)}
        {!shots.length&&<p>将图片输出拖到这里添加镜头</p>}
      </div><footer><small>{shots.length} 镜 · {shots.reduce((t,s)=>t+s.seconds,0)} 秒</small>
        <button className="nodrag" onClick={open}>编辑分镜 →</button></footer></>:
      <><div className="mov-scene-cover" style={{height:height-(merge?158:96)}}
        onMouseEnter={play} onMouseLeave={stop}>
        {cover?<img draggable={false} src={imageUrl(cover)} onLoad={e=>setSize({url:cover.url,label:e.currentTarget.naturalWidth+'×'+e.currentTarget.naturalHeight})} alt={cover.name} loading="lazy"/>:
          url?<video ref={player} key={url} src={url} onLoadedMetadata={e=>{
            const seconds=e.currentTarget.duration;
            if(Number.isFinite(seconds)&&seconds>0)setPlayback({url,seconds,progress:0});
          }} onTimeUpdate={e=>{
            const v=e.currentTarget;
            if(Number.isFinite(v.duration)&&v.duration>0)setPlayback({url,seconds:v.duration,progress:v.currentTime/v.duration});
          }} muted loop preload="metadata" playsInline/>:
          <span><CanvasIcon name={merge?'layout':data.video?'video':data.character?'character':'image'}/>
            <small>{merge?'等待视频片段':data.video?'待生成视频':data.config?'待生成图片':'点击编辑'}</small></span>}
        {(image||url)&&<button className="nodrag mov-open" onClick={preview} aria-label={'预览'+title}>
          <CanvasIcon name={url?'run':'fit'}/></button>}
        {state==='running'&&<progress aria-label="生成中"/>}
        {url&&playback?.url===url&&state!=='running'&&<i className="mov-playhead" style={{width:playback.progress*100+'%'}}/>}
        {spec&&<small>{url&&playback?.url===url?Number(playback.seconds.toFixed(1))+'s':spec.duration+'s 计划'}</small>}
        {(spec||dimensions||imageRatio)&&<span className="mov-media-spec" title={[videoLabel,spec?.resolution].filter(Boolean).join(' · ')}>
          {spec?[spec.resolution,videoLabel].filter(Boolean).join(' · '):[imageRatio,dimensions].filter(Boolean).join(' · ')}
        </span>}
        {!!versions?.length&&<select className="mov-card-versions nodrag nopan nowheel" aria-label={title+'版本'} disabled={locked}
          value={versions[current]} onChange={e=>actions.patch(id,data.video?{selectedClip:e.target.value}:{displayVersion:e.target.value})}>
          {versions.map((key,i)=><option key={key} value={key}>V{versions.length-i} / {versions.length}</option>)}
        </select>}
        {merge&&!!cuts.length&&<div className="mov-cut-strip nodrag nowheel" aria-label="合并时间轴">
          {cuts.map(({edge,clip:part},i)=><button key={edge.id} {...orderProps(cutIds,i,actions.moveShot,locked)}
            style={{flexGrow:part?.config.duration||1}} title={'片段 '+no(i)+(part?' · '+part.config.duration+' 秒':' · 待生成')+' · 拖动排序'}
            data-ready={!!part} onClick={open}>{no(i)}</button>)}
        </div>}
      </div><footer><span title={data.config?.prompt||data.video?.prompt}>
        {merge?cuts.length+' 段 · '+cuts.reduce((s,c)=>s+(c.clip?.config.duration||project.nodes.find(n=>n.id===c.edge.source)?.data.video?.duration||0),0)+' 秒':
          data.config?.prompt||data.video?.prompt||data.character?.profile.name||data.asset?.name||'点击编辑'}</span>
        {state==='failed'&&!merge?<button className="nodrag mov-retry" disabled={actions.locked(id)}
          title={pending?.run?.message||'重新检查参数与费用'} onClick={generate}>失败 · 重试</button>:
          <small data-state={status} title={stale||status}>{status}</small>}</footer>
      {merge&&<div className="mov-cut-actions nodrag">
        {!!cuts.length&&<button onClick={()=>actions.review(id)}>按序审片</button>}
        <button className="mov-canvas-primary" onClick={preview}><CanvasIcon name="run"/>{url?'预览成片':'检查并合并'}</button>
      </div>}</>}
  </article>;
}
