import { useStudioValue, replaceTemplate } from './studio-state.js';
/** 商品带货工作台的本地商品档案与首页视图。媒体文件仍由 DSH 素材接口管理。 */
export const COMMERCE_STORAGE_KEY = 'metaontic-video.commerce-products.v1';

export function readCommerceProducts(storage: any) {
  try {
    const value = JSON.parse(storage?.getItem(COMMERCE_STORAGE_KEY) || '[]');
    return Array.isArray(value) ? value.filter(item => item && typeof item.id === 'string' && typeof item.name === 'string') : [];
  } catch { return []; }
}

export function writeCommerceProducts(storage: any, products: any[]) {
  if (!storage || typeof storage.setItem !== 'function') return false;
  try { storage.setItem(COMMERCE_STORAGE_KEY, JSON.stringify(products)); return true; } catch { return false; }
}

export function createCommerceWorkbench({ React, h, t, templateCovers, localMediaUrl }: any) {
  const css = `
.mov-commerce{max-width:1120px;margin:0 auto;padding:26px clamp(16px,4cqi,32px) 40px;color:var(--home-text)}
.mov-commerce-head{margin:0 0 20px}.mov-commerce-head h2{margin:4px 0 0;font-size:24px;line-height:1.35;font-weight:650;letter-spacing:-.02em}.mov-commerce-head p{margin:7px 0 0;color:var(--home-secondary);font-size:13px}
.mov-commerce-compose{padding:12px;border:1px solid var(--home-border);border-radius:12px;background:var(--home-surface);box-shadow:var(--home-shadow)}.mov-commerce-compose .mov-studio-file{margin:6px 6px 0 0;max-width:100%;overflow-wrap:anywhere;white-space:normal}.mov-commerce-compose h3{margin:0 0 10px;font-size:14px;font-weight:600}
.mov-commerce-drop{display:grid;place-items:center;min-height:76px;border:1px dashed var(--home-border-strong);border-radius:8px;background:color-mix(in srgb,var(--home-brand-soft) 34%,var(--home-surface));text-align:center;color:var(--home-secondary);cursor:pointer}.mov-commerce-drop strong{display:block;color:var(--home-text);font-size:12px;font-weight:500}.mov-commerce-drop span{font-size:11px;color:var(--home-muted)}.mov-commerce-drop input{display:none}
.mov-commerce-input{display:block;box-sizing:border-box;width:100%;min-height:68px;margin-top:8px;padding:9px 10px;border:1px solid var(--home-border);border-radius:8px;background:var(--home-surface);color:var(--home-text);font:inherit;font-size:12px;resize:vertical}.mov-commerce-input:focus{outline:2px solid var(--home-brand);outline-offset:1px}
.mov-commerce-saved-product{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;margin-top:8px;padding:8px 10px;border:1px solid var(--home-border);border-radius:var(--ws-radius-control);background:var(--home-canvas)}
.mov-commerce-saved-product>span{color:var(--home-secondary);font-size:12px;font-weight:500}
.mov-commerce-saved-product .mov-ws-select{box-sizing:border-box;flex:1 1 180px;min-width:0;max-width:100%;min-height:var(--ws-small-control)}
.mov-commerce-saved-product .mov-ws-select[data-empty]{color:var(--home-muted)}
.mov-commerce-saved-product .mov-ws-select:hover{border-color:var(--home-border-strong)}
.mov-commerce-saved-product .mov-ws-select:focus-visible{outline:2px solid var(--home-brand);outline-offset:1px}
.mov-commerce-actions{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px}.mov-commerce-picked{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--home-muted);font-size:11px}.mov-commerce-primary{height:32px;padding:0 12px;border:0;border-radius:7px;background:var(--home-brand);color:var(--home-on-brand);font-size:12px;cursor:pointer}.mov-commerce-primary:disabled{opacity:.5;cursor:default}
.mov-commerce-section{margin-top:20px}.mov-commerce-section-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:9px}.mov-commerce-section-head h3{margin:0;font-size:14px;font-weight:600}.mov-commerce-link{border:0;background:none;color:var(--home-muted);font-size:11px;cursor:pointer}
.mov-commerce-directions{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.mov-commerce-direction{overflow:hidden;min-width:0;padding:0;text-align:left;border:1px solid var(--home-border);border-radius:10px;background:var(--home-surface);color:var(--home-text);cursor:pointer}.mov-commerce-direction img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;background:var(--home-hover)}.mov-commerce-direction strong{display:block;padding:6px 8px;font-size:11px;font-weight:550}
.mov-commerce-recent{display:grid;gap:6px}.mov-commerce-project{display:flex;align-items:center;gap:9px;min-width:0;width:100%;padding:6px 8px;text-align:left;border:1px solid var(--home-border);border-radius:8px;background:var(--home-surface);color:var(--home-text);cursor:pointer}.mov-commerce-project img,.mov-commerce-thumb{width:36px;height:36px;flex:none;object-fit:cover;border-radius:7px;background:var(--home-hover)}.mov-commerce-project-copy{display:grid;min-width:0}.mov-commerce-project-copy strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;font-weight:550}.mov-commerce-project-copy span{color:var(--home-muted);font-size:10px}.mov-commerce-empty{margin:0;padding:12px 0;color:var(--home-muted);font-size:12px}
.mov-commerce-tabs{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 16px}.mov-commerce-tabs button{min-height:30px;padding:0 10px;border:1px solid var(--home-border);border-radius:7px;background:var(--home-surface);color:var(--home-secondary);font-size:12px;cursor:pointer}.mov-commerce-tabs button[aria-current=page]{border-color:var(--home-brand);background:var(--home-brand-soft);color:var(--home-brand-text)}
.mov-commerce-form{display:grid;gap:14px;max-width:560px;margin:14px 0 18px;padding:18px;border:1px solid var(--home-border);border-radius:var(--ws-radius-media);background:var(--home-surface);box-shadow:var(--home-shadow)}
.mov-commerce-form-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-bottom:10px;border-bottom:1px solid var(--home-border)}.mov-commerce-form-head strong{font-size:14px;font-weight:600}.mov-commerce-form-field{display:grid;gap:6px}.mov-commerce-form-field>span{color:var(--home-secondary);font-size:12px;font-weight:500}.mov-commerce-form .mov-ws-input,.mov-commerce-form .mov-ws-textarea{box-sizing:border-box;width:100%;min-height:var(--ws-control);padding:0 var(--ws-space-3);border:1px solid var(--home-border);border-radius:var(--ws-radius-control);background:var(--home-surface);color:var(--home-text);font:inherit;font-size:var(--ws-font-control)}.mov-commerce-form .mov-ws-textarea{min-height:88px;padding:var(--ws-space-2) var(--ws-space-3);resize:vertical;line-height:1.55}.mov-commerce-form :is(.mov-ws-input,.mov-ws-textarea):focus{border-color:var(--home-brand);outline:2px solid color-mix(in srgb,var(--home-brand) 18%,transparent);outline-offset:1px}.mov-commerce-form-footer{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-top:10px;border-top:1px solid var(--home-border)}.mov-commerce-form-buttons{display:flex;align-items:center;gap:8px}.mov-commerce-form .mov-wb-button{min-height:var(--ws-control);padding-inline:12px}.mov-commerce-form-error{margin:0;color:var(--wb-error);font-size:12px}
.mov-commerce-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,180px),1fr));gap:12px}.mov-commerce-product{overflow:hidden;border:1px solid var(--home-border);border-radius:10px;background:var(--home-surface)}.mov-commerce-product-media{display:grid;place-items:center;aspect-ratio:4/3;background:var(--home-hover);overflow:hidden}.mov-commerce-product-media img{width:100%;height:100%;object-fit:cover}.mov-commerce-product-copy{padding:9px}.mov-commerce-product-copy strong{display:block;font-size:12px}.mov-commerce-product-copy small{color:var(--home-muted)}.mov-commerce-product-copy p{margin:6px 0;color:var(--home-secondary);font-size:11px;white-space:pre-wrap}.mov-commerce-product-actions{display:flex;gap:6px;margin-top:7px}.mov-commerce-product-actions button{min-height:28px;padding:0 8px;border:1px solid var(--home-border);border-radius:6px;background:var(--home-surface);color:var(--home-secondary);font-size:11px;cursor:pointer}
@container mov-panel-width(max-width:520px){.mov-commerce-directions{grid-template-columns:repeat(2,minmax(0,1fr))}.mov-commerce{padding-top:20px}.mov-commerce-head h2{font-size:21px}}
`;
  function CommerceHome({ products, projects, selectedProduct, setSelectedProduct, description, setDescription, assets, upload, uploading, removeAsset, start, busy, onView, onProject, error }: any) {
    const choices = [
      ['talking-head', 'commerceDirection_talking', 'presenter'], ['premium', 'commerceDirection_premium', 'product'], ['agricultural', 'commerceDirection_agri', 'documentary'],
    ];
    const cover = (key: string) => templateCovers?.[key] || '';
    return h('div', { className:'mov-commerce', 'data-commerce-home':'' }, [
      h('nav', { key:'nav', className:'mov-commerce-tabs', 'aria-label':t('commerceNavigation') }, [['home',t('panelHome')],['products',t('commerceProductsTitle')],['projects',t('commerceProjectsTitle')],['works',t('commerceWorksTitle')]].map(([id,label]) => h('button', { key:id, type:'button', 'aria-current':id==='home'?'page':undefined, onClick:() => onView(id) }, label))),
      h('section', { key:'create', className:'mov-commerce-compose' }, [
        h('h3', null, t('commerceCreateTitle')),
        h('label', { className:'mov-commerce-drop',
          onDragOver:event => event.preventDefault(),
          onDrop:event => { event.preventDefault(); if (!uploading) upload(Array.from(event.dataTransfer.files)); } }, [h('span', null, [h('strong', null, t('commerceUploadTitle')), h('span', null, assets.length ? t('commerceAssetCount', { count:assets.length }) : t('commerceUploadHint'))]), h('input', { type:'file', disabled:uploading, multiple:true, accept:'.png,.jpg,.jpeg,.webp,.gif,.mp4,.mov,.webm', onChange:event => { const files = Array.from(event.target.files || []); event.target.value=''; upload(files); } })]),
        ...assets.map((asset,index) => h('button', { key:'asset'+index, type:'button', className:'mov-wb-button mov-studio-file',
          title:t('studioRemove') + ' ' + asset.name, onClick:() => removeAsset(index) }, asset.name + ' ×')),
        h('label', { className:'mov-commerce-saved-product' }, [
          h('span', null, t('commerceSelectProduct')),
          h('select', { className:'mov-ws-select', value:selectedProduct, 'data-empty':selectedProduct ? undefined : '', onChange:event => setSelectedProduct(event.target.value) },
            [h('option', { value:'' }, t('commerceNoSavedProduct')), ...products.map(product => h('option', { key:product.id, value:product.id }, product.name))]),
        ]),
        h('textarea', { className:'mov-commerce-input', value:description, maxLength:4000, placeholder:t('commerceIdeaPlaceholder'), onChange:event => setDescription(event.target.value) }),
        h('div', { className:'mov-commerce-actions' }, [h('span', { className:'mov-commerce-picked', role:'status' }, uploading ? t('assetUploading') : error), h('button', { type:'button', className:'mov-commerce-primary', disabled:busy || uploading || (!description.trim() && !selectedProduct && !assets.length), onClick:start }, t(busy ? 'panelStarting' : 'panelBeginCreation'))]),
      ]),
      h('section', { key:'directions', className:'mov-commerce-section' }, [h('div', { className:'mov-commerce-section-head' }, h('h3', null, t('commerceDirectionsTitle'))), h('div', { className:'mov-commerce-directions' }, choices.map(([id,label,key]) => h('button', { key:id, type:'button', className:'mov-commerce-direction', onClick:() => setDescription(current => replaceTemplate(current,choices.map(([key])=>t('commerceDirectionPrompt_'+key)),t('commerceDirectionPrompt_'+id))) }, [cover(key) ? h('img', { src:cover(key), alt:'', loading:'lazy' }) : null, h('strong', null, t(label))])))]),
      h('section', { key:'recent', className:'mov-commerce-section' }, [h('div', { className:'mov-commerce-section-head' }, [h('h3', null, t('commerceRecentTitle')), h('button', { type:'button', className:'mov-commerce-link', onClick:() => onView('projects') }, t('panelAllProjects'))]), projects.length ? h('div', { className:'mov-commerce-recent' }, projects.slice(0,3).map(project => h('button', { key:project.id, type:'button', className:'mov-commerce-project', onClick:() => onProject(project.id) }, [project.cover ? h('img', { src:project.cover, alt:'' }) : h('span', { className:'mov-commerce-thumb', 'aria-hidden':true }), h('span', { className:'mov-commerce-project-copy' }, [h('strong', null, project.title || t('panelUntitled')), h('span', null, t('commerceProjectLabel'))])])) ) : h('p', { className:'mov-commerce-empty', role:'status' }, t('commerceNoProjects'))]),
      h('section', { key:'products', className:'mov-commerce-section' }, [h('div', { className:'mov-commerce-section-head' }, [h('h3', null, t('commerceProductsTitle')), h('button', { type:'button', className:'mov-commerce-link', onClick:() => onView('products') }, t('commerceViewProducts'))]), products.length ? h('div', { className:'mov-commerce-grid' }, products.slice(0,3).map(product => h('button', { key:product.id, type:'button', className:'mov-commerce-project', onClick:() => setSelectedProduct(product.id) }, [product.assets?.[0]?.preview ? h('img', { src:product.assets[0].preview, alt:'' }) : h('span', { className:'mov-commerce-thumb' }), h('span', { className:'mov-commerce-project-copy' }, [h('strong', null, product.name), h('span', null, product.category || t('commerceCategoryOther'))])])) ) : h('p', { className:'mov-commerce-empty' }, t('commerceNoProducts'))]),
    ]);
  }

  function CommercePage({ area, view, setView, products, saveProduct, removeProduct, projects, works, selectProject, createFromProduct, uploadAsset, getPreview }: any) {
    const [draft,setDraft,failed] = useStudioValue(React,area+'productDraft',{});
    const [busy,setBusy] = React.useState(false);
    const [error,setError] = React.useState('');
    const picker = React.useRef(null);
    const editing = draft.editing;
    const {name='',category='',description=''} = editing || {};
    const update = patch => setDraft(old=>({...old,editing:{...old.editing,...patch}}));
    const setName = name=>update({name});
    const setCategory = category=>update({category});
    const setDescription = description=>update({description});
    const preview = (asset:any) => localMediaUrl(asset?.localPath) || getPreview?.(asset) || '';
    const change = (product?:any) => {
      if (busy || (editing && !window.confirm(t('studioDraft')))) return;
      setDraft(product ? {editing:product} : {}); setError('');
    };
    const openNew = () => change({id:'',assets:[]});
    const edit = product => change(product);
    const commit = () => {
      if (busy || !editing) return;
      if (!name.trim()) { setError(t('commerceNameRequired')); return; }
      if (!saveProduct({...editing,name:name.trim(),category:category.trim(),description:description.trim()})) {
        setError(t('commerceStorageError')); return;
      }
      setDraft({});
    };
    const attach = async event => {
      const files=Array.from(event.target.files || []);
      event.target.value='';
      if (!files.length || busy) return;
      if (files.length+(editing.assets?.length || 0)>20) return setError(t('studioUploadLimit'));
      setBusy(true); setError('');
      try {
        const uploaded=await uploadAsset(files);
        setDraft(old=>old.editing && old.editing.id===editing.id ?
          {editing:{...old.editing,assets:[...(old.editing.assets||[]),...uploaded]}} : old);
      } catch { setError(t('commerceUploadUnavailable')); }
      finally { setBusy(false); }
    };
    const list = view === 'products' ? products : view === 'projects' ? projects : works;
    const emptyText = view === 'products' ? t('commerceNoProducts') : view === 'projects' ? t('commerceNoProjects') : t('commerceNoWorks');
    const title = view === 'products' ? t('commerceProductsTitle') : view === 'projects' ? t('commerceProjectsTitle') : t('commerceWorksTitle');
    return h('div', { className:'mov-commerce' }, [h('nav', { className:'mov-commerce-tabs', 'aria-label':t('commerceNavigation') }, [['home',t('panelHome')],['products',t('commerceProductsTitle')],['projects',t('commerceProjectsTitle')],['works',t('commerceWorksTitle')]].map(([id,label]) => h('button', { key:id, type:'button', 'aria-current':view===id?'page':undefined, onClick:() => setView(id) }, label))),
      h('div', { className:'mov-commerce-section-head' }, [h('h2', null, title), view === 'products' ? h('button', { type:'button', className:'mov-ws-primary', disabled:busy,onClick:openNew }, t('commerceAddProduct')) : null]),
      view === 'products' && editing ? h('form', { className:'mov-commerce-form', onSubmit:event => { event.preventDefault(); commit(); } }, [
        h('header', { className:'mov-commerce-form-head' }, h('strong', null, t(editing.id ? 'commerceEditProduct' : 'commerceAddProduct'))),
        h('label', { className:'mov-commerce-form-field' }, [h('span', null, t('commerceProductName')), h('input', { className:'mov-ws-input', value:name, maxLength:120, required:true, placeholder:t('commerceProductName'), onChange:event => setName(event.target.value) })]),
        h('label', { className:'mov-commerce-form-field' }, [h('span', null, t('commerceCategory')), h('input', { className:'mov-ws-input', value:category, maxLength:80, placeholder:t('commerceCategory'), onChange:event => setCategory(event.target.value) })]),
        h('label', { className:'mov-commerce-form-field' }, [h('span', null, t('commerceProductDescription')), h('textarea', { className:'mov-ws-textarea', value:description, maxLength:2000, placeholder:t('commerceProductDescription'), onChange:event => setDescription(event.target.value) })]),
        h('div', null, [h('button', { type:'button', className:'mov-wb-button mov-ws-secondary', disabled:busy, onClick:() => picker.current?.click() }, t(busy ? 'assetUploading' : 'commerceAddAssets')), h('input', { ref:picker, hidden:true, type:'file', disabled:busy, multiple:true, accept:'.png,.jpg,.jpeg,.webp,.gif,.mp4,.mov,.webm', onChange:attach })]),
        ...(editing.assets || []).map((asset,i)=>h('button',{key:i,type:'button',disabled:busy,className:'mov-wb-button',
          onClick:()=>update({assets:editing.assets.filter((_,j)=>j!==i)})},asset.name+' ×')),
        failed && h('p',{role:'alert'},t('stFailed')),
        h('footer', { className:'mov-commerce-form-footer' }, [error ? h('p', { className:'mov-commerce-form-error', role:'alert' }, error) : h('span'), h('div', { className:'mov-commerce-form-buttons' }, [h('button', { type:'button', className:'mov-wb-button mov-ws-secondary', disabled:busy, onClick:() => change() }, t('commerceCancel')), h('button', { type:'submit', disabled:busy, className:'mov-wb-button mov-ws-primary' }, t('commerceSaveProduct'))])]),
      ]) : null,
      list.length ? h('div', { className:'mov-commerce-grid' }, list.map(item => view === 'products' ? h('article', { key:item.id, className:'mov-commerce-product' }, [h('div', { className:'mov-commerce-product-media' }, item.assets?.[0] && preview(item.assets[0]) ? h('img', { src:preview(item.assets[0]), alt:item.name }) : h('span', { className:'mov-wb-muted' }, t('commerceNoImage'))), h('div', { className:'mov-commerce-product-copy' }, [h('strong', null, item.name), h('small', null, item.category || t('commerceCategoryOther')), item.description ? h('p', null, item.description) : null, h('div', { className:'mov-commerce-product-actions' }, [h('button', { type:'button', onClick:() => createFromProduct(item) }, t('commerceCreateVideo')), h('button', { type:'button', disabled:busy,onClick:() => edit(item) }, t('commerceEditProduct')), h('button', { type:'button', disabled:busy || editing?.id===item.id,onClick:() => removeProduct(item.id) }, t('commerceArchiveProduct'))])])]) : view==='works' && item.video ? h('article',{key:item.id}, h('video',{src:localMediaUrl(item.video),controls:true,preload:'metadata',style:{width:'100%'}}),
        h('button',{type:'button',className:'mov-wb-button',onClick:()=>selectProject(item.id)},item.title || t('panelUntitled'))) :
        h('button', { key:item.id, type:'button', className:'mov-commerce-project', onClick:() => selectProject(item.id) }, [item.cover ? h('img', { src:item.cover, alt:'' }) : h('span', { className:'mov-commerce-thumb' }), h('span', { className:'mov-commerce-project-copy' }, [h('strong', null, item.title || t('panelUntitled')), h('span', null, item.status || t('commerceProjectLabel'))])])) ) : h('p', { className:'mov-commerce-empty', role:'status' }, emptyText),
    ]);
  }
  return { css, CommerceHome, CommercePage };
}
