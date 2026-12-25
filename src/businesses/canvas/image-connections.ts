import type { Connection, Edge } from '@xyflow/react';
import type { CanvasProject } from './canvas-store.js';
import { displayedVersion, type ImageRef } from './types.js';

export function outputImage(project: CanvasProject, id: string) {
  const data = project.nodes.find(node => node.id === id)?.data;
  return data?.asset || (data && displayedVersion(data)?.image);
}

export function connectionError(project: CanvasProject, link: Pick<Connection, 'source' | 'target'> & Partial<Pick<Connection,'sourceHandle'|'targetHandle'>>, models: string[]) {
  if (link.source === link.target) return '节点不能引用自己的图片。';
  const source = project.nodes.find(node => node.id === link.source);
  const target = project.nodes.find(node => node.id === link.target);
  if (!source || !target) return '找不到节点。';
  const text = source.type === 'prompt';
  if (target.data.video) {
    const port=link.targetHandle;
    if (text) return port==='prompt' ? '' : '请接入视频节点的文字端口。';
    if ((!source.data.asset && !source.data.config) || !['first','last','references'].includes(port))
      return '请将图片连至首帧、尾帧或多图参考端口。';
    const images=project.edges.filter(edge=>edge.target===link.target && edge.targetHandle!=='prompt');
    if (images.some(edge=>(edge.targetHandle==='references') !== (port==='references')))
      return '多图参考与首尾帧不能混用，请先移除原有连线。';
    if (images.some(edge=>edge.source===link.source && edge.targetHandle===port)) return '素材已连接。';
    return '';
  }
  const board = target.type === 'storyboard';
  const port = board ? 'shot' : text ? 'prompt' : 'reference';
  if ((link.targetHandle && link.targetHandle !== port) || (text && board)) return '请连接相同类型的端口。';
  if (project.edges.some(edge => edge.source === link.source && edge.target === link.target)) return '这两个节点已经连接。';
  if (board) return source.data.asset || source.data.config ? '' : '请选择图片节点。';
  if (!target.data.config) return '请选择图片生成节点。';
  if (text) return '';
  if (!outputImage(project, link.source)) return '来源节点还没有可引用的图片。';
  if (!models.includes(target.data.config.model)) return '目标节点需先选择支持参考图的图片模型。';

  const seen = new Set<string>();
  const visit = [link.target];
  while (visit.length) {
    const id = visit.pop()!;
    if (id === link.source) return '这条连接会形成循环引用。';
    if (seen.has(id)) continue;
    seen.add(id);
    for (const edge of project.edges) if (edge.source === id) visit.push(edge.target);
  }
  return '';
}

export function replaceImageReference(project: CanvasProject, target: string, image?: ImageRef, edge?: Edge): CanvasProject {
  return {
    ...project,
    edges:[...project.edges.filter(item => item.target !== target || item.targetHandle === 'prompt'), ...(edge ? [edge] : [])],
    nodes:project.nodes.map(node => node.id === target && node.data.config
      ? { ...node, data:{ ...node.data, config:{ ...node.data.config, reference:image } } } : node),
  };
}

export function removeImageLinks(project: CanvasProject, edges: Edge[]) {
  const targets = new Set(edges.filter(edge => !edge.targetHandle || edge.targetHandle === 'reference').map(edge => edge.target));
  const removed = new Set(edges.map(edge => edge.id));
  return {
    ...project,
    edges:project.edges.filter(edge => !removed.has(edge.id)),
    nodes:project.nodes.map(node => targets.has(node.id) && node.data.config
      ? { ...node, data:{ ...node.data, config:{ ...node.data.config, reference:undefined } } } : node),
  };
}
