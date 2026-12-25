import { canvasId } from './canvas-id.js';
import type { Execution } from "./execution.js";
import type { Edge, Node, Viewport } from '@xyflow/react';
import type { CanvasNodeData } from './types.js';

export type CanvasNode = Node<CanvasNodeData & Record<string, unknown>, 'image-generation' | 'image-asset' | 'prompt' | 'storyboard' | 'video-generation' | 'video-extend' | 'video-merge' | 'character'>;
export interface CanvasProject {
  workspace?:string;
  execution?: Execution;
  id: string;
  name: string;
  nodes: CanvasNode[];
  edges: Edge[];
  viewport: Viewport;
  createdAt: number;
  updatedAt: number;
}
const key = 'metaontic-video.canvas.v1';
export const defaultViewport = { x:0, y:0, zoom:1 };

export function hasCanvas(projectId?: string) {
  try { return localStorage.getItem(canvasKey(projectId)) !== null; }
  catch { return false; }
}

function canvasKey(projectId?: string) {
  return projectId ? key + '.project.' + encodeURIComponent(projectId) : key;
}

export function loadCanvas(projectId?: string, name = '未命名画布'): CanvasProject {
  const raw = localStorage.getItem(canvasKey(projectId));
  if (raw) {
    const project = JSON.parse(raw);
    if (!Array.isArray(project.nodes) || !project.viewport) throw new Error('画布记录无法读取');
    return { ...project, edges:Array.isArray(project.edges) ? project.edges : [] };
  }
  return { id:canvasId(), name, nodes:[], edges:[], viewport:defaultViewport, createdAt:Date.now(), updatedAt:Date.now() };
}

export function saveCanvas(project: CanvasProject, projectId?: string) {
  const nodes = project.nodes.map(({ id, type, data, position }) => ({ id, type, data, position }));
  const edges = project.edges.map(({id, source, target, sourceHandle, targetHandle, data}) => ({id,source,target,sourceHandle,targetHandle,data}));
  localStorage.setItem(canvasKey(projectId), JSON.stringify({ ...project, nodes, edges, updatedAt:Date.now() }));
}

export function imageRequest(action: string, fields = {}) { return mediaRequest('image',action,fields); }
export function videoRequest(action: string, fields = {}) { return mediaRequest('video',action,fields); }

async function mediaRequest(kind:'image'|'video',action:string,fields:object) {
  const response = await fetch(new URL('/metaontic-video/canvas-' + kind, document.baseURI), {
    method:'POST', headers:{ 'Content-Type':'application/json' },
    body:JSON.stringify({ action, ...fields }),
  });
  const data = await response.json().catch(() => {
    throw new Error(response.ok ? '画布服务返回空响应，请重新检查模型。' :
      `Harness 画布服务未就绪（HTTP ${response.status}），请重新检查模型。`);
  });
  if (!response.ok) throw Object.assign(new Error(data.message || '画布服务暂不可用'), { rejected:data.rejected });
  return data;
}
