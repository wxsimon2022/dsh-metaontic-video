import { supportsProjectCanvas, useStudioValue } from './studio-state.js';
import { loadCanvas, hasCanvas } from '../../canvas/canvas-store.js';
import { activities } from '../../canvas/workbench.js';
import { localMediaUrl, remoteMediaUrl } from './media-preview.js';

export function studioPages({React,h,t}:any) {
  const button = (label,click,primary=false,extra={}) => h('button',{type:'button',className:'mov-wb-button'+(primary?' mov-ws-primary':''),onClick:click,...extra},t(label));
  const url = path => localMediaUrl(path,document.baseURI) || remoteMediaUrl(path);
  function preview(data) {
    const video = data.clips?.[0]?.url || data.exports?.[0]?.localPath;
    const image = data.results?.[0]?.image?.url || data.asset?.url;
    return video ? h('video',{controls:true,preload:'metadata',src:url(video)}) : image ? h('img',{src:url(image),loading:'lazy',alt:''}) : null;
  }
  function diagram(project) {
    const nodes=project.nodes.slice(0,50);
    if (!nodes.length) return h('div',{className:'mov-st-map'},t('stBlank'));
    const xs=nodes.map(n=>n.position.x), ys=nodes.map(n=>n.position.y);
    const x=Math.min(...xs)-50, y=Math.min(...ys)-50;
    const points=new Map<string,any>(nodes.map(n=>[n.id,n.position]));
    return h('div',{className:'mov-st-map'},h('svg',{viewBox:[x,y,Math.max(...xs)-x+370,Math.max(...ys)-y+270].join(' '),'aria-hidden':true},
      project.edges.map(edge=>{
        const a=points.get(edge.source),b=points.get(edge.target);
        if (!a || !b) return null;
        return h('line',{key:edge.id,x1:a.x+160,y1:a.y+100,x2:b.x+160,y2:b.y+100,stroke:'var(--home-brand)',strokeWidth:12});
      }),nodes.map(n=>h('g',{key:n.id,transform:'translate('+n.position.x+' '+n.position.y+')'},
        h('rect',{width:310,height:212,rx:22,stroke:'var(--home-brand)',strokeWidth:6,fill:'var(--home-surface)'}),
        h('rect',{x:22,y:24,width:154,height:25,rx:8,fill:'var(--home-brand)'}),
        h('rect',{x:22,y:68,width:266,height:118,rx:8,fill:'var(--home-selected)'})))));
  }
  function Boards({boards,open,create,manage,target,projects}:any) {
    return h('section',{className:'mov-st-page'},
      h('div',{className:'mov-st-actions'},
        h('h2',null,t('stBoards')),
        !target && button('stBlank',()=>create('blank'),true),
        !target && button('stTemplate',()=>create('templates')),
        !target && button('stPlan',()=>create('plan'))),

      !boards.length && !target && h('div',{className:'mov-st-empty'},
        h('strong',null,t('stFirstBoard')),h('span',null,t('stFirstTip')),button('stTemplate',()=>create('templates'))),
      h('div',{className:'mov-st-cards'},boards.map(({id,project})=>{
        const thumbnail = project.nodes.map(n=>preview(n.data)).find(Boolean);
        return h('article',{key:id},
          thumbnail || diagram(project),
          h('strong',null,project.name || t('panelUntitled')),
          h('small',null,new Date(project.updatedAt).toLocaleString()),
          h('footer',null,button(target?'roleAdd':'canvasOpen',()=>open(id),true),
            !target && button('stCopy',()=>create('copy',project)),
            !target && button('stRename',()=>manage(id,'name',project.name)),
            !target && button('stArchive',()=>manage(id,'archive'))));
      })), projects);
  }
  function Assets({works,cwd,add,upload,busy,revision,outputs,canvases}:any) {
    const [tags,tag,failed]=useStudioValue(React,JSON.stringify([cwd,'assetTags']),{});
    const tagKey=item=>JSON.stringify([item.runId || null,item.id || item.localPath || item.url]);
    const [page,change] = React.useState({items:[],cursor:'',busy:false,error:''});
    const [filter,setFilter] = React.useState('');
    const [search,setSearch] = React.useState('');
    const control = React.useRef(null);
    const input = React.useRef(null);
    async function load(cursor='') {
      control.current?.abort();
      const controller = control.current = new AbortController();
      change(old=>({...old,busy:true,error:''}));
      try {
        const address = new URL('/metaontic-video/assets',document.baseURI);
        address.search = new URLSearchParams({ project:cwd,cursor }).toString();
        const response = await fetch(address,{signal:controller.signal});
        const body = await response.json();
        if (!response.ok || !Array.isArray(body.assets)) throw Error(t('stAssetError'));
        if (!controller.signal.aborted) change(old=>({busy:false,error:'',cursor:body.nextCursor || '',
          items:[...(cursor?old.items:[]),...body.assets.filter(a=>a.localPath && ['image','video'].includes(a.kind))]}));
      } catch { if (!controller.signal.aborted) change(old=>({...old,busy:false,error:t('stAssetError')})); }
    }
    React.useEffect(()=>{
      if (cwd && !works) void load();
      return ()=>control.current?.abort();
    },[cwd,revision]);
    const generated = canvases.flatMap(({project})=>project.nodes.flatMap(({data})=>[
      ...(data.results || []).map(r=>({name:r.image.name || project.name,kind:'image',runId:r.image.runId,id:r.image.assetId,url:r.image.url})),
      ...(data.clips || []).map(r=>({name:project.name+' · '+(data.title||r.completedAt||r.id),kind:'video',generated:true,url:r.url})),
      ...(data.exports || []).filter(r=>r.localPath).map(r=>({name:project.name,kind:'video',generated:true,localPath:r.localPath})),
    ]));
    const items = [...page.items,...outputs,...generated].filter(a=>!works||a.kind==='video').filter(a=>(!filter || a.kind===filter || tags[tagKey(a)]===filter ||
      (filter==='finished' && a.kind==='video' && (a.output || a.generated))) &&
      String(a.name || a.localPath).toLowerCase().includes(search.toLowerCase()));
    const seen = new Set<string>();
    return h('section',{className:'mov-st-page'},
      h('div',{className:'mov-st-actions'},h('h2',null,t(works?'stWorks':'stMaterials')),
        h('input',{type:'search',value:search,placeholder:t('stSearch'),className:'mov-ws-select',onChange:e=>setSearch(e.target.value)}),
        !works && h('select',{className:'mov-ws-select','aria-label':t('stFilter'),value:filter,onChange:e=>setFilter(e.target.value)},
          ['', 'image','video','scene','prop','finished'].map(k=>h('option',{key:k,value:k},t('stType_'+k)))),
        h('input',{hidden:true,type:'file',multiple:true,ref:input,accept:'.png,.jpg,.jpeg,.gif,.webp,.mp4,.mov,.webm',
          onChange:e=>{ upload(Array.from(e.target.files)); e.target.value=''; }}),
        !works && button('stUpload',()=>input.current.click(),true,{disabled:busy || !cwd})),
      !cwd && h('p',null,t('workspaceSelect')),
      failed && h('p',{role:'alert'},t('stFailed')),
      page.error && h('p',{role:'alert'},page.error,button('panelPreviewRetry',()=>load())),
      h('div',{className:'mov-st-cards'},items.map(item=>{
        const src = url(item.localPath || item.url);
        if (!src || seen.has(src)) return null;
        seen.add(src);
        return h('article',{key:src},
          item.kind==='video' ? h('video',{controls:true,src,preload:'metadata'}) : h('img',{src,alt:'',loading:'lazy',referrerPolicy:'no-referrer'}),
          h('strong',null,item.name || item.localPath),
          item.kind==='image' && h('select',{className:'mov-ws-select','aria-label':t('st_category'),value:tags[tagKey(item)]||'',
            onChange:e=>{const value=e.target.value;tag(old=>({...old,[tagKey(item)]:value}));}},
            ['','scene','prop'].map(k=>h('option',{key:k,value:k},t(k?'stType_'+k:'st_category')))),
          h('footer',null,button('stUse',()=>add(item),true),works && h('a',{download:'',href:src,className:'mov-wb-button',target:'_blank',rel:'noreferrer'},t('stDownloadClip')),h('a',{href:src,target:'_blank',rel:'noreferrer',className:'mov-wb-button'},t('stView'))));
      })),
      (busy || page.busy) ? h('p',{role:'status'},t('loading')) : page.cursor ? button('projectLibraryLoadMore',()=>load(page.cursor)) :
        !items.length && !page.error && h('p',{className:'mov-st-empty'},t('stNoAssets')));
  }

  function Tasks({roles,showRoles,rows,canvases,open,select,refresh}:any) {
    const [filter,setFilter] = React.useState('');
    const items = rows.filter(row=>row.progress || row.status==='review' || row.video).map(row=>({
      name:row.title, status:row.status, detail:row.progress?.error || row.progress?.phase,
      media:row.video && h('video',{controls:true,preload:'metadata',src:url(row.video)}), go:()=>select(row.id),
    }));
    for (const role of roles) {
      const pending = role.data.pending;
      const last = role.data.results?.find(result=>result.billing==='channel');
      if (pending || last) items.push({name:role.data.character.profile.name, status:pending ? pending.run?.state || 'running' : 'completed',
        detail:pending?.run?.message || t('stGenerate'), media:!pending && preview({results:[last]}),go:showRoles});
    }
    for (const { id,project } of canvases) {
      for (const activity of activities(project)) {
        const node = project.nodes.find(n=>n.id===activity.id);
        items.push({name:project.name+' · '+activity.label, status:activity.state==='complete'?'completed':activity.state,
          detail:activity.detail,media:activity.state==='complete' && preview(node.data),go:open ? ()=>open(id) : undefined});
      }
    }
    const visible = items.filter(item=>!filter || item.status===filter);
    return h('section',{className:'mov-st-page'},
      h('div',{className:'mov-st-actions'},h('h2',null,t('stRecords')),
        h('select',{className:'mov-ws-select','aria-label':t('stFilter'),value:filter,onChange:e=>setFilter(e.target.value)},
          h('option',{value:''},t('stType_')),[...new Set<string>(['running','review','failed','completed',...items.map(item=>item.status)])].map(k=>h('option',{key:k,value:k},t('projectLibraryStatus_'+k)))),
        button('stRefresh',refresh)),h('p',null,t('stTaskHint')),
      h('div',{className:'mov-st-metrics'},['running','review','failed','completed'].map(key=>
        h('button',{key,'aria-pressed':filter===key,'data-state':key,onClick:()=>setFilter(filter===key?'':key)},
          t('projectLibraryStatus_'+key),h('strong',null,items.filter(item=>item.status===key).length)))),
      !visible.length && h('div',{className:'mov-st-empty'},t('stNoTasks')),
      visible.map((item,i)=>h('article',{key:i,className:'mov-st-task'},item.media,
        h('div',null,h('strong',null,item.name),h('p',null,t('projectLibraryStatus_'+item.status),' ',item.detail)),
        item.go && button('stView',item.go))));
  }
  return {Boards,Assets,Tasks};
}

export function canvasRecords(rows:any[]) {
  return rows.flatMap(row=>{
    try { return supportsProjectCanvas(row) && hasCanvas(row.id) ? [{id:row.id,project:loadCanvas(row.id)}] : []; }
    catch { return []; }
  });
}
