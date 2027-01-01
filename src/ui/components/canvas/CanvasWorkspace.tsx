import { imageUrl } from '../../../businesses/canvas/image-url.js';
import { pollingIds, pollingNode, sameRun, startPolling } from './task-polling.js';
import {shotNumbers,preferredCut} from '../../../businesses/canvas/shot-guide.js';
import {insertOnWire,insertionKind} from '../../../businesses/canvas/insert-node.js';
import {diagramEdges,diagramLayout} from '../../../businesses/canvas/diagram.js';
import {DiagramCard} from './DiagramCard.js';
import {stageStoryboard,bindPlanActor,updateShotDraft,syncCutOrder} from '../../../businesses/canvas/story-video.js';
import { CanvasIcon } from './CanvasIcon.js';
import { NodeInspector } from './NodeInspector.js';
import { ShotDesk } from './ShotDesk.js';
import { adoptClip, createRevisionSelector } from '../../../businesses/canvas/revisions.js';
import { NodeNavigator, PortChooser } from './NodeNavigator.js';
import { creationSteps, taskQueue } from '../../../businesses/canvas/navigation.js';
import { edgeAppearance, edgeFocus, edgeTheme } from './edge-state.js';
import { edgeTypes } from './FlowEdge.js';
import { CastPicker } from './CastPicker.js';
import { imageInputs } from '../../../businesses/canvas/image-inputs.js';
import { CharacterLibrary } from './CharacterLibrary.js';
import { CharacterNode } from './nodes/CharacterNode.js';
import { addCharacterImage, characterConfig, copyCharacter, saveCharacter } from '../../../businesses/canvas/characters.js';
import { AiPlanner } from './AiPlanner.js';
import { compilePlan } from '../../../businesses/canvas/ai-graph.js';
import { applyCustomTemplate, type CustomInput } from '../../../businesses/canvas/custom-templates.js';
import { insertTemplate, type TemplateInput } from '../../../businesses/canvas/templates.js';
import { TemplateCenter } from './TemplateCenter.js';
import { canvasId } from '../../../businesses/canvas/canvas-id.js';
import { ExecutionDialog } from './ExecutionDialog.js';
import { recordAttempt, stepStatus } from '../../../businesses/canvas/execution.js';
import { BatchDialog } from './BatchDialog.js';
import { batchJobs, openPosition, type Job, type Offer } from '../../../businesses/canvas/workbench.js';
import { useCanvasVideo } from './useCanvasVideo.js';
import { VideoApproval, VideoGenerationNode } from './nodes/VideoGenerationNode.js';
import { framesAsReferences, duplicateSelection, selectedVideo, videoEdges, taskLocked, videoDefaults } from '../../../businesses/canvas/video-flow.js';
import { StoryboardNode } from './nodes/StoryboardNode.js';
import { arrange, generationConfig, moveShot, promptFor, shotsFor, starter } from '../../../businesses/canvas/workflow.js';
import { canvasSpec } from '../../../businesses/image-spec.js';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Background, MiniMap, ReactFlow, MarkerType, applyEdgeChanges, applyNodeChanges, useReactFlow, type NodeProps, type XYPosition, type Connection } from '@xyflow/react';
import { CanvasConflict, imageRequest, saveCanvas, type CanvasNode, type CanvasProject } from '../../../businesses/canvas/canvas-store.js';
import { displayedVersion, type CanvasNodeData, type CanvasRun, type ImageConfig, type ImageRef } from '../../../businesses/canvas/types.js';
import { connectionError, outputImage, removeImageLinks, replaceImageReference } from '../../../businesses/canvas/image-connections.js';
import { restoreGraph, type GraphEdit } from '../../../businesses/canvas/graph-history.js';
import { connectionHints, quickLinks, clearDrop, alignDrag, groupSelection, type Guides } from '../../../businesses/canvas/interactions.js';
import { AlignmentLines, SelectionTools } from './SelectionTools.js';
import { MediaDialog, type PreviewItem } from './MediaPreview.js';
import { CanvasHeader } from './CanvasHeader.js';
import { CanvasSidebar } from './CanvasSidebar.js';
import { CanvasControls } from './CanvasControls.js';
import { CanvasEmptyState } from './CanvasEmptyState.js';
import { VideoMergeNode } from './nodes/VideoMergeNode.js';
import { NodeMenu } from './NodeMenu.js';
import { ImageAssetNode } from './nodes/ImageAssetNode.js';
import { ImageGenerationNode, imageModelLabel } from './nodes/ImageGenerationNode.js';

type Ratio='9:16'|'16:9';
export interface CanvasActions {
  diagram:boolean;
  ports:Set<string>;
  sequence:Map<string,number>;
  review:(id:string)=>void;
  focusShot:(id:string)=>void;
  syncShot:(id:string,note:string,seconds:number)=>void;
  next:(id:string,x:number,y:number)=>void;
  plan:(id:string)=>void;
  stage:(id:string,ratio:Ratio,review:boolean,shots:string[],fork:boolean)=>void;
  library:(target:string)=>void;
  connect:(link:Connection)=>void;
  convertFrames:(id:string)=>void;
  animate:(id:string,role?:'first'|'references')=>void;
  reviewVideo:(id:string)=>void;
  saveRole:(id:string,asNew:boolean)=>boolean;
  derive:(id:string,merge:boolean)=>void;
  video: ReturnType<typeof useCanvasVideo>;
  project:CanvasProject;
  hints:Map<string,string>;
  stale:Map<string,string>;
  inspect:(id:string)=>void;
  inspecting?:string;
  updateShot:(id:string,fields:Record<string,unknown>)=>void;
  moveShot:(id:string,delta:number)=>void;
  unlink:(id:string)=>void;
  branch:(id:string)=>void;
  models:string[];
  modelMessage:string;
  reloadModels:()=>void;
  focus:string;
  waiting?:string;
  linked: Set<string>;
  restore:(id:string,config:ImageConfig)=>void;
  clearReference:(id:string)=>void;
  patch:(id:string, data:Partial<CanvasNodeData>)=>void;
  preview:(image:PreviewItem)=>void;
  prepare:(id:string)=>void;
  resume:(id:string)=>void;
  upload:(files:File[],position?:XYPosition,id?:string)=>void;
  choose:(id:string)=>void;
  copy:(id:string)=>void;
  locked:(id:string)=>boolean;
  remove:(id:string)=>void;
  fromImage:(id:string,image:ImageRef)=>void;
}
const Actions = createContext<CanvasActions>(null);

function CanvasCard(props:NodeProps<CanvasNode>) {
  return <DiagramCard {...props} actions={useContext(Actions)}/>;
}

function NodeFields({id,data,type,measured=false}:Pick<CanvasNode,'id'|'type'|'data'> & {measured?:boolean}) {
  const actions=useContext(Actions);
  if (data.config && actions.linked.has(id)) {
    const edge=actions.project.edges.find(e=>e.target===id && e.targetHandle==='reference');
    const reference=edge && outputImage(actions.project,edge.source);
    if (reference) data={...data,config:{...data.config,reference}};
  }
  const patch=(fields:Partial<CanvasNodeData>)=>actions.patch(id,fields);
  const useImage=(image:ImageRef)=>actions.fromImage(id,image);
  const shared=(data.video || data.config) && promptFor(actions.project,id);
  const board=type==='storyboard', text=type==='prompt', merging=type==='video-merge';
  return <>
    {(board || data.config || type==='video-generation') && <CastPicker project={actions.project} id={id} board={board}
      prompt={[shared,data.config?.prompt || data.video?.prompt].filter(Boolean).join('\n')}
      add={source=>actions.connect({source,target:id,sourceHandle:'cast',targetHandle:'cast'})}
      convertFrames={()=>actions.convertFrames(id)} remove={actions.unlink} library={()=>actions.library(id)}/>}
    {data.character ? <><CharacterNode data={data} patch={patch} models={actions.models} preview={actions.preview}
      upload={files=>actions.upload(files,undefined,id)} choose={()=>actions.choose(id)}
      generate={()=>actions.prepare(id)} resume={()=>actions.resume(id)} save={asNew=>actions.saveRole(id,asNew)}
      waiting={actions.waiting===id} reload={actions.reloadModels}/>
      <button className="nodrag nopan" disabled={!data.character.profile.name.trim()} onClick={()=>actions.plan(id)}>以此角色编排分镜</button></> : merging ? <VideoMergeNode id={id} data={data} project={actions.project} video={actions.video}
      move={actions.moveShot} remove={actions.unlink}/> : data.video ? <VideoGenerationNode derive={actions.derive} id={id} data={data} patch={patch} project={actions.project} shared={shared}
      video={actions.video} unlink={actions.unlink}/> : text ? <>
      <textarea className="nodrag nopan nowheel" aria-label="共享提示词" maxLength={4000} placeholder="写下所有镜头共用的主体、场景与风格…" value={data.text ?? ''}
        onChange={event=>patch({text:event.target.value})}/>
      <footer className="nodrag nopan"><button disabled={!data.text?.trim()} onClick={()=>actions.plan(id)}>拆成分镜</button><button onClick={()=>actions.branch(id)}>＋ 图片分支</button></footer>
    </> : board ? <StoryboardNode stage={(ratio,review,shots,fork)=>actions.stage(id,ratio,review,shots,fork)}
      board={id} model={actions.video.models[0]||''} focusShot={actions.focusShot} syncShot={actions.syncShot}
      project={actions.project} name={actions.project.name} shots={shotsFor(actions.project,id)}
      move={actions.moveShot} update={actions.updateShot} remove={actions.unlink}/> : type === 'image-asset' && data.asset ? <ImageAssetNode image={data.asset} preview={actions.preview}
      animate={()=>actions.animate(id)} useImage={() => useImage(data.asset!)} /> : <ImageGenerationNode animate={()=>actions.animate(id)} data={data} patch={patch} shared={shared}
        linked={actions.linked.has(id)} waiting={actions.waiting === id}
        restore={config => actions.restore(id,config)} clearReference={() => actions.clearReference(id)}
        models={actions.models} modelMessage={actions.modelMessage} reloadModels={actions.reloadModels} focus={actions.focus === id && measured}
        generate={() => actions.prepare(id)} resume={() => actions.resume(id)}
        upload={files => actions.upload(files.slice(0,1), undefined, id)} choose={() => actions.choose(id)}
        preview={actions.preview} useImage={useImage} />}
  </>;
}
const motionKey='metaontic-video.canvas.link-motion';
const nodeTypes = { character:CanvasCard, 'video-extend':CanvasCard, 'video-merge':CanvasCard, 'video-generation':CanvasCard, prompt:CanvasCard, storyboard:CanvasCard, 'image-generation':CanvasCard, 'image-asset':CanvasCard };

export function CanvasWorkspace({ initial, back, workspace, projectId, launch, seed, backLabel, initialRole, request = imageRequest }: {
  initial: CanvasProject; launch?:string; seed?:string; initialRole?:CanvasNodeData; backLabel?:string; back:()=>void; workspace:string; projectId?:string; request?:typeof imageRequest;
}) {
  const [project, setProject] = useState(initial);
  const current = useRef(initial);
  const root=useRef<HTMLDivElement>(null);
  const [immersive,setImmersive]=useState(false);
  const [diagram,setDiagram]=useState(true);
  const [inspecting,inspect]=useState('');
  const inspectedNode=project.nodes.find(n=>n.id===inspecting);
  const selectRevisions=useMemo(createRevisionSelector,[]);
  const stale=selectRevisions(project);
  useEffect(()=>{
    function sync() { setImmersive(document.fullscreenElement===root.current); }
    document.addEventListener('fullscreenchange',sync);
    return ()=>document.removeEventListener('fullscreenchange',sync);
  },[]);
  function toggleScreen() {
    if (document.fullscreenElement===root.current) {void document.exitFullscreen();return;}
    if (immersive) {setImmersive(false);return;}
    if (root.current?.requestFullscreen) void root.current.requestFullscreen().catch(()=>setImmersive(true));
    else setImmersive(true);
  }
  const flow = useReactFlow<CanvasNode>();
  const surface = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const uploadPosition = useRef<XYPosition | undefined>(undefined);
  const [menu, setMenu] = useState<{ x:number; y:number; point:XYPosition; source?:string; node?:string }>();
  const [library,setLibrary]=useState<string>();
  const pendingRole=useRef(initialRole);
  const [planning,setPlanning]=useState<{id?:string;idea?:string;ratio?:Ratio}|undefined>(launch==='plan'?{}:undefined);
  const origin=project.nodes.find(n=>n.id===planning?.id);
  const actor=origin?.data.character?.profile.name;
  const [templatesOpen,setTemplatesOpen]=useState(launch==='templates');
  const [reviewSelection,setReviewSelection]=useState(false);
  const [guided,setGuided]=useState<'image'|'video'>();
  const [runner,setRunner]=useState(false);
  useEffect(()=>{
    const run=project.execution;
    if(!runner && run?.steps.length && run.steps.every(s=>stepStatus(project,s)==='complete'))
      change(old=>({...old,execution:undefined}));
  },[project.execution,project.nodes,runner]);
  const [batch,setBatch]=useState<Job[]>();
  const [tasks,setTasks]=useState(false);
  const [search,setSearch]=useState('');
  const [hints,setHints]=useState(()=>new Map<string,string>());
  const [checking,setChecking]=useState<string>();
  const activity=useMemo(()=>taskQueue(project),[project.nodes]);
  const completed=activity.filter(item=>item.state==='complete').length;
  const active=activity.filter(item=>item.state==='running').length;
  const attention=activity.find(item=>item.state==='failed'||item.state==='unknown');
  const [browsing,browse]=useState(false);
  const [choices,setChoices]=useState<ReturnType<typeof quickLinks>>([]);
  const {steps}=useMemo(()=>creationSteps(project),[project.nodes,project.edges]);
  const source=project.nodes.find(n=>n.selected && (n.data.text?.trim()||n.data.character?.profile.name));
  const videoSources=useMemo(()=>new Set(project.edges.filter(e=>['first','references'].includes(e.targetHandle)).map(e=>e.source)),[project.edges]);
  const reviewBoard=project.nodes.find(n=>n.type==='storyboard' && project.edges.some(e=>e.target===n.id && e.targetHandle==='shot' &&
    !videoSources.has(e.source)));
  const cutsToReview=steps.filter(n=>n.type==='video-merge'&&!n.data.exports?.length);
  const readyCut=cutsToReview.find(n=>n.selected)||cutsToReview[0];
  const pendingImages=steps.filter(n=>n.data.config&&!n.data.results?.length);
  const pendingVideos=steps.filter(n=>n.data.video&&!n.data.clips?.length);
  const progress=attention?'核对异常任务':active?'查看生成进度':project.execution?'查看工作流':
    stale.size?'检查修改内容':pendingImages.length?'生成图片 · '+pendingImages.length+' 张':
    pendingVideos.length?'生成视频 · '+pendingVideos.length+' 段':reviewBoard?'审图并转视频':
    readyCut?'审片与合并':!steps.length?'AI 拆分镜':'预览成果';
  const selectedCount=project.nodes.filter(n=>n.selected && (n.data.config || n.data.video)).length;
  const [focus, setFocus] = useState('');
  const [error, setError] = useState('');
  const [selecting,setSelecting]=useState(false);
  const [motion,setMotion]=useState(()=>{
    try {return localStorage.getItem(motionKey)!=='off';} catch {return true;}
  });
  const [reduced,setReduced]=useState(false);
  useEffect(()=>{
    if (!window.matchMedia) return;
    const media=window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync=()=>setReduced(media.matches);
    sync();
    media.addEventListener('change',sync);
    return ()=>media.removeEventListener('change',sync);
  },[]);
  function toggleMotion() {
    setMotion(!motion);
    try {localStorage.setItem(motionKey,motion?'off':'on');} catch { /* Session-only preference. */ }
  }
  const [mapOpen,setMapOpen]=useState(false);
  const video=useCanvasVideo(current,patch,setError);
  const [model, setModel] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [modelMessage, setModelMessage] = useState('');
  const [modelRevision, setModelRevision] = useState(0);
  const [desk,setDesk]=useState<string>();
  const [deskVideo,setDeskVideo]=useState('');
  const [preview, setPreview] = useState<PreviewItem>();
  const [guides,setGuides]=useState<Guides>({});
  const [snap,setSnap]=useState(true);
  const anchor=useRef('');
  const bypass=useRef(false);
  function mediaFor(node:CanvasNode):PreviewItem[] {
    const {asset,results,clips,exports:cuts}=node.data;
    const items:PreviewItem[]=[...(asset?[asset]:[]),...(results || []).map(v=>v.image),
      ...(clips || []).map(v=>({name:v.config.prompt,url:v.url,video:true})),
      ...(cuts || []).filter(v=>v.localPath).map(v=>({name:'成片 · '+v.id.slice(0,8),video:true,
        url:new URL('api/file?path='+encodeURIComponent(v.localPath),document.baseURI).href}))];
    const chosen=displayedVersion(node.data)?.image.url || selectedVideo(node)?.url;
    const index=items.findIndex(item=>item.url===chosen);
    if (index>0) items.unshift(...items.splice(index,1));
    return items;
  }
  function previewSelection() {
    const node=current.current.nodes.find(n=>n.selected);
    if (!node) return;
    const url=displayedVersion(node.data)?.image.url || selectedVideo(node)?.url;
    const items=mediaFor(node);
    setPreview(items.find(v=>v.url===url) || items[0]);
  }
  const [picker, setPicker] = useState<{ id:string; images:ImageRef[]; loading:boolean; cursor?:string; message?:string }>();
  const [confirmation, setConfirmation] = useState<{ node:string; id:string; config:ImageConfig }>();
  const [busy, setBusy] = useState(false);
  const confirming = useRef(false);
  const updating = useRef(new Set<string>());
  const undo = useRef<GraphEdit[]>([]);
  const redo = useRef<GraphEdit[]>([]);
  const dragStart = useRef<CanvasProject>(undefined);
  function beginDrag(id:string) {
    dragStart.current=current.current;
    anchor.current=id;
  }
  function endDrag() {
    const before=dragStart.current;
    dragStart.current=undefined;
    setGuides({});
    if (before) remember(before,current.current);
  }
  const [, refreshHistory] = useState(0);

  function remember(before: CanvasProject, after: CanvasProject) {
    undo.current = [...undo.current.slice(-39), {before,after}];
    redo.current = [];
    refreshHistory(value => value + 1);
  }

  function edit(update: (project:CanvasProject)=>CanvasProject) {
    if(current.current.execution){setError('请先结束本次任务，再调整画布结构。');return;}
    const before = current.current;
    if (change(update)) remember(before,current.current);
  }

  function travel(backwards: boolean) {
    if(current.current.execution){setError('请先结束本次任务，再撤销或重做。');return;}
    const from = backwards ? undo.current : redo.current;
    const to = backwards ? redo.current : undo.current;
    const item = from.at(-1);
    if (!item) return;
    const next = restoreGraph(current.current, backwards ? item.after : item.before, backwards ? item.before : item.after);
    if (!next) { setError('请先核对仍在运行的生成任务，再撤销或重做。'); return; }
    const live = current.current;
    if (!change(() => next)) return;
    const removed = new Map(live.nodes.filter(node => !next.nodes.some(item=>item.id===node.id)).map(node=>[node.id,node]));
    const snapshot = backwards ? item.after : item.before;
    snapshot.nodes = snapshot.nodes.map(node => removed.get(node.id) || node);
    from.pop();
    to.push(item);
    refreshHistory(value => value + 1);
  }

  // Only typing is delayed. Task IDs, charge confirmations and graph edits persist immediately.
  const pendingSave=useRef<number>(undefined);
  const dirty=useRef(false);
  const [unsaved,markUnsaved]=useState(false);
  function flush(){
    return !dirty.current || change(old=>old);
  }
  function deferEdit(update:(p:CanvasProject)=>CanvasProject){
    change(update,false);
    dirty.current=true;
    window.clearTimeout(pendingSave.current);
    pendingSave.current=window.setTimeout(flush,240);
    return true;
  }
  useEffect(()=>{
    const leave=(e:BeforeUnloadEvent)=>{if(!flush()){e.preventDefault();e.returnValue='';}};
    window.addEventListener('beforeunload',leave);
    window.addEventListener('pagehide',flush);
    return ()=>{window.removeEventListener('beforeunload',leave);window.removeEventListener('pagehide',flush);
      window.clearTimeout(pendingSave.current);flush();};
  },[]);
  function change(update: (old:CanvasProject)=>CanvasProject, persist = true) {
    let next = update(current.current);
    if (persist) {
      try { next=saveCanvas({...next,storageRevision:current.current.storageRevision}, projectId); }
      catch (error) { markUnsaved(dirty.current);setError(error instanceof CanvasConflict ? error.message : '画布保存失败，请检查宿主存储空间。'); return false; }
    }
    if(persist){if(dirty.current)setError(old=>old.startsWith("画布保存失败") || old.startsWith("另一窗口")?"":old);dirty.current=false;markUnsaved(false);window.clearTimeout(pendingSave.current);}
    current.current = next;
    setProject(next);
    return true;
  }

  function patch(id: string, fields: Partial<CanvasNodeData>, attempt?:string, workflowId?:string) {
    // Save the step ID and recovery handle together before submitting.
    const execution=workflowId ? recordAttempt(current.current,id,workflowId) : current.current.execution;
    const firstClip=fields.clips?.[0]?.id;
    const refresh=firstClip && execution?.steps.some(s=>s.node===id && s.attempt===firstClip) ? execution.refreshEdges : undefined;
    const typing=!workflowId && !attempt && Object.keys(fields).length===1 &&
      ('text' in fields || 'title' in fields || (('config' in fields || 'video' in fields || 'character' in fields) &&
      document.activeElement?.matches('textarea,input[type=text],input:not([type])')));
    return (typing?deferEdit:change)(old => ({ ...old, execution,
      edges:firstClip ? old.edges.map(e=>e.source===id && e.sourceHandle==='video' && (!e.data?.clipId || refresh?.includes(e.id))
        ? {...e,data:{...e.data,clipId:firstClip}} : e) : old.edges,
      nodes:old.nodes.map(node => node.id === id && (!attempt || node.data.pending?.id === attempt)
      ? { ...node, data:{ ...node.data, ...fields } } : node) }));
  }

  useEffect(() => {
    let open = true;
    setModelMessage('');
    request('models', {refresh:modelRevision>0}).then(value => {
      if (open) { setModel(value.model || ''); setModels(value.models || (value.model ? [value.model] : [])); setModelMessage(value.message || ''); }
    }).catch(error => { if (open) setModelMessage(error.message || '图片服务不可用，请检查插件设置。'); });
    return () => { open = false; };
  }, [request, modelRevision]);

  useEffect(() => {
    // Models can arrive after the user has already started a blank template.
    if (!models.length || !current.current.nodes.some(n=>n.data.config && !n.data.config.model)) return;
    const selected = models.includes(model) ? model : models[0];
    change(old=>({...old,nodes:old.nodes.map(n=>n.data.config && !n.data.config.model
      ? {...n,data:{...n.data,config:{...n.data.config,model:selected}}} : n)}));
  },[models,model]);

  function applyRun(nodeId: string, run: CanvasRun) {
    const node = pollingNode(current.current.nodes, nodeId);
    const pending = node?.data.pending;
    if (!pending || pending.id !== run.id) return;
    if (run.state === 'complete' && run.image) {
      if (run.message) setError(run.message);
      patch(nodeId, { pending:undefined, displayVersion:undefined,
        results:[{id:run.id,image:run.image,config:pending.config,taskId:run.taskId,completedAt:run.completedAt,billing:'channel'},
          ...(node.data.results || []).filter(version => version.id !== run.id)] }, run.id);
    } else if (!sameRun(pending.run, run)) {
      patch(nodeId, { pending:{ ...pending, run } }, run.id);
    }
  }

  const imageIds = useMemo(() => pollingIds(project.nodes, 'image'), [project.nodes]);
  useEffect(() => {
    let open = true;
    const stop = startPolling(imageIds, 2000, async id => {
      const pending = pollingNode(current.current.nodes, id)?.data.pending;
      if (!pending || (pending.run && pending.run.state !== 'running') || updating.current.has(pending.id)) return;
      updating.current.add(pending.id);
      try {
        const run = await request('status', { id:pending.id });
        if (open) applyRun(id, run);
      } catch { if (open) setError('无法查询图片任务，画布会继续检查。'); }
      finally { updating.current.delete(pending.id); }
    });
    return () => { open = false; stop?.(); };
  }, [request, JSON.stringify(imageIds)]);

  const center = () => {
    const rect = surface.current!.getBoundingClientRect();
    return flow.screenToFlowPosition({x:rect.left + rect.width / 2, y:rect.top + rect.height / 2});
  };

  function create(type: CanvasNode['type'], position: XYPosition, data: CanvasNodeData, source?:string, duplicate?:string,role:'first'|'references'='first') {
    const id = canvasId();
    const before = current.current;
    const text = source && before.nodes.find(item=>item.id===source)?.type === 'prompt';
    const incoming:CanvasProject['edges'] = duplicate ? before.edges.filter(edge=>edge.target===duplicate).map(edge=>({...edge,id:canvasId(),target:id,selected:false}))
      : source && (type==='video-merge' || type==='video-extend') ? videoEdges(before,source,id,type==='video-merge')
      : source ? [{id:canvasId(),source,target:id,sourceHandle:text ? 'text' : 'image',
          targetHandle:type === 'storyboard' ? 'shot' : text ? 'prompt' : type === 'video-generation' ? role : 'reference'}] : [];
    if (type==='character' && library && before.nodes.some(n=>n.id===library))
      incoming.push({id:canvasId(),source:id,target:library,sourceHandle:'cast',targetHandle:'cast'});
    if (change(old => ({ ...old, edges:[...old.edges,...incoming],
      nodes:[...old.nodes.map(node => node.selected ? {...node,selected:false} : node),
        { id, type, position, data:{...data}, selected:true, dragHandle:'.mov-canvas-card > header' }] }))) {
      remember(before,current.current);
      inspect(id);
      if (type === 'image-generation') setFocus(id);
    }
    setMenu(undefined);
  }

  function newVideo(position:XYPosition,source?:string,role:'first'|'references'='first') {
    const settings=videoDefaults(video.models[0] || '');
    const node=current.current.nodes.find(n=>n.id===source);
    if (node && (displayedVersion(node.data)?.config.ratio || node.data.config?.ratio)==='9:16') settings.ratio='9:16';
    create('video-generation',position,{video:settings},source,undefined,role);
  }

  function newImage(position:XYPosition, source?:string) {
    const available = models.includes(model) ? model : models[0] || '';
    if (!source) { create('image-generation',position,{config:{prompt:'',ratio:'1:1',quality:'preview',model:available}}); return; }
    const project = current.current;
    const node = project.nodes.find(item => item.id === source);
    if (node?.type === 'prompt') {
      create('image-generation',position,{config:{prompt:'',model:available,ratio:'16:9',quality:'preview'}},source);
      return;
    }
    const version = node && displayedVersion(node.data);
    const reference = outputImage(project,source);
    const inherited = version?.config.model || node?.data.config?.model;
    const compatible = models.includes(inherited) ? inherited : available;
    if (!reference || !compatible) { setError('需要可引用的图片和支持参考图的图片模型。'); return; }
    create('image-generation',position,{config:{prompt:'',ratio:version?.config.ratio || '1:1',quality:'preview',model:compatible,reference}},source);
  }

  function derive(position:XYPosition,merge:boolean,source?:string) {
    if (merge) return create('video-merge',position,{},source);
    const node=current.current.nodes.find(n=>n.id===source);
    const settings=selectedVideo(node)?.config || node?.data.video;
    if (!settings) return setError('请选择视频节点。');
    const {model,ratio,resolution,duration,generateAudio}=settings;
    create('video-extend',position,{video:{model,ratio,resolution,duration,generateAudio,prompt:''}},source);
  }

  function connect(link:Connection) {
    const project = current.current;
    const error = connectionError(project, link, models);
    if (error) { setError(error); return; }
    setError('');
    if (link.targetHandle==='cast') {
      edit(old=>({...old,edges:[...old.edges,{...link,id:canvasId()}]}));
      return;
    }
    if (project.nodes.find(n=>n.id===link.source)?.data.video) {
      const [edge]=videoEdges(project,link.source,link.target,false);
      if (edge) edit(old=>({...old,edges:[...old.edges.filter(e=>link.targetHandle!=='previous' || e.target!==link.target || e.targetHandle!=='previous'),
        {...edge,targetHandle:link.targetHandle}]}));
      return;
    }
    if (project.nodes.find(n=>n.id===link.target)?.data.video) {
      edit(old=>({...old,edges:[...old.edges.filter(e=>link.targetHandle==='references' || e.target!==link.target || e.targetHandle!==link.targetHandle),
        {...link,id:canvasId()}]}));
      return;
    }
    if (link.targetHandle === 'prompt' || link.targetHandle === 'shot') {
      edit(old => ({...old, edges:[...old.edges.filter(edge => link.targetHandle !== 'prompt' || edge.target !== link.target || edge.targetHandle !== 'prompt'),
        {...link,id:canvasId()}]}));
      return;
    }
    const image = outputImage(project,link.source);
    edit(old => replaceImageReference(old,link.target,image,{...link,id:canvasId()}));
  }

  function remove(ids: string[]) {
    const selected = new Set(ids.filter(id=>!locked(id)));
    if (!selected.size) return;
    edit(old => {
      const next = removeImageLinks(old,old.edges.filter(edge => selected.has(edge.source) || selected.has(edge.target)));
      return {...next,nodes:next.nodes.filter(node=>!selected.has(node.id))};
    });
  }

  function initialNode(kind:'image'|'video',prompt:string,ratio:'9:16'|'16:9') {
    const point=openPosition(current.current,center());
    if (kind==='image') create('image-generation',point,{config:{
      prompt,ratio,quality:'preview',model:models.includes(model)?model:models[0] || '',
    }});
    else create('video-generation',point,{video:{...videoDefaults(video.models[0] || ''),prompt,ratio}});
    const added=current.current.nodes.at(-1);
    if (added) requestAnimationFrame(()=>requestAnimationFrame(()=>locate(added.id)));
  }
  const locked = (id:string) => !!current.current.execution || taskLocked(current.current.nodes.find(node=>node.id===id)?.data || {});

  function showMenu(x: number, y: number, point:XYPosition, context: { source?:string; node?:string } = {}) {
    const rect = surface.current!.getBoundingClientRect();
    setMenu({ x:Math.max(4,Math.min(x-rect.left,rect.width-145)), y:Math.max(4,Math.min(y-rect.top,rect.height-274)), point, ...context });
  }
  function openFiles(position?:XYPosition) {
    setMenu(undefined);
    uploadPosition.current = position;
    input.current?.click();
  }

  function assetRef(item): ImageRef {
    return { name:item.name || '图片素材', assetId:item.id, workspace,
      url:new URL('api/file?path=' + encodeURIComponent(item.localPath), document.baseURI).href };
  }

  async function uploadAsset(file:File):Promise<ImageRef> {
    if (!workspace) throw new Error('请先打开已登记工作区中的会话，再导入图片。');
    if (file.size > 20 * 1024 * 1024 || !/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
      throw new Error('请选择 20 MB 以内的 PNG、JPEG、WebP 或 GIF 图片。');
    }
    const response = await fetch('/metaontic-video/assets?' + new URLSearchParams({project:workspace,name:file.name}), {
      method:'POST', headers:{'Content-Type':'application/octet-stream'}, body:file,
    });
    const data = await response.json();
    if (!response.ok || data.asset?.kind !== 'image') throw new Error('图片导入失败，请检查工作区和文件格式。');
    return assetRef(data.asset);
  }

  async function upload(files: File[], position?:XYPosition, nodeId?:string) {
    if (!files.length) return;
    setError('');
    try {
      const start = position || center();
      for (const [index, file] of files.slice(0,20).entries()) {
        const image=await uploadAsset(file);
        if (nodeId) setReference(nodeId, image);
        else create('image-asset', {x:start.x+index*28,y:start.y+index*28}, {asset:image});
      }
    } catch (err) { setError(err.message); }
  }

  function setReference(id: string, image?: ImageRef) {
    const data=current.current.nodes.find(n=>n.id===id)?.data;
    if (data?.character && image) {
      if (!taskLocked(data)) patch(id,addCharacterImage(data,image));
      return;
    }
    if (data?.config) {
      edit(old => replaceImageReference(old,id,image));
    }
  }

  function restore(id: string, config:ImageConfig) {
    edit(old => {
      // A historical config already includes the shared text used at submission.
      const detached = {...old,edges:old.edges.filter(edge=>edge.target!==id || edge.targetHandle!=='prompt')};
      const {sourcePrompt,castImages,...settings}=config;
      const next = replaceImageReference(detached,id,config.reference);
      return {...next,nodes:next.nodes.map(node => node.id === id ? {...node,data:{...node.data,config:{...settings,prompt:sourcePrompt ?? config.prompt}}} : node)};
    });
  }

  function choose(id: string) {
    setSearch('');
    const images = current.current.nodes.flatMap(node => [node.data.asset, ...(node.data.results || []).map(item => item.image)]).filter(Boolean);
    setPicker({ id, images:[...new Map(images.map(image => [image.url,image])).values()], loading:Boolean(workspace),
      message:workspace ? undefined : '打开有工作区的会话后，可浏览该工作区的素材库。' });
    if (workspace) void loadAssets(id);
  }

  async function loadAssets(id: string, cursor = '') {
    setPicker(old => old?.id === id ? { ...old, loading:true, message:undefined } : old);
    try {
      const url = new URL('/metaontic-video/assets',document.baseURI);
      url.search = new URLSearchParams({project:workspace,cursor}).toString();
      const response = await fetch(url);
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!Array.isArray(data.assets)) throw new Error();
      const images = data.assets.filter(item => item.kind === 'image' && item.localPath).map(assetRef);
      setPicker(old => old?.id === id ? { ...old, loading:false, cursor:data.nextCursor,
        images:[...new Map([...old.images,...images].map(image => [image.url,image])).values()] } : old);
    } catch {
      setPicker(old => old?.id === id ? { ...old, loading:false, message:'无法读取工作区素材。', cursor } : old);
    }
  }

  async function prepare(id: string) {
    const data=current.current.nodes.find(n=>n.id===id)?.data;
    let config:ImageConfig;
    try {config=data?.character?characterConfig(data,models):generationConfig(current.current,id);}
    catch (e) {setError(e.message);return;}
    if (!config || locked(id) || confirming.current) return;
    confirming.current = true;
    setBusy(true); setError('');
    try {
      if (config.prompt.length > 5000) throw new Error('共享提示词和镜头描述合计不能超过 5000 字。');
      const offer = await request('prepare', { config });
      setConfirmation({ node:id, id:offer.id, config });
    } catch (err) { setError(err.message); }
    finally { confirming.current = false; setBusy(false); }
  }

  function cancelImage() {
    if (confirmation) void request('cancel',{id:confirmation.id}).catch(()=>{});
    setConfirmation(undefined);
  }

  async function sendBatch(item:Offer,workflow=false):Promise<boolean> {
    if (item.kind==='video') return Boolean(await video.submitPrepared(item,workflow));
    return Boolean(await submit(item,workflow));
  }

  async function submit(approved=confirmation,workflow=false) {
    if (!approved || confirming.current) return;
    const { id, node, config } = approved;
    const target=current.current.nodes.find(item=>item.id===node);
    if (!target || taskLocked(target.data) || (!workflow && current.current.execution) || target.data.results?.some(v=>v.id===id)) return;
    confirming.current = true;
    updating.current.add(id);
    setBusy(true);
    try {
      if (!patch(node, { pending:{ id, config } },undefined,workflow?id:undefined)) return;
      setConfirmation(undefined);
      await request('submit', { id, confirmed:true });
      return true;
    } catch (err) {
      if (err.rejected) applyRun(node, { id, state:'failed', message:err.message });
      else setError('未收到提交确认，正在核对原任务。');
    } finally { confirming.current = false; updating.current.delete(id); setBusy(false); }
  }

  async function resume(id: string) {
    const pending = pollingNode(current.current.nodes, id)?.data.pending;
    if (!pending || updating.current.has(pending.id)) return;
    updating.current.add(pending.id);
    try { applyRun(id, await request('resume', {id:pending.id})); }
    catch (err) { setError(err.message); }
    finally { updating.current.delete(pending.id); }
  }

  function adjacent(source: CanvasNode) {
    const x = source.position.x+420;
    const occupants = current.current.nodes.filter(node => Math.abs(node.position.x-x)<280 &&
      node.position.y >= source.position.y);
    return {x,y:Math.max(source.position.y,...occupants.map(node => node.position.y+(node.measured?.height || 440)+36))};
  }

  function copy(id: string) {
    const node = current.current.nodes.find(item => item.id === id);
    if (node) create(node.type, adjacent(node), {config:node.data.config,asset:node.data.asset,text:node.data.text,video:node.data.video,...copyCharacter(node.data)},undefined,id);
  }

  function addRole(data:CanvasNodeData) {
    const before=current.current;
    create('character',openPosition(before,center()),data);
    setLibrary(undefined);
    if (before!==current.current) {
      const id=current.current.nodes.at(-1)!.id;
      requestAnimationFrame(()=>requestAnimationFrame(()=>locate(library && data.character?.profile.name ? library : id)));
    }
  }
  function saveRole(id:string,asNew:boolean) {
    const data=current.current.nodes.find(n=>n.id===id)?.data;
    if (!data?.character) return false;
    try {
      const entry=saveCharacter(data,asNew);
      setError('');
      return patch(id,{character:entry.data.character});
    } catch (e) {
      setError(e.name==='QuotaExceededError'?'本地空间不足，请清理不再使用的角色档案。':e.message);
      return false;
    }
  }

  function fitAfterEdit() {
    requestAnimationFrame(()=>requestAnimationFrame(()=>void flow.fitView({padding:.12,duration:240})));
  }
  function quick(kind:'image'|'video'|'prompt',image?:ImageRef) {
    const point=openPosition(current.current,center());
    if (image) create('image-asset',point,{asset:image});
    else if (kind==='image') newImage(point);
    else if (kind==='video') newVideo(point);
    else create('prompt',point,{text:''});
    const added=current.current.nodes.at(-1);
    if (added) requestAnimationFrame(()=>void flow.fitView({nodes:[{id:added.id}],maxZoom:1,padding:.18,duration:220}));
  }
  function locate(id:string) {
    setTasks(false);
    inspect('');
    browse(false);
    change(old=>({...old,nodes:old.nodes.map(n=>({...n,selected:n.id===id})),
      edges:old.edges.map(e=>e.selected?{...e,selected:false}:e)}),false);
    requestAnimationFrame(()=>{
      surface.current?.focus({preventScroll:true});
      void flow.fitView({nodes:[{id}],maxZoom:1,padding:.22,duration:reduced?0:220});
    });
  }
  function applyTemplate(input:TemplateInput | CustomInput,review:boolean,actorId?:string) {
    const before=current.current;
    if (review && before.execution) throw Error('请先结束已有工作流计划。');
    const created='template' in input ? applyCustomTemplate(before,input) :
      insertTemplate(before,input,models.includes(model)?model:models[0] || '',video.models[0] || '');
    insertGroup(before,actorId?bindPlanActor(before,created,actorId):created,review);
  }
  function insertGroup(before:CanvasProject,next:CanvasProject,review:boolean) {
    if (diagram && next.nodes.length>before.nodes.length) next=diagramLayout(next,before.nodes.length);
    if (!change(()=>next)) throw Error('画布保存失败，请检查宿主存储空间。');
    remember(before,next);
    setTemplatesOpen(false);
    inspect('');
    setError('');
    const added=next.nodes.filter(n=>n.selected).map(n=>({id:n.id}));
    requestAnimationFrame(()=>requestAnimationFrame(()=>void flow.fitView({nodes:added,padding:.15,maxZoom:1,duration:240})));
    if (review) {setReviewSelection(true);setRunner(true);}
  }
  function startTemplate() {
    setDiagram(true);
    edit(old=>{
      const base=starter(old,models.includes(model)?model:models[0]||'',center());
      const board=base.nodes.find(n=>n.type==='storyboard');
      const frames=new Map(base.nodes.map(n=>[n.id,n.data.config?.prompt]));
      const edges=base.edges.map(e=>e.targetHandle==='shot'?{...e,data:{note:frames.get(e.source)}}:e);
      const draft=stageStoryboard({...base,edges},board.id,video.models[0]||'','16:9');
      return diagramLayout({...draft,nodes:draft.nodes.map(n=>({...n,selected:false}))});
    });
    fitAfterEdit();
  }
  const linked = useMemo(() => new Set(project.edges.filter(edge=>edge.targetHandle==='reference' || !edge.targetHandle).map(edge => edge.target)),[project.edges]);
  const expandedKey=JSON.stringify(project.nodes.filter(n=>n.data.expandedShots&&!n.data.collapsed).map(n=>n.id));
  const wires=useMemo(()=>diagram?diagramEdges(project.edges,new Set(JSON.parse(expandedKey))):project.edges,[diagram,project.edges,expandedKey]);
  const ports=useMemo(()=>new Set(wires.map(e=>e.target+':'+e.targetHandle)),[wires]);
  const sequence=useMemo(()=>shotNumbers(project),[project.edges,project.nodes]);
  function focusShot(id:string){
    const p=current.current;
    const frame=p.edges.find(e=>e.id===id)?.source;
    if(!frame)return;
    const videos=p.edges.filter(e=>e.source===frame&&['first','references'].includes(e.targetHandle));
    inspect('');
    change(old=>({...old,nodes:old.nodes.map(n=>({...n,selected:n.id===frame})),edges:old.edges.map(e=>e.selected?{...e,selected:false}:e)}),false);
    void flow.fitView({nodes:[{id:frame},...videos.map(e=>({id:e.target}))],maxZoom:1,padding:.24,duration:reduced?0:200});
  }
  const actions = useMemo<CanvasActions>(() => ({ diagram,sequence,ports,project,focusShot,
        review:id=>setDesk(id),
        reviewVideo:id=>{setDeskVideo(id);setDesk('');},
        syncShot:(id,note,seconds)=>edit(p=>updateShotDraft(p,id,{note,seconds},true)),
        next:(id,x,y)=>{
          const source=project.nodes.find(n=>n.id===id);
          if(!source)return;
          if(source.data.character){inspect(id);return;}
          inspect('');
          showMenu(x+10,y,adjacent(source),{source:id});
        },video,stale,inspect,inspecting,
        derive:(id,merge)=>{
          const node=project.nodes.find(n=>n.id===id);
          if (node) derive(adjacent(node),merge,id);
        },
        updateShot:(id,fields)=>deferEdit(old=>updateShotDraft(old,id,fields)),
        moveShot:(id,delta)=>{
          const edge=current.current.edges.find(e=>e.id===id);
          if(edge&&!locked(edge.target))edit(old=>syncCutOrder(moveShot(old,id,delta),id));
        },
        unlink:id=>edit(old=>removeImageLinks(old,old.edges.filter(edge=>edge.id===id))),
        branch:id=>{
          const source=current.current.nodes.find(node=>node.id===id);
          if (source) newImage(adjacent(source),id);
        },
        plan:id=>setPlanning({id}),
        stage:(id,ratio,review,shots,fork)=>{
          const before=current.current;
          insertGroup(before,stageStoryboard(before,id,video.models[0]||'',ratio,shots,fork),review);
        },
        models,modelMessage,reloadModels:() => setModelRevision(value => value+1),focus,patch,
        library:setLibrary,connect,hints,
        convertFrames:id=>{edit(old=>framesAsReferences(old,id));setError('');},
        animate:(id,role)=>{
          const source=current.current.nodes.find(n=>n.id===id);
          if (!source) return;
          newVideo(adjacent(source),id,role);
          const added=current.current.nodes.at(-1);
          if (added?.type==='video-generation') requestAnimationFrame(()=>requestAnimationFrame(()=>locate(added.id)));
        },
        preview:setPreview,saveRole,prepare,resume,upload,choose,copy,locked,restore,waiting:confirmation?.node,
        linked,clearReference:(id:string)=>setReference(id),
        remove:(id:string)=>remove([id]),
        fromImage:(id:string) => {
          const source = current.current.nodes.find(node => node.id === id);
          if (source) newImage(adjacent(source),id);
        },
      }), [diagram,ports,sequence,project,stale,inspecting,hints,video,models,model,modelMessage,focus,confirmation?.node,linked,workspace,request]);

  const [hover,setHover]=useState('');
  const insert=(edgeId:string)=>{
    const id=canvasId();
    const next=insertOnWire(current.current,edgeId,models,id);
    if(next===current.current){setError('无法插入，请检查任务状态、素材版本或合并片段数量。');return;}
    edit(()=>next);
    if(current.current.nodes.some(n=>n.id===id)){
      inspect(id);
      fitAfterEdit();
    }
  };
  const focusKey=edgeFocus(project.nodes);
  // Position changes during a drag do not affect insertion eligibility.
  const insertKey=project.nodes.map(n=>taskLocked(n.data)?'L':n.data.asset||displayedVersion(n.data)?'I':'-').join('');
  const styledEdges=useMemo<CanvasProject['edges']>(()=>{
    const nodes=new Map(project.nodes.map(n=>[n.id,n]));
    const options=new Map(project.edges.map(e=>[e.id,insertionKind(e,nodes.get(e.source),nodes.get(e.target),models)]));
    return edgeAppearance(wires,focusKey,hover).map(({edge,color,label,classes})=>{
      const kind=!project.execution&&options.get(edge.id);
      return {...edge,type:'flow',className:classes,ariaLabel:label+'连线',
        data:{...edge.data,kind,insert:kind?insert:undefined,
          hint:edge.targetHandle==='scene'?'分镜与图片的对应关系，点击分镜行可定位':
            edge.targetHandle==='style'?'整组共用创意，可在「更多 → 详细连线」中分别调整':
            label+(kind?' · 点击加号插入'+kind:'') },
        markerEnd:{type:MarkerType.ArrowClosed,color,width:6,height:6},style:{stroke:color}};
    });
  },[wires,focusKey,hover,models,insertKey,project.edges,project.execution]);
  const selectedEdges=project.edges.filter(e=>e.selected);
  const inspected=selectedEdges.length===1 && !project.nodes.some(n=>n.selected) ? selectedEdges[0] : undefined;
  const reverseShot=diagram&&inspected?.targetHandle==='shot';
  return <div ref={root} data-immersive={immersive} className="mov-canvas mov-wb-theme" onKeyDown={event => {
    if (desk!==undefined || library!==undefined || batch || runner || planning || templatesOpen || video.offer) return;
    if (event.nativeEvent.isComposing || (event.target as HTMLElement).closest('input,textarea,select,button,video,dialog,[contenteditable]')) return;
    if (!picker && !confirmation && !preview && !menu && !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat) {
      if (event.key==='/') {event.preventDefault();browse(true);return;}
      const kind=({i:'image',v:'video',t:'prompt'} as const)[event.key.toLowerCase()];
      if (kind) { event.preventDefault(); quick(kind); return; }
    }
    if ((event.ctrlKey || event.metaKey) && ['z','y'].includes(event.key.toLowerCase())) {
      event.preventDefault();
      event.stopPropagation();
      travel(event.key.toLowerCase() === 'z' && !event.shiftKey);
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') {
      const node = current.current.nodes.find(item => item.selected);
      if (node) { event.preventDefault(); edit(duplicateSelection); fitAfterEdit(); }
    }
    if (event.key === 'Escape') { inspect(''); if (immersive && !document.fullscreenElement) setImmersive(false); setHints(new Map()); setTasks(false); setMenu(undefined); setPreview(undefined); setPicker(undefined); if (!busy) cancelImage(); }
  }} onPaste={event => {
    if ((event.target as HTMLElement).closest('input,textarea,[contenteditable]')) return;
    const files = Array.from<File>(event.clipboardData.files).filter(file => file.type.startsWith('image/'));
    if (files.length) { event.preventDefault(); void upload(files); }
  }}>
    <CanvasHeader progress={progress} next={!project.nodes.length?undefined:()=>{
      if (attention || active) return setTasks(true);
      if (project.execution) {setReviewSelection(false); setRunner(true); return;}
      if (stale.size) {setReviewSelection(false);setRunner(true);return;}
      if (pendingImages.length||pendingVideos.length) {
        setGuided(pendingImages.length?'image':'video');
        inspect('');setReviewSelection(true);setRunner(true);
        return;
      }
      if (reviewBoard) {locate(reviewBoard.id);inspect(reviewBoard.id);return;}
      if (!steps.length) {setPlanning({id:source?.id});return;}
      if(readyCut){
        if(project.edges.some(e=>e.target===readyCut.id&&e.targetHandle==='clip'))setDesk(readyCut.id);
        else {locate(readyCut.id);inspect(readyCut.id);}
        return;
      }
      const result=[...steps].reverse().sort((a,b)=>Number(!!b.data.exports?.length)-Number(!!a.data.exports?.length)).flatMap(mediaFor)[0];
      if (result) setPreview(result); else setTasks(true);
    }} backLabel={backLabel} projectCanvas={Boolean(projectId)} name={project.name} rename={name => deferEdit(old => ({...old,name}))} back={()=>{if(flush())back();}} />
    {browsing && <NodeNavigator project={project} locate={locate} close={()=>browse(false)}/>}
    {choices.length>0 && <PortChooser choices={choices} close={()=>setChoices([])} choose={link=>{
      setChoices([]);
      const graph=current.current;
      const source=graph.nodes.find(n=>n.id===link.source);
      if (!source || !quickLinks(graph,source,models,link.target).some(item=>item.link.targetHandle===link.targetHandle))
        return setError('连接条件已变化，请重新连线。');
      connect(link);
    }}/>}
    <CanvasSidebar quick={quick} board={()=>create('storyboard',openPosition(current.current,center()),{})}
      roles={()=>setLibrary('')} merge={()=>derive(openPosition(current.current,center()),true)} immersive={immersive} toggleScreen={toggleScreen} browse={()=>browse(true)} motion={motion} reduced={reduced} toggle={toggleMotion} add={element => { const rect=element.getBoundingClientRect(); showMenu(rect.right+6,rect.top,center()); }} upload={() => openFiles()} />
    <div className="mov-canvas-surface" data-motion={motion && !reduced} ref={surface} tabIndex={0}
      onMouseDownCapture={e=>{bypass.current=e.altKey;}}
      onMouseMoveCapture={e=>{bypass.current=e.altKey;}} onDragOver={event => event.preventDefault()}
      onDrop={event => {
        event.preventDefault();
        const point = flow.screenToFlowPosition({x:event.clientX,y:event.clientY});
        void upload(Array.from(event.dataTransfer.files),point);
      }}>
      <Actions.Provider value={actions}>
        <ReactFlow onlyRenderVisibleElements={project.nodes.length>60} nodes={project.nodes} edges={styledEdges} edgeTypes={edgeTypes} nodeTypes={nodeTypes}
          onNodeMouseEnter={(_,node)=>setHover(node.id)} onNodeMouseLeave={()=>setHover('')}
          edgesReconnectable={false} minZoom={.2} maxZoom={2.5}
          selectionOnDrag={selecting} selectionKeyCode="Shift" multiSelectionKeyCode={['Meta','Control','Shift']}
          isValidConnection={link => !connectionError(current.current, link, models)}
          onConnect={connect}
          onConnectStart={(_,start)=>{
            const graph=current.current;
            const source=graph.nodes.find(n=>n.id===start.nodeId);
            if (start.handleType==='source' && source) setHints(connectionHints(graph,source,models));
          }}
          onConnectEnd={(event,state) => {
            setHints(new Map());
            if (state.isValid || state.fromHandle?.type !== 'source' || !state.fromNode) return;
            const source = state.fromNode.id;
            const point = 'changedTouches' in event ? event.changedTouches[0] : event;
            const hit=point && document.elementFromPoint(point.clientX,point.clientY);
            const target=hit?.closest('.react-flow__node');
            if (target && surface.current?.contains(target)) {
              const id=target.getAttribute('data-id');
              const graph=current.current;
              const from=graph.nodes.find(n=>n.id===source);
              if (!id || !from || id===source) return;
              // Respect an explicitly targeted handle. Only infer ports for a card-body drop.
              if (hit?.closest('.react-flow__handle')) {
                setError(connectionError(graph,{source,target:id,targetHandle:state.toHandle?.id},models) || '请选择可用的输入端口。');
                return;
              }
              const options=quickLinks(graph,from,models,id);
              if (options.length===1) { connect(options[0].link); return; }
              if (options.length>1) { setChoices(options); return; }
              setError(connectionError(graph,{source,target:id},models) || '没有可用的输入，请检查已有连线。');
              return;
            }
            if (state.fromNode.type==='character') {
              setError('拖到图片、视频或分镜卡片上，即可添加出镜角色。');
              return;
            }
            if (state.toNode) { setError('请选择对应的输入端口。'); return; }
            if (point && surface.current?.contains(event.target as Node)) {
              const position = {x:point.clientX,y:point.clientY};
              showMenu(position.x,position.y,flow.screenToFlowPosition(position),{source});
            }
          }}
          onPaneContextMenu={event=>{
            event.preventDefault();
            showMenu(event.clientX,event.clientY,flow.screenToFlowPosition({x:event.clientX,y:event.clientY}));
          }}
          connectOnClick={false}
          onNodeClick={(event,node)=>{
            if(!event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!(event.target as Element).closest('button,details,.nodrag,.react-flow__handle'))inspect(node.id);
          }}
          onEdgeClick={()=>inspect('')}
          onNodeContextMenu={(event,node) => {
            event.preventDefault();
            showMenu(event.clientX,event.clientY,node.position,{node:node.id});
          }}
          onNodeDragStart={(_,node)=>beginDrag(node.id)}
          onNodeDragStop={endDrag}
          onSelectionDragStart={(_,nodes)=>beginDrag(nodes[0]?.id)}
          onSelectionDragStop={endDrag}
          onEdgesChange={changes => {
            const removed = changes.filter(item=>item.type==='remove');
            if (removed.length) edit(old => removeImageLinks(old,old.edges.filter(edge=>removed.some(item=>item.id===edge.id))));
            else change(old => ({...old,edges:applyEdgeChanges(changes,old.edges)}),false);
          }}
          onInit={() => {
            if (launch==='idea' && project.nodes.length) requestAnimationFrame(()=>locate(project.nodes[0].id));
            const role = pendingRole.current;
            if (!role) return;
            pendingRole.current = undefined;
            addRole(role);
          }}
          defaultViewport={initial.viewport} zoomOnDoubleClick={false} panOnDrag={selecting?[1,2]:[0,1,2]} panActivationKeyCode="Space"
          deleteKeyCode={['Backspace','Delete']} onPaneClick={event => {
            inspect('');
            if (event.detail === 2) {
              showMenu(event.clientX,event.clientY,flow.screenToFlowPosition({x:event.clientX,y:event.clientY}));
            } else setMenu(undefined);
          }}
          onNodesChange={changes => {
            const removed = changes.filter(item=>item.type==='remove');
            if (removed.length) remove(removed.map(item=>item.id));
            else {
              const old=current.current;
              let nodes=applyNodeChanges<CanvasNode>(changes,old.nodes).map(node=>node.dragHandle
                ? node : {...node,dragHandle:'.mov-canvas-card > header'});
              const moving=new Set<string>(changes.flatMap(c=>c.type==='position' && c.position ? [c.id] : []));
              if (dragStart.current && moving.size) {
                const id=moving.has(anchor.current)?anchor.current:[...moving][0];
                const result=alignDrag(dragStart.current,nodes,id,moving,snap && !bypass.current?7/flow.getZoom():0);
                const dropped=changes.some(c=>c.type==="position" && c.dragging===false);
                nodes=dropped && snap && !bypass.current?clearDrop(dragStart.current,result.nodes):result.nodes;
                setGuides(result.guides);
              }
              change(()=>({...old,nodes}),changes.some(c=>c.type==='position' && c.dragging===false));
            }
          }}
          onBeforeDelete={async ({nodes,edges}) => {
            const selected = new Set(nodes.filter(node=>!locked(node.id)).map(node=>node.id));
            if(current.current.execution)return false;
            const explicit = new Set(edges.filter(edge=>edge.selected).map(edge=>edge.id));
            if (selected.size || explicit.size) edit(old => {
              const next = removeImageLinks(old,old.edges.filter(edge=>explicit.has(edge.id) ||
                selected.has(edge.source) || selected.has(edge.target)));
              return {...next,nodes:next.nodes.filter(node=>!selected.has(node.id))};
            });
            return false;
          }}
          onMoveEnd={(_,viewport) => change(old => ({...old,viewport}))}>
          {mapOpen && project.nodes.length>1 && <MiniMap position="top-right" pannable zoomable nodeColor={node=>
            node.type==='character'?'#c05c82':node.type==='prompt'?'#139e88':node.type?.startsWith('video-')?'#9164dc':node.type==='storyboard'?'#cb8530':'#4785df'}
            style={{width:144,height:92}}/>}
          <SelectionTools project={project} models={models} connect={connect} preview={previewSelection}
            group={name=>edit(old=>groupSelection(old,name))}
            selectGroup={id=>change(old=>({...old,nodes:old.nodes.map(n=>({...n,selected:n.data.group?.id===id}))}),false)}
            copy={()=>{edit(duplicateSelection);fitAfterEdit();}}/>
          <Background gap={24} size={1.2} color="var(--canvas-dot)" />
        </ReactFlow>
        {inspectedNode && <NodeInspector key={inspectedNode.id} node={inspectedNode} close={()=>inspect('')}
          locked={locked(inspecting) || !!project.execution} patch={fields=>patch(inspecting,fields)}
          downstream={project.edges.filter(e=>e.source===inspecting && ['clip','previous'].includes(e.targetHandle)).length}
          sync={clip=>change(old=>adoptClip(old,inspecting,clip))}>
          <NodeFields id={inspecting} type={inspectedNode.type} data={inspectedNode.data}/>
        </NodeInspector>}
      </Actions.Provider>
      <AlignmentLines guides={guides}/>
      {!project.nodes.length && <CanvasEmptyState plan={(idea,ratio)=>setPlanning({idea,ratio})} roles={()=>setLibrary('')} browse={()=>setTemplatesOpen(true)} create={initialNode} template={startTemplate} />}
      <div className="mov-flow-tools" role="group" aria-label="画布工具">
        <button disabled={busy || !!video.preparing} onClick={()=>setPlanning({})} title="AI 智能编排"><CanvasIcon name="plan"/><span>AI 智能编排</span></button>
        <button onClick={()=>setTemplatesOpen(true)} title="模板中心"><CanvasIcon name="template"/><span>模板中心</span></button>

        <button className="mov-canvas-primary" disabled={busy || !!video.preparing || !!confirmation || !!video.offer}
          onClick={()=>{setReviewSelection(false);setRunner(true);}}><CanvasIcon name="run"/>{project.execution?'查看工作流':stale.size?'运行工作流 · '+stale.size+' 待更新':'运行工作流'}</button>
        <button onClick={()=>choose('')} title="素材库"><CanvasIcon name="assets"/><span>素材库</span></button>
        <button aria-pressed={tasks} onClick={()=>setTasks(!tasks)}><CanvasIcon name="tasks"/>任务{attention ? ' · '+ activity.filter(item=>item.state==='failed'||item.state==='unknown').length+' 需处理' : active?' · '+active+' 进行中':''}</button>
        <button className="mov-review-wide" disabled={busy || !!video.preparing || !!confirmation || !!video.offer} onClick={()=>setDesk(preferredCut(project))}>分镜审片台</button>
        <details className="mov-more-tools" onBlur={e=>{if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open=false;}}
          onKeyDown={e=>{if (e.key==='Escape') e.currentTarget.open=false;}}>
          <summary title="更多工具" aria-label="更多工具"><span>更多</span><CanvasIcon name="down"/></summary>
          <div onClick={e=>{e.currentTarget.closest('details').open=false;}}>

        <button className="mov-review-narrow" disabled={busy || !!video.preparing || !!confirmation || !!video.offer} onClick={()=>setDesk(preferredCut(project))}>分镜审片台</button>
        <button title="快捷键 T" onClick={()=>quick('prompt')}>＋ 文字</button>
        <button onClick={()=>{
          const first=project.nodes.flatMap(mediaFor)[0];
          if (first) setPreview(first); else setError('请先导入图片或生成素材。');
        }}>放映</button>
        <button disabled={busy || !!video.preparing || !!confirmation || !!video.offer} onClick={()=>{
          try {
            if(project.execution)throw Error('请先结束本次任务再批量生成。');
            if(project.edges.some(e=>stale.has(e.source)&&project.nodes.some(n=>n.id===e.target&&n.selected)))
              throw Error('所选镜头的素材有变化，请通过「运行工作流」确认是否更新。');
            setBatch(batchJobs(current.current)); setError(''); } catch (err) { setError(err.message); }
        }}>批量生成{selectedCount?' · '+selectedCount:''}</button>
        <button aria-pressed={selecting} title="框选后拖动任一选中节点，按住空格平移" onClick={()=>setSelecting(!selecting)}>框选</button>
        <button title="吸附边缘和中心，按住 Alt 临时关闭" aria-pressed={snap} onClick={()=>setSnap(!snap)}>吸附</button>
        <button aria-pressed={!diagram} title="显示各节点的真实输入，单独调整提示词和素材" onClick={()=>{
          change(old=>({...old,edges:old.edges.map(e=>e.selected?{...e,selected:false}:e)}),false);
          setDiagram(!diagram);
        }}>{diagram?'详细连线':'返回流程图'}</button>
        <button aria-pressed={mapOpen} onClick={()=>setMapOpen(!mapOpen)}>导航图</button>
          </div>
        </details>
      </div>
      {tasks && <section className="mov-task-panel" aria-label="任务中心">
        <footer><strong>任务中心</strong><button onClick={()=>setTasks(false)}>关闭</button></footer>
        <p role="status">{completed} / {activity.length} 个节点完成 · 每个节点显示最近任务</p>
        {activity.length>0 && <progress max={activity.length} value={completed}/>}
        {!activity.length && <p>还没有生成任务。先选择图片或视频节点，确认参数后生成。</p>}
        {activity.map(item=><div className="mov-task-row" key={item.id} data-state={item.state}>
          <button onClick={()=>locate(item.id)} title="定位节点">
            <strong>{item.label} · {{running:'进行中',complete:'已完成',failed:'失败',unknown:'待核对'}[item.state]}</strong>
            <small title={item.detail}>{item.detail}</small>
          </button>
          {item.state==='unknown' && <button disabled={!!checking} onClick={async()=>{
            const node=current.current.nodes.find(n=>n.id===item.id);
            const pending=node?.data.videoPending || node?.data.pending;
            if (pending?.run?.state!=='unknown') return;
            setChecking(item.id);
            try {
              if (node.data.videoPending) await video.query(item.id,true);
              else await resume(item.id);
            } finally { setChecking(undefined); }
          }}>{checking===item.id?'查询中…':'查原任务'}</button>}
          {item.state==='failed' && <button onClick={()=>{locate(item.id);inspect(item.id);}}>去检查</button>}
        </div>)}
      </section>}
      {inspected && <section className="mov-edge-inspector" aria-label="选中连线">
        <strong style={{borderColor:edgeTheme(inspected.targetHandle).color}}>{edgeTheme(inspected.targetHandle).label}</strong>
        <button onClick={()=>locate(inspected.source)}>{reverseShot?'定位图片':'定位上游'}</button>
        <span aria-hidden="true">{reverseShot?'←':'→'}</span>
        <button onClick={()=>locate(inspected.target)}>{reverseShot?'定位分镜':'定位下游'}</button>
        <button title="断开后可撤销" onClick={()=>edit(old=>removeImageLinks(old,[inspected]))}>断开连线</button>
      </section>}
      <CanvasControls reduced={reduced} arrange={()=>{ edit(diagram?old=>diagramLayout(old):arrange); fitAfterEdit(); }} undo={() => travel(true)} redo={() => travel(false)} canUndo={Boolean(undo.current.length)} canRedo={Boolean(redo.current.length)} />
      {menu && <NodeMenu {...menu} plan={()=>{setPlanning({id:menu.source});setMenu(undefined);}} videoSource={Boolean(project.nodes.find(n=>n.id===menu.source)?.data.video)}
        derive={merge=>derive(menu.point,merge,menu.source)} video={()=>newVideo(menu.point,menu.source)} textSource={project.nodes.find(n=>n.id===menu.source)?.type==='prompt'}
        prompt={()=>create('prompt',menu.point,{text:''})}
        board={()=>create('storyboard',menu.point,{},menu.source)} generate={() => newImage(menu.point,menu.source)} upload={() => openFiles(menu.point)}
        copy={() => {copy(menu.node);setMenu(undefined);}} remove={() => {remove([menu.node]);setMenu(undefined);}}
        locked={Boolean(menu.node && locked(menu.node))} />}
      {unsaved && <div className="mov-canvas-error" role="alert">内容尚未保存，请保留当前窗口并复制改动。<button onClick={flush}>重试保存</button></div>}
      {!unsaved && error && <div className="mov-canvas-error"  role="alert">{error}<button onClick={() => setError('')}>关闭</button></div>}
    </div>
    <input hidden ref={input} type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif" onChange={event => {
      void upload(Array.from(event.target.files || []),uploadPosition.current);
      event.target.value='';
    }} />
    {library!==undefined && <CharacterLibrary add={addRole} close={()=>setLibrary(undefined)}/>}
    {planning && <AiPlanner actor={actor} story={!!origin} ratio={planning.ratio}
      seed={actor?'以'+actor+'为主角，':origin?.data.text || planning.idea || project.nodes.find(n=>n.data.video?.prompt)?.data.video.prompt || project.nodes.find(n=>n.data.text)?.data.text || seed} hasRun={Boolean(project.execution)} close={()=>setPlanning(undefined)}
      apply={(plan,review,framesOnly)=>{
        applyTemplate(compilePlan(plan,models.includes(model)?model:models[0] || '',video.models[0] || '',framesOnly),review,actor?origin.id:undefined);
        setPlanning(undefined);
      }}/>}
    {templatesOpen && <TemplateCenter project={project} workspace={workspace} upload={uploadAsset}
      apply={applyTemplate} close={()=>setTemplatesOpen(false)}/>}
    {runner && <ExecutionDialog review={id=>{setRunner(false);setGuided(undefined);setDesk(id);}} guided={guided} locate={id=>{setRunner(false);setGuided(undefined);locate(id);inspect(id);}} updatesCount={stale.size} add={kind=>{setRunner(false);setGuided(undefined);quick(kind);}} selectedInitially={reviewSelection} project={project} request={request} close={()=>{setRunner(false);setGuided(undefined);}}
      save={execution=>change(old=>({...old,execution}))} send={item=>sendBatch(item,true)}
      merge={(node,clips)=>video.exportClips(node,clips,true)}
      query={node=>current.current.nodes.find(n=>n.id===node)?.data.video ? video.query(node,true) : resume(node)}/>}
    {batch && <BatchDialog jobs={batch} request={request} send={sendBatch} close={submitted=>{setBatch(undefined);if (submitted) setTasks(true);}}/>}
    {desk!==undefined && <ShotDesk initialVideo={deskVideo} openCut={id=>{setDeskVideo('');setDesk(undefined);locate(id);inspect(id);}} initialCut={desk} project={project} workspace={workspace} close={()=>{setDeskVideo('');setDesk(undefined);}} locate={locate} prepare={id=>void video.prepare(id)}
      commit={next=>{
        const before=current.current;
        if(project!==before || !change(()=>next)) return false;
        remember(before,current.current);
        return true;
      }}/>}
    {video.offer && <VideoApproval stale={project.edges.some(e=>e.target===video.offer.node && stale.has(e.source))} offer={video.offer} submit={video.submit} cancel={video.cancel}/>}
    {confirmation && <div className="mov-canvas-overlay"><section role="dialog" aria-modal="true" aria-label="确认图片生成费用">
      <h2>确认图片生成费用</h2><p>{imageModelLabel(confirmation.config.model)} · {confirmation.config.ratio ?? '1:1'} · {confirmation.config.quality === 'preview' ? '1K 预览' : '2K 高清'} · {canvasSpec(confirmation.config)?.size.replace('x', ' × ')} · 1 张</p>
      <p>本次图片生成单独按渠道实际用量计费。</p><blockquote>{confirmation.config.prompt}</blockquote>
      <div className="mov-video-images">{imageInputs(confirmation.config).map((ref,i)=>
        <figure key={i}><img src={imageUrl(ref)} alt={ref.name}/><figcaption>参考图 {i+1}</figcaption></figure>)}</div>
      <footer><button autoFocus disabled={busy} onClick={cancelImage}>取消</button>
        <button className="mov-canvas-primary" disabled={busy} onClick={() => void submit()}>确认并生成</button></footer>
    </section></div>}
    {preview && <MediaDialog image={preview} items={project.nodes.flatMap(mediaFor)} close={() => setPreview(undefined)} />}
    {picker && <div className="mov-canvas-overlay"><section role="dialog" aria-modal="true" aria-label="选择素材">
      <h2>{picker.id?'选择图片素材':'素材库'}</h2>
      <input type="search" placeholder="搜索已加载的图片名称或视频描述" aria-label="搜索素材" value={search} onChange={e=>setSearch(e.target.value)}/>
      {!picker.id && <div className="mov-canvas-picker">{project.nodes.flatMap(node=>(node.data.clips || [])
        .filter(clip=>clip.config.prompt.includes(search.trim())).map(clip=><div key={clip.id}>
          <video controls preload="none" src={clip.url}/><p>{clip.config.prompt.slice(0,40)}</p>
          <button onClick={()=>{setPicker(undefined);locate(node.id);}}>定位</button>
          <button onClick={()=>{
            if (patch(node.id,{selectedClip:clip.id})) {
              setPicker(undefined);derive(adjacent(node),false,node.id);fitAfterEdit();
            }
          }}>用此版续拍</button>
        </div>))}</div>}
      {picker.images.length > 0 && <div className="mov-canvas-picker">{picker.images.filter(image=>image.name.toLowerCase().includes(search.trim().toLowerCase())).map(image =>
        <button key={image.url} title={image.name} onClick={() => {if (picker.id) setReference(picker.id,image); else quick('image',image);setPicker(undefined);}}>
          <img src={imageUrl(image)} alt="" /><span>{image.name}</span>
        </button>)}</div>}
      {picker.loading ? <p role="status">正在读取素材…</p> : picker.message ? <p role="status">{picker.message}</p> :
        !picker.images.length && <p>这一页没有图片素材。</p>}
      <footer>
        {workspace && picker.message && <button onClick={() => void loadAssets(picker.id,picker.cursor)}>重新读取</button>}
        {picker.cursor && !picker.loading && !picker.message && <button onClick={() => void loadAssets(picker.id,picker.cursor)}>加载更多</button>}
        <button autoFocus onClick={() => setPicker(undefined)}>关闭</button>
      </footer>
    </section></div>}
  </div>;
}
