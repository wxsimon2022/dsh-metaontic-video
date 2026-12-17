// null means undecided. An empty string explicitly follows the active conversation.
const workspaceKey = 'metaontic-video.default-workspace.v1';
const workspaceChange = 'metaontic-video:workspace-change';
export function readWorkspaceChoice(): string | null {
  try { return window.localStorage.getItem(workspaceKey); } catch { return null; }
}

function subscribeChoice(listener: () => void) {
  window.addEventListener('storage', listener);
  window.addEventListener(workspaceChange, listener);
  return () => {
    window.removeEventListener('storage', listener);
    window.removeEventListener(workspaceChange, listener);
  };
}

export function resolveWorkspace(items, currentSessionId, choice = readWorkspaceChoice()) {
  if (choice) return items.find(item => item.workspaceId === choice)?.workspaceId ?? null;
  return currentSessionId ? items.find(item => item.sessionIds?.includes(currentSessionId))?.workspaceId : undefined;
}

export function WorkspaceChoice({ React, h, t, list, modal = false }: any) {
  const snapshot = React.useSyncExternalStore(
    listener => list.subscribe(listener), () => list.getSnapshot(), () => undefined,
  );
  const saved = React.useSyncExternalStore(subscribeChoice, readWorkspaceChoice, () => null);
  const [dismissed, dismiss] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const dialog = React.useRef(null);
  const items = snapshot?.items?.filter(item => item.workspaceId) || [];
  const missing = saved && !items.some(item => item.workspaceId === saved);
  const show = modal && !dismissed && (missing || (saved === null && items.length > 0));
  React.useEffect(() => {
    if (show && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [show]);
  if (modal && !show) return null;
  const save = (id: string) => {
    if (id && !list.getSnapshot()?.items?.some(item => item.workspaceId === id)) return;
    try {
      window.localStorage.setItem(workspaceKey, id);
      window.dispatchEvent(new Event(workspaceChange));
      setFailed(false);
    } catch { setFailed(true); }
  };
  const field = h('label', { style:{display:'grid', gap:8, minWidth:0} },
    h('strong', null, t('defaultWorkspace')),
    h('select', {
      name:'workspace', style:{width:'100%', minWidth:0, padding:8, borderRadius:6, font:'inherit', color:'inherit', background:'transparent'},
      ...(modal ? { defaultValue:'' } : { value:saved ?? '', onChange:event => save(event.target.value) }),
    }, [
      missing && !modal ? h('option', {key:'missing', value:saved, disabled:true}, t('workspaceMissing')) : null,
      h('option', {key:'follow', value:''}, t('workspaceFollow')),
      ...items.map(item => h('option', {key:'id-'+item.workspaceId, value:item.workspaceId},
        [item.title, item.path].filter(Boolean).join(' · ') || item.workspaceId)),
    ]),
    h('small', null, t('workspaceHint')),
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
