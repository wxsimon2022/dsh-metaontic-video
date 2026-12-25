import { useEffect, useState } from 'react';
import { scriptFor, type Shot } from '../../../../businesses/canvas/workflow.js';

export function StoryboardNode({ name, shots, update, move, remove }: {
  name:string; shots:Shot[]; update:(id:string,fields:Record<string,unknown>)=>void;
  move:(id:string,delta:number)=>void; remove:(id:string)=>void;
}) {
  const [playing,setPlaying] = useState<string>();
  const [message,setMessage] = useState('');
  const index = shots.findIndex(shot => shot.id === playing);
  const active = shots[index];
  const displayed = active ?? shots[0];
  const next = shots[index+1]?.id;
  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => setPlaying(next),active.seconds*1000);
    return () => window.clearTimeout(timer);
  },[playing,active?.seconds,next]);
  const script = scriptFor(name,shots);
  function download() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([script],{type:'text/plain;charset=utf-8'}));
    link.download = '分镜脚本.txt';
    link.click();
    window.setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  }
  if (!shots.length) return <div className="mov-shot-empty">将图片节点右侧的圆点拖到这里的左侧端口，按接入顺序添加镜头。</div>;
  return <section className="mov-board nodrag nopan nowheel">
    <div className="mov-shot-screen">
      {displayed.image ? <img src={displayed.image.url} alt={displayed.image.name} draggable={false}/> : <span>等待出图</span>}
      {active && <small>镜头 {index+1} / {shots.length} · {active.note}</small>}
    </div>
    <footer><strong>{shots.length} 镜头 · {shots.reduce((total,s)=>total+s.seconds,0)} 秒</strong>
      <button onClick={()=>setPlaying(active ? undefined : shots[0].id)}>{active ? '停止' : '顺序预览'}</button></footer>
    <div className="mov-shot-list">
      {shots.map((shot,n)=><div key={shot.id} className="mov-shot" data-active={active?.id === shot.id}>
        <button aria-label={'从镜头 '+(n+1)+' 预览'} onClick={()=>setPlaying(shot.id)}>
          {shot.image ? <img src={shot.image.url} alt=""/> : '待生成'}<span>{String(n+1).padStart(2,'0')}</span>
        </button>
        <div>
          {shot.cast.length>0 && <small>出镜 · {shot.cast.join('、')}</small>}
          {shot.castError && <small role="alert">{shot.castError}</small>}
          <textarea aria-label={'镜头 '+(n+1)+' 描述'} maxLength={5000} value={shot.note}
            onChange={e=>update(shot.id,{note:e.target.value})}/>
          <footer>
            <select aria-label={'镜头 '+(n+1)+' 时长'} value={shot.seconds} onChange={e=>update(shot.id,{seconds:Number(e.target.value)})}>
              {Array.from({length:15},(_,i)=><option value={i+1} key={i}>{i+1} 秒</option>)}
            </select>
            <button disabled={!n} onClick={()=>move(shot.id,-1)}>上移</button>
            <button disabled={n===shots.length-1} onClick={()=>move(shot.id,1)}>下移</button>
            <button onClick={()=>remove(shot.id)}>移除</button>
          </footer>
        </div>
      </div>)}
    </div>
    <footer><button onClick={download}>导出脚本</button>
      <button className="mov-canvas-primary" onClick={async()=>{
        try { await navigator.clipboard.writeText(script); setMessage('已复制，可粘贴给视频创作助手。'); }
        catch { setMessage('剪贴板不可用，请导出脚本。'); }
      }}>复制分镜</button></footer>
    <small role="status">{message || '静态分镜预览 · 脚本仅含文字，参考图需另附。'}</small>
  </section>;
}
