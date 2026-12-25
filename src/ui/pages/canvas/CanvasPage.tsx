import { WORKBENCH_THEME } from '../../../businesses/video-generation/client/workbench-theme.js';
import { useState } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { createRoot } from 'react-dom/client';
import flowCss from '@xyflow/react/dist/style.css';
import canvasCss from '../../components/canvas/canvas.css';
import { CanvasWorkspace } from '../../components/canvas/CanvasWorkspace.js';
import { loadCanvas, type imageRequest } from '../../../businesses/canvas/canvas-store.js';

export function CanvasPage({ back, workspace, projectId, projectName, launch, seed, backLabel, initialRole, request }: { back:()=>void; workspace:string; projectId?:string; projectName?:string; launch?:string; seed?:string; backLabel?:string; initialRole?:import('../../../businesses/canvas/types.js').CanvasNodeData; request?:typeof imageRequest }) {
  const [initial] = useState(() => { try { return loadCanvas(projectId, projectName); } catch { return null; } });
  return <>
    <style>{WORKBENCH_THEME + `@scope (.mov-canvas) { ${flowCss} }
${canvasCss}`}</style>
    {initial ? <ReactFlowProvider><CanvasWorkspace launch={launch} seed={seed} backLabel={backLabel} initialRole={initialRole} initial={initial} back={back} workspace={workspace} projectId={projectId} request={request} /></ReactFlowProvider> :
      <section className="mov-canvas-unavailable"><button onClick={back}>返回工作台</button><p>无法读取本地画布记录，请检查宿主存储。</p></section>}
  </>;
}

/** React Flow uses its own bundled renderer inside the host slot. */
export function createCanvasPage(React) {
  return function HostCanvasPage(props) {
    const element = React.useRef(null);
    const renderer = React.useRef(null);
    React.useEffect(() => {
      const root = createRoot(element.current);
      renderer.current = root;
      return () => {
        renderer.current = null;
        queueMicrotask(() => root.unmount());
      };
    }, []);
    React.useEffect(() => {
      renderer.current?.render(<CanvasPage {...props} />);
    }, [props.back, props.workspace, props.projectId, props.projectName, props.launch, props.seed, props.backLabel, props.initialRole, props.request]);
    return React.createElement('div', { ref:element, style:{ height:'100%', minHeight:0, position:'relative' } });
  };
}
