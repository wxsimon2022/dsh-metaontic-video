// null means undecided. An empty string explicitly follows the active conversation.
const workspaceKey = 'metaontic-video.default-workspace.v1';
const choiceListeners = new Set<() => void>();
export function readWorkspaceChoice(): string | null {
  try { return window.localStorage.getItem(workspaceKey); } catch { return null; }
}

export function subscribeChoice(listener: () => void) {
  choiceListeners.add(listener);
  window.addEventListener?.('storage', listener);
  return () => {
    choiceListeners.delete(listener);
    window.removeEventListener?.('storage', listener);
  };
}

const unavailableSnapshot = { state:'error', items:[] };
function workspaceSnapshot(list) {
  try { return list?.getSnapshot?.() ?? unavailableSnapshot; }
  catch { return unavailableSnapshot; }
}
function subscribeWorkspace(list, listener) {
  try {
    const dispose = list?.subscribe?.(listener);
    if (typeof dispose === 'function') return dispose;
  } catch { /* The settings form remains usable during a workspace reconnect. */ }
  return () => {};
}

export function resolveWorkspace(items, currentSessionId, choice = readWorkspaceChoice()) {
  if (choice) return items.find(item => item.workspaceId === choice)?.workspaceId ?? null;
  return currentSessionId ? items.find(item => item.sessionIds?.includes(currentSessionId))?.workspaceId : undefined;
}

export function WorkspaceChoice({ React, h, t, list, modal = false }: any) {
  const snapshot = React.useSyncExternalStore(
    listener => subscribeWorkspace(list, listener), () => workspaceSnapshot(list), () => undefined,
  );
  const saved = React.useSyncExternalStore(subscribeChoice, readWorkspaceChoice, () => null);
  const [dismissed, dismiss] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const dialog = React.useRef(null);
  const items = Array.isArray(snapshot?.items) ? snapshot.items.filter(item => item?.workspaceId) : [];
  const loading = list && (!snapshot || snapshot.state === 'loading');
  const unavailable = !list || snapshot?.state === 'error';
  const missing = !loading && !unavailable && saved && !items.some(item => item.workspaceId === saved);
  const show = modal && !loading && !unavailable && !dismissed && (missing || (saved === null && items.length > 0));
  React.useEffect(() => {
    if (show && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [show]);
  if (modal && !show) return null;
  const save = (id: string) => {
    if (id && !workspaceSnapshot(list).items?.some(item => item.workspaceId === id)) return;
    try {
      window.localStorage.setItem(workspaceKey, id);
      for (const listener of choiceListeners) listener();
      setFailed(false);
    } catch { setFailed(true); }
  };
  const field = h('label', { style:{display:'grid', gap:8, minWidth:0} },
    h('strong', null, t('defaultWorkspace')),
    h('select', {
      name:'workspace', disabled:!!loading || unavailable, style:{width:'100%', minWidth:0, padding:8, borderRadius:6, font:'inherit', color:'inherit', background:'transparent'},
      ...(modal ? { defaultValue:'' } : { value:saved ?? 'pending', onChange:event => save(event.target.value) }),
    }, [
      saved === null && !modal ? h('option', {key:'pending', value:'pending', disabled:true}, t('workspaceSelect')) : null,
      missing && !modal ? h('option', {key:'missing', value:saved, disabled:true}, t('workspaceMissing')) : null,
      h('option', {key:'follow', value:''}, t('workspaceFollow')),
      ...items.map(item => h('option', {key:'id-'+item.workspaceId, value:item.workspaceId},
        [item.title, item.path].filter(Boolean).join(' · ') || item.workspaceId)),
    ]),
    h('small', {role:'status'}, t(unavailable ? 'workspaceUnavailable' : loading ? 'loading'
      : items.length ? 'workspaceHint' : 'workspaceEmpty')),
    missing && modal ? h('span', {role:'alert'}, t('workspaceMissing')) : null,
    failed ? h('span', {role:'alert'}, t('saveFailed')) : null,
  );
  if (!modal) return h('div', {style:{marginTop:14}}, field);
  return h('dialog', {ref:dialog, 'aria-label':t('defaultWorkspace'), onCancel:()=>dismiss(true),
    style:{width:'min(400px, 85vw)', boxSizing:'border-box', padding:22, borderRadius:12, border:'1px solid var(--wb-line)', background:'var(--wb-surface)', color:'var(--wb-text)'}},
    h('form', {onSubmit:event => { event.preventDefault(); save(event.currentTarget.elements.workspace.value); }},
      field,
      h('div', {style:{display:'flex',justifyContent:'flex-end',gap:8,marginTop:18}},
        h('button', {type:'button',className:'mov-wb-button',onClick:()=>dismiss(true)}, t('workspaceLater')),
        h('button', {type:'submit',className:'mov-wb-button'}, t('workspaceConfirm')),
      ),
    ),
  );
}
