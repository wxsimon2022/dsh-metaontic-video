import { canvasId } from '../../canvas/canvas-id.js';
import { imageRequest, loadCanvas, saveCanvas, type CanvasProject } from '../../canvas/canvas-store.js';
import { castReferences, type CharacterEntry } from '../../canvas/characters.js';

export const studioKey = 'metaontic-video.studio.v1.';
export function readLocal(key:string, fallback:any) {
  try {
    const result = JSON.parse(localStorage.getItem(studioKey + key) || 'null');
    if (result && typeof result === 'object' && !Array.isArray(result)) return result;
  } catch { /* unavailable storage */ }
  return fallback;
}

export function replaceTemplate(value:string, choices:string[], next:string, preserveDetails=false) {
  if(!preserveDetails) return [...value.split('\n').filter(line=>!choices.includes(line.trim())),next].join('\n').trim().slice(0,4000);
  const lines=value.split('\n').map(line=>{
    const seed=choices.find(choice=>line.startsWith(choice));
    return seed?line.slice(seed.length):line;
  });
  return [...lines,next].join('\n').replace(/\n{3,}/g,'\n\n').trim();
}

export class StudioRoleError extends Error {
  readonly key:'stRoleMissing'|'stRoleInvalid';
  constructor(key:'stRoleMissing'|'stRoleInvalid',role:string) {
    super(role);
    this.key=key;
  }
}

export function mentioned(text:string, roles:CharacterEntry[],strict=false) {
  const selected = new Set<string>();
  const names = roles.map(item => item.data.character.profile.name.trim()).filter(Boolean).sort((a,b) => b.length-a.length);
  for (const mention of text.matchAll(/(?<![\w.])@([^@，。！？、,!?\s]+)/gu)) {
    const match = names.find(name => text.startsWith('@'+name,mention.index));
    if (match) selected.add(match);
    else if (strict) throw new StudioRoleError('stRoleMissing',mention[1].slice(0,20));
  }
  return roles.filter(item => selected.has(item.data.character.profile.name.trim()));
}

export function roleReferences(entry:CharacterEntry,single=false) {
  try {
    const images=castReferences(entry.data);
    return (single ? images.slice(0,1) : images).map(image=>{
      const path=referencePath(image);
      if (!path) throw Error('Missing reference');
      return path;
    });
  } catch {
    throw new StudioRoleError('stRoleInvalid',entry.data.character.profile.name);
  }
}

export async function localReference(runId:string) {
  const {localPath}=await imageRequest('original',{id:runId});
  if (!localPath) throw Error('Missing original');
  return localPath;
}

export async function localRoleReferences(entry:CharacterEntry,single=false) {
  try {
    const images=castReferences(entry.data);
    return await Promise.all(roleReferences(entry,single).map((value,index)=>
      images[index].runId ? localReference(images[index].runId) : value));
  } catch {
    throw new StudioRoleError('stRoleInvalid',entry.data.character.profile.name);
  }
}

export function roleReference(entry:CharacterEntry) {
  return roleReferences(entry,true)[0] || '';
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

export function supportsProjectCanvas(row?:{projectId?:string;canvasEligible?:boolean}) {
  return Boolean(row?.projectId && row.canvasEligible === true);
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
      if (project.canvasEligible === true && project.workspace === workspace) rows.push({ id, project });
    } catch { /* Isolate an unreadable record. */ }
  }
  return rows.sort((a,b) => b.project.updatedAt-a.project.updatedAt);
}

export function newBoard(workspace:string, name:string, source?:CanvasProject, idea='', input?:{spec:any;roles:CharacterEntry[];refs:any[]}) {
  const id = 'studio:' + canvasId();
  const project = loadCanvas(id,name);
  project.workspace = workspace;
  project.canvasEligible = true;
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
