export function NodeMenu({ x, y, prompt, board, video, textSource, source, node, generate, upload, copy, remove, locked }: {
  video:()=>void; prompt:()=>void; board:()=>void; textSource:boolean; x:number; y:number; source?:string; node?:string; generate:()=>void; upload:()=>void;
  copy:()=>void; remove:()=>void; locked:boolean;
}) {
  return <div className="mov-canvas-menu" style={{left:x, top:y}} aria-label={node ? '节点操作' : '添加节点'}>
    {node ? <><button onClick={copy}>复制节点</button><button disabled={locked} onClick={remove}>删除节点</button></> :
      <>
        {!source && <button onClick={prompt}>共享提示词</button>}
        <button onClick={generate}>图片生成</button>
        <button onClick={video}>视频生成</button>
        {!source && <button onClick={upload}>图片素材</button>}
        {!textSource && <button onClick={board}>视频分镜</button>}
      </>}
  </div>;
}
