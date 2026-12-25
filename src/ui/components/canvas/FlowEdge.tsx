import { BaseEdge, getBezierPath, type EdgeProps } from '@xyflow/react';

function FlowEdge({id,sourceX,sourceY,sourcePosition,targetX,targetY,targetPosition,markerEnd,style}:EdgeProps) {
  const [path]=getBezierPath({sourceX,sourceY,sourcePosition,targetX,targetY,targetPosition,curvature:.32});
  return <>
    <path className="mov-link-halo" style={style} d={path} aria-hidden="true"/>
    <BaseEdge id={id} path={path} markerEnd={markerEnd} style={style} interactionWidth={24}/>
    <path className="mov-link-pulse" d={path} aria-hidden="true"/>
  </>;
}

export const edgeTypes={flow:FlowEdge};
