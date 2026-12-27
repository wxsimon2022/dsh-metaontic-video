import { taskLocked } from './video-flow.js';
import type { CanvasProject } from './canvas-store.js';

export type GraphEdit = { before: CanvasProject; after: CanvasProject };

/** Apply only the graph fields changed by this edit. Preserve live task and result data. */
export function restoreGraph(current: CanvasProject, from: CanvasProject, to: CanvasProject): CanvasProject | null {
  const fromNodes = new Map(from.nodes.map(node => [node.id,node]));
  const toNodes = new Map(to.nodes.map(node => [node.id,node]));
  const removed = (id: string) => fromNodes.has(id) && !toNodes.has(id);
  if (current.nodes.some(node => removed(node.id) && taskLocked(node.data))) return null;
  const nodes = current.nodes.filter(node => !removed(node.id)).map(node => {
    const start = fromNodes.get(node.id);
    const end = toNodes.get(node.id);
    if (!start || !end) return node;
    const group=start.data.group!==end.data.group ? end.data.group : node.data.group;
    const moved = start.position.x !== end.position.x || start.position.y !== end.position.y;
    const original = start.data.config;
    const desired = end.data.config;
    const live = node.data.config;
    // Explicit restore-config edits can be undone without overwriting later typing.
    const config = original && desired && live ? {
      ...live,
      ratio:live.ratio === original.ratio ? desired.ratio : live.ratio,
      quality:live.quality === original.quality ? desired.quality : live.quality,
      prompt:live.prompt === original.prompt ? desired.prompt : live.prompt,
      model:live.model === original.model ? desired.model : live.model,
      reference:original.reference !== desired.reference ? desired.reference : live.reference,
    } : live;
    const promptChanged=start.data.video && end.data.video && start.data.video.prompt!==end.data.video.prompt &&
      node.data.video===start.data.video;
    const synced=start.data.shotLink!==end.data.shotLink && node.data.shotLink===start.data.shotLink &&
      node.data.video===start.data.video;
    return {
      ...node,
      position:moved ? end.position : node.position,
      data:synced?{...node.data,shotLink:end.data.shotLink,video:end.data.video}:promptChanged?{...node.data,video:end.data.video}:config === live && group===node.data.group ? node.data : { ...node.data, config, group },
    };
  });
  const liveIds = new Set(nodes.map(node => node.id));
  for (const node of to.nodes) if (!fromNodes.has(node.id) && !liveIds.has(node.id)) nodes.push(node);
  // Restore edge order for storyboard cuts while retaining notes edited after the move.
  const liveEdges = new Map(current.edges.map(edge => [edge.id,edge]));
  const previous = new Map(from.edges.map(edge => [edge.id,edge]));
  const edges = to.edges.map(edge => {
    const live = liveEdges.get(edge.id);
    const start = previous.get(edge.id);
    if (!live || !start) return edge;
    return start.data !== edge.data && live.data === start.data ? {...live,data:edge.data} : live;
  });
  return { ...current, nodes, edges };
}
