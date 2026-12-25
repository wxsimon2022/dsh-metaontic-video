export function CanvasEmptyState({ create, template, browse }: { browse:()=>void; create: () => void; template:()=>void }) {
  return <div className="mov-canvas-empty">
    <h2>从一个镜头开始</h2>
    <p>双击空白处添加节点，拖动端口连接素材</p>
    <div className="mov-start-options">
      <button onClick={template}><strong>三镜头分镜</strong><small>共享提示词 · 图片 · 预览</small></button>
      <button onClick={create}><strong>单张图片</strong><small>从空白画面开始</small></button>
    </div>
    <button className="mov-browse" onClick={browse}>浏览全部模板 →</button>
    <small>创建模板不会提交生成任务</small>
  </div>;
}
