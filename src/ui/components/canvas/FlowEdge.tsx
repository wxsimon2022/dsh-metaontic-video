import { BaseEdge, getBezierPath, type EdgeProps } from '@xyflow/react';

function FlowEdge({id,sourceX,sourceY,sourcePosition,targetX,targetY,targetPosition,markerEnd,style,data}:EdgeProps) {
  const insert=data?.insert;
  const [path,x,y]=getBezierPath({sourceX,sourceY,sourcePosition,targetX,targetY,targetPosition,curvature:.32});
  return <g>
    <title>{String(data?.hint||'')}</title>
    <path className="mov-link-halo" style={style} d={path} aria-hidden="true"/>
    <BaseEdge id={id} path={path} markerEnd={markerEnd} style={style} interactionWidth={24}/>
    <path className="mov-link-pulse" d={path} aria-hidden="true"/>
    {typeof insert==='function' && <foreignObject x={x-18} y={y-18} width={36} height={36} className="mov-add-wire">
      <button type="button" className="nodrag nopan" title={'插入'+data.kind+'节点'} aria-label={'插入'+data.kind+'节点'}
        onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}
        onClick={e=>{e.stopPropagation();insert(id);}}>+</button>
    </foreignObject>}
  </g>;
}

export const edgeTypes={flow:FlowEdge};
