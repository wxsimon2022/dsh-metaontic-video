import { characterCover, listCharacters, newCharacter, profileFields, removeCharacter, saveCharacter, type CharacterEntry } from '../../canvas/characters.js';
import { versionKey, type CanvasNodeData } from '../../canvas/types.js';

export function createStudioRoles({ React, h, t }: any) {
  function Editor({ data, close, commit }: any) {
    const dialog = React.useRef(null);
    const [draft, update] = React.useState(data);
    const [error, report] = React.useState('');
    React.useEffect(() => { dialog.current?.showModal(); }, []);
    const character = draft.character;
    const profile = character.profile;
    const current = characterCover(draft);
    const locked = character.lockedId;
    return h('dialog', { ref:dialog, className:'mov-role-editor', 'aria-label':t('roleProfile'),
      onCancel:event => { event.preventDefault(); close(); }, onKeyDown:event => event.stopPropagation() },
      h('form', { onSubmit:event => {
        event.preventDefault();
        try { commit(saveCharacter(draft)); }
        catch (err) { report(err.message); }
      } },
      h('h2', null, t('roleProfile')),
      current && h('div', { className:'mov-role-images' },
        h('img', { src:current.image.url, alt:current.image.name, referrerPolicy:'no-referrer' }),
        h('div', null, draft.results.map(version => {
          const id = versionKey(version);
          return h('button', { type:'button', key:id, disabled:Boolean(locked), 'aria-pressed':current === version,
            onClick:() => update({ ...draft, displayVersion:id }) },
            h('img', { src:version.image.url, alt:version.image.name, referrerPolicy:'no-referrer' }));
        })),
        h('button', { type:'button', className:'mov-wb-button', onClick:() => update({ ...draft,
          displayVersion:versionKey(current), character:{ ...character, lockedId:locked ? undefined : versionKey(current) } }) },
        t(locked ? 'roleUnlock' : 'roleLock'))),
      h('div', { className:'mov-role-fields' }, Object.keys(profileFields).map(field =>
        h('label', { key:field }, t('roleField_'+field),
          h('input', { className:'mov-ws-select', required:field === 'name', value:profile[field] || '',
            onChange:event => update({ ...draft, character:{ ...character, profile:{ ...profile, [field]:event.target.value } } }) })))),
      error && h('p', { role:'alert' }, error),
      h('footer', null,
        h('button', { type:'button', className:'mov-wb-button', onClick:close }, t('commerceCancel')),
        h('button', { type:'submit', className:'mov-wb-button mov-ws-primary', disabled:!profile.name.trim() }, t('roleSave')))));
  }

  return function StudioRoles({ query, setQuery, choose }: any) {
    function read() {
      try { return { items:listCharacters(), error:'' }; }
      catch { return { items:[], error:t('roleUnavailable') }; }
    }
    const [{ items, error }, setLibrary] = React.useState(read);
    const refresh = () => setLibrary(read());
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
        h('h2', null, t('studioRoles') + ' · ' + items.length),
        h('input', { type:'search', className:'mov-ws-select', value:query, placeholder:t('roleSearch'),
          'aria-label':t('roleSearch'), onChange:event => setQuery(event.target.value) }),
        h('button', { className:'mov-wb-button mov-ws-primary', onClick:() => edit({ character:newCharacter() }) }, t('roleNew'))),
      h('p', null, t('roleHint')),
      error && h('p', { role:'alert' }, error),
      !error && !visible.length && h('p', { className:'mov-ws-empty' }, t(items.length ? 'roleNoMatch' : 'roleEmpty')),
      h('div', { className:'mov-role-grid' }, visible.map((entry:CharacterEntry) => {
        const { name, role } = entry.data.character.profile;
        const image = characterCover(entry.data)?.image;
        return h('article', { key:entry.id },
          h('button', { className:'mov-role-card', onClick:() => edit(entry.data), title:t('roleProfile') },
            h('span', null, Array.from(name)[0], image && h('img', { src:image.url, alt:'', loading:'lazy',
              referrerPolicy:'no-referrer', onError:event => { event.currentTarget.hidden = true; } })),
            h('strong', null, name), h('small', null, role || t('roleUnknown'))),
          deleting?.id === entry.id ? h('footer', null,
            h('button', { className:'mov-wb-button', onClick:() => confirm(null) }, t('commerceCancel')),
            h('button', { className:'mov-wb-button', onClick:() => {
              try { removeCharacter(deleting); refresh(); }
              catch (err) { setLibrary({ ...read(), error:err.message }); }
              confirm(null);
            } }, t('roleConfirm'))) :
          h('footer', null,
            h('button', { className:'mov-wb-button mov-ws-primary', onClick:() => choose(entry) }, t('roleAdd')),
            h('button', { className:'mov-wb-button', onClick:() => edit(entry.data) }, t('roleEdit')),
            h('button', { className:'mov-wb-button', onClick:() => confirm(entry) }, t('roleDelete'))));
      })),
      editing && h(Editor, { data:editing, close:() => edit(null), commit:() => {
        edit(null); confirm(null); setQuery(''); refresh();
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
