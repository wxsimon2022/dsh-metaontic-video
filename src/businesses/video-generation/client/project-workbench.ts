import type { Dispatch, SetStateAction } from 'react';
import { WORKBENCH_THEME, workbenchIcon } from './workbench-theme.js';
import { localMediaUrl } from './media-preview.js';
import { appendAssetDraft } from './asset-actions.js';

import { collectProjectWorkbench, projectFromRecords, workbenchSteps } from './workbench-projection.js';
import { renderWorkbenchMarkdown } from './workbench-markdown.js';
import { STYLE } from './workbench-detail-style.js';
import { WORKBENCH_READ_PATH } from '../../../shared/constants/workbench.js';

export function workbenchConversationMessages(chat: any) {
  const ordered = Array.isArray(chat?.order) ? chat.order.map((key: any) => chat.nodes?.get?.(key)).filter(Boolean)
    : [...(chat?.nodes?.values?.() || [])];
  return ordered.flatMap((node: any, index: number) => {
    const role = node?.kind === 'user' || node?.kind === 'steering' ? 'user'
      : node?.kind === 'assistant-step' ? 'assistant' : '';
    if (!role) return [];
    const data = node.data || {};
    const blocks = role === 'user' ? data.content : data.blocks;
    const text = (Array.isArray(blocks) ? blocks : []).filter((block: any) =>
      block?.type === 'text' || block?.kind === 'text').map((block: any) =>
        typeof block.text === 'string' ? block.text : typeof block.value === 'string' ? block.value : '').join('');
    return text.trim() ? [{ id:node.key || data.id || `${role}:${index}`, role, text:text.trim() }] : [];
  });
}

type SavedFeedback = { sessionId: string; projectId: string; artifactId: string; note: string };

export function createProjectWorkbench({ React, h, t, MediaPreview, VideoProgressDock, suggestion }: any) {
  function Workbench({ sessionId, useChat, useInput, useSession, inputActions, modelDirectory, loadEarlier, useVideoExecutions, previewTitle, updatedAt, savedProject, openConversation, refreshFailed }: any) {
    const chat = useChat(snapshot => snapshot);
    const draft = useInput?.(snapshot => snapshot?.draft) || '';
    const phase = useInput?.(snapshot => snapshot?.phase);
    const modelState = React.useSyncExternalStore(
      modelDirectory?.store?.subscribe ? listener => modelDirectory.store.subscribe(listener) : () => () => {},
      () => modelDirectory?.store?.getSnapshot?.() || null, () => null,
    );
    const hasMore = useSession?.(snapshot => snapshot?.hasMore);
    const [loading, setLoading] = React.useState(false);
    const [error, setError] = React.useState(false);
    const [selected, setSelected] = React.useState('');
    const [tab, setTab] = React.useState('overview');
    const [revisionNote, setRevisionNote] = React.useState('');
    const [script, setScript] = React.useState('');
    const [scriptState,setScriptState] = React.useState('idle');
    const [scriptAttempt,retryScript] = React.useState(0);
    const [feedback, setFeedback] = React.useState('');
    const [feedbackText, setFeedbackText] = React.useState('');
    const [feedbackChoice, setFeedbackChoice] = React.useState('needs_changes');
    const [feedbackArtifact, setFeedbackArtifact] = React.useState('');
    const [savedFeedback, setSavedFeedback]: [SavedFeedback | null, Dispatch<SetStateAction<SavedFeedback | null>>] = React.useState(null);
    const [savingFeedback, setSavingFeedback] = React.useState(false);
    const feedbackInFlight = React.useRef(false);
    const [selectedShotId, selectShotId] = React.useState('');
    const [inspectorChoice, setInspectorChoice] = React.useState(null);
    const [wide, setWide] = React.useState(false);
    const studioRef = React.useRef(null);
    const [shotLimit, setShotLimit] = React.useState(12);
    const { film, production, video, previews, shots, assets } = React.useMemo(() => savedProject ? projectFromRecords(savedProject, chat) : collectProjectWorkbench(chat), [savedProject, chat]);
    const nativeInput = typeof inputActions?.setDraft === 'function' && typeof openConversation === 'function';
    const modelOptions = (modelState?.groups || []).flatMap((group: any) => (group.models || []).map((model: any) => ({
      provider:group.id, providerName:group.name, model,
    })));
    const selectedModelIndex = modelOptions.findIndex((item: any) => item.provider === modelState?.current?.provider && item.model.id === modelState?.current?.model);
    const chooseConversationModel = async event => {
      const selectedOption = modelOptions[Number(event.target.value)];
      if (!selectedOption || !modelDirectory) return;
      try {
        const result = await modelDirectory.select({ provider:selectedOption.provider, model:selectedOption.model.id,
          ...(selectedOption.model.reasoning?.defaultEffort ? { reasoningEffort:selectedOption.model.reasoning.defaultEffort } : {}) });
        if (!result?.ok) setFeedback(t('workbenchModelChangeFailed'));
        else setFeedback(t('workbenchModelChanged'));
      } catch { setFeedback(t('workbenchModelChangeFailed')); }
    };
    const canWrite = !refreshFailed && nativeInput && !['adjudicating', 'submitting', 'sending'].includes(phase);
    const messages = React.useMemo(() => workbenchConversationMessages(chat), [chat]);
    React.useEffect(() => {
      const target = studioRef.current;
      if (!target || typeof ResizeObserver !== 'function') return;
      const observer = new ResizeObserver(entries => setWide(entries[0].contentRect.width > 1040));
      observer.observe(target);
      return () => observer.disconnect();
    }, []);
    const selectedStage = film?.artifacts.find(item => item.stage === selected) ||
      film?.artifacts.find(item => item.stage === 'script') || film?.artifacts[0];
    const stage = (value: string) => t('workbenchStage_' + value);
    const openDraft = (request: string) => {
      if (!canWrite) return false;
      inputActions.setDraft(appendAssetDraft(draft, request));
      inputActions.persistDraft?.();
      try { openConversation(sessionId); setFeedback(t('workbenchDraftReady')); }
      catch { setFeedback(t('workbenchOpenConversationFailed')); }
      return true;
    };
    const action = (label, request) => h('button', { type: 'button', className:'mov-wb-button', disabled: !canWrite, onClick: () => openDraft(request) }, t(label));
    const scriptPath = !film ? production?.scriptPath : '';
    React.useEffect(() => {
      setScript('');
      const url = localMediaUrl(scriptPath, document.baseURI);
      if (!url) { setScriptState(scriptPath?'failed':'idle'); return; }
      setScriptState('loading');
      const controller = new AbortController();
      fetch(url, { signal: controller.signal }).then(async response => {
        if (!response.ok || !/^(?:text\/|application\/octet-stream)/i.test(response.headers.get('content-type') || '')) throw Error('preview');
        const content = await response.text();
        if (!content.trim()) throw Error('empty');
        if (!controller.signal.aborted) { setScript(content.slice(0,80000)); setScriptState('ready'); }
      }).catch(() => { if (!controller.signal.aborted) setScriptState('failed'); });
      return () => controller.abort();
    }, [scriptPath,scriptAttempt,production?.storyboard]);
    const storyboard = (!film || film.productionId === production?.id) && production?.storyboardPath && localMediaUrl(production.storyboardPath, document.baseURI);
    const resume = video?.resume && ['reference_review', 'task_pending', 'delivery_pending', 'segment_review', 'segment_approved'].includes(video.phase);
    const material = selectedStage ? previews[selectedStage.stage] : script;
    const copyMaterial = async (text = material) => {
      try { await navigator.clipboard.writeText(text); setFeedback(t('workbenchCopied')); }
      catch { setFeedback(t('workbenchCopyFailed')); }
    };
    const filmActive = film && film.action !== 'stop';
    const revisionTarget = selectedStage ? stage(selectedStage.stage) : t('workbenchStage_script');
    const editId = film?.id || production?.id;
    const existing = previewTitle !== undefined || Boolean(editId || video);
    const hasContent = Boolean(film || production || video);
    const title = film?.title || previewTitle || t(production ? 'workbenchProduction' : video ? 'workbenchVideo' : 'workbenchTitle');
    const timestamp = new Date(updatedAt);
    const steps = workbenchSteps(film, production, video);
    const seconds = film?.seconds || (!film ? production?.seconds : null);
    const type = film?.workType;
    const specs = [type && ['DRAMA', 'COMEDY', 'LIFESTYLE', 'DOCUMENTARY', 'COMMERCIAL', 'PROMOTIONAL'].includes(type) ? t('workbenchType_' + type) : type,
      seconds ? t('workbenchSeconds', { seconds }) : '', film?.ratio].filter(Boolean);
    const productionStatus = !film || film.productionId === production?.id ? production?.status : null;
    const sourceVideo = film ? film.productionId && film.productionId === video?.projectId ? video : null
      : !production || production.id === video?.projectId ? video : null;
    const feedbackMedia = (video?.media || []).filter(item => item.kind === 'video' && item.taskId && (item.localPath || item.url));
    React.useEffect(() => { if (!feedbackMedia.some(item => (item.localPath || item.url) === feedbackArtifact)) setFeedbackArtifact(feedbackMedia[0]?.localPath || feedbackMedia[0]?.url || ''); }, [video]);
    const submitFeedback = async event => {
      event.preventDefault();
      const item = feedbackMedia.find(row => (row.localPath || row.url) === feedbackArtifact);
      if (refreshFailed || !item || !sessionId || !video?.projectId || feedbackInFlight.current) return;
      const submitted = { sessionId, projectId:video.projectId, artifactId:feedbackArtifact, note:feedbackText || feedbackChoice };
      const comment = feedbackText;
      feedbackInFlight.current = true;
      setSavingFeedback(true);
      setSavedFeedback(null);
      try {
        const response = await fetch(new URL(WORKBENCH_READ_PATH, document.baseURI), { method:'POST', headers:{'Content-Type':'application/json'},
          body:JSON.stringify({action:'feedback',sessionId,projectId:video.projectId,videoArtifactId:feedbackArtifact,generationTaskId:item.taskId,
            satisfaction:feedbackChoice,userComment:feedbackText}) });
        if (!response.ok) throw Error('feedback save failed');
        setFeedbackText((current: string) => current === comment ? '' : current);
        setSavedFeedback(submitted);
        setFeedback(t('workbenchFeedbackSaved'));
      } catch { setFeedback(t('workbenchFeedbackFailed')); }
      finally {
        feedbackInFlight.current = false;
        setSavingFeedback(false);
      }
    };
    const feedbackPanel = !refreshFailed && feedbackMedia.length ? h('form',{className:'mov-wb-feedback',onSubmit:submitFeedback},
      h('h3',null,t('workbenchFeedbackTitle')),
      h('label',null,t('workbenchFeedbackVideo'),h('select',{value:feedbackArtifact,onChange:event=>setFeedbackArtifact(event.target.value)},feedbackMedia.map((item,index)=>h('option',{key:item.taskId+':'+index,value:item.localPath||item.url},item.label||t('workbenchVideo'))))),
      h('label',null,t('workbenchFeedbackChoice'),h('select',{value:feedbackChoice,onChange:event=>setFeedbackChoice(event.target.value)},
        ['satisfied','needs_changes','unsatisfied'].map(value=>h('option',{key:value,value},t('workbenchFeedback_'+value))))),
      h('label',null,t('workbenchFeedbackComment'),h('textarea',{value:feedbackText,maxLength:4000,onChange:event=>setFeedbackText(event.target.value),placeholder:t('workbenchFeedbackPlaceholder')})),
      h('button',{type:'submit',className:'mov-wb-button','data-primary':'',disabled:!feedbackArtifact||savingFeedback},t('workbenchFeedbackSubmit')),
      feedback?h('p',{role:'status'},feedback):null,
      canWrite && feedback === t('workbenchFeedbackSaved') && savedFeedback?.sessionId === sessionId &&
        savedFeedback?.projectId === video?.projectId && savedFeedback?.artifactId === feedbackArtifact
        ? action('workbenchFeedbackOptimize',t('workbenchFeedbackOptimizeDraft',{
          projectId:savedFeedback.projectId,artifactId:savedFeedback.artifactId,note:savedFeedback.note,
        })) : null) : null;
    const summary = sourceVideo?.phase ? t('workbenchVideo_' + sourceVideo.phase)
      : productionStatus ? t('workbenchProduction_' + productionStatus)
        : film?.action ? t('workbenchAction_' + film.action) : '';
    const showTabs = existing || hasContent;
    const selectedShot = tab === 'storyboard' ? shots.find(shot => shot.id === selectedShotId) || shots[0] : null;
    const inspectable = Boolean(selectedShot || tab === 'overview' && (film || production || updatedAt > 0)
      || tab === 'script' && selectedStage || tab === 'video' && video);
    const inspectorOpen = inspectable && (inspectorChoice ?? wide);
    const button = (label, onClick, extra = {}) => h('button', { type:'button', className:'mov-wb-button', onClick, ...extra }, t(label));
    const empty = (label, detail) => h('section', { className:'mov-wb-empty' },
      workbenchIcon(h, 'file'), h('h3', null, t(label)), h('p', { className:'mov-wb-muted' }, t(detail)));
    const draftForm = (editing: boolean) => h('form', {
      className:'mov-wb-revise', onSubmit:event => {
        event.preventDefault();
        const note = revisionNote.trim();
        if (!note || !canWrite) return;
        const request = editing && selectedShot && film
          ? t('workbenchShotContextDraft', { id:film.id, shot:selectedShot.id, revision:film.revision, note })
          : editing ? t(film ? 'workbenchReviseFilmDraft' : 'workbenchReviseProductionDraft', { id:editId, target:revisionTarget, note }) : note;
        if (openDraft(request)) setRevisionNote('');
      },
    },
      h('label', { htmlFor:'mov-workbench-note' }, editing ? t('workbenchRevise', { target: tab === 'storyboard' ? stage('shots') : revisionTarget }) : t('panelIdea')),
      h('textarea', { id:'mov-workbench-note', maxLength:editing ? 2000 : 4000, value:revisionNote,
        placeholder:t(editing ? 'workbenchRevisePlaceholder' : 'panelIdeaPlaceholder'), onChange:event => setRevisionNote(event.target.value) }),
      h('button', { type:'submit', className:'mov-wb-button', 'data-primary':'', disabled:!canWrite || !revisionNote.trim() }, t('assetAddToDraft')));
    const segmentAction = video?.phase==='segment_review' && resume
      ? canWrite
        ? action('workbenchReviewSegment', t('workbenchSegmentReviewDraft',{resume:JSON.stringify(video.resume)}))
        : typeof openConversation==='function' && sessionId
          ? button('workbenchOpenConversation',()=>openConversation(sessionId))
          : null
      : null;
    const videoStatus = video ? h('section', null,
      h('h3', null, t('workbenchGeneration')),
      ['task_pending','delivery_pending','submission_unknown','unknown','failed'].includes(video.phase) &&
        h('p',{className:'mov-wb-muted'},t(video.phase==='task_pending'?'wsQuery':video.phase==='delivery_pending'?'wsDelivery':video.phase==='failed'?'wsFailure':'wsVerify')),
      h('div', { className:'mov-wb-meta' },
        h('span', null, t('workbenchVideo_' + video.phase)),
        video.completed > 0 ? h('span', null, t('workbenchCompleted', { count:video.completed })) : null,
        video.remaining > 0 ? h('span', null, t('workbenchRemaining', { seconds:video.remaining })) : null),
      production?.originalPrompt && h('details',null,h('summary',null,t('wsPrompt')),h('p',null,production.originalPrompt)),
      video.phase==='segment_review' ? segmentAction
        : canWrite && resume ? action('workbenchContinueVideo', t('workbenchVideoDraft', { tool:video.tool, resume:JSON.stringify(video.resume) })) : null) : null;
    const billed=production?.billed;
    const money=line=>Number.isFinite(line.cny)?'¥'+line.cny.toFixed(4):Number.isFinite(line.quota)?line.quota+' '+t('wsQuota'):t('wsUnsettled');
    const costs=production && (Number.isFinite(production.estimate) || Array.isArray(billed?.lines)) ?
      h('section',{className:'mov-ws-costs'},
        h('h3',null,t('wsCosts')),
        Number.isFinite(production.estimate) && h('p',null,t('wsEstimate')+' ¥'+production.estimate.toFixed(4)),
        Array.isArray(billed?.lines) && h('details',null,
          h('summary',null,t('wsSubtotal')+' '+money(billed)+(billed.pending?' · '+t('wsUnsettled')+' '+billed.pending:'')),
          h('ul',{className:'mov-wb-rowlist'},billed.lines.map((line,i)=>h('li',{key:i},t('stSegments')+' '+line.index,h('strong',null,money(line)))))),
        h('small',{className:'mov-wb-muted'},t('wsCostScope'))) : null;
    const flow=steps.filter(step=>step.stage!=='video' && (film || ['script','shots'].includes(step.stage)));
    const videoStep=steps.find(step=>step.stage==='video');
    if (videoStep) {
      const phase=sourceVideo?.phase;
      const generated=['complete','generated','delivery_pending'].includes(phase);
      flow.push({...videoStep,tab:'generate',state:generated?'done':videoStep.state});
      flow.push({stage:'delivery',tab:'video',state:phase==='complete'?'done':generated?'current':'waiting'});
    }
    const next=flow.find(s=>s.state==='stale') || flow.find(s=>s.state==='failed') ||
      (sourceVideo && flow.find(s=>['video','delivery'].includes(s.stage) && s.state==='current')) || flow.find(s=>s.state==='current');
    const overview = hasContent ? h('section', null,
      h('h3', null, t('workbenchTab_overview')),
      h('div',{className:'mov-ws-flow'},flow.map(step=>h('button',{type:'button',key:step.stage,
        className:'mov-wb-button','data-state':step.state,'aria-current':step===next?'step':undefined,
        onClick:()=>selectTab(step.tab)},t('workbenchStudio_'+step.tab),h('small',null,t('workbenchStep_'+step.state))))),
      next && h('p',{className:'mov-wb-muted'},t('wsNext')+' '+t('workbenchStudio_'+next.tab)+' · '+t('workbenchStep_'+next.state)),
      costs,
      h('ul', { className:'mov-wb-rowlist' },
        film ? h('li', null, h('span', null, t('workbenchRevision', { revision:film.revision })),
          h('small', null, film.action ? t('workbenchAction_' + film.action) : '', film.stage ? ' · ' + stage(film.stage) : '')) : null,
        production ? h('li', null, h('span', null, t('workbenchProductionShort')), h('small', null, t('workbenchProduction_' + production.status))) : null,
        video ? h('li', null, h('span', null, t('workbenchGeneration')), h('small', null, t('workbenchVideo_' + video.phase))) : null),
      h('div', { className:'mov-wb-actions' },
        segmentAction,
        video && !['segment_review','complete'].includes(video.phase) && button('wsDetails',()=>selectTab('video')),

        (!video || ['complete','generated'].includes(video.phase)) && filmActive && canWrite ? action('workbenchContinue', t('workbenchFilmDraft', { id:film.id })) : null,
        (!video || ['complete','generated'].includes(video.phase)) && canWrite && production ? action('workbenchContinueProduction', t('workbenchProductionDraft', { id:production.id })) : null))
      : existing ? empty('workbenchNoContent', 'workbenchNoContentHint')
      : h('section', { className:'mov-wb-empty' },
        workbenchIcon(h, 'file'), h('h3', null, t('panelNewProject')), h('p', { className:'mov-wb-muted' }, t('workbenchStartHint')),
        canWrite ? draftForm(false) : null);
    const scriptPanel = h('section', null,
      h('header', { className:'mov-wb-cardhead' }, h('h3', null, revisionTarget),
        material ? button('workbenchCopy', () => copyMaterial()) : canWrite && selectedStage
          ? action('workbenchRead', t('workbenchReadDraft', { id:film.id, stage:selectedStage.stage, label:revisionTarget })) : null),
      material ? h('div', { className:'mov-wb-doc' }, ...renderWorkbenchMarkdown(h, material))
        : !selectedStage && scriptState==='failed' ? h('p',{role:'alert'},t('wsScriptFailed'),' ',
          button('panelPreviewRetry',()=>retryScript(n=>n+1)))
        : h('p', { className:'mov-wb-muted' }, t(scriptState==='loading'?'loading':'workbenchMaterialUnavailable')));
    const storyboardPanel = h('section', { className:'mov-wb-storyboard' },
      h('header', { className:'mov-wb-cardhead' },
        h('div', { className:'mov-wb-actions' }, h('h3', null, t('workbenchStage_shots')),
          shots.length ? h('span', { className:'mov-wb-hint' }, t('workbenchShotCount', { count:shots.length })) : null,
          !film && production?.storyboard ? h('span', { className:'mov-wb-hint' }, t('workbenchRevision', { revision:production.storyboard })) : null),
        canWrite && productionStatus === 'approved' && !sourceVideo && action('workbenchStartVideo', t('workbenchProductionDraft', { id:production.id }))),
      storyboard ? h('a', { href:storyboard, target:'_blank', rel:'noopener noreferrer' }, h('img', { src:storyboard, alt:t('workbenchStage_shots'), loading:'lazy' }))
        : !shots.length ? h('p', { className:'mov-wb-muted' }, t('workbenchStoryboardUnavailable')) : null,
      shots.length ? h('ul', { className:'mov-wb-shot-list' }, ...shots.slice(0, shotLimit).map((shot, index) =>
        h('li', { key:shot.id, className:'mov-wb-shot', 'data-selected':selectedShot?.id === shot.id ? '' : undefined },
          h('button', { type:'button', className:'mov-wb-shot-target', onClick:() => { selectShotId(shot.id); setInspectorChoice(true); },
            'aria-pressed':selectedShot?.id === shot.id, 'aria-label':shot.title || t('workbenchShot', { index:index + 1 }) },
            h('span', { className:'mov-wb-shot-media' }, shot.thumbnail
              ? h('img', { src:shot.thumbnail, alt:'', loading:'lazy', referrerPolicy:'no-referrer',
                onError:event => { event.currentTarget.hidden = true; } })
              : workbenchIcon(h, 'video'))),
          h('div', { className:'mov-wb-shot-copy' },
            h('button', { type:'button', className:'mov-wb-shot-target', onClick:() => { selectShotId(shot.id); setInspectorChoice(true); } },
              h('strong', null, t('workbenchShot', { index:index + 1 }), shot.title ? ' · ' + shot.title : '')),
            h('div', { className:'mov-wb-hint' }, [shot.framing, shot.movement, shot.seconds ? t('workbenchSeconds', { seconds:shot.seconds }) : ''].filter(Boolean).join(' · ')),
            shot.description ? h('p', null, shot.description) : null)))) : null,
      shots.length > shotLimit ? button('workbenchMoreShots', () => setShotLimit(shotLimit + 12)) : null);
    const processPanel = h('section', null,
      h('h3', null, t('workbenchTab_process')),
      film?.artifacts.length ? h('ul', { className:'mov-wb-rowlist' }, ...film.artifacts.map(item => h('li', { key:item.stage },
        h('span', null, stage(item.stage), ' · ', h('small', null, t(item.stale ? 'workbenchStale' : item.approved ? 'workbenchApproved' : 'workbenchRevision', { revision:item.revision }))),
        h('button', { type:'button', className:'mov-wb-button', onClick:() => { setSelected(item.stage); setTab('script'); setFeedback(''); } }, t('workbenchView'))))) : null,
      film?.action ? h('p', { className:'mov-wb-muted' }, t('workbenchAction_' + film.action)) : null,
      film?.tasks.length ? h('details', null, h('summary', null, t('workbenchExecutionDetails')),
        h('ul', { className:'mov-wb-rowlist' }, ...film.tasks.map((task, index) => h('li', { key:task.key || index },
          h('span', null, stage(task.stage)), h('small', null, t('workbenchTask_' + task.status), task.error ? ' · ' + task.error : ''))))) : null,
      !film && !production && !video ? h('p', { className:'mov-wb-muted' }, t('workbenchNoContentHint')) : null);
    const panels = {
      overview,
      creative: previews.creative ? h('section', null,
        h('h3', null, stage('creative')),
        h('div', { className:'mov-wb-doc' }, ...renderWorkbenchMarkdown(h, previews.creative)))
        : empty('workbenchStage_creative', 'workbenchMaterialUnavailable'),
      assets: assets.length ? h('section', null, h('h3', null, stage('assets')),
        h('ul', { className:'mov-wb-rowlist' }, ...assets.map(item => h('li', { key:item.group + ':' + item.id },
          h('span', null, item.label), h('small', null, t('workbenchAsset_' + item.group))))))
        : empty('workbenchStage_assets', 'workbenchAssetsUnavailable'),
      script: scriptPanel,
      storyboard: storyboardPanel,
      video: video ? h(React.Fragment, null, videoStatus,
        video.media.length ? h('section', null, h(MediaPreview, { key:video.resume || video.phase, items:video.media, initialLimit:2 }),
          ['complete','generated'].includes(video.phase) && video.media.some(item => item.kind === 'video') ? suggestion?.() : null) : null, feedbackPanel)
        : empty('workbenchNoVideos', 'workbenchNoVideosHint'),
      generate: videoStatus || empty('workbenchGeneration', 'workbenchNoVideosHint'),
      process: processPanel,
    };
    const selectTab = (value: string) => {
      if (value === 'script') setSelected('');
      setTab(value);
      setFeedback('');
      setInspectorChoice(null);
    };
    const links = [
      ['overview', 'home'], ['creative', 'spark'], ['script', 'file'], ['storyboard', 'rail'],
      ['assets', 'image'], ['generate', 'video'], ['video', 'video'], ['process', 'clock'],
    ];
    const nav = (link) => {
      const [key, graphic] = link;
      const progress = steps.find(step => step.tab === (key === 'generate' ? 'video' : key));
      const topStatus = key !== 'video' ? progress?.state : undefined;
      return h('button', { key, type:'button', 'aria-current':tab === key ? 'page' : undefined,
        'aria-label':t('workbenchStudio_' + key), title:t('workbenchStudio_' + key), 'data-state':topStatus,
        onClick:() => selectTab(key) }, workbenchIcon(h, graphic), h('span', null, t('workbenchStudio_' + key)),
        topStatus === 'done' ? workbenchIcon(h, 'check')
          : topStatus && topStatus !== 'waiting' ? h('span', { 'aria-label':t('workbenchStep_' + topStatus), className:'mov-wb-stage-indicator' }) : null);
    };
    const field = (label, value, wideField = false) => value ? h('div', { key:label, className:'mov-wb-inspector-field', 'data-wide':wideField ? '' : undefined },
      h('dt', null, t(label)), h('dd', null, value)) : null;
    const inspector = inspectorOpen ? h('aside', { className:'mov-wb-inspector', 'aria-label':t('workbenchInspector') },
      h('header', { className:'mov-wb-inspector-head' },
        h('h3', null, t(selectedShot ? 'workbenchShotProperties' : 'workbenchInspector')),
        h('button', { type:'button', className:'mov-wb-button mov-wb-inspector-toggle', title:t('workbenchInspectorClose'),
          'aria-label':t('workbenchInspectorClose'), onClick:() => setInspectorChoice(false) }, workbenchIcon(h, 'inspector'))),
      h('section', { className:'mov-wb-inspector-section' },
        h('dl', { className:'mov-wb-inspector-fields' },
          selectedShot ? field('workbenchShotName', selectedShot.title || t('workbenchShot', { index:shots.indexOf(selectedShot) + 1 }), true) : field('workbenchProjectName', title, true),
          field('workbenchDuration', selectedShot?.seconds ? t('workbenchSeconds', { seconds:selectedShot.seconds }) : !selectedShot && seconds ? t('workbenchSeconds', { seconds }) : ''),
          field('workbenchRatio', film?.ratio),
          selectedShot ? field('workbenchFraming', selectedShot.framing) : '',
          selectedShot ? field('workbenchMovement', selectedShot.movement) : '',
          !selectedShot && tab === 'script' && selectedStage ? field('workbenchCurrentRevision', String(selectedStage.revision)) : '',
          !selectedShot && tab === 'video' && video ? field('workbenchGeneration', t('workbenchVideo_' + video.phase), true) : '',
          !selectedShot && updatedAt > 0 && Number.isFinite(timestamp.getTime()) ? field('workbenchLastUpdated', timestamp.toLocaleDateString(), true) : null)),
      selectedShot?.prompt ? h('section', { className:'mov-wb-inspector-section' },
        h('div', { className:'mov-wb-cardhead' }, h('h4', null, t('workbenchVideoPrompt')),
          button('workbenchPromptCopy', () => copyMaterial(selectedShot.prompt))),
        h('p', { className:'mov-wb-inspector-prompt' }, selectedShot.prompt)) : null,
      selectedShot?.thumbnail ? h('section', { className:'mov-wb-inspector-section' },
        h('h4', null, t('workbenchShotMedia')),
        h('span', { className:'mov-wb-shot-media' }, h('img', { src:selectedShot.thumbnail, alt:'', referrerPolicy:'no-referrer' }))) : null,
      selectedShot && canWrite && film ? action('workbenchShotEdit', t('workbenchShotEditDraft', { id:film.id, shot:selectedShot.id, revision:film.revision })) : null) : null;
    const content = h('div', { className:'mov-wb-center' },
      h('header', { className:'mov-wb-center-head' },
        h('h2', null, showTabs ? t('workbenchStudio_' + tab) : title),
        h('div', { className:'mov-wb-actions' },
          sessionId && typeof openConversation === 'function' ? h('button', { type:'button', className:'mov-wb-button', 'data-primary':'',
            onClick:() => openConversation(sessionId) }, t('workbenchOpenConversation')) : null,
          modelDirectory ? h('label', { className:'mov-wb-model-picker' }, [
            h('span', { key:'label' }, t('workbenchConversationModel')),
            h('select', { key:'select', value:selectedModelIndex < 0 ? '' : String(selectedModelIndex),
              disabled:modelState?.status === 'loading' || modelState?.status === 'selecting' || modelOptions.length === 0,
              onChange:chooseConversationModel, 'aria-label':t('workbenchConversationModel') }, [
              selectedModelIndex < 0 ? h('option', { key:'current', value:'' }, modelState?.status === 'loading' ? t('workbenchModelLoading') : t('workbenchModelChoose')) : null,
              ...modelOptions.map((item: any, index: number) => h('option', { key:`${item.provider}:${item.model.id}`, value:String(index) },
                item.providerName ? `${item.providerName} · ${item.model.name}` : item.model.name)),
            ]),
          ]) : null,
          summary ? h('span', { className:'mov-wb-state', 'data-phase':sourceVideo?.phase || '' }, summary) : null,
          inspectable && !inspectorOpen ? h('button', { type:'button', className:'mov-wb-button mov-wb-inspector-toggle',
            title:t('workbenchInspectorOpen'), 'aria-label':t('workbenchInspectorOpen'), onClick:() => setInspectorChoice(true) }, workbenchIcon(h, 'inspector')) : null)),
      refreshFailed && h('p',{role:'alert'},t('projectLibraryError')),
      feedback ? h('p', { role:'status', className:'mov-wb-hint' }, feedback) : null,
      h(VideoProgressDock, { useChat, useVideoExecutions, projectId:savedProject ? production?.id || '' : undefined }),
      h('section', { className:'mov-wb-chat', 'aria-label':t('workbenchChatTitle') },
        h('div', { className:'mov-wb-chat-messages', 'aria-live':'polite' },
          messages.length ? messages.slice(-40).map(message => h('article', { key:message.id, className:'mov-wb-chat-message', 'data-role':message.role },
            h('strong', null, t(message.role === 'user' ? 'workbenchChatYou' : 'workbenchChatDirector')),
            h('div', { className:'mov-wb-chat-body' }, ...renderWorkbenchMarkdown(h, message.text))))
            : h('p', { className:'mov-wb-muted' }, t('workbenchChatWelcome')))),
      h('div', { className:'mov-wb-content' }, panels[tab] || overview),
      hasContent && canWrite && editId && ['overview','creative','script','storyboard','assets'].includes(tab)
        ? h('section', { className:'mov-wb-context' }, draftForm(true)) : null,
      hasMore && loadEarlier ? h('div', { className:'mov-wb-footer' }, button(loading ? 'assetLoading' : 'assetLoadEarlier', async () => {
        setLoading(true); setError(false);
        try { await loadEarlier(); } catch { setError(true); } finally { setLoading(false); }
      }, { disabled:loading })) : null,
      error ? h('p', { role:'alert', className:'mov-wb-hint' }, t('assetLoadError')) : null);
    return h('section', {
      ref:studioRef, className:'mov-workbench mov-wb-theme', 'data-metaontic-workbench':'', 'data-workbench-mode':previewTitle === undefined ? 'conversation' : 'sidebar',
    },
      h('style', null, WORKBENCH_THEME + STYLE),
      showTabs ? h('div', { className:'mov-wb-studio-layout', 'data-inspector':inspectorOpen ? 'on' : 'off' },
        h('aside', { className:'mov-wb-project-rail' },
          h('div', { className:'mov-wb-project-caption' }, h('strong', { title }, title),
            specs.length ? h('small', null, specs.join(' · ')) : null),
          h('nav', { className:'mov-wb-project-nav', 'aria-label':t('workbenchWorkflow') },
            h('div', { className:'mov-wb-section-label' }, t('workbenchWorkflow')),
            ...links.slice(0, 7).map(link => nav(link)),
            h('div', { className:'mov-wb-section-label', 'data-group':'tools' }, t('workbenchStudioTools')),
            nav(links[7]))),
        content, inspector) : content);

  }
  return function ProjectWorkbench(props: any) {
    if (typeof props.useChat !== 'function') return h('p', { role: 'status' }, t('assetUnavailable'));
    return h(Workbench, { ...props, key: props.sessionId });
  };
}
