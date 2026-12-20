import { WorkspaceChoice, resolveWorkspace } from './workspace-choice.js';
import { hasCanvas, loadCanvas, saveCanvas } from '../../canvas/canvas-store.js';
import { WORKBENCH_THEME, WORKSPACE_DESIGN, workbenchIcon } from './workbench-theme.js';
const EMPTY_SESSIONS = { ids: [], byId: {} };
const EMPTY_CURRENT_SESSION = {};
const NO_SUBSCRIPTION = () => () => {};
const NO_SNAPSHOT = () => undefined;
import { createProjectLibrary, PROJECT_LIBRARY_CSS } from './project-library.js';
import type { WorkbenchProjectRow } from '../../../shared/constants/workbench.js';
import { isVideoWorkbenchSession } from './workbench-sessions.js';
import { createCommerceWorkbench, readCommerceProducts, writeCommerceProducts } from './commerce-workbench.js';

const EMPTY_ELIGIBLE = new Set<string>();
function localStorageOrNull() { try { return typeof window !== 'undefined' ? window.localStorage : null; } catch { return null; } }
export function workbenchSessions(snapshot: any, eligible: ReadonlySet<string>) {
  return (snapshot?.ids || []).flatMap(id => {
    const row = snapshot.byId?.[id];
    if (!eligible.has(id) || !isVideoWorkbenchSession(row)) return [];
    return [{ id, title: row.displayTitle || row.title || '', updatedAt: row.updatedAt, running: row.running === true }];
  });
}

type PanelProject = Pick<WorkbenchProjectRow, 'id' | 'title' | 'updatedAt' | 'workType' | 'status' | 'cover' | 'createdAt'> & {
  sessionId?: string;
  projectId?: string;
  kind?: string;
  running: boolean;
};

// Only collapse navigation entries. The project library and detail reads keep the original IDs.
export function projectsByConversation(rows: PanelProject[]) {
  const groups = new Map<string, PanelProject[]>();
  for (const row of [...rows].sort((a,b) => (b.updatedAt || 0) - (a.updatedAt || 0))) {
    const key = row.sessionId || row.id;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

function projectDay(timestamp: number) {
  const date = new Date(timestamp);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
}

export function groupRecentProjects<T extends { updatedAt: number }>(rows: T[], now = Date.now()) {
  const groups = [
    { label: 'panelGroupToday', rows: [] as T[] },
    { label: 'panelGroupYesterday', rows: [] as T[] },
    { label: 'panelGroupWeek', rows: [] as T[] },
    { label: 'panelGroupEarlier', rows: [] as T[] },
  ];
  const today = projectDay(now);
  for (const row of rows) {
    const age = row.updatedAt > 0 ? today - projectDay(row.updatedAt) : NaN;
    groups[age <= 0 ? 0 : age === 1 ? 1 : age < 7 ? 2 : 3].rows.push(row);
  }
  return groups.filter(group => group.rows.length);
}

/** Open just the selected conversation and release it when the selection changes. */
export async function connectWorkbenchSession(sessions: any, conversation: any, id: string, signal: AbortSignal) {
  const reference = sessions.retain(id, { source: 'metaonticVideoWorkbench', signal });
  try {
    const binding = await reference.ready;
    signal.throwIfAborted();
    const chat = conversation.binding(binding).target('chat');
    const sessionContext = binding?.ctx;
    const sessionConversation = sessionContext?.get?.('conversation');
    const input = typeof sessionConversation?.input?.for === 'function'
      ? sessionConversation.input.for(sessionContext) : null;
    let modelDirectory = null;
    try {
      const resolver = sessionContext?.get?.('modelDirectories');
      modelDirectory = resolver?.directoryFor?.(id) || null;
      if (modelDirectory) await modelDirectory.load();
    } catch { /* Model selection is optional; never block the in-workbench conversation. */ }
    return { binding, chat, input, modelDirectory, release: () => reference.release() };
  } catch (error) {
    reference.release();
    throw error;
  }
}

/** Sidebar workbench uses the Host session catalog. Projects still live in their original sessions. */
export function createSidebarPanel({ React, h, t, PANEL_ID, GUIDE_URL, LOGO_SVG, ProjectWorkbench, CanvasPage, videoExecutionSource, templateCovers = {} }: any) {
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

  function Preview({ connection, id, title, updatedAt, savedProject, openConversation }: any) {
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
      typeof eventSource.subscribe === 'function' ? videoExecutionSource(eventSource) : null, [eventSource]);
    const useVideoExecutions = selector => selector(React.useSyncExternalStore(
      execution?.subscribe || NO_SUBSCRIPTION, execution?.getSnapshot || NO_SNAPSHOT, NO_SNAPSHOT,
    ));
    return h(ProjectWorkbench, {
      sessionId: id, savedProject, useChat, useInput, inputActions:input, modelDirectory:connection?.modelDirectory, useSession, useVideoExecutions, previewTitle: title, updatedAt, openConversation,
      loadEarlier: typeof session?.loadOlder === 'function' && typeof session.consumeOlder === 'function'
        ? async () => { await session.loadOlder({ deferConsumption: true }); await session.consumeOlder(); } : undefined,
    });
  }

  const css = `
.mov-panel-brand{display:flex;align-items:center;gap:8px;min-width:0}
.mov-panel-icon-button.mov-wb-button{width:var(--wb-control-height);padding:0}
.mov-panel[data-rail=collapsed] .mov-panel-grid{grid-template-columns:var(--wb-collapse-width) minmax(0,1fr)}
.mov-panel[data-rail=collapsed] :is(.mov-panel-session-scroll,.mov-panel-recent,.mov-panel-search,.mov-panel-nav-text){display:none}
.mov-panel[data-rail=collapsed] :is(.mov-panel-rail-head,.mov-panel-rail-footer){padding:8px}
.mov-panel[data-layout=workspace][data-rail=collapsed] :is(.mov-panel-nav button,.mov-panel-rail-footer .mov-wb-button){justify-content:center;padding:0}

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
.mov-panel-rail-head{display:grid;gap:12px;padding:16px 12px 12px;flex:none}
.mov-panel-rail-footer{flex:none;margin-top:auto;padding:8px 12px;border-top:1px solid var(--home-border)}
.mov-panel-rail-footer .mov-wb-button{width:100%;justify-content:flex-start;border-color:transparent;color:var(--home-secondary)}
.mov-panel-rail-footer .mov-wb-button:hover{background:var(--home-hover)}
.mov-panel-nav{display:grid;gap:4px}
.mov-panel[data-layout=workspace] .mov-panel-nav button{width:100%;min-height:36px;justify-content:flex-start;gap:8px;font-size:13px}
.mov-panel[data-layout=workspace] .mov-panel-nav button{border-color:transparent;color:var(--home-secondary)}
.mov-panel[data-layout=workspace] .mov-panel-nav button[aria-current=page]{background:var(--home-selected);color:var(--home-brand-text)}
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
.mov-panel-home{max-width:var(--ws-width);padding:36px var(--ws-inline-padding) 40px;margin:0 auto}
.mov-panel-home h2{font-size:var(--ws-font-title);font-weight:600;line-height:1.3;letter-spacing:-.02em;margin:4px 0 0}
.mov-panel-home-intro{margin-bottom:24px}
.mov-panel-home-intro p{margin:8px 0 0;color:var(--home-secondary);font-size:14px}
.mov-panel-eyebrow{color:var(--home-brand-text);font-size:12px;font-weight:600;letter-spacing:.04em}
.mov-panel-composer{display:grid;grid-template-rows:auto minmax(60px,1fr) auto;min-height:168px;gap:8px;padding:16px 20px;border:1px solid var(--home-border);border-radius:16px;background:var(--home-surface);box-shadow:var(--home-shadow);transition:border-color var(--wb-motion) ease}
.mov-panel-composer:focus-within{border-color:var(--home-brand)}
.mov-panel-composer-head{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;color:var(--home-secondary)}
.mov-panel-composer-head .mov-wb-icon{color:var(--home-brand-text)}
.mov-panel-composer textarea{width:100%;min-height:60px;border:0;padding:0;background:transparent;color:var(--home-text);font-size:14px;resize:none;line-height:1.6}
.mov-panel-composer textarea:focus-visible{outline:0}
.mov-panel-composer textarea::placeholder{color:var(--home-muted)}
.mov-panel-composer-footer,.mov-panel-section-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px}
.mov-panel-current-type{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--home-muted)}
.mov-panel-current-type[data-picked]{color:var(--home-brand-text)}
.mov-panel-current-type img{width:24px;height:16px;object-fit:cover;border-radius:4px}
.mov-panel[data-layout=workspace] .mov-panel-start{height:36px;margin-left:auto;padding:0 12px;border:1px solid transparent;border-radius:8px;background:var(--home-brand);color:var(--home-on-brand)}
.mov-panel[data-layout=workspace] .mov-panel-start:hover:not(:disabled){background:var(--home-brand-hover)}
.mov-panel[data-layout=workspace] .mov-panel-start[aria-busy=true]{opacity:.8}
.mov-panel-spinner{width:14px;height:14px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:mov-panel-spin .8s linear infinite}
@keyframes mov-panel-spin{to{transform:rotate(360deg)}}
.mov-panel-start-error{margin:8px 0 0;font-size:13px;color:var(--wb-error)}
.mov-panel-home-section{margin-top:28px}
.mov-panel-section-head{margin-bottom:12px}
.mov-panel-section-head h3{font-size:16px;font-weight:600;margin:0}
.mov-panel[data-layout=workspace] .mov-panel-text-action{min-height:32px;padding:0 8px;border-color:transparent;color:var(--home-brand-text);font-size:12px}
.mov-panel[data-layout=workspace] .mov-panel-text-action:hover{background:var(--home-brand-soft)}
.mov-panel-template-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
.mov-panel-idea-suggestions{display:flex;flex-wrap:wrap;gap:8px}.mov-panel[data-layout=workspace] .mov-panel-idea-suggestion{min-height:30px;padding:0 10px;border-color:var(--home-border);border-radius:999px;background:var(--home-surface);color:var(--home-secondary);font-size:12px}.mov-panel[data-layout=workspace] .mov-panel-idea-suggestion:hover{border-color:var(--home-brand);background:var(--home-brand-soft);color:var(--home-brand-text)}
.mov-panel-template{display:grid;align-content:start;min-width:0;text-align:left;padding:0;overflow:hidden;border:1px solid var(--home-border);border-radius:12px;color:var(--home-text);background:var(--home-surface);cursor:pointer;transition:border-color var(--wb-motion) ease}
.mov-panel-template:hover{border-color:var(--home-brand)}
.mov-panel-template[aria-pressed=true]{background:var(--home-brand-soft);border-color:var(--home-brand)}
.mov-panel-template-media{display:grid;place-items:center;aspect-ratio:16/10;overflow:hidden;background:var(--home-hover);color:var(--home-muted)}
.mov-panel-template-media>*{grid-area:1/1}
.mov-panel-template-media img{display:block;width:100%;height:100%;object-fit:cover;min-height:0;transition:filter var(--wb-motion) ease}
.mov-panel-template:hover img{filter:brightness(1.045)}
.mov-panel-template-media img[hidden]{display:none}
.mov-panel-template-media .mov-wb-icon{width:20px;height:20px}
.mov-panel-template-label{padding:12px;display:grid;grid-template-columns:minmax(0,1fr) 16px;align-items:center;gap:2px 8px}
.mov-panel-template-label small{grid-column:1;font-size:12px;color:var(--home-muted)}
.mov-panel-template-label strong{font-size:14px;font-weight:600}
.mov-panel-template-choice{grid-column:2;grid-row:1/3;color:var(--home-muted)}
.mov-panel-template:is(:hover,:focus-visible,[aria-pressed=true]) .mov-panel-template-choice{color:var(--home-brand-text)}
.mov-panel-continue-grid{list-style:none;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 16px;margin:0;padding:0}
.mov-panel-continue-grid li{min-width:0}
.mov-panel-continue-item{display:flex;align-items:center;gap:12px;width:100%;min-height:56px;padding:8px 12px;text-align:left;border:1px solid var(--home-border);border-radius:8px;background:var(--home-surface);color:var(--home-text);cursor:pointer}
.mov-panel-continue-item:hover{background:var(--home-hover);border-color:var(--home-border-strong)}
.mov-panel-continue-icon{display:grid;place-items:center;width:32px;height:32px;flex:none;border-radius:8px;background:var(--home-brand-soft);color:var(--home-brand-text)}
.mov-panel-continue-copy{flex:1;min-width:0;display:grid}
.mov-panel-continue-copy time,.mov-panel-continue-empty,.mov-panel-continue-next{color:var(--home-muted);font-size:12px}
.mov-panel-continue-empty{margin:0;padding:12px 0;border-top:1px solid var(--home-border)}
.mov-panel-continue-state{color:var(--home-brand-text);font-size:12px}
@container(min-width:960px){
  .mov-panel-continue-grid{grid-template-columns:repeat(4,minmax(0,1fr))}
}
@media(max-height:840px){
  .mov-panel-home{padding-top:32px}
  .mov-panel-home-intro{margin-bottom:20px}
  .mov-panel-home-section{margin-top:24px}
  .mov-panel-template-media{aspect-ratio:16/9}
}
@container(max-width:600px){
  .mov-panel-home{padding-top:28px}
  .mov-panel-template-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
  .mov-panel-continue-grid{grid-template-columns:1fr}
}
@container(max-width:340px){
  .mov-panel-template-grid{grid-template-columns:1fr}
  .mov-panel-composer{padding:16px}
}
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
@container mov-panel-width (max-width:760px){
.mov-panel[data-layout=workspace]:not([data-rail=expanded]) .mov-panel-grid{grid-template-columns:var(--wb-collapse-width) minmax(0,1fr)}
.mov-panel[data-layout=workspace]:not([data-rail=expanded]) :is(.mov-panel-session-scroll,.mov-panel-recent,.mov-panel-search,.mov-panel-nav-text){display:none}
.mov-panel[data-layout=workspace]:not([data-rail=expanded]) :is(.mov-panel-rail-head,.mov-panel-rail-footer){padding:8px}
.mov-panel[data-layout=workspace]:not([data-rail=expanded]) :is(.mov-panel-nav button,.mov-panel-rail-footer .mov-wb-button){justify-content:center;padding:0}
}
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
    const [selected, setSelected] = React.useState(null);
    const [view, setView] = React.useState('home');
    const [commerceRoute, setCommerceRoute] = React.useState('home');
    const [commerceProducts, setCommerceProducts] = React.useState(() => readCommerceProducts(localStorageOrNull()).filter(item => !item.archivedAt));
    const [commerceProductId, setCommerceProductId] = React.useState('');
    const [commerceIdea, setCommerceIdea] = React.useState('');
    const [commerceAssets, setCommerceAssets] = React.useState([] as any[]);
    const [commerceBusy, setCommerceBusy] = React.useState(false);
    const [commerceError, setCommerceError] = React.useState('');
    const [commerceConversationId, setCommerceConversationId] = React.useState('');
    const [rail, setRail] = React.useState('auto');
    const ideaInput = React.useRef(null);
    const [searchOpen, setSearchOpen] = React.useState(false);
    const [starting, setStarting] = React.useState(false);
    const [startError, setStartError] = React.useState(false);
    const startPending = React.useRef(false);
    const searchToggle = React.useRef(null);
    const [search, setSearch] = React.useState('');
    const [idea, setIdea] = React.useState('');
    const [attempt, setAttempt] = React.useState(0);
    const [loaded, setLoaded] = React.useState(null);
    const eligible = React.useSyncExternalStore(
      sessionScope?.subscribe || NO_SUBSCRIPTION, sessionScope?.getSnapshot || (() => EMPTY_ELIGIBLE), () => EMPTY_ELIGIBLE,
    );
    const [catalog, setCatalog] = React.useState(null);
    const [catalogPhase, setCatalogPhase] = React.useState('idle');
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
    }, [requestWorkbench, sessionSnapshot.phase, scope, attempt]);
    const legacyRows = workbenchSessions(sessionSnapshot, eligible);
    const rows: PanelProject[] = catalog ? catalog.filter(row => sessionSnapshot.byId?.[row.sessionId]).map(row => {
      const session = sessionSnapshot.byId[row.sessionId];
      return { ...row, id:row.kind + ':' + row.id, projectId:row.id, running:session.running === true,
        title:row.title || session.displayTitle || session.title || '' };
    }) : legacyRows;
    const conversations = projectsByConversation(rows);
    const recent = Array.from(conversations.values(), group => group[0]);
    const commerceRows = rows.filter(row => row.workType === 'COMMERCIAL');
    const commerceWorks = commerceRows.filter(row => ['production','completed','delivered'].includes(String(row.status || '').toLowerCase()));
    const currentSessionId = currentSessionSnapshot?.key;
    const currentSessionRecord = currentSessionId ? sessionSnapshot.byId?.[currentSessionId] : null;
    const currentCwd = currentSessionRecord && isVideoWorkbenchSession(currentSessionRecord) ? currentSessionRecord.cwd || '' : '';
    const [canvasError, setCanvasError] = React.useState('');
    const active: PanelProject | null = view === 'project' ? rows.find(row => row.id === selected) || null : null;
    React.useEffect(() => {
      if (!active?.projectId || !requestWorkbench) return;
      const controller = new AbortController();
      void requestWorkbench({ action:'read', sessionId:active.sessionId, kind:active.kind, id:active.projectId }, controller.signal)
        .then(value => {
          if (!controller.signal.aborted) setDetail({ id:active.id, value });
        }, () => {
          if (!controller.signal.aborted) setDetail({ id:active.id, error:true });
        });
      return () => controller.abort();
    }, [requestWorkbench, active?.id, active?.updatedAt, active?.sessionId && sessionSnapshot.byId?.[active.sessionId]?.updatedAt, attempt]);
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
    const needsSetup = values && !String(values[values.connectionMode === 'volcengine' ? 'volcengineApiKey' : 'metaonticApiKey'] || '').trim();
    const supported = typeof sessions?.retain === 'function' && typeof conversation?.binding === 'function';
    const history = active?.sessionId ? conversations.get(active.sessionId) || [] : [];
    const query = search.trim().toLocaleLowerCase();
    const visible = query ? Array.from(conversations.values()).flatMap(group => {
      const match = group.find(row => row.title.toLocaleLowerCase().includes(query));
      return match ? [match] : [];
    }).sort((a,b) => (b.updatedAt || 0) - (a.updatedAt || 0)) : recent;
    const startNativeConversation = (prompt:string) => {
      const snapshot = workspaces?.list?.getSnapshot?.();
      if (snapshot?.state === 'loading' || snapshot?.state === 'error') throw new Error('workspace_unavailable');
      const workspaceId = resolveWorkspace(snapshot?.items || [], currentSessionId);
      if (workspaceId === null) {
        if (workspaces?.list) requestWorkspace(value => value + 1);
        else throw new Error('workspace_unavailable');
        return;
      }
      if (typeof startWorkbenchSession !== 'function') throw new Error('workspace_unavailable');
      startWorkbenchSession(workspaceId, prompt);
    };
    const begin = () => {
      if (needsSetup) { openSettings?.(); return; }
      if (startPending.current || typeof startWorkbenchSession !== 'function') return;
      setStartError(false);
      startPending.current = true;
      setStarting(true);
      try { startNativeConversation(idea.trim()); }
      catch { setStartError(true); }
      finally { startPending.current = false; setStarting(false); }
    };
    const saveCommerceProduct = (product:any) => {
      const next = product.id ? commerceProducts.map(item => item.id === product.id ? { ...item, ...product, updatedAt:Date.now() } : item)
        : [{ ...product, id:`product-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,8)}`, createdAt:Date.now(), updatedAt:Date.now() }, ...commerceProducts];
      if (!writeCommerceProducts(localStorageOrNull(), next)) return false;
      setCommerceProducts(next); return true;
    };
    const uploadCommerceAssets = async (files:any[]) => {
      if (!currentCwd) throw new Error('workspace_required');
      const uploaded=[];
      for (const file of files.slice(0,20)) {
        const image=/\.(png|jpe?g|gif|webp)$/i.test(file.name);
        if (file.size > (image ? 20 : 100) * 1024 * 1024) throw new Error('asset_too_large');
        const response=await fetch(`/metaontic-video/assets?project=${encodeURIComponent(currentCwd)}&name=${encodeURIComponent(file.name)}`, { method:'POST', headers:{'content-type':'application/octet-stream'}, body:file });
        const data=await response.json(); if (!response.ok) throw new Error(data.error || 'asset_operation_failed');
        const item=data.asset; if (!item?.localPath || !['image','video'].includes(item.kind)) throw new Error('asset_operation_failed');
        uploaded.push({ id:item.id, name:item.name || file.name, kind:item.kind, localPath:item.localPath, preview:(() => { try { return new URL(`api/file?path=${encodeURIComponent(item.localPath)}`, document.baseURI).href; } catch { return ''; } })() });
      }
      return uploaded;
    };
    const startCommerce = async () => {
      const product=commerceProducts.find(item=>item.id===commerceProductId);
      const facts=product ? [`商品名称：${product.name}`, product.category && `商品类别：${product.category}`, product.description && `商品介绍：${product.description}`, ...(product.assets||[]).map(asset=>'@'+JSON.stringify(asset.localPath))].filter(Boolean).join('\n') : '';
      const refs=commerceAssets.map(asset=>'@'+JSON.stringify(asset.localPath)).join('\n');
      const request=[`请按商品带货创作流程创建一个 COMMERCIAL 商品视频项目。只使用我提供的商品信息，不要补造功效、参数、价格或销量。`, facts, refs, commerceIdea.trim()].filter(Boolean).join('\n\n');
      if (needsSetup) { openSettings?.(); return; }
      if (commerceBusy || typeof startWorkbenchSession !== 'function') return;
      setCommerceBusy(true); setCommerceError('');
      try { startNativeConversation(request); }
      catch { setCommerceError(t('panelStartError')); }
      finally { setCommerceBusy(false); }
    };
    const viewing = loaded?.id === active?.id ? loaded : null;
    const stored = detail?.id === active?.id ? detail : null;
    const showCreate = () => { setView('home'); setCommerceRoute('home'); setSelected(null); setSearch(''); setStartError(false); setIdea(''); };
    const selectProject = (id: string) => { setCanvasError(''); setSelected(id); setView('project'); };
    const showProjects = () => {
      if (view === 'project' && (selected === commerceConversationId || commerceRows.some(row => row.id === selected))) {
        setSelected(null); setView('commerce'); setCommerceRoute('projects'); return;
      }
      setSelected(null);
      setView('projects');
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
    const home = h('div', { className:'mov-panel-home', 'data-workbench-home':'' }, [
      h('header', { key:'intro', className:'mov-panel-home-intro' }, [
        h('div', { key:'path', className:'mov-panel-eyebrow' }, t('panelHomePath')),
        h('h2', { key:'title' }, t('panelHomeHeadline')),
        h('p', { key:'description' }, t('panelHomeDescription')),
      ]),
      h('form', { key:'idea', className:'mov-panel-composer', 'aria-busy':starting, onSubmit:event => { event.preventDefault(); begin(); } }, [
        h('label', { key:'label', className:'mov-panel-composer-head', htmlFor:'mov-sidebar-idea' }, [icon('spark'), t('panelSmartCreation')]),
        h('textarea', { key:'input', ref:ideaInput, id:'mov-sidebar-idea', value:idea, maxLength:4000,
          placeholder:t('panelIdeaPlaceholder'), onChange:event => setIdea(event.target.value),
          onKeyDown:event => {
            if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229 || event.nativeEvent?.isComposing) return;
            event.preventDefault();
            begin();
          } }),
        h('div', { key:'footer', className:'mov-panel-composer-footer' }, [
          h('span', { key:'mode', className:'mov-panel-current-type' },t('panelDraftMode')),
          h('button', { key:'submit', type:'submit', className:'mov-wb-button mov-panel-start', 'data-primary':'',
            'aria-busy':starting, disabled:starting || typeof (needsSetup ? openSettings : startWorkbenchSession) !== 'function' },
          [starting ? t('panelStarting') : t('panelNewCreation'), starting ? h('span', { className:'mov-panel-spinner', 'aria-hidden':true }) : icon('arrow')]),
        ]),
      ]),
      startError ? h('p', { key:'start-error', className:'mov-panel-start-error', role:'alert' }, t('panelStartError')) : null,
      h('section', { key:'templates', className:'mov-panel-home-section' }, [
        h('div', { key:'heading', className:'mov-panel-section-head' },h('h3', { key:'title' }, t('panelQuickCreation'))),
        h('div', { key:'suggestions', className:'mov-panel-idea-suggestions', 'aria-label':t('panelQuickCreation') },[
          ...[
            { id:'drama', label:'panelQuick_drama', seed:'panelIdeaSeed_drama' },
            { id:'scenery', label:'panelQuick_scenery', seed:'panelIdeaSeed_scenery' },
            { id:'product', label:'panelQuick_product', seed:'panelIdeaSeed_product' },
          ].map(item=>h('button',{key:item.id,type:'button',className:'mov-wb-button mov-panel-idea-suggestion',onClick:()=>{setIdea(t(item.seed));ideaInput.current?.focus();}},t(item.label))),
        ]),
      ]),
      h('section', { key:'continue', className:'mov-panel-home-section' }, [
        h('div', { key:'head', className:'mov-panel-section-head' }, [
          h('h3', { key:'title' }, t('panelContinue')),
          rows.length ? h('button', { key:'all', type:'button', className:'mov-wb-button mov-panel-text-action',
            onClick:() => { setSearch(''); showProjects(); } }, [t('panelAllProjects'), icon('next')]) : null,
        ]),
        rows.length ? h('ul', { key:'list', className:'mov-panel-continue-grid' },
          recent.slice(0, 4).map(row => h('li', { key:row.id },
            h('button', { type:'button', className:'mov-panel-continue-item', title:row.title, onClick:() => selectProject(row.id) }, [
              h('span', { key:'icon', className:'mov-panel-continue-icon', 'aria-hidden':true }, icon('video')),
              h('span', { key:'copy', className:'mov-panel-continue-copy' }, [
                h('strong', { key:'name', className:'mov-panel-project-title' }, row.title || t('panelUntitled')),
                date(row.updatedAt),
              ]),
              !row.projectId && row.running ? h('span', { key:'state', className:'mov-panel-continue-state' }, t('panelProjectRunning')) : null,
              h('span', { key:'next', className:'mov-panel-continue-next' }, icon('next')),
            ])))) : h('p', { key:'empty', className:'mov-panel-continue-empty' }, t('panelContinueEmpty')),
      ]),
    ]);
    const projects = h(ProjectLibrary, {
      rows, search, setSearch, library, setLibrary, selected, selectProject,
      openConversation:(sessionId:string) => openWorkbenchSession?.(sessionId), showCreate,
      loading:catalog === null && (catalogPhase === 'loading' || Boolean(requestWorkbench && sessionSnapshot.phase === 'loading')),
      failed:catalogPhase === 'error', retry:() => setAttempt(attempt + 1),
    });
    const canPreview = active?.projectId ? stored?.value : viewing?.connection;
    const previewError = active?.projectId ? stored?.error : viewing?.error || !supported;
    const page = active
      ? canPreview
        ? h(Preview, { key:active.id, id:active.sessionId || active.id, connection:viewing?.connection,
          savedProject:stored?.value, title:active.title, updatedAt:active.updatedAt,
          openConversation:() => openWorkbenchSession?.(active.sessionId || active.id) })
        : empty(previewError ? 'alert' : 'file', active.title || t('panelUntitled'),
          t(previewError ? 'panelPreviewUnavailable' : 'panelPreviewLoading'), [
            previewError && (active.projectId || supported) ? h('button', { key:'retry', type:'button', className:'mov-wb-button', onClick:() => setAttempt(attempt + 1) }, t('panelPreviewRetry')) : null,
          ])
      : view === 'projects' ? projects
      : view === 'commerce' ? commerceRoute === 'home' ? h(CommerceHome, { products:commerceProducts, projects:commerceRows.sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0)), selectedProduct:commerceProductId,
        setSelectedProduct:setCommerceProductId, description:commerceIdea, setDescription:setCommerceIdea, assets:commerceAssets, busy:commerceBusy,
        error:commerceError || (!currentCwd ? t('commerceWorkspaceRequired') : ''), upload:(files:any[]) => { setCommerceError(''); void uploadCommerceAssets(files).then(items=>setCommerceAssets(old=>[...old,...items])).catch(()=>setCommerceError(t('commerceUploadUnavailable'))); },
        start:startCommerce, onView:(route:string)=>setCommerceRoute(route), onProject:(id:string)=>{setCommerceConversationId(id);selectProject(id);} })
        : h(CommercePage, { view:commerceRoute, setView:setCommerceRoute, products:commerceProducts, saveProduct:saveCommerceProduct,
          removeProduct:(id:string)=>{ const archived=commerceProducts.find(item=>item.id===id); if(!archived)return; const nextAll=[...readCommerceProducts(localStorageOrNull()).filter(item=>item.id!==id),{...archived,archivedAt:Date.now()}]; if(writeCommerceProducts(localStorageOrNull(),nextAll))setCommerceProducts(nextAll.filter(item=>!item.archivedAt)); },
          projects:commerceRows, works:commerceWorks, selectProject:(id:string)=>{setCommerceConversationId(id);selectProject(id);}, createFromProduct:(product:any)=>{setCommerceProductId(product.id);setCommerceIdea('');setCommerceRoute('home');},
          uploadAsset:uploadCommerceAssets, getPreview:(asset:any)=>asset.localPath ? (()=>{try{return new URL(`api/file?path=${encodeURIComponent(asset.localPath)}`,document.baseURI).href}catch{return ''}})() : '' })
      : home;

    const canvasProject = rows.find(row => row.id === selected && row.projectId);
    if (CanvasPage && view === 'canvas' && canvasProject) return h(CanvasPage, {
      key:canvasProject.id, projectId:canvasProject.id, projectName:canvasProject.title,
      workspace:sessionSnapshot.byId?.[canvasProject.sessionId]?.cwd || '', back:() => setView('project'),
    });
    if (CanvasPage && view === 'legacy-canvas') return h(CanvasPage, { workspace:'', back:() => setView('projects') });

    return h('section', { className:'mov-panel mov-wb-theme', 'data-metaontic-sidebar-workbench':'', 'data-rail':rail, 'data-layout':active ? 'project' : 'workspace' }, [
      workspaces?.list ? h(WorkspaceChoice, {key:'workspace-'+workspaceRequest, React, h, t, list:workspaces.list, modal:true}) : null,
      h('style', { key:'style' }, WORKBENCH_THEME + WORKSPACE_DESIGN + css + commerceCss + PROJECT_LIBRARY_CSS),
      h('header', { key:'header', className:'mov-panel-toolbar' }, [
        h('div', { key:'path', className:'mov-panel-path' }, [
          active ? h('button', { key:'back', type:'button', className:'mov-wb-button mov-panel-icon-button', title:t('panelAllProjects'), 'aria-label':t('panelAllProjects'), onClick:showProjects }, icon('back')) : null,
          h('span', { key:'brand', className:'mov-panel-brand' }, [h(PanelIcon, { size:16 }), h('h1', null, t('panelSidebarLabel'))]),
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
        h('div', { key:'actions', className:'mov-panel-actions' }, [
          !active ? h('button', { key:'rail', type:'button', className:'mov-wb-button mov-panel-icon-button', title:t('panelToggleRail'), 'aria-label':t('panelToggleRail'),
            onClick:event => {
              const width = event.currentTarget.closest('.mov-panel')?.clientWidth;
              setRail(rail === 'collapsed' || rail === 'auto' && width <= 760 ? 'expanded' : 'collapsed');
            } }, icon('rail')) : null,
          CanvasPage && active?.projectId && h('button', {
            key:'canvas', type:'button', className:'mov-wb-button', onClick:() => {
              setCanvasError('');
              try {
                if (!hasCanvas(active.id)) saveCanvas(loadCanvas(active.id, active.title || t('panelUntitled')), active.id);
                setView('canvas');
              } catch { setCanvasError(t('canvasStorageError')); }
            },
          }, t(hasCanvas(active.id) ? 'canvasOpen' : 'canvasCreate')),
          CanvasPage && view === 'projects' && hasCanvas() && h('button', {
            key:'legacy-canvas', type:'button', className:'mov-wb-button', onClick:() => setView('legacy-canvas'),
          }, t('canvasLegacy')),
          active ? null : h('a', { key:'guide', className:'mov-wb-button', href:GUIDE_URL, target:'_blank', rel:'noopener noreferrer' }, [icon('book'), t('panelGuide')]),
        ]),
      ]),
      h('div', { key:'banner', className:'mov-panel-banner' }, [updateBanner?.(), noticeBanner?.(), active && canvasError ? h('p', { role:'alert' }, canvasError) : null]),
      h('div', { key:'workspace', className:'mov-panel-grid' }, [
        !active ? h('aside', { key:'rail', className:'mov-panel-rail' }, [
          h('div', { key:'head', className:'mov-panel-rail-head' }, [
          h('nav', { key:'nav', className:'mov-panel-nav', 'aria-label':t('panelProjects') }, [
              h('button', { key:'home', type:'button', className:'mov-wb-button', 'aria-current':view === 'home' ? 'page' : undefined,
                onClick:() => { setSelected(null); setView('home'); }, title:t('panelHome'), 'aria-label':t('panelHome') }, [icon('home'), h('span', { className:'mov-panel-nav-text' }, t('panelHome'))]),
              h('button', { key:'projects', type:'button', className:'mov-wb-button', 'aria-current':view === 'projects' ? 'page' : undefined,
                onClick:showProjects, title:t('panelAllProjects'), 'aria-label':t('panelAllProjects') }, [icon('folder'), h('span', { className:'mov-panel-nav-text' }, t('panelAllProjects'))]),
              h('button', { key:'commerce', type:'button', className:'mov-wb-button', 'aria-current':view === 'commerce' ? 'page' : undefined,
                onClick:() => { setSelected(null); setView('commerce'); setCommerceRoute('home'); }, title:t('commerceNav'), 'aria-label':t('commerceNav') }, [icon('bag'), h('span', { className:'mov-panel-nav-text' }, t('commerceNav'))]),
            ]),
          ]),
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
        h('main', { key:'page', className:'mov-panel-page' }, page),
      ]),
    ]);

  }

  return { PANEL_ID, PanelIcon, VideoPanel };
}
