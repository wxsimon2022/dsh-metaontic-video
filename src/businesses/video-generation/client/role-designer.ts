import { imageUrl } from '../../canvas/image-url.js';
import { addCharacterImage, beginLibraryImage, characterConfig, characterModel, finishLibraryImage,
  profileFields, outfits, selectOutfit, saveCharacter, views, essentials, designViews, essentialView, canAnchor, characterSet } from '../../canvas/characters.js';
import { versionKey, displayedVersion } from '../../canvas/types.js';
import { imageRequest } from '../../canvas/canvas-store.js';
import { canvasSpec } from '../../image-spec.js';
import { localMediaUrl } from './media-preview.js';

export function createRoleDesigner({React,h,t}:any) {
  return function Editor({data,close,commit,upload,refresh}:any) {
    const dialog = React.useRef(null);
    const pending = React.useRef(false);
    const [draft,update] = React.useState(()=>({...data,pending:undefined,
      character:{...data.character,view:characterSet(data).next || essentialView(data.character.view)}}));
    const [models,setModels] = React.useState([]);
    const [message,notify] = React.useState('');
    const [error,report] = React.useState('');
    const [busy,setBusy] = React.useState(false);
    const [offer,show] = React.useState(null);
    const [reload,check] = React.useState(0);
    const character = draft.character;
    const profile = character.profile;
    const current = displayedVersion(draft);
    const locked = character.lockedId;
    const {images,count} = characterSet(draft);
    const unlock = locked && (!images.portrait || (current && locked===versionKey(current)));
    const model = characterModel(character,models);
    const set = patch=>update({...draft,character:{...character,...patch}});
    const button = (label,action,primary=false,disabled=false)=>h('button',{type:'button',
      className:'mov-wb-button'+(primary?' mov-ws-primary':''),disabled:busy || disabled,onClick:action},t(label));
    React.useEffect(()=>{ dialog.current?.showModal(); },[]);
    React.useEffect(()=>{
      let open=true;
      imageRequest('models',{refresh:reload>0}).then(value=>{
        if (!open) return;
        setModels(value.models || (value.model?[value.model]:[])); notify(value.message || '');
      },e=>{ if (open) notify(e.message); });
      return ()=>{ open=false; };
    },[reload]);
    async function once(action) {
      if (pending.current) return;
      pending.current=true; setBusy(true); report('');
      try { await action(); }
      catch (err) { report(err.message); }
      finally { pending.current=false; setBusy(false); }
    }
    function prepare() {
      return once(async()=>{
        const config=characterConfig(draft,models);
        const ticket=await imageRequest('prepare',{config});
        show({id:ticket.id,config});
        dialog.current?.scrollTo(0,0);
      });
    }
    function cancel() {
      if (busy) return;
      if (!offer) return close();
      void imageRequest('cancel',{id:offer.id}).catch(()=>{});
      show(null); report('');
    }
    function submit() {
      return once(async()=>{
        const {id,config}=offer;
        // Persist before submitting. Any ambiguous response resumes this exact ID only.
        const entry=beginLibraryImage(draft,id,config);
        try { await imageRequest('submit',{id,confirmed:true}); }
        catch (err) {
          if (err.rejected) finishLibraryImage(entry,{id,state:'failed',message:err.message});
        } finally { refresh(); commit(); }
      });
    }
    function select(label,value,options,onChange) {
      return h('label',null,label,h('select',{className:'mov-ws-select',value,onChange:e=>onChange(e.target.value)},
        options.map(([id,name])=>h('option',{key:id,value:id},name))));
    }
    function importFile(event) {
      const file=event.target.files?.[0];
      event.target.value='';
      if (!file) return;
      void once(async()=>{
        const [item]=await upload([file]);
        if (item.kind!=='image') throw Error(t('stAssetError'));
        update({...draft,...addCharacterImage(draft,{name:item.name,assetId:item.id,workspace:item.cwd,
          url:localMediaUrl(item.localPath,document.baseURI)})});
      });
    }
    const confirm = offer && h('div',{className:'mov-design-confirm'},
      h('h2',null,t('stCost')),
      h('strong',null,offer.config.model,' · ',offer.config.ratio,' · ',canvasSpec(offer.config)?.size,' · 1'),
      h('p',null,t('stBilling')),
      offer.config.reference && h('img',{src:imageUrl(offer.config.reference),alt:offer.config.reference.name}),
      h('blockquote',null,offer.config.prompt),
      h('footer',null,button('commerceCancel',cancel),button('stSubmit',submit,true)));
    const form = !offer && h('form',{onSubmit:e=>{e.preventDefault();if(!busy) void once(()=>commit(saveCharacter(draft)));}},
      h('h2',null,t('roleProfile')),
      h('div',{className:'mov-role-steps'},
        ...designViews.map((key,i)=>h('button',{type:'button',key,disabled:busy || (i>0 && !images.portrait),
          'aria-pressed':character.view===key,onClick:()=>update({...draft,character:{...character,view:key},
            displayVersion:images[key]?versionKey(images[key]):draft.displayVersion})},
          h('strong',null,images[key]?'✓ ':i<essentials.length?String(i+1)+' ':'',t('stView_'+key)),h('small',null,views[key][1])))),
      h('p',{role:'status'},t('stSet')+' '+count+'/'+essentials.length+' · ',t(!images.portrait?'stFirst':count===essentials.length?'stReady':'stLockHint')),
      h('fieldset',{disabled:busy,className:'mov-design-grid'},
        h('div',{className:'mov-design-stage'},
          current ? h('a',{href:imageUrl(current.image),target:'_blank',rel:'noreferrer'},h('img',{src:imageUrl(current.image),alt:current.image.name,onError:()=>report(t('stMissing'))})) :
            h('div',{className:'mov-design-placeholder'},h('span',{className:'mov-st-art','aria-hidden':true}),t('stPreview')),
          h('div',{className:'mov-design-versions'},(draft.results || []).map(version=>{
            const id=versionKey(version);
            return h('button',{key:id,type:'button',title:version.config.prompt,'aria-pressed':version===current,
              onClick:()=>update({...draft,displayVersion:id})},h('img',{src:imageUrl(version.image),alt:version.image.name,loading:'lazy'}),
              id===locked && h('small',null,t('stLocked')));
          })),
          (unlock || canAnchor(current)) && button(unlock?'roleUnlock':'roleLock',()=>{
            const next={...character,outfitId:undefined,lockedId:unlock?undefined:versionKey(current)};
            set({...next,view:characterSet({...draft,character:next}).next || 'portrait'});
          }),
          h('label',{className:'mov-wb-button'},t('stImport'),h('input',{type:'file',hidden:true,accept:'.jpg,.jpeg,.png,.gif,.webp',onChange:importFile}))),
        h('div',null,
          h('div',{className:'mov-role-fields'},Object.keys(profileFields).map(field=>h('label',{key:field},t('roleField_'+field),
            h('input',{className:'mov-ws-select',required:field==='name',maxLength:field==='name'?64:320,value:profile[field]||'',
              onChange:e=>set({profile:{...profile,[field]:e.target.value}})})))),
          h('div',{className:'mov-role-fields'},['accent','pace','emotion'].map(k=>h('label',{key:k},t('st_'+k),
            h('input',{className:'mov-ws-select',maxLength:48,value:character.speech?.[k]||'',onChange:e=>set({speech:{...character.speech,[k]:e.target.value}})})))),
          images.portrait && h('label',null,t('st_outfit'),h('select',{className:'mov-ws-select',value:character.outfitId||'',
            onChange:e=>update({...draft,...selectOutfit(draft,e.target.value)})},h('option',{value:''},t('st_latest')),outfits(draft).map((v,i)=>h('option',{key:versionKey(v),value:versionKey(v)},
              (i+1)+' · '+(v.config.prompt.match(/^服装与配饰：(.+)$/m)?.[1] || v.image.name))))),
          h('div',{className:'mov-role-fields mov-design-options'},
            h('strong',null,t('stView_'+character.view),' · ',views[character.view][1]),
            select(t('studioQuality'),character.quality,[['preview',t('st1K')],['high',t('st2K')]],quality=>set({quality}))),
          select(t('stModel'),model,models.map(m=>[m,m]),model=>set({model})),
          message && h('p',null,message),
          !models.length && button('stModels',()=>check(n=>n+1)))),
      h('footer',null,button('commerceCancel',cancel),
        h('button',{type:'submit',className:'mov-wb-button',disabled:busy || !profile.name.trim()},t('roleSave')),
        button('stGenerate',prepare,true,!profile.name.trim() || !model)));
    return h('dialog',{ref:dialog,className:'mov-role-editor mov-design','aria-label':t('roleProfile'),
      onCancel:e=>{e.preventDefault();cancel();},onKeyDown:e=>e.stopPropagation()},confirm || form,
      busy && h('p',{role:'status'},t('stWorking')),error && h('p',{role:'alert'},error));
  };
}
