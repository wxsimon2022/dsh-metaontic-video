import { CanvasIcon } from './CanvasIcon.js';
import { useReactFlow, useViewport } from '@xyflow/react';
export function CanvasControls({ diagram,toggle,reduced, arrange, undo, redo, canUndo, canRedo }: { diagram:boolean; toggle:()=>void; reduced:boolean; arrange:()=>void; undo:()=>void; redo:()=>void; canUndo:boolean; canRedo:boolean }) {
  const flow = useReactFlow();
  const { zoom } = useViewport();
  return <div className="mov-canvas-controls">
    <button onClick={undo} disabled={!canUndo} aria-label="撤销" title="撤销"><CanvasIcon name="undo"/></button>
    <button onClick={redo} disabled={!canRedo} aria-label="重做" title="重做"><CanvasIcon name="redo"/></button>
    <button aria-label="缩小" onClick={() => void flow.zoomOut({duration:reduced?0:140})}>−</button>
    <button title="以当前视野中心恢复 100%" onClick={() => void flow.zoomTo(1,{duration:reduced?0:180})}>{Math.round(zoom * 100)}%</button>
    <button aria-label="放大" onClick={() => void flow.zoomIn({duration:reduced?0:140})}>＋</button>
    <button onClick={toggle} title="流程图按创作顺序展示分镜，详细连线显示每个节点的真实输入">{diagram?'详细连线':'流程图'}</button>
    <button onClick={arrange} title="整理布局"><CanvasIcon name="layout"/><span>整理布局</span></button>
    <button onClick={() => void flow.fitView({ padding:.2 })} title="适应内容"><CanvasIcon name="fit"/><span>适应内容</span></button>
  </div>;
}
