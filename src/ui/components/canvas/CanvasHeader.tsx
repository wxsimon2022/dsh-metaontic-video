export function CanvasHeader({ name, rename, back, backLabel, projectCanvas }: { name: string; rename: (name: string) => void; back: () => void; backLabel?:string; projectCanvas: boolean }) {
  return <header><button onClick={back}>{backLabel ? '← '+backLabel : projectCanvas ? '← 返回项目' : '← 返回项目列表'}</button><input aria-label="画布名称" maxLength={80}
    onKeyDown={event => event.stopPropagation()} onKeyUp={event => event.stopPropagation()}
    value={name} onChange={event => rename(event.target.value)} /><span>创作画布</span></header>;
}
