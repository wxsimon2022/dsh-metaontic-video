import { canvasId } from '../../canvas/canvas-id.js';
import { loadCanvas, saveCanvas, type CanvasProject } from '../../canvas/canvas-store.js';
import { castReferences, type CharacterEntry } from '../../canvas/characters.js';

export const studioKey = 'metaontic-video.studio.v1.';
export function readLocal(key:string, fallback:any) {
  try {
    const result = JSON.parse(localStorage.getItem(studioKey + key) || 'null');
    if (result && typeof result === 'object' && !Array.isArray(result)) return result;
  } catch { /* unavailable storage */ }
  return fallback;
}

export function replaceTemplate(value:string, choices:string[], next:string) {
  return [...value.split('\n').filter(line => !choices.includes(line.trim())), next].join('\n').trim().slice(0,4000);
}

export function mentioned(text:string, roles:CharacterEntry[]) {
  const selected = new Set<string>();
  const names = roles.map(item => item.data.character.profile.name.trim()).filter(Boolean).sort((a,b) => b.length-a.length);
  for (const part of text.split('@').slice(1)) {
    const match = names.find(name => part.startsWith(name));
    if (match) selected.add(match);
  }
  return roles.filter(item => selected.has(item.data.character.profile.name.trim()));
}

export function roleReferences(entry:CharacterEntry) {
  return castReferences(entry.data).map(image=>{
    const path=referencePath(image);
    if (!path) throw Error('角色参考图不可用，请重新选择。');
    return path;
  });
}

export function roleReference(entry:CharacterEntry) {
  const image=castReferences(entry.data)[0];
  return image ? referencePath(image) : '';
}

function referencePath(image:{url?:string}) {
  if (!image?.url) return '';
  try {
    const url = new URL(image.url,document.baseURI);
    if (url.origin === new URL(document.baseURI).origin && url.pathname.endsWith('/api/file')) return url.searchParams.get('path') || '';
    return ['http:','https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

export function workspaceTarget(items:any[], workspaceId:string | null | undefined, current:any) {
  if (workspaceId === null) return '';
  const item = items.find(item => item.workspaceId === workspaceId);
  return item?.path || (workspaceId && !item?.sessionIds?.includes(current?.id) ? '' : current?.cwd || '');
}

export function independentCanvases(workspace:string) {
  const rows = [];
  for (let i=0; i<localStorage.length; i++) {
    const key = localStorage.key(i);
    const prefix = 'metaontic-video.canvas.v1.project.';
    if (!key?.startsWith(prefix+'studio%3A')) continue;
    try {
      const id = decodeURIComponent(key.slice(prefix.length));
      const project = loadCanvas(id);
      if (project.workspace === workspace) rows.push({ id, project });
    } catch { /* Isolate an unreadable record. */ }
  }
  return rows.sort((a,b) => b.project.updatedAt-a.project.updatedAt);
}

export function newBoard(workspace:string, name:string, source?:CanvasProject, idea='', input?:{spec:any;roles:CharacterEntry[];refs:any[]}) {
  const id = 'studio:' + canvasId();
  const project = loadCanvas(id,name);
  project.workspace = workspace;
  if (source) {
    // The graph has its own namespace. Keep internal edge/clip IDs but never clone live jobs.
    project.nodes = source.nodes.map(node => {
      const data = { ...node.data };
      delete data.pending; delete data.videoPending; delete data.exportRun;
      if (data.character) data.character = { ...data.character, saved:undefined };
      return { ...node, data };
    });
    project.edges = source.edges;
    project.viewport = source.viewport;
  } else if (input) {
    composerGraph(project,idea,input.spec,input.roles,input.refs);
  } else if (idea.trim()) {
    project.nodes.push({ id:canvasId(), type:'prompt', position:{x:80,y:100}, data:{text:idea.trim()} });
  }
  saveCanvas(project,id);
  return id;
}

// Scope draft persistence to the workspace. Late uploads may only update their originating draft.
export function useStudioValue(React:any, key:string, fallback:any) {
  const init = () => {
    const saved = readLocal(key,{});
    const valid = saved.value != null && typeof saved.value===typeof fallback && Array.isArray(saved.value)===Array.isArray(fallback);
    return {key, value:valid ? saved.value : fallback, failed:false};
  };
  const [state,set] = React.useState(init);
  const current = state.key===key ? state : init();
  if (state.key!==key) set(current);
  React.useEffect(()=>{
    if (current.failed) return;
    try { localStorage.setItem(studioKey+key,JSON.stringify({value:current.value})); }
    catch { set(old=>old.key===key ? {...old,failed:true} : old); }
  },[current]);
  return [current.value,(patch:any)=>set(old=>old.key!==key ? old :
    {key,value:typeof patch==='function'?patch(old.value):patch,failed:false}),current.failed] as const;
}

export function composerGraph(project:CanvasProject, text:string, spec:any, roles:CharacterEntry[], refs:any[]) {
  const target = canvasId();
  const sources = [
    ...roles.map(entry=>({type:'character' as const,data:{...entry.data,pending:undefined},port:'cast'})),
    ...refs.map(ref=>({type:'image-asset' as const,data:{asset:ref},port:'references'})),
  ];
  project.nodes.push({id:target,type:'video-generation',position:{x:sources.length?510:100,y:170},
    data:{video:{model:'',prompt:text,ratio:spec.ratio || '16:9',resolution:spec.quality?.toLowerCase() || '720p',
      duration:Number(spec.duration || 5),generateAudio:true}}});
  sources.forEach(({type,data,port},i)=>{
    const id=canvasId();
    project.nodes.push({id,type,data,position:{x:40,y:120+i*920}});
    project.edges.push({id:canvasId(),source:id,target,sourceHandle:port==='cast'?'cast':'image',targetHandle:port});
  });
}
