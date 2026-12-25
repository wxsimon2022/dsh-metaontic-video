import type { Connection, Edge } from '@xyflow/react';
import type { CanvasProject } from './canvas-store.js';
import { displayedVersion, type ImageRef } from './types.js';

export function outputImage(project: CanvasProject, id: string) {
  const data = project.nodes.find(node => node.id === id)?.data;
  return data?.asset || (data && displayedVersion(data)?.image);
}

export function connectionError(project: CanvasProject, link: Pick<Connection, 'source' | 'target'> & Partial<Pick<Connection,'sourceHandle'|'targetHandle'>>, models: string[]) {
  if (link.source === link.target) return '节点不能连接自身。';
  const source = project.nodes.find(node => node.id === link.source);
  const target = project.nodes.find(node => node.id === link.target);
  if (!source || !target) return '找不到节点。';
  if (source.type==='character') {
    if (link.targetHandle!=='cast' || !['storyboard','image-generation','video-generation'].includes(target.type))
      return '请将角色接到分镜、图片或视频的粉色角色端口。';
    if (project.edges.some(e=>e.source===source.id && e.target===target.id)) return '角色已加入。';
    return '';
  }
  if (target.type==='character' || link.targetHandle==='cast') return '请从角色节点连到粉色角色端口。';
  const text = source.type === 'prompt';
  if (source.data.video) {
    if (target.type==='video-merge' && link.targetHandle==='clip') {
      return project.edges.filter(e=>e.target===target.id).length>=30 ? '单次最多合并 30 个片段。' : '';
    }
    if (target.type!=='video-extend' || link.targetHandle!=='previous') return '视频输出只能连接到续拍或合并节点。';
    const queue=[target.id];
    const seen=new Set<string>();
    for (const id of queue) {
      if (id===source.id) return '不能形成循环续拍。';
      if (seen.has(id)) continue;
      seen.add(id);
      for (const edge of project.edges) if (edge.source===id) queue.push(edge.target);
    }
    return '';
  }
  if (target.type==='video-merge') return '请连接视频节点右侧的视频输出。';
  if (target.data.video) {
    const port=link.targetHandle;
    if (text) return port==='prompt' ? '' : '请接入视频节点的文字端口。';
    if (target.type==='video-extend') return '续拍只接受原视频和提示词。';
    if ((!source.data.asset && !source.data.config) || !['first','last','references'].includes(port))
      return '请将图片连至首帧、尾帧或多图参考端口。';
    const images=project.edges.filter(edge=>edge.target===link.target && edge.targetHandle!=='prompt' && edge.targetHandle!=='cast');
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
    edges:[...project.edges.filter(item => item.target !== target || item.targetHandle === 'prompt' || item.targetHandle==='cast'), ...(edge ? [edge] : [])],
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
