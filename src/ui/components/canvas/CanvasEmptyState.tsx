import { CanvasIcon } from './CanvasIcon.js';
import { useState } from 'react';

const examples={
  image:'清晨的民勤瓜田，一位农人捧起刚摘下的白兰瓜，叶片上有露珠，暖色逆光，真实摄影。',
  video:'女孩走过傍晚的老街，回头微笑。镜头从背后缓慢跟拍，保留风声和脚步声。',
};
export type StartKind=keyof typeof examples;
export function CanvasEmptyState({create,template,browse,plan,roles}:{
  plan:(idea:string,ratio:'9:16'|'16:9')=>void; roles:()=>void;
  create:(kind:StartKind,prompt:string,ratio:'9:16'|'16:9')=>void;template:()=>void;browse:()=>void;
}) {
  const [kind,setKind]=useState<StartKind>('image');
  const [drafts,setDrafts]=useState({image:'',video:''});
  const [ratio,setRatio]=useState<'9:16'|'16:9'>('9:16');
  const update=(text:string)=>setDrafts({...drafts,[kind]:text});
  return <section className="mov-start" aria-label="快速开始">
    <svg className="mov-start-scene" viewBox="0 0 220 96" aria-hidden="true">
      <circle cx="147" cy="43" r="35" fill="currentColor" opacity=".07"/>
      <circle cx="147" cy="43" r="21" fill="currentColor" opacity=".15"/>
      <circle cx="147" cy="43" r="13" fill="#efa553"/>
      <path d="M8 77Q46 72 68 48L89 60 115 33 158 62 189 43 220 56V96H8Z" fill="currentColor" opacity=".16"/>
      <path d="M25 93Q87 46 137 61T220 50V96H25Z" fill="currentColor" opacity=".28"/>
      <path d="M73 96Q149 65 171 71T220 59V96Z" fill="currentColor" opacity=".56"/>
      <path d="M67 31q6-1 9 4 3-7 10-7m4-8q4 0 6 3 2-4 7-5M28 30V10h21m134 0h22v20m0 35v20h-22M49 85H28V65" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round"/>
    </svg>
    <small className="mov-start-kicker"><CanvasIcon name="storyboard"/> METAONTIC CANVAS</small>
    <h2>从第一个镜头开始</h2>
    <p>写下想法，或选择一种方式开始。生成前会确认费用。</p>
    <div className="mov-start-choices">
      <button onClick={()=>plan(drafts[kind],ratio)}><CanvasIcon name="plan"/><strong>AI 智能编排</strong><small>故事拆成分镜</small></button>
      <button onClick={roles}><CanvasIcon name="character"/><strong>选择演员</strong><small>从角色库开始</small></button>
      <button onClick={browse}><CanvasIcon name="template"/><strong>套用模板</strong><small>商品或短片</small></button>
    </div>
    <div className="mov-start-row mov-start-mode">
      <button aria-pressed={kind==='image'} onClick={()=>setKind('image')}><CanvasIcon name="image"/>做一张图</button>
      <button aria-pressed={kind==='video'} onClick={()=>setKind('video')}><CanvasIcon name="video"/>做一段视频</button>
      <button onClick={template}>试试三镜头分镜</button>
    </div>
    <div className="mov-start-composer">
      <textarea aria-label="创作想法" maxLength={5000} placeholder={'例如，'+examples[kind]}
        value={drafts[kind]} onChange={e=>update(e.target.value)}/>
      <div className="mov-start-row">
        <button onClick={()=>update(examples[kind])} disabled={!!drafts[kind].trim()}>填入示例</button>
        <select aria-label="画面方向" value={ratio} onChange={e=>setRatio(e.target.value as typeof ratio)}>
          <option value="9:16">竖屏 9:16</option><option value="16:9">横屏 16:9</option>
        </select>
        <button className="mov-canvas-primary" disabled={!drafts[kind].trim()} onClick={()=>create(kind,drafts[kind].trim(),ratio)}>
          {kind==='image'?'创建图片草稿':'创建视频草稿'}</button>
      </div>
    </div>
    <footer><small>{kind==='image'?'默认 1K 预览':'默认 5 秒 · 720p'}，创建后可修改</small>
      <button onClick={browse}>浏览全部模板 →</button></footer>
  </section>;
}
