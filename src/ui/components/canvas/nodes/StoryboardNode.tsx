import { useEffect, useState } from 'react';
import { scriptFor, type Shot } from '../../../../businesses/canvas/workflow.js';

import type {CanvasProject} from '../../../../businesses/canvas/canvas-store.js';

type Ratio='16:9'|'9:16';
export function StoryboardNode({ name, shots, update, move, remove, project, stage }: {
  project:CanvasProject; stage:(ratio:Ratio,review:boolean,shots:string[],fork:boolean)=>void;
  name:string; shots:Shot[]; update:(id:string,fields:Record<string,unknown>)=>void;
  move:(id:string,delta:number)=>void; remove:(id:string)=>void;
}) {
  const [playing,setPlaying] = useState<string>();
  const [message,setMessage] = useState('');
  const [fork,setFork]=useState(false);
  const [ratio,setRatio]=useState<Ratio>();
  const [error,setError]=useState('');
  const [selected,setSelected]=useState<string[]>([]);
  const chosen=shots.filter(s=>selected.includes(s.id));
  const ids=new Set(shots.map(s=>s.id));
  const frames=new Set(project.edges.filter(e=>ids.has(e.id)).map(e=>e.source));
  const linked=project.edges.some(e=>frames.has(e.source)&&['first','references'].includes(e.targetHandle));
  function prepare() {
    const first=project.edges.find(e=>e.id===shots[0].id)?.source;
    const aspect=project.nodes.find(n=>n.id===first)?.data.config?.ratio;
    setPlaying(undefined);
    setFork(false);
    setSelected([...ids]);
    setRatio(aspect==='9:16'?'9:16':'16:9');
    setError('');
  }
  function add(review:boolean) {
    if (!ratio) return;
    try {stage(ratio,review,chosen.map(s=>s.id),fork);setRatio(undefined);setMessage('已同步视频草稿，可撤销。');}
    catch(e) {setError(e.message);}
  }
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
      {displayed.image ? <img loading="lazy" decoding="async" src={displayed.image.url} alt={displayed.image.name} draggable={false}/> : <span>等待出图</span>}
      {active && <small>镜头 {index+1} / {shots.length} · {active.note}</small>}
    </div>
    <footer><strong>{shots.length} 镜头 · {shots.reduce((total,s)=>total+s.seconds,0)} 秒</strong>
      <button onClick={()=>setPlaying(active ? undefined : shots[0].id)}>{active ? '停止' : '顺序预览'}</button></footer>
    {project.execution && <small>运行期间请先结束本次任务，再编辑分镜。</small>}
    <div className="mov-shot-list">
      {shots.map((shot,n)=><div key={shot.id} className="mov-shot" data-active={active?.id === shot.id}>
        <button aria-label={'从镜头 '+(n+1)+' 预览'} onClick={()=>setPlaying(shot.id)}>
          {shot.image ? <img loading="lazy" decoding="async" src={shot.image.url} alt=""/> : '待生成'}<span>{String(n+1).padStart(2,'0')}</span>
        </button>
        <div>
          {shot.cast.length>0 && <small>出镜 · {shot.cast.join('、')}</small>}
          {shot.castError && <small role="alert">{shot.castError}</small>}
          <textarea disabled={!!project.execution} aria-label={'镜头 '+(n+1)+' 描述'} maxLength={5000} value={shot.note}
            onChange={e=>update(shot.id,{note:e.target.value})}/>
          <footer>
            <select disabled={!!project.execution} aria-label={'镜头 '+(n+1)+' 时长'} value={shot.seconds} onChange={e=>update(shot.id,{seconds:Number(e.target.value)})}>
              {Array.from({length:15},(_,i)=><option value={i+1} key={i}>{i+1} 秒</option>)}
            </select>
            <button disabled={!!project.execution || !n} onClick={()=>move(shot.id,-1)}>上移</button>
            <button disabled={!!project.execution || n===shots.length-1} onClick={()=>move(shot.id,1)}>下移</button>
            <button disabled={!!project.execution} onClick={()=>remove(shot.id)}>移除</button>
          </footer>
        </div>
      </div>)}
    </div>
    <footer><button onClick={download}>导出脚本</button>
      <button onClick={async()=>{
        try { await navigator.clipboard.writeText(script); setMessage('已复制，可粘贴给视频创作助手。'); }
        catch { setMessage('剪贴板不可用，请导出脚本。'); }
      }}>复制分镜</button></footer>
    {ratio ? <div className="mov-shot-stage">
      <footer><strong>{linked?'同步视频草稿':'转为视频草稿'}</strong>
        <select aria-label="视频草稿画幅" value={ratio} onChange={e=>setRatio(e.target.value as Ratio)}>
          <option value="16:9">横屏 16:9</option><option value="9:16">竖屏 9:16</option>
        </select></footer>
      {linked && <label>已有视频
        <select value={fork?'new':'sync'} onChange={e=>{setFork(e.target.value==='new');setError('');}}>
          <option value="sync">同步原草稿，保留历史版本</option>
          <option value="new">另建一组，保留原稿</option>
        </select></label>}
      <div className="mov-shot-picks"  role="group" aria-label="选择转为视频的镜头">
        {shots.map((shot,i)=><button key={shot.id} aria-pressed={selected.includes(shot.id)}
          onClick={()=>{setError('');setSelected(old=>old.includes(shot.id)?old.filter(id=>id!==shot.id):[...old,shot.id]);}}>
          {selected.includes(shot.id)?'✓ ':''}镜头 {i+1}</button>)}
      </div>
      <small>已选 {chosen.length} 镜 · {chosen.reduce((sum,s)=>sum+s.seconds,0)} 秒。按当前顺序、时长、画幅和描述{fork?'新建':'同步'}视频{chosen.length>1?'并连接合并节点':''}。保留原节点，付费生成前逐项确认。</small>
      {project.execution && <small>添加时会结束本组已完成的出图计划，保留出图结果。未完成的计划请先在「查看工作流」中处理。</small>}
      {error && <small role="alert">{error}</small>}
      <footer><button onClick={()=>setRatio(undefined)}>取消</button>
        <button disabled={!chosen.length} onClick={()=>add(false)}>保存草稿</button>
        <button className="mov-canvas-primary" disabled={!chosen.length} onClick={()=>add(true)}>保存并查看计划</button></footer>
    </div> : <button className="mov-canvas-primary" onClick={prepare}>{linked?'同步到视频':'分镜转视频'}</button>}
    <small role="status">{message || '静态分镜预览 · 脚本仅含文字，参考图需另附。'}</small>
  </section>;
}
