import type { CanvasNodeData, CanvasRun, VideoRun } from '../../../businesses/canvas/types.js';

type PollNode = { id: string; data: CanvasNodeData };
const nodeIndex = new WeakMap<PollNode[], Map<string, PollNode>>();

// The editor publishes immutable node arrays. Share one lookup between image
// and video polling instead of walking the board once per active request.
export function pollingNode(nodes: PollNode[], id: string) {
  let index = nodeIndex.get(nodes);
  if (!index) {
    index = new Map(nodes.map(node => [node.id, node]));
    nodeIndex.set(nodes, index);
  }
  return index.get(id);
}

export function sameRun(a: CanvasRun | VideoRun | undefined, b: CanvasRun | VideoRun) {
  return !!a && a.id === b.id && a.state === b.state && a.taskId === b.taskId &&
    a.message === b.message && a.completedAt === b.completedAt &&
    (a as VideoRun).url === (b as VideoRun).url && (a as CanvasRun).image === (b as CanvasRun).image;
}

// Keep the interval stable across unrelated node edits. An explicit unknown
// result always requires manual reconciliation, unlike a lost status response.
export function pollingIds(nodes: PollNode[], mode: 'image' | 'video') {
  return nodes.filter(({data}) => {
    const pending = mode === 'image' ? data.pending : data.videoPending;
    return (pending && (!pending.run || pending.run.state === 'running')) ||
      (mode === 'video' && data.exportRun?.state === 'running');
  }).map(node => node.id);
}

export function startPolling(ids: string[], period: number, poll: (id:string)=>void) {
  if (!ids.length) return;
  const tick = () => ids.forEach(poll);
  tick();
  const timer = window.setInterval(tick, period);
  return () => window.clearInterval(timer);
}
