import { assetFailureText } from './asset-failure.js';
import { rememberTemplate, recommendedTemplates } from './template-memory.js';
import { normalizeCredential } from '../../media/providers/credential.js';
import { createHostHeaderRef } from '../../../ui/host-header.js';
import { studioLayout, LAYOUT_CSS, DESIGN_CSS } from './studio-layout.js';
import { imageRequest } from '../../canvas/canvas-store.js';
import { coverage, presets, canvasBrief } from '../director/coverage.js';
import { pronunciation } from '../../canvas/production.js';
import { finishLibraryImage, voiceDirection } from '../../canvas/characters.js';
import { supportsProjectCanvas, independentCanvases, StudioRoleError, mentioned, newBoard, replaceTemplate, localReference, localRoleReferences, readLocal, studioKey, useStudioValue, workspaceTarget } from './studio-state.js';
import { studioPages, canvasRecords } from './studio-pages.js';
import { composerTools } from './studio-composer.js';
import { STUDIO_TOOLS_CSS } from './studio-theme.js';
import { listCharacters } from '../../canvas/characters.js';
import { readWorkspaceChoice, subscribeChoice } from './workspace-choice.js';
import { createStudioRoles, ROLE_CSS } from './studio-roles.js';
import type { CharacterEntry } from '../../canvas/characters.js';
import { STUDIO_CSS } from './studio-theme.js';
import { localMediaUrl, remoteMediaUrl } from './media-preview.js';
import { WorkspaceChoice, resolveWorkspace } from './workspace-choice.js';
import { hasCanvas, loadCanvas, saveCanvas } from '../../canvas/canvas-store.js';
import { WORKBENCH_THEME, WORKSPACE_DESIGN, workbenchIcon } from './workbench-theme.js';
const EMPTY_SESSIONS = { ids: [], byId: {} };
const EMPTY_CURRENT_SESSION = {};
const NO_SUBSCRIPTION = () => () => {};
const NO_SNAPSHOT = () => undefined;
import { createProjectLibrary, PROJECT_LIBRARY_CSS } from './project-library.js';
import { workbenchSessions, projectsByConversation, groupRecentProjects, connectWorkbenchSession, type PanelProject } from './panel-sessions.js';
export { workbenchSessions, projectsByConversation, groupRecentProjects, connectWorkbenchSession };
import { createCommerceWorkbench, readCommerceProducts, writeCommerceProducts } from './commerce-workbench.js';

const EMPTY_ELIGIBLE = new Set<string>();
function localStorageOrNull() { try { return typeof window !== 'undefined' ? window.localStorage : null; } catch { return null; } }
// Temporarily hide editor entry points while keeping existing media and tasks readable.
const SHOW_CANVAS_ENTRY = false;

/** Sidebar workbench uses the Host session catalog. Projects still live in their original sessions. */
export function createSidebarPanel({ React, h, t, PANEL_ID, GUIDE_URL, LOGO_SVG, ProjectWorkbench, CanvasPage:CanvasEditor, videoExecutionSource, templateCovers = {} }: any) {
  const CanvasPage = SHOW_CANVAS_ENTRY ? CanvasEditor : undefined;
  const StudioRoles = createStudioRoles({ React, h, t });
  const { Boards, Assets, Tasks } = studioPages({React,h,t});
  const { Mentions, References, Polish } = composerTools({React,h,t});
  const ProjectLibrary = createProjectLibrary({ React, h, t });
  const { css: commerceCss, CommerceHome, CommercePage } = createCommerceWorkbench({ React, h, t, templateCovers,
    localMediaUrl:(path:string) => { try { return new URL(`api/file?path=${encodeURIComponent(path)}`, document.baseURI).href; } catch { return ''; } }, });
  const logo = LOGO_SVG ? `data:image/svg+xml,${encodeURIComponent(LOGO_SVG)}` : '';

  function PanelIcon({ size = 18 }: any) {
    const pixels = Number(size) || 18;
    if (logo) return h('img', { src: logo, alt: '', width: pixels, height: pixels, 'aria-hidden': true });
    return h('svg', {
      width: pixels, height: pixels, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, 'aria-hidden': true,
    }, [
      h('rect', { key: 'frame', x: 2.5, y: 4.5, width: 13.5, height: 15, rx: 2.5 }),
      h('path', { key: 'lens', d: 'M16 10.4 21.5 7.3v9.4L16 13.6z' }),
    ]);
  }

  function Preview({ connection, id, title, updatedAt, savedProject, openConversation, refreshFailed }: any) {
    const useChat = selector => selector(React.useSyncExternalStore(
      connection ? listener => connection.chat.subscribe(listener) : NO_SUBSCRIPTION,
      connection ? () => connection.chat.getSnapshot() : NO_SNAPSHOT, NO_SNAPSHOT,
    ));
    const input = connection?.input;
    const useInput = selector => selector(React.useSyncExternalStore(
      input?.state?.subscribe ? listener => input.state.subscribe(listener) : NO_SUBSCRIPTION,
      input?.state?.getSnapshot ? () => input.state.getSnapshot() : NO_SNAPSHOT, NO_SNAPSHOT,
    ));
    const session = connection?.binding.session;
    const canSubscribe = typeof session?.subscribe === 'function' && typeof session.getSnapshot === 'function';
    const useSession = selector => selector(React.useSyncExternalStore(
      canSubscribe ? listener => session.subscribe(listener) : NO_SUBSCRIPTION,
      canSubscribe ? () => session.getSnapshot() : NO_SNAPSHOT, NO_SNAPSHOT,
    ));
    const eventSource = connection?.binding.eventSource;
    const execution = React.useMemo(() => typeof eventSource?.getSnapshot === 'function' &&
      typeof eventSource.subscribe === 'function' ? videoExecutionSource(eventSource,id) : null, [eventSource,id]);
    const useVideoExecutions = selector => selector(React.useSyncExternalStore(
      execution?.subscribe || NO_SUBSCRIPTION, execution?.getSnapshot || NO_SNAPSHOT, NO_SNAPSHOT,
    ));
    return h(ProjectWorkbench, {
      sessionId: id, savedProject, refreshFailed, useChat, useInput, inputActions:input, modelDirectory:connection?.modelDirectory, useSession, useVideoExecutions, previewTitle: title, updatedAt, openConversation,
      loadEarlier: typeof session?.loadOlder === 'function' && typeof session.consumeOlder === 'function'
        ? async () => { await session.loadOlder({ deferConsumption: true }); await session.consumeOlder(); } : undefined,
    });
  }

  const css = `
.mov-panel-brand{display:flex;align-items:center;gap:8px;min-width:0}
.mov-panel-icon-button.mov-wb-button{width:var(--wb-control-height);padding:0}
.mov-panel { height:100%;min-height:0;display:flex;flex-direction:column;overflow:hidden;background:var(--wb-bg) }
.mov-panel-toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex:none;height:var(--wb-toolbar-height);padding:0 16px;border-bottom:var(--wb-border-width) solid var(--wb-line);background:var(--wb-bg)}
.mov-panel-path{min-width:0;display:flex;align-items:center;gap:8px;font-size:12px}
.mov-panel-path h1{font-family:inherit;font-size:15px;font-weight:600;letter-spacing:-.01em;margin:0;white-space:nowrap}
.mov-panel[data-layout=project]:has(.mov-panel-history){container:mov-project-width / inline-size}
.mov-panel .mov-panel-history{min-width:0;max-width:420px;min-height:var(--wb-control-height);padding:0 8px;border:1px solid var(--wb-line);border-radius:6px;color:var(--wb-text);background:var(--wb-surface);font:inherit;text-overflow:ellipsis;cursor:pointer}
.mov-panel .mov-panel-path:has(.mov-panel-history) .mov-panel-brand{flex:none}
@container mov-project-width (max-width:540px){.mov-panel-path:has(.mov-panel-history) :is(.mov-panel-brand,.mov-wb-muted){display:none}}
.mov-panel-path .mov-panel-breadcrumb{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.mov-panel-actions{display:flex;align-items:center;gap:6px}
.mov-panel-actions .mov-wb-button{border-color:transparent;background:transparent;box-shadow:none}
.mov-panel-grid{display:grid;grid-template-columns:var(--wb-sidebar-width) minmax(0,1fr);flex:1;min-height:0}
.mov-panel-rail{min-height:0;display:flex;flex-direction:column;background:var(--wb-sidebar);border-right:var(--wb-border-width) solid var(--wb-line)}
.mov-panel[data-layout=workspace] .mov-panel-toolbar{padding:0 20px;background:var(--home-surface);border-bottom:1px solid var(--home-border)}
.mov-panel[data-layout=workspace] .mov-panel-path h1{font-size:14px}
.mov-panel[data-layout=workspace] .mov-panel-actions .mov-wb-button{color:var(--home-secondary);font-size:12px}
.mov-panel[data-layout=workspace] .mov-panel-actions .mov-wb-button:hover{background:var(--home-hover)}
.mov-panel[data-layout=workspace] .mov-panel-rail{border-right:1px solid var(--home-border)}
.mov-panel-rail-footer{flex:none;margin-top:auto;padding:8px 12px;border-top:1px solid var(--home-border)}
.mov-panel-rail-footer .mov-wb-button{width:100%;justify-content:flex-start;border-color:transparent;color:var(--home-secondary)}
.mov-panel-rail-footer .mov-wb-button:hover{background:var(--home-hover)}
.mov-panel-recent{display:flex;align-items:center;justify-content:space-between;height:36px;margin:0 12px;padding:0 4px 0 8px;border-top:1px solid var(--home-border)}
.mov-panel-recent h2{margin:0;color:var(--home-secondary);font-size:12px;font-weight:600}
.mov-panel-recent .mov-wb-button{width:28px;min-height:28px;border-color:transparent;color:var(--home-muted)}
.mov-panel-search{display:flex;align-items:center;gap:8px;height:32px;margin:0 12px 8px;padding:0 8px;background:var(--home-surface);border:1px solid var(--home-border);border-radius:8px;color:var(--home-muted)}
.mov-panel-search input{min-width:0;width:100%;border:0;background:transparent;color:var(--home-text);font-size:12px}
.mov-panel-search input:focus-visible{outline:none}
.mov-panel-search:focus-within{border-color:var(--home-brand)}
.mov-panel-session-scroll{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:0 12px 12px;scrollbar-width:thin}
.mov-panel-session-scroll>p{margin:8px}
.mov-panel-project-group + .mov-panel-project-group{margin-top:8px}
.mov-panel-project-group h3{margin:4px 8px 2px;color:var(--home-muted);font-size:12px;font-weight:400}
.mov-panel-row{height:34px;display:flex;align-items:center;border-radius:8px;min-width:0;transition:background-color var(--wb-motion) ease}
.mov-panel-row:hover,.mov-panel-row:focus-within{background:var(--home-hover)}
.mov-panel-project{flex:1;min-width:0;height:100%;display:flex;align-items:center;gap:8px;padding:0 8px;border:0;border-radius:8px;color:var(--home-text);background:transparent;text-align:left;cursor:pointer}
.mov-panel-project>.mov-wb-icon{color:var(--home-muted)}
.mov-panel-project-title{display:block;min-width:0;font-size:13px;font-weight:400;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mov-panel-row .mov-panel-open{padding:0;width:28px;min-height:28px;border-color:transparent;color:var(--home-muted);margin-right:2px;opacity:0}
.mov-panel-row:hover .mov-panel-open,.mov-panel-row:focus-within .mov-panel-open{opacity:1}
@media(hover:none){.mov-panel-row .mov-panel-open{opacity:1}}
.mov-panel-page{min-width:0;min-height:0;overflow:auto;container-type:inline-size;background:var(--wb-bg)}
.mov-panel[data-layout=project] .mov-panel-grid{grid-template-columns:minmax(0,1fr)}
.mov-panel[data-layout=project] .mov-panel-page{overflow:hidden}
.mov-panel-eyebrow{color:var(--home-brand-text);font-size:12px;font-weight:600;letter-spacing:.04em}
.mov-panel-spinner{width:14px;height:14px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:mov-panel-spin .8s linear infinite}
@keyframes mov-panel-spin{to{transform:rotate(360deg)}}
.mov-panel-start-error{margin:8px 0 0;font-size:13px;color:var(--wb-error)}
.mov-panel-empty{max-width:620px;padding:var(--wb-content-padding)}
.mov-panel-empty h2{font-size:20px;font-weight:600;margin:6px 0}
.mov-panel-empty p{margin:0 0 12px}.mov-panel-empty .mov-wb-icon{color:var(--wb-muted)}
.mov-panel-empty form{display:grid;gap:8px}.mov-panel-empty label{font-weight:600}
.mov-panel-empty textarea{min-height:90px;resize:vertical;box-sizing:border-box;width:100%;padding:10px 12px;border:var(--wb-border-width) solid var(--wb-line);border-radius:var(--wb-panel-radius);color:var(--wb-text);background:var(--wb-bg)}
.mov-panel-empty .mov-wb-button{justify-self:start}
.mov-panel-banner:empty{display:none}.mov-panel-banner{padding:0;font-size:12px;container-type:inline-size}
.mov-panel-banner>aside{margin:10px 12px}
.mov-panel-update{border-bottom:var(--wb-border-width) solid var(--wb-line);background:var(--wb-surface-secondary)}
.mov-panel-update>.mov-notice{display:grid;grid-template-columns:minmax(0,1fr) auto;grid-auto-rows:min-content;align-items:start;gap:2px 20px;margin:0;padding:10px 16px;color:var(--wb-muted);font-size:12px;line-height:1.5}
.mov-panel-update>.mov-notice>strong{min-width:0;color:var(--wb-text);font-size:13px;font-weight:600;line-height:1.4}
.mov-panel-update>.mov-notice>p{grid-column:1;margin:0}
.mov-panel-update>.mov-notice>.mov-cmd-row{grid-column:2;grid-row:1/span 3;align-self:center;justify-self:end;display:flex;align-items:center;gap:8px;flex-wrap:nowrap}
.mov-panel-update .mov-btn{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;height:28px;min-height:28px;padding:0 10px;border:var(--wb-border-width) solid var(--wb-line-strong);border-radius:6px;background:transparent;color:var(--wb-text);font:inherit;font-size:12px;font-weight:500;line-height:1;white-space:nowrap;cursor:pointer;transition:background-color var(--wb-motion) ease,border-color var(--wb-motion) ease,color var(--wb-motion) ease,opacity var(--wb-motion) ease}
.mov-panel-update .mov-btn:hover:not(:disabled){background:var(--wb-hover);border-color:var(--wb-line-strong);color:var(--wb-text)}
.mov-panel-update .mov-btn:active:not(:disabled){background:var(--wb-active)}
.mov-panel-update .mov-btn:focus-visible{outline:2px solid var(--wb-accent);outline-offset:2px}
.mov-panel-update .mov-btn:disabled{opacity:.45;cursor:default;pointer-events:none}
.mov-panel-update .mov-btn-primary{border-color:var(--wb-primary);background:var(--wb-primary);color:var(--wb-on-primary)}
.mov-panel-update .mov-btn-primary:hover:not(:disabled){border-color:transparent;background:color-mix(in srgb,var(--wb-primary) 88%,var(--wb-text) 12%);color:var(--wb-on-primary);opacity:1}
.mov-panel-update .mov-btn-primary:active:not(:disabled){background:color-mix(in srgb,var(--wb-primary) 82%,var(--wb-text) 18%)}
.mov-panel-update-line{margin:0;padding:0 16px 10px;color:var(--wb-muted);font-size:12px;line-height:1.5}
@container(max-width:620px){.mov-panel-update>.mov-notice{grid-template-columns:1fr;gap:6px}.mov-panel-update>.mov-notice>.mov-cmd-row{grid-column:1;grid-row:auto;justify-self:start}}
@media(max-width:1023px){.mov-panel-empty{padding:16px}}
@container mov-panel-width (max-width:485px){.mov-panel[data-layout=workspace][data-rail=expanded] .mov-panel-grid{grid-template-columns:1fr;grid-template-rows:auto minmax(0,1fr)}.mov-panel[data-layout=workspace] .mov-panel-rail{border-right:0;border-bottom:1px solid var(--home-border)}.mov-panel-session-scroll{max-height:110px}.mov-panel[data-layout=workspace] .mov-panel-toolbar{gap:6px}}
`;

  function VideoPanel({ form, sessions, workspaces, workbenchSessions: sessionScope, currentSession, conversation, startWorkbenchSession, openWorkbenchSession, openSettings, noticeBanner, updateBanner, requestWorkbench }: any) {
    const snapshot = React.useSyncExternalStore(
      form ? listener => form.subscribe(listener) : NO_SUBSCRIPTION,
      () => form?.getSnapshot(), () => undefined,
    );
    const sessionSnapshot = React.useSyncExternalStore(
      sessions?.list ? listener => sessions.list.subscribe(listener) : NO_SUBSCRIPTION,
      () => sessions?.list?.getSnapshot() || EMPTY_SESSIONS, () => EMPTY_SESSIONS,
    );
    const [workspaceRequest, requestWorkspace] = React.useState(0);
    const currentSessionSnapshot = React.useSyncExternalStore(
      currentSession?.subscribe ? listener => currentSession.subscribe(listener) : NO_SUBSCRIPTION,
      () => currentSession?.getSnapshot?.() || EMPTY_CURRENT_SESSION, () => EMPTY_CURRENT_SESSION,
    );
    const currentSessionId = currentSessionSnapshot?.key;
    const currentSessionRecord = sessionSnapshot.byId?.[currentSessionId];
    const workspaceChoice = React.useSyncExternalStore(subscribeChoice,readWorkspaceChoice,()=>null);
    const workspaceList = React.useSyncExternalStore(
      workspaces?.list?.subscribe ? listener=>workspaces.list.subscribe(listener) : NO_SUBSCRIPTION,
      () => workspaces?.list?.getSnapshot?.(), NO_SNAPSHOT);
    const workspaceItems = workspaceList?.items || [];
    const workspaceId = resolveWorkspace(workspaceItems,currentSessionId,workspaceChoice);
    const currentCwd = workspaceTarget(workspaceItems,workspaceId,{id:currentSessionId,cwd:currentSessionRecord?.cwd});
    const area = JSON.stringify([workspaceId,currentCwd])+'.';
    const [meta,setMeta,metaFailed] = useStudioValue(React,'library',{});
    const [filter,setFilter] = React.useState('all');
    const [savedMode,setMode] = useStudioValue(React,area+'mode','smart');
    const mode = !CanvasPage && savedMode==='canvas' ? 'smart' : savedMode;
    const [polish,setPolish] = React.useState(false);
    const [board,setBoard] = React.useState(null);
    const [assetRevision,setAssetRevision] = React.useState(0);
    const [selected, setSelected] = React.useState(null);
    const headerRef = React.useMemo(createHostHeaderRef,[]);
    const [view, setView] = React.useState('home');
    const [commerceRoute, setCommerceRoute] = React.useState('home');
    const [commerceProducts, setCommerceProducts] = React.useState(() => readCommerceProducts(localStorageOrNull()).filter(item => !item.archivedAt));
    const [commerceProductId, setCommerceProductId] = useStudioValue(React,area+'product','');
    const [commerceIdea, setCommerceIdea] = useStudioValue(React,area+'copy','');
    const [commerceAssets, setCommerceAssets] = useStudioValue(React,area+'commerceAssets',[]);
    const [commerceBusy, setCommerceBusy] = React.useState(false);
    const [commerceError, setCommerceError] = React.useState('');
    const [projectOrigin, setProjectOrigin] = React.useState('projects');
    const [roleQuery, setRoleQuery] = React.useState('');
    const [chosenRole, chooseRole] = React.useState(null as CharacterEntry | null);
    const [commerceUploading, setCommerceUploading] = React.useState(false);
    const [rail, setRail] = React.useState('collapsed');
    const [canvasOrigin, setCanvasOrigin] = React.useState('project');
    const [more, setMore] = React.useState(false);
    const [dictionary,setDictionary,dictFailed]=useStudioValue(React,area+'pronunciation','');
    const [spec, setSpec, specFailed] = useStudioValue(React,area+'spec',{ ratio:'', duration:'', quality:'' });
    const fileInput = React.useRef(null);
    const [refs, setRefs, refsFailed] = useStudioValue(React,area+'refs',[]);
    const draftRevision = React.useRef(0);
    const [uploading, setUploading] = React.useState(false);
    const [uploadError, setUploadError] = React.useState('');
    const ideaInput = React.useRef(null);
    const [searchOpen, setSearchOpen] = React.useState(false);
    const [starting, setStarting] = React.useState(false);
    const [startError, setStartError] = React.useState(false);
    const startPending = React.useRef(false);
    const searchToggle = React.useRef(null);
    const [search, setSearch] = React.useState('');
    const [idea, setIdea, draftFailed] = useStudioValue(React,area+'idea','');
    const memoryKey=area+'templateMemory';
    const memoryWorkspace=workspaceId;
    const [memory,setMemory,memoryFailed]=useStudioValue(React,memoryKey,{enabled:true,history:[]});
    const personalize=Boolean(workspaceId || currentCwd) && mode!=='image' && mode!=='canvas';
    const {frequent,order}=recommendedTemplates(personalize?memory:{});
    const templateText=(id:string)=>'【'+t('panelTemplate')+' · '+t('panelQuick_'+id)+'】'+t('panelIdeaSeed_'+id);
    const selectedTemplate=presets.find(id=>idea.split('\n').some(line=>line.startsWith(templateText(id))));
    const subject=selectedTemplate?replaceTemplate(idea,[templateText(selectedTemplate)],'',true):idea.trim();
    const previewSeconds=Number(spec.duration||(mode==='canvas'?5:15));
    const preview=selectedTemplate?coverage(subject,previewSeconds,{preset:selectedTemplate,english:t('panelTemplate')==='Template'}):[];
    const icons={drama:'video',product:'bag',documentary:'mountain',presenter:'mic',city:'image',comedy:'spark',trailer:'video',vlog:'mountain',scenery:'image',free:'spark'};
    function choosePreset(id:string) {
      const choices=[...presets.map(templateText),...[...presets,'free','scenery'].map(k=>t('panelIdeaSeed_'+k))];
      const next=presets.some(key=>key===id)?templateText(id):t('panelIdeaSeed_'+id);
      const value=replaceTemplate(idea,choices,id===selectedTemplate?'':next,true);
      if(value.length>4000) { setUploadError(t('panelFull'));return; }
      setIdea(value);setUploadError('');ideaInput.current?.focus();
    }
    const [refreshTick, refreshCatalog] = React.useState(0);
    const [attempt, setAttempt] = React.useState(0);
    const [loaded, setLoaded] = React.useState(null);
    const eligible = React.useSyncExternalStore(
      sessionScope?.subscribe || NO_SUBSCRIPTION, sessionScope?.getSnapshot || (() => EMPTY_ELIGIBLE), () => EMPTY_ELIGIBLE,
    );
    const [catalog, setCatalog] = React.useState(null);
    const [catalogPhase, setCatalogPhase] = React.useState('idle');
    const [canvasLibrary, setCanvasLibrary] = React.useState({ mode:'grid', sort:'updated', type:'', status:'', limit:12 });
    const [library, setLibrary] = React.useState({ mode:'grid', sort:'updated', type:'', status:'', limit:12 });
    const [detail, setDetail] = React.useState(null);
    const scope = JSON.stringify((sessionSnapshot.ids || []).map(id =>
      [id, sessionSnapshot.byId?.[id]?.updatedAt]));
    React.useEffect(() => {
      if (!requestWorkbench || sessionSnapshot.phase !== 'ready') return;
      const controller = new AbortController();
      setCatalogPhase('loading');
      const sessionIds = JSON.parse(scope).map(([id]) => id);
      void requestWorkbench({ action:'list', sessionIds }, controller.signal).then(projects => {
        if (controller.signal.aborted) return;
        setCatalog(projects);
        setCatalogPhase('ready');
      }, error => {
        if (controller.signal.aborted) return;
        setCatalogPhase([403, 404, 405].includes(error?.status) ? 'legacy' : 'error');
      });
      return () => controller.abort();
    }, [requestWorkbench, sessionSnapshot.phase, scope, attempt, refreshTick]);
    // Refresh persisted outcomes independently of chat activity. Never rebind a session.
    React.useEffect(() => {
      if (!['ready','error'].includes(catalogPhase) || !['tasks','projects','project','works'].includes(view)) return;
      const pending = catalog?.some(row => row.status === 'pending' || sessionSnapshot.byId?.[row.sessionId]?.running);
      if (!pending && view !== 'tasks' && view !== 'project') return;
      const refresh = () => { if (!document.hidden) refreshCatalog(n => n + 1); };
      const timer = window.setInterval(refresh, pending && catalogPhase==='ready' ? 5000 : 15000);
      document.addEventListener('visibilitychange', refresh);
      return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
    }, [view, catalogPhase, catalog, scope, sessionSnapshot]);
    React.useEffect(() => {
      if (view !== 'projects') return;
      const shortcut = event => {
        if (event.key !== '/' || event.ctrlKey || event.altKey || event.metaKey || event.isComposing ||
            event.target?.closest?.('textarea,input,select,[contenteditable]')) return;
        const root = event.target?.closest?.('.mov-panel');
        const search = root?.querySelector('.mov-project-library input[type=search]');
        if (search) { event.preventDefault(); search.focus(); }
      };
      document.addEventListener('keydown', shortcut);
      return () => document.removeEventListener('keydown', shortcut);
    }, [view]);
    const legacyRows = workbenchSessions(sessionSnapshot, eligible);
    const rawRows: PanelProject[] = catalog ? catalog.filter(row => sessionSnapshot.byId?.[row.sessionId]).map(row => {
      const session = sessionSnapshot.byId[row.sessionId];
      return { ...row, id:row.kind + ':' + row.id, projectId:row.id, running:session.running === true,
        title:row.title || session.displayTitle || session.title || '' };
    }) : legacyRows;
    const rows = rawRows.map(row=>({...row,pinned:!!meta[row.id]?.pinned,title:meta[row.id]?.name || row.title}));
    const live = rows.filter(row=>!meta[row.id]?.archive);
    const conversations = projectsByConversation(live);
    const [roleRevision,refreshRoles] = React.useState(0);
    const roles:CharacterEntry[] = React.useMemo(()=>{ try { return listCharacters(); } catch { return []; } },[view,area,roleRevision,refreshTick]);
    React.useEffect(()=>{
      const pending = roles.filter(entry=>entry.data.pending && !['unknown','failed'].includes(entry.data.pending.run?.state));
      if (!pending.length) return;
      let active=true;
      const timer = window.setTimeout(async()=>{
        await Promise.all(pending.map(async entry=>{
          try {
            const run=await imageRequest('status',{id:entry.data.pending.id});
            if (active) finishLibraryImage(entry,run);
          } catch { /* Retry status only. Never repeat a submission. */ }
        }));
        if (active) refreshRoles(n=>n+1);
      },2000);
      return ()=>{ active=false; window.clearTimeout(timer); };
    },[roles]);
    const boards = React.useMemo(()=>{
      if (!['pickCanvas','target','tasks','assets','works','projects'].includes(view)) return [];
      try { return independentCanvases(currentCwd); } catch { return []; }
    },[view,area,attempt,meta,refreshTick]);
    const canvases = React.useMemo(()=>['tasks','assets','works'].includes(view) ?
      [...boards,...canvasRecords(live.filter(row=>sessionSnapshot.byId?.[row.sessionId]?.cwd===currentCwd))] : [],
      [boards,view,catalog,sessionSnapshot]);
    const outputs = live.filter(row=>sessionSnapshot.byId?.[row.sessionId]?.cwd===currentCwd)
      .flatMap(row=>[row.video,...(row.versions||[])].filter(Boolean).map(localPath=>({
        sourceId:row.id,group:'project:'+row.id,localPath,name:row.title,kind:'video',output:true,
        projectId:row.projectId,sessionId:row.sessionId,projectKind:row.kind,
      })));
    const manage = (id:string,field:string,title='') => {
      const value = field==='name' ? window.prompt(t('stRename'),title)?.trim().slice(0,100) : !meta[id]?.[field];
      if (field==='name' && !value) return;
      if (id.startsWith('studio:') && field==='name') {
        try { saveCanvas({...loadCanvas(id),name:String(value)},id); setAttempt(n=>n+1); }
        catch { setCanvasError(t('canvasStorageError')); }
        return;
      }
      setMeta(old=>({...old,[id]:{...old[id],[field]:value}}));
    };
    const recent = Array.from(conversations.values(), group => group[0]);
    const commerceRows = live.filter(row => row.workType === 'COMMERCIAL');
    const commerceWorks = commerceRows.filter(row => row.status==='completed' && row.video);
    const [canvasError, setCanvasError] = React.useState('');
    const active: PanelProject | null = view === 'project' ? rows.find(row => row.id === selected) || null : null;
    React.useEffect(() => {
      if (!active?.projectId || !requestWorkbench) return;
      const controller = new AbortController();
      void requestWorkbench({ action:'read', sessionId:active.sessionId, kind:active.kind, id:active.projectId }, controller.signal)
        .then(value => {
          if (!controller.signal.aborted) setDetail({ id:active.id, value });
        }, error => {
          if (!controller.signal.aborted) setDetail(old=>![403,404].includes(error?.status) && old?.id===active.id && old.value
            ? {...old,refreshFailed:true} : {id:active.id,error:true});
        });
      return () => controller.abort();
    }, [requestWorkbench, active?.id, active?.updatedAt, active?.sessionId && sessionSnapshot.byId?.[active.sessionId]?.updatedAt, attempt, refreshTick]);
    React.useEffect(() => {
      if (!active || typeof sessions?.retain !== 'function' || typeof conversation?.binding !== 'function') return;
      const controller = new AbortController();
      let connection;
      setLoaded(null);
      void connectWorkbenchSession(sessions, conversation, active.sessionId || active.id, controller.signal).then(value => {
        if (controller.signal.aborted) { value.release(); return; }
        connection = value;
        setLoaded({ id: active.id, connection: value });
      }, () => {
        if (!controller.signal.aborted) setLoaded({ id: active.id, error: true });
      });
      return () => { controller.abort(); connection?.release(); };
    }, [active?.id, sessions, conversation, attempt]);
    const values = snapshot?.value;
    const direct = values?.connectionMode === 'volcengine';
    const independent = !direct && values?.imageUseVideoKey === false;
    const missingVideo = values && !normalizeCredential(values[direct?'volcengineApiKey':'metaonticApiKey']);
    const needsSetup = mode==='image' && independent
      ? !normalizeCredential(values.imageApiKey)
      : missingVideo || (mode!=='image' && mode!=='canvas' && independent && !normalizeCredential(values.textApiKey));
    const supported = typeof sessions?.retain === 'function' && typeof conversation?.binding === 'function';
    const history = active?.sessionId ? conversations.get(active.sessionId) || [] : [];
    const query = search.trim().toLocaleLowerCase();
    const visible = query ? Array.from(conversations.values()).flatMap(group => {
      const match = group.find(row => row.title.toLocaleLowerCase().includes(query));
      return match ? [match] : [];
    }).sort((a,b) => (b.updatedAt || 0) - (a.updatedAt || 0)) : recent;
    const startNativeConversation = (prompt:string,preset='video-director') => {
      const snapshot = workspaces?.list?.getSnapshot?.();
      if (snapshot?.state === 'loading' || snapshot?.state === 'error') throw new Error('workspace_unavailable');
      const workspaceId = resolveWorkspace(snapshot?.items || [], currentSessionId);
      if (workspaceId === null) {
        if (workspaces?.list) requestWorkspace(value => value + 1);
        else throw new Error('workspace_unavailable');
        return;
      }
      if (typeof startWorkbenchSession !== 'function') throw new Error('workspace_unavailable');
      return startWorkbenchSession(workspaceId, prompt, preset);
    };
    const begin = async () => {
      if (selectedTemplate && !subject && !refs.length) { setUploadError(t('panelNeedIdea')); ideaInput.current?.focus(); return; }
      if (!idea.trim() && !refs.length) { setUploadError(t('stEmpty')); ideaInput.current?.focus(); return; }
      if (mode==='canvas') { if (!uploading) createBoard('idea'); return; }
      if (needsSetup) { openSettings?.(); return; }
      if (uploading || startPending.current || typeof startWorkbenchSession !== 'function') return;
      setStartError(false);
      setUploadError('');
      startPending.current = true;
      setStarting(true);
      try {
        const workspaceId = resolveWorkspace(workspaces?.list?.getSnapshot?.()?.items || [], currentSessionId);
        if (refs.some(ref => ref.cwd !== currentCwd || ref.workspaceId !== workspaceId)) {
          setUploadError(t('studioMismatch'));
          return;
        }
        let reading='';
        try {if(mode!=='image') reading=pronunciation(idea,dictionary);}
        catch (error) {setUploadError(error.message);return;}
        const selectedRoles = mentioned(idea,roles,true);
        if (new Set(selectedRoles.map(r=>r.data.character.profile.name.trim())).size !== selectedRoles.length) {
          setUploadError(t('stDuplicate')); return;
        }
        const settings = mode==='image' ? [spec.ratio] : [spec.ratio,spec.duration && spec.duration+t('studioSeconds'),spec.quality];
        const profiles = !selectedRoles.length ? [] : await Promise.all(selectedRoles.map(async entry=>{
          const images = await localRoleReferences(entry,mode==='image');
          return [t('roleProfile')+' '+JSON.stringify({...entry.data.character.profile,voice:mode==='image'?undefined:voiceDirection(entry.data.character)}),...images.map((image,i)=>t(i?'stLookRef':'stFaceRef')+' @'+JSON.stringify(image))].filter(Boolean).join('\n');
        }));
        let paths:string[];
        try { paths=!refs.some(ref=>ref.runId) ? refs.map(ref=>ref.localPath) : await Promise.all(refs.map(ref=>ref.runId ? localReference(ref.runId) : ref.localPath)); }
        catch { setUploadError(t('stMissing')); return; }
        if (workspaceId!==resolveWorkspace(workspaces?.list?.getSnapshot?.()?.items || [], currentSessionId)) {
          setUploadError(t('studioMismatch')); return;
        }
        const prompt = [mode==='video' && t('stVideoSeed'),mode==='image'?subject:idea.trim(),reading, settings.filter(Boolean).join(' · '),...profiles,
          ...paths.map(file=>'@'+JSON.stringify(file))].filter(Boolean).join('\n');
        const started=await startNativeConversation(prompt,mode==='image'?'image-creator':'video-director');
        if (started!==false && personalize && selectedTemplate && memoryWorkspace===workspaceId && memory.enabled!==false) {
          // Opening the conversation may already have unmounted the workbench.
          const latest=readLocal(memoryKey,{}).value ?? memory;
          const next=rememberTemplate(latest,selectedTemplate);
          try { localStorage.setItem(studioKey+memoryKey,JSON.stringify({value:next})); }
          catch { /* The mounted hook retries and reports persistence failures. */ }
          setMemory(next);
        }
      }
      catch (error) {
        if (error instanceof StudioRoleError) setUploadError(t(error.key)+' @'+error.message);
        else setStartError(true);
      }
      finally { startPending.current = false; setStarting(false); }
    };
    const saveCommerceProduct = (product:any) => {
      const liveProducts = readCommerceProducts(localStorageOrNull()).filter(item=>!item.archivedAt);
      const next = product.id ? liveProducts.map(item => item.id === product.id ? { ...item, ...product, updatedAt:Date.now() } : item)
        : [{ ...product, id:`product-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,8)}`, createdAt:Date.now(), updatedAt:Date.now() }, ...liveProducts];
      const archived = readCommerceProducts(localStorageOrNull()).filter(item => item.archivedAt);
      if (!writeCommerceProducts(localStorageOrNull(), [...next, ...archived])) return false;
      setCommerceProducts(next); return true;
    };
    const uploadAssets = async (files:any[]) => {
      if (!currentCwd) throw new Error('workspace_required');
      const uploaded=[];
      if (files.some(file => !/\.(png|jpe?g|webp|gif|mov|mp4|webm)$/i.test(file.name))) throw new Error('unsupported_asset');
      if (files.length > 20) throw new Error('too_many_assets');
      for (const file of files) {
        const image=/\.(png|jpe?g|gif|webp)$/i.test(file.name);
        if (file.size > (image ? 20 : 100) * 1024 * 1024) throw new Error('asset_too_large');
        const response=await fetch(`/metaontic-video/assets?project=${encodeURIComponent(currentCwd)}&name=${encodeURIComponent(file.name)}`, { method:'POST', headers:{'content-type':'application/octet-stream'}, body:file });
        const data=await response.json(); if (!response.ok) throw new Error(data.error || 'asset_operation_failed');
        const item=data.asset; if (!item?.localPath || !['image','video'].includes(item.kind)) throw new Error('asset_operation_failed');
        uploaded.push({ cwd:currentCwd, workspaceId, id:item.id, name:item.name || file.name, kind:item.kind, localPath:item.localPath, preview:(() => { try { return new URL(`api/file?path=${encodeURIComponent(item.localPath)}`, document.baseURI).href; } catch { return ''; } })() });
      }
      return uploaded;
    };
    const attach = async (files:File[]) => {
      if (uploading || !files.length) return;
      if (!currentCwd) return setUploadError(t('commerceWorkspaceRequired'));
      if (files.length + refs.length > 20 || files.some(file => !/\.(png|jpe?g|webp|gif|mov|mp4|webm)$/i.test(file.name))) {
        return setUploadError(t('studioLimit'));
      }
      setUploadError('');
      const revision = draftRevision.current;
      setUploading(true);
      try {
        const assets = await uploadAssets(files);
        if (revision !== draftRevision.current) return;
        setRefs(old => [...old, ...assets]);
      } catch (error) { if (revision === draftRevision.current) setUploadError(assetFailureText(t,error)); }
      finally { setUploading(false); }
    };
    const attachCommerce = async (files:File[]) => {
      if (commerceUploading || !files.length) return;
      if (files.length + commerceAssets.length > 20) return setCommerceError(t('studioUploadLimit'));
      setCommerceUploading(true); setCommerceError('');
      try {
        const assets = await uploadAssets(files);
        setCommerceAssets(old => [...old, ...assets]);
      } catch { setCommerceError(t('commerceUploadUnavailable')); }
      finally { setCommerceUploading(false); }
    };
    const startCommerce = async () => {
      const product=commerceProducts.find(item=>item.id===commerceProductId);
      const facts=product ? [`商品名称：${product.name}`, product.category && `商品类别：${product.category}`, product.description && `商品介绍：${product.description}`, ...(product.assets||[]).map(asset=>'@'+JSON.stringify(asset.localPath))].filter(Boolean).join('\n') : '';
      const refs=commerceAssets.map(asset=>'@'+JSON.stringify(asset.localPath)).join('\n');
      const request=[`请按商品带货创作流程创建一个 COMMERCIAL 商品视频项目。只使用我提供的商品信息，不要补造功效、参数、价格或销量。`, facts, refs, commerceIdea.trim()].filter(Boolean).join('\n\n');
      if (missingVideo || (independent && !String(values.textApiKey || '').trim())) { openSettings?.(); return; }
      if (commerceUploading || commerceBusy || typeof startWorkbenchSession !== 'function') return;
      if (commerceAssets.length || product?.assets?.length) {
        const items = workspaces?.list?.getSnapshot?.()?.items || [];
        const target = resolveWorkspace(items, currentSessionId);
        if (target === null || [...commerceAssets,...(product?.assets||[])].some(asset=>asset.cwd && asset.cwd !== currentCwd)) {
          setCommerceError(t('studioMismatch'));
          return;
        }
      }
      setCommerceBusy(true); setCommerceError('');
      try { await startNativeConversation(request); }
      catch { setCommerceError(t('panelStartError')); }
      finally { setCommerceBusy(false); }
    };
    const viewing = loaded?.id === active?.id ? loaded : null;
    const stored = detail?.id === active?.id ? detail : null;
    const showCreate = () => {
      if ((idea.trim() || refs.length || uploading || Object.values(spec).some(Boolean)) && !window.confirm(t('studioDraft'))) return;
      draftRevision.current++;
      setView('home'); setSelected(null); setSearch(''); setStartError(false);
      setIdea(''); setRefs([]); setUploadError('');
    };
    const selectProject = (id:string) => {
      if (view !== 'project') setProjectOrigin(view);
      setCanvasError(''); setSelected(id); setView('project');
    };
    const backToOrigin = () => { setSelected(null); setCanvasError(''); setView(projectOrigin); };
    const navigate = (id:string) => {
      setUploadError(''); setSelected(null); setView(id); setCanvasError(''); setSearch(''); setRail('collapsed');
      chooseRole(null); setFilter('all'); setBoard(null);
      if (id === 'commerce') setCommerceRoute('home');
    };
    const icon = (name: string) => workbenchIcon(h, name);
    const date = (timestamp: number) => {
      const value = new Date(timestamp);
      return timestamp > 0 && Number.isFinite(value.getTime())
        ? h('time', { key:'time', dateTime:value.toISOString() }, value.toLocaleDateString(undefined, { month:'short', day:'numeric' })) : null;
    };
    const empty = (iconName, title, message, controls = []) => h('section', { className:'mov-panel-empty' }, [
      h('span', { key:'icon' }, icon(iconName)),
      h('h2', { key:'title' }, title),
      h('p', { key:'state', role:active ? 'status' : undefined, className:'mov-wb-muted' }, message),
      ...controls,
    ]);
    const option = (field:keyof typeof spec, label:string, values:string[]) =>
      h('select', { key:field, 'aria-label':t(label), value:spec[field], title:t(label),
        onChange:event => setSpec({ ...spec, [field]:event.currentTarget.value }) },
        ['', ...values].map(value => h('option', { key:value, value },
          value ? value + (field === 'duration' ? t('studioSeconds') : '') : t(label) + ' · ' + t('studioAuto'))));
    const cover = (row:PanelProject) => {
      const url = row.cover && (localMediaUrl(row.cover, document.baseURI) || remoteMediaUrl(row.cover));
      return h('span', { key:'cover', className:'mov-studio-cover', 'aria-hidden':true },
        icon('video'), url ? h('img', { key:url, alt:'', src:url, loading:'lazy', referrerPolicy:'no-referrer',
          onError:event => { event.currentTarget.hidden = true; } }) : null);
    };
    const openBoard = (id:string, action='', seed='') => {
      if (!CanvasPage) return;
      const row = rows.find(item=>item.id===id);
      if (row) { openCanvas(row); return; }
      try {
        const project = loadCanvas(id);
        setBoard({id,name:project.name,workspace:project.workspace,action,seed});
        setCanvasOrigin(view); setSelected(id); setView('canvas');
      } catch { setCanvasError(t('canvasStorageError')); }
    };
    const createBoard = (action:string,source?:any) => {
      if (!CanvasPage) return;
      try {
        const seed = action==='idea' ? canvasBrief(subject,selectedTemplate,Number(spec.duration||5)) : '';
        const name = source ? source.name+' · '+t('stCopy') : seed.slice(0,32) || t('stBlank')+' '+new Date().toLocaleString();
        const cast=mentioned(seed,roles,true);
        if (cast.length!==new Set(cast.map(r=>r.data.character.profile.name.trim())).size) return setUploadError(t('stDuplicate'));
        if (action==='idea' && refs.some(r=>r.kind==='video')) return setUploadError(t('stBoardVideo'));
        if (action==='idea' && spec.ratio && !['16:9','9:16'].includes(spec.ratio)) return setUploadError(t('stRatioHint'));
        const images = action==='idea' ? refs.map(r=>({name:r.name,assetId:r.id,workspace:r.cwd,
          runId:r.runId,url:r.url || localMediaUrl(r.localPath,document.baseURI)})) : [];
        if (images.some(image=>!image.runId && !image.assetId)) return setUploadError(t('stMissing'));
        let reading='';
        try {if(seed) reading=pronunciation(seed,dictionary);}
        catch (error) {setUploadError(error.message);return;}
        const id = newBoard(currentCwd,name,source,[seed,reading].filter(Boolean).join('\n'),action==='idea'?{spec,roles:cast,refs:images}:undefined);
        openBoard(id,action,seed);
      } catch (error) {
        if (error instanceof StudioRoleError) setUploadError(t(error.key)+' @'+error.message);
        else setCanvasError(t('canvasStorageError'));
      }
    };
    const addAsset = item => {
      const localPath = item.localPath || item.url;
      if (!localPath || refs.length>=20) return setUploadError(t('studioLimit'));
      if (!refs.some(r=>r.localPath===localPath)) setRefs(old=>[...old,{name:item.name,kind:item.kind,id:item.id,url:item.url,runId:item.runId,localPath,cwd:currentCwd,workspaceId}]);
      navigate('home');
    };
    function projectActions(row:any,compact=false) {
      const button = (key,fn) => h('button',{type:'button',className:'mov-wb-button',onClick:fn},t(key));
      return h('div',{className:'mov-st-project-actions'},
        row.video && h('a',{className:'mov-wb-button',href:localMediaUrl(row.video,document.baseURI),target:'_blank',rel:'noreferrer'},t('stPlay')),
        !meta[row.id]?.archive && CanvasPage && supportsProjectCanvas(row) && button('studioCanvas',()=>openCanvas(row)),
        !meta[row.id]?.archive && button(meta[row.id]?.star?'stUnstar':'stStar',()=>manage(row.id,'star')),
        !compact && !meta[row.id]?.archive && button(meta[row.id]?.pinned?'wsUnpin':'wsPin',()=>manage(row.id,'pinned')),
        !compact && button('stRename',()=>manage(row.id,'name',row.title)),
        !compact && button(meta[row.id]?.archive?'stRestore':'stArchive',()=>manage(row.id,'archive')));
    }
    const home = h('div', { className:'mov-panel-home', 'data-workbench-home':'' }, [
      h('header', { key:'intro', className:'mov-panel-home-intro' }, [
        h('div', { key:'path', className:'mov-panel-eyebrow' }, icon('video'), t('panelHomePath')),
        h('h2', { key:'title' }, t('panelHomeHeadline')),
        h('p', { key:'description' }, t('panelHomeDescription')),
      ]),
      h('form', { key:'idea', className:'mov-panel-composer', 'aria-busy':starting, onSubmit:event => { event.preventDefault(); begin(); },
        onDragOver:event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); },
        onDrop:event => { event.preventDefault(); void attach(Array.from(event.dataTransfer.files)); } }, [
        h('input', { key:'files', type:'file', hidden:true, multiple:true, ref:fileInput, accept:'.png,.jpg,.jpeg,.webp,.gif,.mov,.mp4,.webm',
          onChange:event => { void attach(Array.from(event.target.files)); event.target.value = ''; } }),
        h(References,{key:'refs',refs,remove:index=>{setRefs(refs.filter((_,i)=>i!==index));setUploadError('');}}),
        h('textarea', { key:'input', ref:ideaInput, id:'mov-sidebar-idea', 'aria-label':t('panelSmartCreation'), value:idea, maxLength:4000,
          placeholder:t('panelIdeaPlaceholder'), rows:2, style:{height:'auto',minHeight:'72px',maxHeight:'260px',fieldSizing:'content'},
          onChange:event => { setIdea(event.target.value); setUploadError(''); },
          onPaste:event=>{ if (event.clipboardData.files.length) {event.preventDefault();void attach(Array.from(event.clipboardData.files));} },
          onKeyDown:event => {
            if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229 || event.nativeEvent?.isComposing) return;
            event.preventDefault();
            begin();
          } }),
        mode!=='image' && h('details',{key:'dictionary',style:{fontSize:12,margin:'4px 0'}},
          h('summary',{style:{cursor:'pointer'}},t('st_dict')),
          h('textarea',{rows:3,style:{width:'100%',resize:'vertical'},maxLength:3000,value:dictionary,placeholder:'民勤=mín qín',
            'aria-label':t('st_dict'),onChange:e=>{setDictionary(e.target.value);setUploadError('');},onKeyDown:e=>e.stopPropagation()}),
          h('small',{role:'status'},t(dictFailed?'stFailed':'st_dictHint'))),
        h('div', { key:'footer', className:'mov-panel-composer-footer' }, [
          h('button', { key:'attach', type:'button', disabled:uploading, title:t('studioAttach'), 'aria-label':t('studioAttach'),
            className:'mov-wb-button mov-panel-icon-button', onClick:() => fileInput.current?.click() }, icon('plus')),
          h('select',{key:'mode','aria-label':t('stMode'),value:mode,onChange:e=>setMode(e.target.value)},
            ['smart','image','video',...(CanvasPage?['canvas']:[])].map(id=>h('option',{key:id,value:id},t('stMode_'+id)))),
          option('ratio','studioRatio',['16:9','9:16','4:3','3:4','1:1']),
          mode!=='image' && option('duration','studioDuration',Array.from({length:12}, (_,i) => String(i+4))),
          mode!=='image' && option('quality','studioQuality',['480P','720P']),
          h('button', { key:'submit', type:'submit', className:'mov-wb-button mov-panel-start', 'data-primary':'',
            'aria-busy':starting, disabled:uploading || starting || mode!=='canvas' && typeof (needsSetup ? openSettings : startWorkbenchSession) !== 'function' },
          starting ? t('panelStarting') : t(mode==='canvas'?'stBoardStart':'studioStart'), starting ? h('span', { className:'mov-panel-spinner', 'aria-hidden':true }) : icon('arrow')),
        ]),
      ]),
      h('div',{key:'helper',className:'mov-st-helper'},
        h(Mentions,{idea,change:setIdea,roles,input:ideaInput}),
        mode!=='image' && h('button',{className:'mov-wb-button',disabled:!idea.trim(),onClick:()=>setPolish(true)},t('stPolish')),
        h('button',{className:'mov-wb-button',onClick:()=>navigate('assets')},t('stAssets')),
        h('button',{className:'mov-wb-button',onClick:showCreate},t('stReset')),
        h('span',{role:'status'},t(draftFailed || refsFailed || specFailed ? 'stFailed':'stSaved')),
        h('details',null,h('summary',null,t('stGuide')),h('p',null,t('stGuideBody')))),
      polish && h(Polish,{key:'polish',text:idea,roles,spec,images:refs.length,close:()=>setPolish(false),apply:text=>{setIdea(text);setPolish(false);}}),
      startError ? h('p', { key:'start-error', className:'mov-panel-start-error', role:'alert' }, t('panelStartError')) : null,
      uploading || uploadError ? h('p', { key:'upload', role:'status', className:uploadError ? 'mov-panel-start-error' : '' },
        uploading ? t('studioUploading') : uploadError) : null,
      h('section', { key:'templates', className:'mov-studio-templates', 'aria-label':t('panelQuickCreation') }, [
        ...(mode==='image'?[]:more?[...order,'scenery','free']:order.slice(0,4)).map(id=>h('button',{key:id,type:'button',
          className:'mov-wb-button','aria-pressed':selectedTemplate===id,title:t('panelIdeaSeed_'+id),
          onClick:()=>choosePreset(id)},icon(icons[id]),frequent.some(key=>key===id)?t('panelFrequent')+t('panelQuick_'+id):t('panelQuick_'+id))),
        mode!=='image' && h('button', { key:'more', type:'button', className:'mov-wb-button', 'aria-expanded':more, onClick:() => setMore(!more) },
          icon('grid'), t(more ? 'studioLess' : 'studioMore'), icon(more ? 'up' : 'next')),
      ]),
      personalize && more && h('div',{key:'memory',className:'mov-cmd-row',style:{flexWrap:'wrap'}},
        h('label',null,h('input',{type:'checkbox',checked:memory.enabled!==false,
          onChange:e=>setMemory({enabled:e.currentTarget.checked,history:[]})}),t('panelMemory')),
        h('button',{type:'button',className:'mov-wb-button',onClick:()=>setMemory({enabled:memory.enabled!==false,history:[]})},t('panelForget'))),
      personalize && memoryFailed && h('p',{key:'memoryError',role:'status'},t('panelMemoryError')),
      selectedTemplate && preview.length>0 && mode!=='image' && h('details',{key:'beats',open:true,style:{fontSize:13,lineHeight:1.65}},
        h('summary',{style:{cursor:'pointer'}},t('panelPreview')+' · '+t('panelQuick_'+selectedTemplate)+' · '+previewSeconds+'s'+(spec.duration?'':' · '+t('panelExample'))),
        h('ol',null,preview.map(row=>
          h('li',{key:row.start},row.start+'–'+row.end+'s · '+row.beat)))),
      h('section', { key:'continue', className:'mov-panel-home-section' }, [
        h('div', { key:'head', className:'mov-panel-section-head' }, [
          h('h3', { key:'title' }, t('panelRecentProjects')),
          recent.length ? h('button', { key:'all', type:'button', className:'mov-wb-button mov-panel-text-action',
            onClick:() => navigate('projects') }, t('studioAll'), icon('next')) : null,
        ]),
        rows.length ? h('ul', { key:'list', className:'mov-panel-continue-grid' },
          recent.slice(0, 4).map(row => h('li', { key:row.id },
            h('button', { type:'button', className:'mov-panel-continue-item', title:row.title, onClick:() => selectProject(row.id) }, [
              cover(row),
              h('span', { key:'copy', className:'mov-panel-continue-copy' }, [
                h('strong', { key:'name', className:'mov-panel-project-title' }, row.title || t('panelUntitled')),
                date(row.updatedAt),
              ]),
              row.status ? h('small',{key:'status'},t('projectLibraryStatus_'+row.status),row.seconds ? ' · '+row.seconds+'s':'') :
              !row.projectId && row.running ? h('span', { key:'state', className:'mov-panel-continue-state' }, t('panelProjectRunning')) : null,

            ]), projectActions(row,true)))) : h('p', { key:'empty', className:'mov-panel-continue-empty' }, t('panelContinueEmpty')),
      ]),
    ]);
    const openCanvas = (row:PanelProject) => {
      if (!CanvasPage || !supportsProjectCanvas(row)) return;
      setCanvasError('');
      try {
        setBoard(null);
        if (!hasCanvas(row.id)) saveCanvas(loadCanvas(row.id, row.title || t('panelUntitled')), row.id);
        setCanvasOrigin(view);
        setSelected(row.id);
        setView('canvas');
      } catch { setCanvasError(t('canvasStorageError')); }
    };
    const picking = !!CanvasPage && (view === 'pickCanvas' || view === 'target');
    const projects = h(ProjectLibrary, {
      heading:view === 'target' ? t('studioTarget') + ' · ' + chosenRole?.data.character.profile.name : picking ? t('stProjectBoards') : undefined,
      description:picking ? t('studioCanvasHint') : undefined,
      backToRoles:view === 'target' ? () => navigate('roles') : undefined,
      canvasAction:picking ? (row:PanelProject) => t(view === 'target' ? 'roleAdd' : hasCanvas(row.id) ? 'canvasOpen' : 'canvasCreate') : undefined,
      rows:picking ? live.filter(supportsProjectCanvas) : rows.filter(row=>filter==='archive'?meta[row.id]?.archive:!meta[row.id]?.archive && (filter!=='star'||meta[row.id]?.star)),
      archiveMany:picking ? undefined : (ids:string[]) => setMeta(old => {
        const next={...old};
        for (const id of ids) next[id]={...old[id],archive:filter!=='archive'};
        return next;
      }), projectActions:picking ? undefined : projectActions, filter, setFilter, search, setSearch, selected,
      library:picking ? canvasLibrary : library, setLibrary:picking ? setCanvasLibrary : setLibrary,
      selectProject:picking ? (id:string) => { const row = rows.find(item => item.id === id && supportsProjectCanvas(item)); if (row) openCanvas(row); } : selectProject,
      openConversation:(sessionId:string) => openWorkbenchSession?.(sessionId), showCreate,
      loading:catalog === null && (catalogPhase === 'loading' || Boolean(requestWorkbench && sessionSnapshot.phase === 'loading')),
      failed:catalogPhase === 'error', retry:() => setAttempt(attempt + 1),
    });
    const canPreview = active?.projectId ? stored?.value : viewing?.connection;
    const previewError = active?.projectId ? stored?.error : viewing?.error || !supported;
    const archivedBoards = boards.filter(item=>meta[item.id]?.archive);
    const page = active
      ? canPreview
        ? h(Preview, { key:active.id, id:active.sessionId || active.id, connection:viewing?.connection,
          refreshFailed:stored?.refreshFailed,savedProject:stored?.value, title:active.title, updatedAt:active.updatedAt,
          openConversation:() => openWorkbenchSession?.(active.sessionId || active.id) })
        : empty(previewError ? 'alert' : 'file', active.title || t('panelUntitled'),
          t(previewError ? 'panelPreviewUnavailable' : 'panelPreviewLoading'), [
            previewError && (active.projectId || supported) ? h('button', { key:'retry', type:'button', className:'mov-wb-button', onClick:() => setAttempt(attempt + 1) }, t('panelPreviewRetry')) : null,
          ])
      : view === 'roles' ? h(StudioRoles, { upload:uploadAssets, revision:roleRevision, onChange:()=>refreshRoles(n=>n+1), query:roleQuery, setQuery:setRoleQuery,
          choose:CanvasPage ? (entry:CharacterEntry) => { navigate('target'); chooseRole(entry); } : undefined })
      : (view==='assets'||view==='works') ? h(Assets,{key:area+view,works:view==='works',select:selectProject,requestWorkbench,openBoard:CanvasPage?openBoard:undefined,cwd:currentCwd,add:addAsset,outputs,canvases,busy:uploading,revision:assetRevision,
          upload:async files=>{setUploading(true);setUploadError('');try {await uploadAssets(files);setAssetRevision(n=>n+1);}
            catch (error) {setUploadError(assetFailureText(t,error));}finally {setUploading(false);}}})
      : view==='tasks' ? h(Tasks,{requestWorkbench,openWorkbenchSession,scope,refreshTick,sessionSnapshot,loading:catalogPhase==='loading',failed:catalogPhase==='error',roles,showRoles:()=>navigate('roles'),rows:live,canvases,open:CanvasPage ? openBoard : undefined,select:selectProject,refresh:()=>refreshCatalog(n=>n+1)})
      : picking ? h(Boards,{boards:boards.filter(item=>!meta[item.id]?.archive),open:openBoard,create:createBoard,manage,target:view==='target',projects})
      : view==='projects' ? h(React.Fragment,null,projects,CanvasPage && filter==='archive' && archivedBoards.map(({id,project})=>h('button',{key:id,className:'mov-wb-button',onClick:()=>manage(id,'archive')},t('stRestore'),' · ',project.name)))
      : view === 'commerce' ? commerceRoute === 'home' ? h(CommerceHome, { products:commerceProducts, projects:commerceRows.sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0)), selectedProduct:commerceProductId,
        setSelectedProduct:setCommerceProductId, description:commerceIdea, setDescription:setCommerceIdea, assets:commerceAssets, busy:commerceBusy,
        error:commerceError || (!currentCwd ? t('commerceWorkspaceRequired') : ''), upload:attachCommerce,
        uploading:commerceUploading, removeAsset:(index:number) => {
          setCommerceAssets(old => old.filter((_,i) => i !== index)); setCommerceError('');
        },
        start:startCommerce, onView:(route:string)=>setCommerceRoute(route), onProject:selectProject })
        : h(CommercePage, { key:area, area, view:commerceRoute, setView:setCommerceRoute, products:commerceProducts, saveProduct:saveCommerceProduct,
          removeProduct:(id:string) => {
            const archived = commerceProducts.find(item => item.id === id);
            if (!archived) return;
            const next = [...readCommerceProducts(localStorageOrNull()).filter(item => item.id !== id), { ...archived, archivedAt:Date.now() }];
            if (writeCommerceProducts(localStorageOrNull(), next)) {
              setCommerceProducts(next.filter(item => !item.archivedAt));
              if (commerceProductId === id) setCommerceProductId('');
            }
          },
          projects:commerceRows, works:commerceWorks, selectProject:selectProject, createFromProduct:(product:any)=>{setCommerceProductId(product.id);setCommerceRoute('home');},
          uploadAsset:uploadAssets, getPreview:(asset:any)=>asset.localPath ? (()=>{try{return new URL(`api/file?path=${encodeURIComponent(asset.localPath)}`,document.baseURI).href}catch{return ''}})() : '' })
      : home;

    const canvasProject = board ? {id:board.id,title:board.name,sessionId:''} : rows.find(row => row.id === selected && supportsProjectCanvas(row));
    if (CanvasPage && view === 'canvas' && canvasProject) return h(CanvasPage, {
      key:canvasProject.id, projectId:canvasProject.id, projectName:canvasProject.title,
      workspace:board?.workspace ?? (sessionSnapshot.byId?.[canvasProject.sessionId]?.cwd || ''), launch:board?.action, seed:board?.seed, backLabel:canvasOrigin === 'target' ? t('studioReturnRoles') : canvasOrigin !== 'project' ? t('studioBack') : undefined,
      initialRole:canvasOrigin === 'target' ? chosenRole?.data : undefined,
      back:() => { if (canvasOrigin === 'target') navigate('roles'); else setView(canvasOrigin); },
    });

    return h('section', { className:'mov-panel mov-wb-theme', 'data-metaontic-sidebar-workbench':'', 'data-rail':rail, 'data-layout':active ? 'project' : 'workspace' }, [
      workspaces?.list ? h(WorkspaceChoice, {key:'workspace-'+workspaceRequest, React, h, t, list:workspaces.list, modal:true}) : null,
      h('style', { key:'style' }, WORKBENCH_THEME + WORKSPACE_DESIGN + css + commerceCss + PROJECT_LIBRARY_CSS + STUDIO_CSS + ROLE_CSS + STUDIO_TOOLS_CSS + LAYOUT_CSS + DESIGN_CSS),
      h('header', { key:'header', ref:headerRef, className:'mov-panel-toolbar' }, [
        h('div', { key:'path', className:'mov-panel-path' }, [
          active ? h('button', { key:'back', type:'button', className:'mov-wb-button mov-panel-icon-button', title:t('studioBack'), 'aria-label':t('studioBack'), onClick:backToOrigin }, icon('back')) : null,
          h('span', { key:'brand', className:'mov-panel-brand' }, h(PanelIcon, { size:active ? 16 : 25 }), h('h1', null, active ? t('panelSidebarLabel') : 'MetaOntic'), active ? null : h('span', { className:'mov-studio-brand' }, t('studioVideo'))),
          active ? h('span', { key:'separator', className:'mov-wb-muted', 'aria-hidden':true }, '/') : null,
          active && history.length > 1 ? h('select', {
            key:'history', className:'mov-ws-select mov-panel-history', value:active.id,
            'aria-label':t('panelConversationProjects'), title:t('panelConversationProjects'),
            onChange:event => selectProject(event.currentTarget.value),
          }, history.map((row,index) => {
            const stamp = row.updatedAt > 0 ? new Date(row.updatedAt).toLocaleString(undefined, {
              year:'numeric', month:'short', day:'numeric', hour:'2-digit', minute:'2-digit',
            }) : '';
            const label = [index === 0 ? t('panelLatestProject') : '#' + (history.length-index),
              row.title || t('panelUntitled'), t(row.kind === 'film' ? 'panelFilmMode' : 'panelRegularMode'), stamp];
            return h('option', { key:row.id, value:row.id }, label.filter(Boolean).join(' · '));
          })) : active ? h('span', { key:'current', className:'mov-wb-muted mov-panel-breadcrumb' }, active.title || t('panelUntitled')) : null,
        ]),
        !active ? h('nav', { key:'nav', className:'mov-studio-nav', 'aria-label':t('panelProjects') },
          [['home','panelHome'],['projects','panelAllProjects'],...(CanvasPage ? [['pickCanvas','studioCanvas']] : []),['roles','studioRoles'],['assets','stAssets'],['works','stWorks'],['commerce','commerceNav'],['tasks','stTasks']]
            .map(([id,label]) => h('button', { key:id, type:'button', 'aria-current':view === id || id === 'roles' && view === 'target' ? 'page' : undefined,
              onClick:() => navigate(id) }, t(label)))) : null,
        h('div', { key:'actions', className:'mov-panel-actions' }, [
          !active ? h('button', { key:'rail', type:'button', className:'mov-wb-button mov-panel-icon-button', title:t('panelToggleRail'), 'aria-label':t('panelToggleRail'),
            'aria-expanded':rail === 'expanded', onClick:() => setRail(rail === 'expanded' ? 'collapsed' : 'expanded') }, icon('rail')) : null,
          !active && openSettings ? h('button', { key:'settings', type:'button', className:'mov-wb-button mov-panel-icon-button',
            onClick:openSettings, title:t('panelSettings'), 'aria-label':t('panelSettings') }, icon('settings')) : null,
          CanvasPage && active && supportsProjectCanvas(active) && h('button', {
            key:'canvas', type:'button', className:'mov-wb-button', onClick:() => openCanvas(active),
          }, t(hasCanvas(active.id) ? 'canvasOpen' : 'canvasCreate')),
          active ? null : h('a', { key:'guide', className:'mov-wb-button', title:t('panelGuide'), 'aria-label':t('panelGuide'), href:GUIDE_URL, target:'_blank', rel:'noopener noreferrer' }, icon('book')),
        ]),
      ]),
      h('div', { key:'banner', className:'mov-panel-banner' }, [updateBanner?.(), noticeBanner?.(), metaFailed && h('p',{role:'alert'},t('stFailed')), view==='assets' && uploadError && h('p',{role:'alert'},uploadError), canvasError ? h('p', { role:'alert' }, canvasError) : null]),
      h('div', { key:'workspace', className:'mov-panel-grid' }, [
        !active && rail === 'expanded' ? h('aside', { key:'rail', className:'mov-panel-rail' }, [
          h('div', { key:'recent', className:'mov-panel-recent' }, [
            h('h2', { key:'title' }, t('panelRecentProjects')),
            h('button', { key:'search', ref:searchToggle, type:'button', className:'mov-wb-button mov-panel-icon-button',
              'aria-expanded':searchOpen, 'aria-controls':searchOpen ? 'mov-panel-search' : undefined,
              title:t('panelSearchProjects'), 'aria-label':t('panelSearchProjects'),
              onClick:() => { if (searchOpen) setSearch(''); setSearchOpen(!searchOpen); } }, icon('search')),
          ]),
          searchOpen ? h('label', { key:'search-field', className:'mov-panel-search', id:'mov-panel-search' }, [
            icon('search'),
            h('input', { key:'input', type:'search', autoFocus:true, value:search, 'aria-label':t('panelSearchProjects'),
              placeholder:t('panelSearchProjects'), onChange:event => setSearch(event.target.value),
              onKeyDown:event => {
                if (event.key !== 'Escape' || event.nativeEvent?.isComposing) return;
                event.stopPropagation();
                setSearch(''); setSearchOpen(false); searchToggle.current?.focus();
              } }),
          ]) : null,
          h('div', { key:'scroll', className:'mov-panel-session-scroll' }, visible.length
            ? h('nav', { 'aria-label':t('panelRecentProjects') }, groupRecentProjects(visible).map(group =>
              h('section', { key:group.label, className:'mov-panel-project-group' }, [
                h('h3', { key:'label' }, t(group.label)),
                ...group.rows.map(row => h('div', { key:row.id, className:'mov-panel-row' }, [
                  h('button', { key:'select', type:'button', className:'mov-panel-project',
                    title:row.title, onClick:() => selectProject(row.id) }, [
                    icon('video'),
                    h('span', { key:'title', className:'mov-panel-project-title' }, row.title || t('panelUntitled')),
                  ]),
                ])),
              ])))
            : h('p', { className:'mov-wb-hint', role:'status' }, t(rows.length ? 'panelNoMatch' : 'panelNoProjects'))),
          h('footer', { key:'settings', className:'mov-panel-rail-footer' },
            h('button', { type:'button', className:'mov-wb-button', disabled:typeof openSettings !== 'function', onClick:openSettings, title:t('panelSettings'), 'aria-label':t('panelSettings') },
              [icon('settings'), h('span', { className:'mov-panel-nav-text' }, t('panelSettings'))])),
        ]) : null,
        h('main', { key:'page-'+view, className:'mov-panel-page' }, studioLayout(h,t,view,page,
          {projects:live.length,roles:roles.length},commerceRoute)),
      ]),
    ]);

  }

  return { PANEL_ID, PanelIcon, VideoPanel };
}
