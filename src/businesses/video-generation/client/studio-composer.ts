import { imageUrl } from '../../canvas/image-url.js';
import { videoRequest } from '../../canvas/canvas-store.js';
import { mentioned, roleReference } from './studio-state.js';
import { localMediaUrl, remoteMediaUrl } from './media-preview.js';

export function composerTools({React, h, t}:any) {
  function Polish({text,roles,spec,images,close,apply}:any) {
    const dialog = React.useRef(null);
    const [ticket,setTicket] = React.useState(null);
    const [busy,setBusy] = React.useState(false);
    const [error,report] = React.useState('');
    const [draft,setDraft] = React.useState(null);
    const brief = { prompt:text, duration:Number(spec.duration || 15), generateAudio:true,
      ratio:['16:9','9:16'].includes(spec.ratio) ? spec.ratio : '16:9', mode:images ? 'references' : 'text' };
    React.useEffect(() => {
      dialog.current.showModal();
      let open = true;
      videoRequest('polish-info').then(value => { if (open) setTicket(value); }, e => { if (open) report(e.message); });
      return () => { open=false; };
    },[]);
    async function run() {
      if (busy || !ticket) return;
      setBusy(true);
      try {
        const result = await videoRequest('polish-submit',{ id:ticket.id, confirmed:true, brief });
        const names = value => mentioned(value,roles).map(role => role.id).sort().join(',');
        if (names(text) !== names(result.prompt)) throw Error(t('stChanged'));
        setDraft(result.prompt);
      } catch (e) { report(e.message); }
      finally { setBusy(false); setTicket(null); }
    }
    return h('dialog', { ref:dialog, className:'mov-role-editor mov-st-polish', onCancel:event => { event.preventDefault(); if (!busy) close(); } },
      h('h2',null,t('stPolish')), h('p',null,text),
      draft === null ? h('p',null,t('stConsent'), ' ',ticket?.model,' · ',brief.duration,'s · ',brief.ratio) :
        h('textarea',{value:draft,maxLength:4000,onChange:e=>setDraft(e.target.value)}),
      error && h('p',{role:'alert'},error),
      h('footer',null,h('button',{className:'mov-wb-button',disabled:busy,onClick:close},t('commerceCancel')),
        !error && h('button',{className:'mov-wb-button mov-ws-primary',disabled:draft===null ? busy || !ticket : !draft.trim() || draft.length>4000,
          onClick:draft===null ? run : ()=>apply(draft)},t(draft===null ? 'stConfirm' : 'stUse'))));
  }

  function References({refs,remove}:any) {
    return refs.length ? h('div',{className:'mov-st-refs'}, refs.map((ref,i) => {
      const url = ref.runId ? imageUrl(ref) : localMediaUrl(ref.localPath,document.baseURI) || remoteMediaUrl(ref.url);
      return h('div',{key:i},
        url && (ref.kind==='video' || /\.(webm|mp4|mov)$/i.test(ref.name)
          ? h('video',{src:url,controls:true,preload:'metadata'}) : h('img',{src:url,alt:ref.name})),
        h('button',{type:'button',className:'mov-wb-button', title:t('studioRemove')+' '+ref.name,onClick:()=>remove(i)},ref.name+' ×'));
    })) : null;
  }

  function Mentions({roles,idea,change,input}:any) {
    const selected = mentioned(idea,roles);
    const [open,toggle] = React.useState(false);
    const suffix = idea.match(/@([^@\s]{0,20})$/);
    const choices = roles.filter(item => open || suffix && item.data.character.profile.name.includes(suffix[1]));
    return h('div',{className:'mov-st-mentions'},
      h('button',{type:'button',className:'mov-wb-button',onClick:()=>toggle(!open),'aria-expanded':open},t('stMention')),
      selected.map(item=>{
        let label='roleProfile';
        try { if (roleReference(item)) label='stWithImage'; }
        catch { label='stRoleInvalid'; }
        return h('span',{key:item.id},item.data.character.profile.name,' · ',t(label));
      }),
      (open || suffix && choices.length>0) && h('div',{className:'mov-st-options'},
        !choices.length && t('roleEmpty'),
        choices.map(item=>h('button',{key:item.id,type:'button',className:'mov-wb-button',onClick:()=>{
          const value = suffix ? idea.slice(0,suffix.index) : idea + (idea ? ' ' : '');
          change((value+'@'+item.data.character.profile.name.trim()+' ').slice(0,4000)); toggle(false); input.current?.focus();
        }},item.data.character.profile.name,' ',item.data.character.profile.role))));
  }
  return { Polish, References, Mentions };
}
