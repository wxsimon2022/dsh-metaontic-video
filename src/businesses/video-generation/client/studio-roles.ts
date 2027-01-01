import { imageUrl } from '../../canvas/image-url.js';
import { finishLibraryImage, listCharacters, newCharacter, removeCharacter, type CharacterEntry } from '../../canvas/characters.js';
import type { CanvasNodeData } from '../../canvas/types.js';
import { imageRequest } from '../../canvas/canvas-store.js';
import { createRoleDesigner } from './role-designer.js';
import { characterCover, characterSet, essentials } from '../../canvas/characters.js';

export function createStudioRoles({ React, h, t }: any) {
  const Editor = createRoleDesigner({React,h,t});

  return function StudioRoles({ query, setQuery, choose, upload, revision, onChange }: any) {
    function read() {
      try { return { items:listCharacters(), error:'' }; }
      catch { return { items:[], error:t('roleUnavailable') }; }
    }
    const [{ items, error }, setLibrary] = React.useState(read);
    const refresh = () => setLibrary(read());
    React.useEffect(refresh,[revision]);
    async function resume(entry:CharacterEntry) {
      try {
        const run=await imageRequest('resume',{id:entry.data.pending.id});
        finishLibraryImage(entry,run);
        refresh(); onChange();
      } catch (e) { setLibrary({...read(),error:e.message}); }
    }
    const [editing, edit] = React.useState(null as CanvasNodeData | null);
    const [deleting, confirm] = React.useState(null as CharacterEntry | null);
    React.useEffect(() => {
      window.addEventListener('storage', refresh);
      return () => window.removeEventListener('storage', refresh);
    }, []);
    const visible = items.filter(entry => {
      const { name, role, costume } = entry.data.character.profile;
      return [name,role,costume].join(' ').toLowerCase().includes(query.trim().toLowerCase());
    });
    return h('section', { className:'mov-studio-roles' },
      h('header', { className:'mov-ws-section-header' },
        h('strong',null,t('stProfiles')),
        h('input', { type:'search', className:'mov-ws-select', value:query, placeholder:t('roleSearch'),
          'aria-label':t('roleSearch'), onChange:event => setQuery(event.target.value) }),
        h('button', { className:'mov-wb-button mov-ws-primary', onClick:() => edit({ character:newCharacter() }) }, t('roleNew'))),
      h('p', null, t('roleHint')),
      error && h('p', { role:'alert' }, error),
      !error && !visible.length && h('p', { className:'mov-ws-empty' }, t(items.length ? 'roleNoMatch' : 'roleEmpty')),
      h('div', { className:'mov-role-grid' }, visible.map((entry:CharacterEntry) => {
        const { name, role } = entry.data.character.profile;
        const image = characterCover(entry.data)?.image;
        const job = entry.data.pending;
        const waiting = job && job.run?.state!=='failed';
        return h('article', { key:entry.id },
          h('button', { className:'mov-role-card', disabled:waiting, onClick:() => edit(entry.data), title:t('roleProfile') },
            h('span', null, Array.from(name)[0], image && h('img', { src:imageUrl(image), alt:'', loading:'lazy',
              referrerPolicy:'no-referrer', onError:event => { event.currentTarget.hidden = true; } })),
            h('strong', null, name), h('small', null, role || t('roleUnknown')),
            h('small',null,t('stSet'),' ',characterSet(entry.data).count,'/',essentials.length)),
          job && h('p',{role:'status'},job.run?.message || t('stWorking')),
          waiting ? h('footer',null,h('button',{className:'mov-wb-button',onClick:()=>resume(entry)},t('stQuery'))) :
          deleting?.id === entry.id ? h('footer', null,
            h('button', { className:'mov-wb-button', onClick:() => confirm(null) }, t('commerceCancel')),
            h('button', { className:'mov-wb-button', onClick:() => {
              try { removeCharacter(deleting); refresh(); onChange(); }
              catch (err) { setLibrary({ ...read(), error:err.message }); }
              confirm(null);
            } }, t('roleConfirm'))) :
          h('footer', null,
            choose && h('button', { className:'mov-wb-button mov-ws-primary', onClick:() => choose({...entry,data:{...entry.data,pending:undefined}}) }, t('roleAdd')),
            h('button', { className:choose ? 'mov-wb-button' : 'mov-wb-button mov-ws-primary', onClick:() => edit(entry.data) }, t('stDesign')),
            h('button', { className:'mov-wb-button', onClick:() => confirm(entry) }, t('roleDelete'))));
      })),
      editing && h(Editor, { data:editing, upload, refresh, close:() => edit(null), commit:() => {
        edit(null); confirm(null); setQuery(''); refresh(); onChange();
      } }));
  };
}

export const ROLE_CSS = `
.mov-studio-roles{max-width:var(--ws-width);padding:32px var(--ws-inline-padding);margin:auto}
.mov-studio-roles h2{margin:0 auto 0 0}
.mov-studio-roles input,.mov-role-fields input{min-width:0;max-width:100%}
.mov-studio-roles p,.mov-role-card small{color:var(--home-secondary)}
.mov-role-grid,.mov-role-fields{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,230px),1fr));gap:16px}
.mov-role-grid article,.mov-role-editor{border-radius:16px;padding:14px;background:var(--home-surface);border:1px solid var(--home-border);color:var(--home-text)}
.mov-role-card{display:grid;grid-template-columns:minmax(0,1fr);text-align:left;padding:0;width:100%;border:0;background:none;cursor:pointer;color:inherit;gap:6px}
.mov-role-card span{position:relative;display:grid;place-items:center;aspect-ratio:4/3;background:var(--home-brand-soft);font-size:38px;color:var(--home-brand-text);border-radius:10px;overflow:hidden}
.mov-role-card img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 25%}
.mov-role-card :is(strong,small){overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mov-studio-roles footer{display:flex;gap:6px;flex-wrap:wrap;margin-top:16px}
.mov-role-editor{width:min(620px,94vw);padding:22px;max-height:88vh}
.mov-role-editor::backdrop{background:rgb(0 0 0/.38)}
.mov-role-editor footer{justify-content:flex-end}
.mov-role-fields input{display:block;width:100%}
.mov-role-images{display:grid;gap:8px;justify-items:center;margin:12px 0}
.mov-role-images>img{max-height:30vh;max-width:100%}
.mov-role-images div button{padding:2px;border:2px solid transparent;background:transparent;cursor:pointer}
.mov-role-images div button[aria-pressed=true]{border-color:var(--home-brand)}
.mov-role-images button img{width:48px;height:48px;object-fit:cover}
`;
