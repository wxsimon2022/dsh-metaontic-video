import { localMediaUrl, remoteMediaUrl } from './media-preview.js';
import { workbenchIcon } from './workbench-theme.js';

const PAGE_SIZE = 12;

export function filterProjectLibrary(rows: any[], search: string, { type, status, sort }: any) {
  const query = search.trim().toLocaleLowerCase();
  const timestamp = (project: any) => sort === 'created' ? project.createdAt : project.updatedAt;
  return rows.filter(project => (!type || project.workType === type) && (!status || project.status === status) &&
    query.split(/\s+/).every(word => [project.title, project.projectId, project.workType, project.status]
      .some(value => String(value || '').toLocaleLowerCase().includes(word))))
    .sort((a, b) => {
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      const left = timestamp(a) || 0, right = timestamp(b) || 0;
      if (!left || !right) return right - left || a.title.localeCompare(b.title);
      return (sort === 'oldest' ? left - right : right - left) || a.title.localeCompare(b.title);
    });
}

export function createProjectLibrary({ h, t }: any) {
  const icon = (name: string) => workbenchIcon(h, name);
  const title = (row: any) => row.title || t('panelUntitled');
  const workType = (id: string) => ['DRAMA', 'COMEDY', 'LIFESTYLE', 'DOCUMENTARY', 'COMMERCIAL', 'PROMOTIONAL'].includes(id)
    ? t('workbenchType_' + id) : id;
  const stateTitle = (id: string) => t('projectLibraryStatus_' + id);
  const dateFormat = new Intl.DateTimeFormat(undefined, { year:'numeric', month:'short', day:'numeric' });

  function ProjectMedia({ cover }: { cover?: string }) {
    const url = cover && (localMediaUrl(cover, document.baseURI) || remoteMediaUrl(cover));
    return h('span', { className:'mov-project-media mov-ws-placeholder', 'aria-hidden':true },
      h('span', { className:'mov-project-media-icon' }, icon('video')),
      url ? h('img', { key:url, src:url, alt:'', loading:'lazy', decoding:'async', referrerPolicy:'no-referrer',
        onError:event => { event.currentTarget.hidden = true; } }) : null);
  }

  function ProjectItem({ row, active, selectProject, openConversation, canvasAction, projectActions, check, checked }: any) {
    const date = new Date(row.updatedAt);
    const time = row.updatedAt > 0 && Number.isFinite(date.getTime())
      ? h('time', { dateTime:date.toISOString() }, dateFormat.format(date)) : null;
    return h('li', { className:'mov-project-item', 'data-selected':active || undefined },
      h('button', { type:'button', className:'mov-project-open', title:title(row),
        'aria-current':active || undefined, onClick:() => selectProject(row.id) },
      h(ProjectMedia, { cover:row.cover }),
      h('span', { className:'mov-project-copy' },
        h('strong', { className:'mov-project-title' }, title(row)),
        row.seconds > 0 && h('small',null,row.seconds+'s'),
        row.progress?.total>0 && h('small',null,t('stSegments'),' ',row.progress.completed,' / ',row.progress.total),
        canvasAction && h('span', { className:'mov-ws-status' }, canvasAction(row)),
        h('span', { className:'mov-project-meta' }, row.workType ? h('span', null, workType(row.workType)) : null, time,
          row.status ? h('span', { className:'mov-ws-status', 'data-status':row.status }, stateTitle(row.status)) : null))),
      check ? h('label',{className:'mov-st-actions'},h('input',{type:'checkbox',checked,onChange:check,'aria-label':title(row)}),t('wsSelect')) : projectActions?.(row),
      !canvasAction && h('button', { type:'button', className:'mov-project-actions mov-wb-button mov-ws-icon-button mov-panel-open',
        title:t('panelOpenConversation'), 'aria-label':t('panelOpenConversation'), onClick:() => openConversation(row.sessionId || row.id) }, icon('next')));
  }

  return function ProjectLibrary({ rows, search, setSearch, library, setLibrary, selected, selectProject,
    openConversation, showCreate, failed, loading, retry, heading, description, backToRoles, canvasAction, projectActions, filter, setFilter, archiveMany }: any) {
    const options = (key: string) => [...new Set<string>(rows.map(row => row[key]).filter(Boolean))];
    const types = options('workType').sort((a,b) => workType(a).localeCompare(workType(b)));
    const statuses = options('status').sort((a,b) => stateTitle(a).localeCompare(stateTitle(b)));
    const canSortCreated = rows.length > 0 && rows.every(row => row.createdAt > 0);
    const effective = {
      ...library,
      sort:library.sort === 'created' && !canSortCreated ? 'updated' : library.sort,
      type:types.includes(library.type) ? library.type : '',
      status:statuses.includes(library.status) ? library.status : '',
    };
    const filtered = filterProjectLibrary(rows, search, effective);
    const checked = library.bulk ? filtered.filter(row => library.checked?.includes(row.id)).map(row=>row.id) : [];
    const searching = Boolean(search.trim() || effective.type || effective.status);
    const change = (next: object, reset = true) => setLibrary(prev => ({ ...prev, ...(reset ? { limit:PAGE_SIZE, checked:[] } : {}), ...next }));
    const clear = () => { setSearch(''); change({ type:'', status:'' }); };
    const control = (label: string, value: string, items: Array<[string, string]>, update: (value: string) => void) =>
      h('label', { className:'mov-project-select' }, h('span', null, label),
        h('select', { className:'mov-ws-select', value, onChange:event => update(event.target.value) },
          items.map(([id, label]) => h('option', { key:id, value:id }, label))));
    const action = (label: string, action: () => void) => h('button', { type:'button', className:'mov-wb-button mov-ws-secondary', onClick:action }, label);
    const empty = (glyph: string, heading: string, detail: string, button: any) => h('div', { className:'mov-ws-empty', role:'status' },
      h('span', { className:'mov-ws-placeholder' }, icon(glyph)), h('h3', null, heading), h('p', null, detail), button);

    return h('div', { className:'mov-project-library', 'data-workbench-projects':'' },
      backToRoles && action(t('studioReturnRoles'), backToRoles),
      h('header', { className:'mov-ws-section-header mov-project-heading' },
        h('div', null, h('h2', null, heading || t('panelRecentProjects')), description && h('p', null, description)),
        h('button', { type:'button', className:'mov-wb-button mov-ws-primary', 'data-primary':'', onClick:showCreate },
          icon('plus'), t('panelNewCreation'))),
      projectActions && h('div',{className:'mov-st-actions'},['all','star','archive'].map(key=>h('button',{
        type:'button',className:'mov-wb-button'+(filter===key?' mov-ws-primary':''),key,'aria-pressed':filter===key,onClick:()=>{setFilter(key);clear();change({bulk:false});}
      },t('stFilter_'+key))),h('small',null,t('stLocal')),
        archiveMany && rows.length>0 && action(t(library.bulk?'wsCancel':'wsBatch'),()=>change({bulk:!library.bulk,checked:[]},false)),
        library.bulk && checked.length>0 && action(t(filter==='archive'?'stRestore':'stArchive')+' ('+checked.length+')',()=>{
          archiveMany(checked); change({bulk:false});
        })),
      rows.length ? h('div', { className:'mov-project-toolbar' },
        types.length || statuses.length ? h('div', { className:'mov-project-filters' },
          types.length ? control(t('projectLibraryType'), effective.type, [['', t('projectLibraryAllTypes')], ...types.map(id => [id, workType(id)] as [string, string])],
            type => change({ type })) : null,
          statuses.length ? control(t('projectLibraryStatus'), effective.status, [['', t('projectLibraryAllStatuses')], ...statuses.map(id => [id, stateTitle(id)] as [string, string])],
            status => change({ status })) : null) : null,
        h('div', { className:'mov-project-tools' },
          h('label', { className:'mov-ws-search' }, icon('search'),
            h('input', { type:'search', value:search, 'aria-label':t('panelSearchProjects'), placeholder:t('panelSearchProjects'), 'aria-keyshortcuts':'/', onKeyDown:e=>{if(e.key==='Escape'){setSearch('');change({});}},
              onChange:event => { setSearch(event.target.value); change({}); } })),
          control(t('projectLibrarySort'), effective.sort, [
            ['updated', t('projectLibraryUpdated')],
            ['oldest', t('projectLibraryOldest')],
            ...(canSortCreated ? [['created', t('projectLibraryCreated')] as [string, string]] : []),
          ], sort => change({ sort })),
          h('div', { className:'mov-ws-toggle', role:'group', 'aria-label':t('projectLibraryView') },
            ['grid', 'list'].map(mode => {
              const label = t('projectLibrary_' + mode);
              return h('button', { key:mode, type:'button', className:'mov-wb-button mov-ws-icon-button',
                'aria-pressed':library.mode === mode, 'aria-label':label, title:label, onClick:() => change({ mode }, false) }, icon(mode));
            })))) : null,
      failed ? h('div', { className:'mov-project-feedback', role:'status' }, icon('alert'), t('projectLibraryError'), action(t('panelPreviewRetry'), retry)) : null,
      loading && !rows.length ? h('div', { className:'mov-ws-empty', role:'status' },
        h('span', { className:'mov-panel-spinner', 'aria-hidden':true }), t('projectLibraryLoading'))
        : filtered.length ? h('ul', { className:'mov-project-results', 'data-mode':library.mode },
          filtered.slice(0, effective.limit).map(row => h(ProjectItem, { key:row.id, row, checked:checked.includes(row.id),
            check:library.bulk && archiveMany ? ()=>setLibrary(prev=>({...prev,checked:prev.checked?.includes(row.id)
              ? prev.checked.filter(id=>id!==row.id) : [...(prev.checked||[]),row.id]})) : undefined, active:selected === row.id, selectProject, openConversation, canvasAction, projectActions })))
          : searching ? empty('search', t('panelNoMatch'), t('projectLibraryNoMatchDetail'), action(t('projectLibraryClear'), clear))
            : !failed ? empty('folder', t('panelNoProjects'), t('projectLibraryEmptyDetail'), action(t('panelNewCreation'), showCreate)) : null,
      filtered.length > effective.limit ? h('footer', { className:'mov-project-load' },
        action(t('projectLibraryLoadMore'), () => change({ limit:effective.limit + PAGE_SIZE }, false))) : null);
  };
}

export const PROJECT_LIBRARY_CSS = `
.mov-project-library .mov-st-project-actions{padding-right:40px}
.mov-project-library .mov-project-results[data-mode=list] .mov-st-project-actions{padding-left:70px}
.mov-project-library{container:mov-projects / inline-size;max-width:var(--ws-width);padding:36px var(--ws-inline-padding) 40px;margin:0 auto}
.mov-project-library h2{font-size:var(--ws-font-title);font-weight:600;line-height:1.3;letter-spacing:-.02em;margin:4px 0 0}
.mov-project-heading{margin-bottom:var(--ws-space-6)}
.mov-project-heading h2{margin:0}
.mov-project-heading p{margin:var(--ws-space-2) 0 0;color:var(--home-secondary);font-size:var(--ws-font-body)}
.mov-project-toolbar{display:grid;gap:var(--ws-space-3);margin-bottom:var(--ws-space-5)}
.mov-project-filters,.mov-project-tools{display:flex;align-items:center;gap:var(--ws-space-2);flex-wrap:wrap}
.mov-project-library .mov-ws-search{flex:1 1 220px}
.mov-project-select{display:flex;align-items:center;gap:var(--ws-space-2);font-size:var(--ws-font-caption);color:var(--home-secondary)}
.mov-project-select select{max-width:170px}
.mov-project-results{list-style:none;display:grid;gap:var(--ws-space-4);padding:0;margin:0}
.mov-project-results[data-mode=grid]{grid-template-columns:repeat(3,minmax(0,1fr))}
.mov-project-item{position:relative;min-width:0;border:1px solid var(--home-border);border-radius:var(--ws-radius-media);background:var(--home-surface);transition:border-color var(--ws-motion),background-color var(--ws-motion)}
.mov-project-item:hover{border-color:var(--home-border-strong)}
.mov-project-item[data-selected=true]{border-color:var(--home-brand);background:var(--home-brand-soft)}
.mov-project-open{display:grid;width:100%;min-width:0;min-height:0;padding:0;text-align:left;color:var(--home-text);border:0;border-radius:inherit;background:transparent;cursor:pointer}
.mov-project-media{position:relative;display:grid;place-items:center;aspect-ratio:16/10;overflow:hidden;border-radius:calc(var(--ws-radius-media) - 1px) calc(var(--ws-radius-media) - 1px) 0 0}
.mov-project-media>*{grid-area:1/1}
.mov-project-media img{width:100%;height:100%;min-height:0;object-fit:cover}
.mov-project-media img[hidden]{display:none}
.mov-project-media-icon{width:40px;height:40px;display:grid;place-items:center;background:var(--home-brand-soft);border:1px solid var(--home-border);border-radius:var(--ws-radius-media);color:var(--home-brand-text)}
.mov-project-media-icon .mov-wb-icon{width:20px;height:20px}
.mov-project-copy{min-width:0;display:grid;align-content:start;gap:var(--ws-space-1);padding:var(--ws-space-3) calc(var(--ws-space-3) + var(--ws-small-control)) var(--ws-space-3) var(--ws-space-3)}
.mov-project-title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--ws-font-body);font-weight:600}
.mov-project-meta{display:flex;flex-wrap:wrap;align-items:center;column-gap:var(--ws-space-2);row-gap:var(--ws-space-1);font-size:var(--ws-font-caption);color:var(--home-muted)}
.mov-project-actions:has([aria-expanded=true]){z-index:2}
.mov-project-actions{position:absolute;right:var(--ws-space-2);bottom:var(--ws-space-2)}
.mov-project-actions.mov-panel-open{opacity:0;color:var(--home-muted)}
.mov-project-item:hover .mov-project-actions.mov-panel-open,.mov-project-item:focus-within .mov-project-actions.mov-panel-open{opacity:1}
@media(hover:none){.mov-project-actions.mov-panel-open{opacity:1}}
.mov-project-results[data-mode=list]{gap:0;border:1px solid var(--home-border);border-radius:var(--ws-radius-media);background:var(--home-surface)}
.mov-project-results[data-mode=list] .mov-project-item{border:0;border-radius:0;background:transparent}
.mov-project-results[data-mode=list] .mov-project-item + .mov-project-item{border-top:1px solid var(--home-border)}
.mov-project-results[data-mode=list] .mov-project-item:first-child{border-radius:var(--ws-radius-media) var(--ws-radius-media) 0 0}
.mov-project-results[data-mode=list] .mov-project-item:last-child{border-radius:0 0 var(--ws-radius-media) var(--ws-radius-media)}
.mov-project-results[data-mode=list] .mov-project-item:hover{background:var(--home-hover)}
.mov-project-results[data-mode=list] .mov-project-item[data-selected=true]{background:var(--home-selected)}
.mov-project-results[data-mode=list] .mov-project-open{display:flex;align-items:center;gap:var(--ws-space-3);min-height:56px;padding:var(--ws-space-2) calc(var(--ws-small-control) + var(--ws-space-4)) var(--ws-space-2) var(--ws-space-3)}
.mov-project-results[data-mode=list] .mov-project-copy{flex:1;padding:0}
.mov-project-results[data-mode=list] .mov-project-media{width:48px;border-radius:var(--ws-space-1);flex:none}
.mov-project-results[data-mode=list] .mov-project-media-icon{border:0;background:transparent}
.mov-project-results[data-mode=list] .mov-project-media-icon .mov-wb-icon{width:var(--ws-icon);height:var(--ws-icon)}
.mov-project-results[data-mode=list] .mov-project-actions{top:50%;bottom:auto;transform:translateY(-50%)}
.mov-project-feedback{display:flex;align-items:center;gap:var(--ws-space-2);margin-bottom:var(--ws-space-4);color:var(--home-secondary);font-size:var(--ws-font-control)}
.mov-project-load{display:flex;justify-content:center;margin-top:var(--ws-space-5)}
@container mov-projects (min-width:980px){.mov-project-results[data-mode=grid]{grid-template-columns:repeat(4,minmax(0,1fr))}}
@container mov-projects (max-width:660px){.mov-project-results[data-mode=grid]{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container mov-projects (max-width:355px){.mov-project-results[data-mode=grid]{grid-template-columns:1fr}}
`;
