import { imageActivities } from './image-activities.js';
import { imageUrl } from '../../canvas/image-url.js';
import { assetFailureText } from './asset-failure.js';
import { supportsProjectCanvas, useStudioValue } from './studio-state.js';
import { loadCanvas, hasCanvas } from '../../canvas/canvas-store.js';
import { activities } from '../../canvas/workbench.js';
import { localMediaUrl, remoteMediaUrl } from './media-preview.js';

export function taskPresentation(row:any,t:any) {
  const {phase,completed,total,error} = row.progress || {};
  const uncertain = ['submission_unknown','unknown'].includes(phase);
  const status = uncertain ? 'unknown' : phase==='delivery_pending' || phase==='task_pending' ? 'pending' : row.status || 'unknown';
  const label = ['submission_unknown','unknown','task_pending','delivery_pending','reference_review','segment_review',
    'segment_approved','partial','complete','generated','failed'].includes(phase) ? t('workbenchVideo_'+phase) : '';
  const problem = String(error || '').toUpperCase();
  const tip = uncertain ? 'wsVerify' : phase==='task_pending' ? 'wsQuery' :
    phase==='delivery_pending' || problem.includes('FFMPEG') ? 'wsDelivery' :
    /AUTH|CONFIG_MISSING/.test(problem) ? 'wsAuth' : status==='failed' ? 'wsFailure' : '';
  return {status, action: status==='completed'?'stView':'wsDetails',
    detail:[['complete','failed','unknown','task_pending'].includes(phase)?'':label, Number.isInteger(completed) && total>=completed && total>0 ? t('stSegments')+' '+completed+' / '+total : '',
      /^[A-Z][A-Z0-9_]{1,60}$/.test(problem)?problem:'',tip && t(tip)].filter(Boolean).join(' · ')};
}

export function studioPages({React,h,t}:any) {
  const button = (label,click,primary=false,extra={}) => h('button',{type:'button',className:'mov-wb-button'+(primary?' mov-ws-primary':''),onClick:click,...extra},t(label));
  const url = path => localMediaUrl(path,document.baseURI) || remoteMediaUrl(path);
  function preview(data) {
    const video = data.clips?.[0]?.url || data.exports?.[0]?.localPath;
    const image = data.results?.[0]?.image || data.asset;
    return video ? h('video',{controls:true,preload:'none',src:url(video)}) : image ? h('img',{src:image.runId ? imageUrl(image) : url(image.url),loading:'lazy',alt:''}) : null;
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
  function Assets({works,cwd,add,upload,busy,revision,outputs,canvases,select,openBoard,requestWorkbench}:any) {
    const [tags,tag,failed]=useStudioValue(React,JSON.stringify([cwd,'assetTags']),{});
    const [choices,choose,choiceFailed]=useStudioValue(React,JSON.stringify([cwd,'workChoices']),{});
    const [shown,show]=React.useState({});
    const [comparison,compare]=React.useState({});
    const [notice,notify]=React.useState('');
    const [limit,setLimit]=React.useState(24);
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
        if (!response.ok || !Array.isArray(body.assets)) throw Error(body?.error || 'asset_operation_failed');
        if (!controller.signal.aborted) change(old=>({busy:false,error:'',cursor:body.nextCursor || '',
          items:[...(cursor?old.items:[]),...body.assets.filter(a=>a.localPath && ['image','video'].includes(a.kind))]}));
      } catch (error) { if (!controller.signal.aborted) change(old=>({...old,busy:false,error:assetFailureText(t,error)})); }
    }
    React.useEffect(()=>{
      if (cwd && !works) void load();
      return ()=>control.current?.abort();
    },[cwd,revision]);
    const references = new Map<string,Set<string>>();
    const generated = canvases.flatMap(({id,project})=>project.nodes.flatMap(({id:nodeId,data})=>{
      const link = image => {
        if (!image) return;
        for (const key of [image.assetId,image.runId,image.url].filter(Boolean)) {
          if (!references.has(key)) references.set(key,new Set());
          references.get(key).add(project.name+' · '+(data.title || nodeId));
        }
      };
      link(data.asset);
      link(data.config?.reference);
      data.results?.forEach(result=>{link(result.config?.reference);result.config?.castImages?.forEach(link);});
      data.clips?.forEach(clip=>clip.config?.images?.forEach(input=>link(input.image)));
      data.config?.castImages?.forEach(link);
      data.video?.images?.forEach(input=>link(input.image));
      const source={board:id,origin:project.name,group:JSON.stringify(['node',id,nodeId]),name:project.name+' · '+(data.title||project.name)};
      return [
        ...(data.results||[]).map(r=>({...source,name:r.image.name||project.name,kind:'image',runId:r.image.runId||r.id,
          id:r.image.assetId,url:r.image.url,prompt:r.config?.prompt,generated:true})),
        ...(data.clips||[]).map(r=>({...source,kind:'video',generated:true,url:r.url,runId:r.id,prompt:r.config?.prompt,estimate:r.estimateCny})),
        ...(data.exports||[]).filter(r=>r.localPath).map(r=>({...source,kind:'video',generated:true,localPath:r.localPath,runId:r.id})),
      ];
    }));
    const groups = new Map<string,any[]>();
    for (const item of [...page.items,...outputs,...generated]) {
      const src=item.kind==='image' && item.runId ? imageUrl(item) : url(item.localPath || item.url);
      if (!src || (filter && item.kind!==filter && tags[tagKey(item)]!==filter &&
          !(filter==='finished' && item.kind==='video' && (item.output||item.generated)))) continue;
      if (!String(item.name || item.localPath || '').toLowerCase().includes(search.trim().toLowerCase())) continue;
      const key=works ? JSON.stringify([item.group,item.kind]) : src;
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key).push({...item,src});
    }
    const items=Array.from(groups);
    const renderMedia=item=>item.kind==='video'
      ? h('video',{key:item.src,controls:true,preload:'none',src:item.src})
      : h('img',{key:item.src,src:item.src,alt:item.name||'',loading:'lazy',referrerPolicy:'no-referrer'});
    const reveal=async item=>{
      try {
        await requestWorkbench({action:'reveal',kind:item.projectKind,id:item.projectId,sessionId:item.sessionId,video:item.localPath});
        notify('');
      } catch { notify(t('wsRevealFailed')); }
    };
    return h('section',{className:'mov-st-page'},
      h('div',{className:'mov-st-actions'},h('h2',null,t(works?'stWorks':'stMaterials')),
        h('input',{type:'search',value:search,placeholder:t('stSearch'),className:'mov-ws-select',onChange:e=>setSearch(e.target.value)}),
        h('select',{className:'mov-ws-select','aria-label':t('stFilter'),value:filter,onChange:e=>setFilter(e.target.value)},
          (works?['','image','video']:['', 'image','video','scene','prop','finished']).map(k=>h('option',{key:k,value:k},t('stType_'+k)))),
        h('input',{hidden:true,type:'file',multiple:true,ref:input,accept:'.png,.jpg,.jpeg,.gif,.webp,.mp4,.mov,.webm',
          onChange:e=>{ upload(Array.from(e.target.files)); e.target.value=''; }}),
        !works && button('stUpload',()=>input.current.click(),true,{disabled:busy || !cwd})),
      !cwd && h('p',null,t('workspaceSelect')),
      failed && h('p',{role:'alert'},t('stFailed')),
      page.error && h('p',{role:'alert'},page.error,button('panelPreviewRetry',()=>load())),
      choiceFailed && h('p',{role:'alert'},t('stFailed')),
      notice && h('p',{role:'alert'},notice),
      h('div',{className:'mov-st-cards'},items.slice(0,limit).map(([key,versions])=>{
        const identity=v=>v.runId || v.localPath || v.id;
        const selected=shown[key] || choices[key];
        const item=versions.find(v=>(identity(v)||v.src)===selected) || versions[0];
        const {src}=item;
        const usedBy=[...new Set(versions.flatMap(v=>[v.id,v.runId,v.url,v.localPath].flatMap(id=>[...(references.get(id)||[])])))];
        const others=versions.filter(v=>v.src!==src);
        const other=others.find(v=>v.src===comparison[key]);
        return h('article',{key},
          renderMedia(item),
          h('strong',null,item.name || item.localPath),
          works && versions.length>1 && h('div',{className:'mov-st-actions'},
            h('select',{className:'mov-ws-select','aria-label':t('wsVersion'),value:src,
              onChange:e=>{const v=versions.find(v=>v.src===e.target.value);show({...shown,[key]:identity(v)||v.src});}},
              versions.map((v,i)=>h('option',{key:i,value:v.src},t('wsVersion')+' '+(versions.length-i)+(identity(v) && choices[key]===identity(v)?' ✓':'')))),
            h('select',{className:'mov-ws-select','aria-label':t('wsCompare'),value:other?.src||'',
              onChange:e=>compare({...comparison,[key]:e.target.value})},h('option',{value:''},t('wsCompare')),
              others.map(v=>h('option',{key:v.src,value:v.src},t('wsVersion')+' '+(versions.length-versions.indexOf(v)))))),
          other && renderMedia(other),
          works && identity(item) && button(choices[key]===identity(item)?'wsChosen':'wsChoose',
            ()=>choose(old=>({...old,[key]:old[key]===identity(item)?null:identity(item)})),false,{'aria-pressed':choices[key]===identity(item)}),
          item.prompt && h('details',null,h('summary',null,t('wsPrompt')),h('p',null,item.prompt)),
          Number.isFinite(item.estimate) && h('small',null,t('wsEstimate')+' ¥'+item.estimate.toFixed(4)),
          !works && versions.length>1 && h('small',null,t('wsSame')+' '+versions.length),
          !works && !!usedBy.length && h('small',null,t('wsUsed')+' '+usedBy.join('、')),
          h('footer',null,item.sourceId && button('wsSource',()=>select(item.sourceId)),
            item.board && !openBoard && h('small',null,t('wsSource')+' · '+item.origin),
            item.board && openBoard && button('wsSource',()=>openBoard(item.board)),
            item.projectId && requestWorkbench && button('wsReveal',()=>reveal(item))),
          item.kind==='image' && h('select',{className:'mov-ws-select','aria-label':t('st_category'),value:tags[tagKey(item)]||'',
            onChange:e=>{const value=e.target.value;tag(old=>({...old,[tagKey(item)]:value}));}},
            ['','scene','prop'].map(k=>h('option',{key:k,value:k},t(k?'stType_'+k:'st_category')))),
          h('footer',null,button('stUse',()=>add(item),true),works && h('a',{download:'',href:src,className:'mov-wb-button',target:'_blank',rel:'noreferrer'},t('stDownloadClip')),h('a',{href:src,target:'_blank',rel:'noreferrer',className:'mov-wb-button'},t('stView'))));
      })),
      (busy || page.busy) ? h('p',{role:'status'},t('loading')) : items.length>limit ? button('projectLibraryLoadMore',()=>setLimit(n=>n+24)) : page.cursor ? button('projectLibraryLoadMore',()=>load(page.cursor)) :
        !items.length && !page.error && h('p',{className:'mov-st-empty'},t('stNoAssets')));
  }

  function Tasks({loading,failed,roles,showRoles,rows,canvases,open,select,refresh,
    requestWorkbench,openWorkbenchSession,sessionSnapshot,scope,refreshTick}:any) {
    const [chat,setChat]=React.useState({items:[],partial:false,loading:Boolean(requestWorkbench)});
    const [busy,setBusy]=React.useState('');
    const [notice,setNotice]=React.useState('');
    React.useEffect(()=>{
      if (!requestWorkbench || sessionSnapshot.phase!=='ready') return;
      const controller=new AbortController();
      const sessionIds=JSON.parse(scope).map(([id])=>id);
      requestWorkbench({action:'chatImages',sessionIds},controller.signal).then(result=>{
        if (!Array.isArray(result?.items)) throw Error('Missing image list');
        if (!controller.signal.aborted) setChat({...result,loading:false});
      }).catch(()=>{ if (!controller.signal.aborted) setChat(old=>({...old,partial:true,loading:false})); });
      return ()=>controller.abort();
    },[scope,sessionSnapshot.phase,refreshTick,requestWorkbench]);
    async function restore(item) {
      if (busy) return;
      setBusy(item.key);setNotice('');
      try {
        const {ok}=await requestWorkbench({action:'restoreImage',sessionId:item.sessionId,taskId:item.taskId});
        if (!ok) setNotice(t('stRetrieveFailed'));
        else {
          setNotice(t('stRetrieved'));
          if (filter==='recoverable') choose('completed');
        }
      } catch { setNotice(t('stRetrieveFailed')); }
      finally {setBusy('');refresh();}
    }
    const [filter,setFilter] = React.useState('');
    const [limit, setLimit] = React.useState(24);
    const choose = value => { setFilter(value); setLimit(24); };
    const items:any[] = rows.filter(row=>row.progress || ['review','failed','pending'].includes(row.status) || row.video).map(row=>({
      key:'project:'+row.id, name:row.title || t('panelUntitled'), ...taskPresentation(row,t),
      media:row.video && h('video',{controls:true,preload:'none',src:url(row.video)}), go:()=>select(row.id),
    }));
    const records=chat.items.filter(item=>sessionSnapshot.byId?.[item.sessionId]);
    for (const image of imageActivities(records,roles,canvases,t,document.baseURI)) {
      const session=sessionSnapshot.byId?.[image.sessionId];
      const title=session?.displayTitle || session?.title;
      const date=Date.parse(image.createdAt);
      const detail=[image.detail,Number.isFinite(date) && new Date(date).toLocaleString(),image.taskId].filter(Boolean).join(' · ');
      items.push({...image,detail,name:title ? image.name+' · '+title : image.name,
        media:image.src && h('a',{href:image.src,target:'_blank',rel:'noreferrer',title:t('stView')},
          h('img',{src:image.src,alt:image.name,loading:'lazy'})),
        action:session?'stReturnChat':'stView',
        go:session ? openWorkbenchSession && (()=>openWorkbenchSession(image.sessionId))
          : image.source==='role' ? showRoles : open && (()=>open(image.board))});
    }
    for (const { id,project } of canvases) {
      const nodes = new Map<string,any>(project.nodes.map(node=>[node.id,node]));
      for (const activity of activities(project)) {
        const node = nodes.get(activity.id);
        if (!node.data.videoPending && !node.data.exportRun && !node.data.clips?.length) continue;
        items.push({key:JSON.stringify(['canvas',id,activity.id]),name:t('stCanvasSource')+' · '+project.name+' · '+activity.label, status:activity.state==='complete'?'completed':activity.state,
          detail:activity.detail,media:activity.state==='complete' && preview(node.data),go:open ? ()=>open(id) : undefined});
      }
    }
    const priority = {unknown:0,failed:1,review:2,pending:3,recoverable:3,running:4};
    const visible = items.filter(item=>!filter || item.status===filter)
      .sort((a,b)=>(priority[a.status]??5)-(priority[b.status]??5));
    return h('section',{className:'mov-st-page'},
      h('div',{className:'mov-st-actions'},h('h2',null,t('stRecords')),
        h('select',{className:'mov-ws-select','aria-label':t('stFilter'),value:filter,onChange:e=>choose(e.target.value)},
          h('option',{value:''},t('stType_')),[...new Set<string>(['running','review','failed','completed','recoverable',...items.map(item=>item.status)])].map(k=>h('option',{key:k,value:k},t('projectLibraryStatus_'+k)))),
        button('stRefresh',refresh,false,{disabled:loading})),h('p',null,t('stTaskHint')),
      notice && h('p',{role:'status'},notice),
      (failed || chat.partial) && h('p',{role:'alert'},t(chat.partial?'stHistoryPartial':'projectLibraryError'),button('panelPreviewRetry',refresh)),
      (loading || chat.loading) && !items.length && h('p',{role:'status'},t('loading')),
      h('div',{className:'mov-st-metrics'},['running','pending','recoverable','unknown','review','failed','completed'].map(key=>
        h('button',{key,'aria-pressed':filter===key,'data-state':key,onClick:()=>choose(filter===key?'':key)},
          t('projectLibraryStatus_'+key),h('strong',null,items.filter(item=>item.status===key).length)))),
      !loading && !chat.loading && !failed && !chat.partial && !visible.length && h('div',{className:'mov-st-empty'},t('stNoTasks')),
      visible.slice(0,limit).map(item=>h('article',{key:item.key,className:'mov-st-task'},item.media,
        h('div',null,h('strong',null,item.name),h('p',null,t('projectLibraryStatus_'+item.status),item.detail?' · '+item.detail:'')),
        item.src && h('a',{href:item.src,download:'',className:'mov-wb-button'},t('stDownloadClip')),
        item.sessionId && item.status==='recoverable' && button(busy===item.key?'stRetrieving':'stRetrieve',()=>restore(item),false,{disabled:!!busy}),
        item.go && button(item.action || 'stView',item.go))),
      visible.length>limit && button('projectLibraryLoadMore',()=>setLimit(n=>n+24)));
  }
  return {Boards,Assets,Tasks};
}

export function canvasRecords(rows:any[]) {
  return rows.flatMap(row=>{
    try { return supportsProjectCanvas(row) && hasCanvas(row.id) ? [{id:row.id,project:loadCanvas(row.id)}] : []; }
    catch { return []; }
  });
}
