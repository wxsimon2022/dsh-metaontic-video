import { useMemo } from 'react';
import { createHostHeaderRef } from '../../host-header.js';
export function CanvasHeader({ name, rename, back, next, progress, backLabel, projectCanvas }: { name: string; rename: (name: string) => void; back: () => void; next?:()=>void; progress?:string; backLabel?:string; projectCanvas: boolean }) {
  const headerRef=useMemo(createHostHeaderRef,[]);
  return <header ref={headerRef}><button onClick={back}>{backLabel ? '← '+backLabel : projectCanvas ? '← 返回项目' : '← 返回项目列表'}</button><input aria-label="画布名称" maxLength={80}
    onKeyDown={event => event.stopPropagation()} onKeyUp={event => event.stopPropagation()}
    value={name} onChange={event => rename(event.target.value)} /><span>创作画布</span>
    {next && <button className="mov-next-step" title={progress} onClick={next}>{progress} →</button>}</header>;
}
