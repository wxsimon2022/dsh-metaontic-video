export function estimatedVideoWait(duration) {
    const seconds = Number(duration);
    // 5 秒视频约 120 秒，15 秒视频约 150 秒；其他时长按同一斜率估算。
    return Number.isFinite(seconds) && seconds > 0 ? 105 + seconds * 3 : 180;
}
/** 参考进度：按预估耗时平滑推进，最高停在 96%，不冒充上游完成度。 */
export function estimatedVideoProgress(elapsed, duration) {
    const seconds = Math.max(0, Number(elapsed) || 0);
    const wait = estimatedVideoWait(duration);
    return Math.min(96, Math.max(4, Math.floor(seconds / wait * 100)));
}
/** Read active video calls from the current session, including nested dispatch calls. */
export function activeVideoCalls(chat, unavailable=new Set<string>()) {
    const calls: Array<{block:any;toolName:string;callId:string}> = [];
    const seen = new Set();
    function visit(block) {
        if (!block || typeof block !== 'object')
            return;
        const done = 'kind' in block;
        const name = done ? block.call?.name : block.name;
        const id=block.callId ?? block.call?.callId ?? block.call?.id;
        if (id && (done || !['video_generate','video_extend'].includes(name))) unavailable.add(id);
        if (!done && ['video_generate', 'video_extend'].includes(name)
            && block.callId && !seen.has(block.callId)) {
            seen.add(block.callId);
            calls.push({ block, toolName: name, callId: block.callId });
        }
        for (const child of block.subCalls?.values?.() ?? [])
            visit(child);
    }
    // Presentation order excludes hidden/grouped nodes while their requests can still run.
    const nodes = chat?.nodes?.values?.()
        ?? (chat?.order || []).map((key) => chat.nodes?.get?.(key) ?? chat.nodes?.[key]);
    for (const node of nodes) {
        if (node?.kind === 'tool-call')
            visit(node.data?.root ?? node.data?.block ?? node.data);
    }
    return calls;
}
// Keep the public callId -> start time snapshot compatible with older workbenches.
type Step = {index:number;total:number;seconds:number};
const activeSteps = new WeakMap<Map<string,number>,Map<string,Step>>();
const activeNames = new WeakMap<Map<string,number>,Map<string,string>>();
const running = (block:any) => block && !('kind' in block) && ['start','running'].includes(block.phase);

export function videoExecutionSource(eventSource, sessionId?:string, request=globalThis.fetch) {
    // One poll per mounted session, only between a video call and its result.
    // A call (including pending approval) never proves that generation started.
    const listeners = new Set<()=>void>();
    let unsubscribe, timer, controller:AbortController | undefined;
    let live:any[]=[];
    const pending = new Set<string>();
    const notify=()=>{ previous=undefined; listeners.forEach(fn=>fn()); };
    function stop() {
        clearTimeout(timer); timer=undefined;
        controller?.abort();
        controller=undefined;
        live=[];
        previous=undefined;
    }
    async function poll() {
        if (!pending.size || !listeners.size || controller) return;
        const current=new AbortController();
        controller=current;
        const timeout=setTimeout(()=>current.abort(),4500);
        let records=[];
        try {
            const response=await request.call(globalThis,'/metaontic-video/live-progress',{
                credentials:'same-origin',cache:'no-store',signal:current.signal,
                headers:{'x-metaontic-session':sessionId},
            });
            const rows=response.ok && await response.json();
            if (Array.isArray(rows)) records=rows.filter(r=>pending.has(r?.callId) &&
                ['video_generate','video_extend'].includes(r.toolName) && Number.isFinite(r.startedAt));
        } catch { /* The event stream remains available on older hosts. */ }
        finally { clearTimeout(timeout); }
        if (controller!==current) return;
        controller=undefined;
        timer=setTimeout(poll,2000);
        if (JSON.stringify(records)!==JSON.stringify(live)) { live=records; notify(); }
    }
    function update() {
        const view=eventSource.getSnapshot?.();
        const entries=Array.isArray(view)?view:view?.entries;
        pending.clear();
        for(const entry of entries?.values?.() ?? []) {
            const e=entry?.event ?? entry;
            if(e?.type==='tool/call' && ['video_generate','video_extend'].includes(e.data?.name))
                pending.add(e.data.callId);
            if(e?.type==='tool/result') pending.delete(e.data?.message?.toolCallId ?? e.data?.callId);
            if(e?.type==='turn/end') pending.clear();
        }
        live=live.filter(r=>pending.has(r.callId));
        if (!pending.size) stop();
        else if (!controller && !timer) void poll();
        notify();
    }
    let previous;
    let snapshot = new Map<string,number>();
    return {
        subscribe(listener) {
            if (!eventSource?.subscribe) return () => {};
            if (!sessionId || !request) return eventSource.subscribe(() => { previous=undefined; listener(); });
            listeners.add(listener);
            if (listeners.size===1) {
                unsubscribe=eventSource.subscribe(update);
                update();
            }
            return ()=>{
                listeners.delete(listener);
                if (!listeners.size) { unsubscribe?.(); stop(); }
            };
        },
        getSnapshot() {
            const window = eventSource?.getSnapshot?.();
            if (window && window === previous) return snapshot;
            const next = new Map<string,number>();
            const steps=new Map<string,Step>();
            const names = new Map<string,string>();
            const entries=Array.isArray(window) ? window : window?.entries;
            for (const entry of entries?.values?.() ?? []) {
                const event=entry?.event ?? entry;
                if (event?.type === 'plugin:metaontic-video/execution') {
                    const { callId, phase, toolName, startedAt } = event.data || {};
                    if (typeof callId !== 'string' || !callId) continue;
                    if (phase === 'start') {
                        const time=startedAt ?? event.time;
                        next.set(callId,Number.isFinite(time) ? time : snapshot.get(callId) ?? Date.now());
                        names.delete(callId);
                        steps.delete(callId);
                        const step=event.data?.segment;
                        if(step && [step.index,step.total,step.seconds].every(n=>Number.isSafeInteger(n)&&n>0) && step.index<=step.total)
                            steps.set(callId,{index:step.index,total:step.total,seconds:step.seconds});
                        if (['video_generate','video_extend'].includes(toolName)) names.set(callId,toolName);
                    } else if (phase === 'end') {
                        next.delete(callId);
                        steps.delete(callId);
                        names.delete(callId);
                    }
                } else if (event?.type === 'tool/result') {
                    const id=event.data?.message?.toolCallId ?? event.data?.callId;
                    next.delete(id); steps.delete(id); names.delete(id);
                } else if (event?.type === 'turn/end') {
                    next.clear();
                    steps.clear();
                    names.clear();
                }
            }
            for (const row of live) {
                if(next.has(row.callId)) continue;
                next.set(row.callId,row.startedAt);
                names.set(row.callId,row.toolName);
                if(row.segment) steps.set(row.callId,row.segment);
            }
            previous=window;
            const oldNames=activeNames.get(snapshot);
            if (next.size!==snapshot.size || [...next].some(([id,time])=>
                snapshot.get(id)!==time || JSON.stringify(activeSteps.get(snapshot)?.get(id))!==JSON.stringify(steps.get(id)) || oldNames?.get(id)!==names.get(id))) {
                snapshot=next;
                activeNames.set(snapshot,names);
                activeSteps.set(snapshot,steps);
            }
            return snapshot;
        },
    };
}

export function visibleVideoCalls(chat,executions,projectId?:string) {
    if (!executions?.size) return [];
    const unavailable=new Set<string>();
    const calls=activeVideoCalls(chat,unavailable);
    const visible=calls.filter(call=>!unavailable.has(call.callId) && running(call.block) && executions.has(call.callId) &&
        (projectId===undefined || projectId && call.block.args?.projectId===projectId));
    // Only the session dock can recover hidden calls. A project panel needs a verified project id.
    if (projectId===undefined) {
        for (const [callId,toolName] of activeNames.get(executions) ?? []) {
            if (!unavailable.has(callId) && !calls.some(call=>call.callId===callId))
                visible.push({callId,toolName,block:{callId,name:toolName,phase:'start'}});
        }
    }
    return visible;
}

/** 浏览器端 progress：由入口注入宿主 React 与共享依赖。 */
export function createVideoProgress({ React, h, TOKENS }: any) {
    /** 宿主工具卡片：仅消费实际运行状态，等待动画不代表百分比进度。 */
    function VideoTaskProgress({ block = {}, toolName = 'video_generate', callId, useVideoExecutions, startedAt, step }: {
        block?: any;
        toolName?: string;
        callId?: string;
        useVideoExecutions?: any;
        startedAt?: number;
        step?: Step;
    }) {
        const done = 'kind' in block;
        const executions = useVideoExecutions?.((snapshot) => snapshot);
        const beganAt = startedAt ?? executions?.get(callId);
        const [elapsed, setElapsed] = React.useState(beganAt === undefined ? 0 : Math.max(0, Math.floor((Date.now() - beganAt) / 1000)));
        React.useEffect(() => {
            if (done || !running(block) || beganAt === undefined)
                return;
            const tick = () => setElapsed(Math.max(0, Math.floor((Date.now() - beganAt) / 1000)));
            tick();
            const timer = window.setInterval(tick, 1000);
            return () => window.clearInterval(timer);
        }, [done, block.phase, callId, beganAt]);
        if (done)
            return null;
        if (!['video_generate', 'video_extend'].includes(toolName) || !running(block) || beganAt === undefined)
            return null;
        const status = '正在生成 · 等待结果';
        const duration = step?.seconds ?? block.args?.duration;
        const estimatedWait = estimatedVideoWait(duration);
        const progress = estimatedVideoProgress(elapsed, duration);
        const overdue = elapsed > estimatedWait;
        const waitingDots = '.'.repeat((elapsed % 3) + 1);
        const title = (toolName === 'video_extend' ? '视频续拍' : '视频生成')
            + (step ? ` · 第 ${step.index} / ${step.total} 段` : '');
        return h('div', { className: 'mov-task mov-task-running', 'data-field': 'video-task-progress' }, [
            h('style', { key: 'style' }, `
          @keyframes mov-task-spin { to { transform: rotate(360deg); } }
          @keyframes mov-task-flow { from { background-position:0 0; } to { background-position:32px 0; } }
          @keyframes mov-task-shimmer { from { transform:translateX(-120%); } to { transform:translateX(420%); } }
          @keyframes mov-task-pulse { 0%,100% { opacity:.45; } 50% { opacity:1; } }
          @keyframes mov-task-breath { 0%,100% { border-color:${TOKENS.border}; box-shadow:0 0 0 0 transparent; } 50% { border-color:${TOKENS.primaryFill}; box-shadow:0 0 12px 0 ${TOKENS.primaryFill}; } }
          .mov-task { box-sizing:border-box; min-width:0; width:100%; border:1px solid ${TOKENS.border}; border-radius:10px; padding:10px 12px; color:${TOKENS.text}; margin:6px 0; overflow-wrap:anywhere; }
          .mov-task-running { animation:mov-task-breath 2.4s ease-in-out infinite; }
          .mov-task-head { display:flex; align-items:center; gap:10px; flex-wrap:wrap; font-size:13px; }
          .mov-task-spinner { width:14px; height:14px; border:2px solid ${TOKENS.border}; border-top-color:${TOKENS.primaryFill}; border-radius:50%; animation:mov-task-spin .9s linear infinite; }
          .mov-task-note { font-size:12px; color:${TOKENS.muted}; margin-top:8px; }
          .mov-task-rail { position:relative; margin-top:12px; }
          .mov-task-track { height:7px; border-radius:999px; overflow:hidden; background:${TOKENS.border}; }
          .mov-task-turtle { position:absolute; top:50%; transform:translate(-50%,-50%); background:${TOKENS.primaryFill}; width:10px; height:10px; border-radius:50%; transition:left 1s ease; }
          .mov-task-fill { height:100%; border-radius:999px; background:${TOKENS.primaryFill}; transition:width 1s ease; position:relative; overflow:hidden; }
          .mov-task-active .mov-task-fill { background-image:repeating-linear-gradient(110deg,transparent 0px,transparent 12px,rgba(255,255,255,.22) 12px,rgba(255,255,255,.22) 22px,transparent 22px,transparent 32px); background-size:32px 100%; animation:mov-task-flow 1s linear infinite; }
          .mov-task-active .mov-task-fill::after { content:''; position:absolute; inset:0; width:30%; background:linear-gradient(90deg,transparent,rgba(255,255,255,.6),transparent); animation:mov-task-shimmer 2s linear infinite; }
          .mov-task-live { display:inline-block; width:6px; height:6px; border-radius:50%; background:${TOKENS.primaryFill}; margin-right:6px; animation:mov-task-pulse 1.4s ease-in-out infinite; }
          .mov-task-dots { display:inline-block; width:18px; text-align:left; }
          @media(prefers-reduced-motion:reduce) { .mov-task-spinner, .mov-task-live, .mov-task-active .mov-task-fill, .mov-task-active .mov-task-fill::after { animation:none; } .mov-task-turtle { transition:none; } .mov-task-running { animation:none; } }
        `),
            h('div', { key: 'head', className: 'mov-task-head' }, [
                h('span', { key: 'spinner', className: 'mov-task-spinner', 'aria-hidden': true }),
                h('strong', { key: 'title' }, title),
                h('span', { key: 'status', role: 'status' }, [status, h('span', { key: 'dots', className: 'mov-task-dots', 'aria-hidden': true }, waitingDots)]),
                h('span', { key: 'elapsed', style: { marginLeft: 'auto', fontVariantNumeric: 'tabular-nums' } }, `已等待 ${Math.floor(elapsed / 60)}分${String(elapsed % 60).padStart(2, '0')}秒`),
            ]),
            h('div', { key: 'progress', className: 'mov-task-rail' }, [
                h('div', { key: 'track', className: 'mov-task-track mov-task-active', role: 'progressbar', 'aria-label': '生成参考进度', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': progress, 'aria-valuetext': `参考进度 ${progress}%，实际以上游生成为准` }, h('div', { className: 'mov-task-fill', style: { width: `${progress}%` } })),
                h('span', { key: 'turtle', className: 'mov-task-turtle', style: { left: `clamp(5px, ${progress}%, calc(100% - 5px))` }, 'aria-hidden': true }),
            ]),
            h('div', { key: 'note', className: 'mov-task-note' }, [
                h('span', { key: 'live', className: 'mov-task-live', 'aria-hidden': true }),
                `参考进度 ${progress}% · ${duration ? `${step?"本段":"本次请求"}时长 ${duration} 秒 · ` : ''}${overdue ? '等待已超过参考时间，上游状态仍待确认，不代表生成失败。' : '正在等待上游返回；下载与合并将在生成成功后进行。'}请勿重复提交。`,
            ]),
        ]);
    }
    // Coordinate only views of the same session snapshot. Two concurrent conversations
    // may reuse an id. Unmounting the composer restores the tool card immediately.
    const owners=new WeakMap<object,Map<string,number>>();
    const listeners=new Set<()=>void>();
    const subscribe=(notify:()=>void)=>{listeners.add(notify);return ()=>{listeners.delete(notify);};};
    function InlineVideoProgress(props:any) {
        const executions=props.useVideoExecutions(snapshot=>snapshot);
        const inDock=React.useSyncExternalStore(subscribe,
            ()=>Boolean(executions && owners.get(executions)?.has(props.callId)),()=>false);
        if (inDock || !executions?.has(props.callId)) return null;
        return h(VideoTaskProgress,{block:props.block,toolName:props.toolName,callId:props.callId,
            step:activeSteps.get(executions)?.get(props.callId),startedAt:executions.get(props.callId)});
    }
    function VideoProgressDock({ useChat, useVideoExecutions, projectId = undefined }) {
        const chat = useChat?.((snapshot) => snapshot);
        const executions = useVideoExecutions?.((snapshot) => snapshot);
        const calls = visibleVideoCalls(chat,executions,projectId);
        const ids=JSON.stringify(calls.map(call=>call.callId));
        React.useEffect(()=>{
            if (!calls.length) return;
            const counts=owners.get(executions) ?? new Map<string,number>();
            owners.set(executions,counts);
            for (const {callId} of calls) counts.set(callId,(counts.get(callId) || 0)+1);
            listeners.forEach(fn=>fn());
            return ()=>{
                for (const {callId} of calls) {
                    const n=(counts.get(callId) || 1)-1;
                    if (n) counts.set(callId,n); else counts.delete(callId);
                }
                listeners.forEach(fn=>fn());
            };
        },[executions,ids]);
        if (!calls.length)
            return null;
        return h('div', { 'data-field': 'video-progress-dock', 'aria-live': 'polite',
            style: { boxSizing: 'border-box',
                width: 'calc(100% - var(--dsh-composer-side-clearance, 0px) - var(--dsh-composer-side-clearance, 0px))',
                maxWidth: 'var(--dsh-composer-card-max-width, 100%)', minWidth: 0, margin: '0 auto', flex: 'none' } }, calls.map((call) => h(VideoTaskProgress, { ...call, step:activeSteps.get(executions)?.get(call.callId), startedAt: executions.get(call.callId), key: call.callId })));
    }
    return { videoExecutionSource, VideoTaskProgress, VideoProgressDock, InlineVideoProgress };
}
