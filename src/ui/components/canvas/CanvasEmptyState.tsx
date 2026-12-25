import { useState } from 'react';

const examples={
  image:'清晨的民勤瓜田，一位农人捧起刚摘下的白兰瓜，叶片上有露珠，暖色逆光，真实摄影。',
  video:'女孩走过傍晚的老街，回头微笑。镜头从背后缓慢跟拍，保留风声和脚步声。',
};
export type StartKind=keyof typeof examples;
export function CanvasEmptyState({create,template,browse}:{
  create:(kind:StartKind,prompt:string,ratio:'9:16'|'16:9')=>void;template:()=>void;browse:()=>void;
}) {
  const [kind,setKind]=useState<StartKind>('image');
  const [drafts,setDrafts]=useState({image:'',video:''});
  const [ratio,setRatio]=useState<'9:16'|'16:9'>('9:16');
  const update=(text:string)=>setDrafts({...drafts,[kind]:text});
  return <section className="mov-start" aria-label="快速开始">
    <h2>今天想做什么？</h2>
    <p>先写想法，再检查画面设置。确认费用后才会生成。</p>
    <div className="mov-start-row">
      <button aria-pressed={kind==='image'} onClick={()=>setKind('image')}>做一张图</button>
      <button aria-pressed={kind==='video'} onClick={()=>setKind('video')}>做一段视频</button>
      <button onClick={template}>试试三镜头分镜</button>
    </div>
    <textarea aria-label="创作想法" maxLength={5000} placeholder={'例如，'+examples[kind]}
      value={drafts[kind]} onChange={e=>update(e.target.value)}/>
    <div className="mov-start-row">
      <button onClick={()=>update(examples[kind])} disabled={!!drafts[kind].trim()}>填入示例</button>
      <select aria-label="画面方向" value={ratio} onChange={e=>setRatio(e.target.value as typeof ratio)}>
        <option value="9:16">竖屏 9:16</option><option value="16:9">横屏 16:9</option>
      </select>
      <button className="mov-canvas-primary" onClick={()=>create(kind,drafts[kind].trim(),ratio)}>
        {kind==='image'?'创建图片草稿':'创建视频草稿'}</button>
    </div>
    <footer><small>{kind==='image'?'默认 1K 预览':'默认 5 秒 · 720p'}，创建后可修改</small>
      <button onClick={browse}>浏览全部模板 →</button></footer>
  </section>;
}
