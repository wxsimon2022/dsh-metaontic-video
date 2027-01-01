import { api } from './module-test-api.mjs';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';
const source = readFileSync(new URL('../dist/client.js', import.meta.url), 'utf8');
test('video views register immediately when the host declares the tool slot and clean up', () => {
  let entry;
  vm.runInNewContext(source, { window: { __ModuleLoader__: { load(x) { entry = x; } } } });
  const plugin = entry.factory(() => ({ createElement() {} }));
  const registrations = new Map(); const waiting = []; const cleanups = [];
  plugin.apply({
    locale: { bind: () => () => '', register: () => () => {} },
    configForms: { get: () => ({}) },
    uiSession: { provide: () => () => {} },
    effect(fn) { const dispose = fn(); cleanups.push(dispose); return dispose; },
    slots: {
      inject(name, callback) { waiting.push([name, callback]); return () => {}; },
      register(options, component) {
        registrations.set(options.key, component);
        return () => registrations.delete(options.key);
      },
    },
  });
  const disposers = waiting.filter(([name]) => name === 'tool.call.toolview').map(([, install]) => install());
  assert.deepEqual([...registrations.keys()], ['video_generate', 'video_extend', 'video_status', 'video_prepare_image', 'video_project', 'video_estimate', 'video_script']);
  for (const dispose of disposers.reverse()) dispose();
  assert.equal(registrations.size, 0);
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-tool'));
});
test('progress renders only for active video generation and disappears on completion', () => {
  const context = vm.createContext({
    React: { useState: () => [30, () => {}], useRef: () => ({ current: 0 }), useEffect() {} },
    h: (tag, props, ...children) => ({ tag, props, children }), TOKENS: {}, MediaPreview: null,
  });
  Object.assign(context, api.createVideoProgress(context));
  const running = context.VideoTaskProgress({ block: { phase: 'start', name: 'video_generate', args: { duration: 15 } }, callId: 'a', startedAt: 1 });
  assert.match(JSON.stringify(running), /progressbar/);
  assert.match(JSON.stringify(running), /mov-task-active/);
  assert.doesNotMatch(JSON.stringify(running), /max-width:420px/);
  assert.equal(context.VideoTaskProgress({ block: { phase: 'preparing', name: 'video_generate' }, callId: 'a' }), null);
  assert.equal(context.VideoTaskProgress({ block: { phase: 'start', name: 'video_generate' }, callId: 'a' }), null, 'native start is recorded before approval');
  const runningJson = JSON.stringify(running);
  assert.match(runningJson, /aria-valuenow/);
  assert.match(runningJson, /参考进度 20%/);
  assert.match(runningJson, /"width":"20%"/);
  assert.match(runningJson, /mov-task-turtle/);
  assert.match(runningJson, /🐢/);
  assert.ok(runningJson.includes('clamp(12px, 20%, calc(100% - 12px))'));
  assert.ok(runningJson.includes('scaleX(-1)'));
  assert.match(runningJson, /下载与合并将在生成成功后进行/);
  assert.match(runningJson, /"className":"mov-task mov-task-running"/, '执行中给卡片加上呼吸灯类');
  assert.match(runningJson, /@keyframes mov-task-breath/, '外边框呼吸灯动画');
  const finished = context.VideoTaskProgress({ block: { kind: 'result', content: [{ type: 'text', text: 'succeeded' }] } });
  assert.equal(finished, null, 'completed results must not display generation progress');
  for (const toolName of ['video_status', 'video_prepare_image', 'video_project']) assert.equal(context.VideoTaskProgress({ toolName, block: { phase: 'start' }, startedAt: 1 }), null);
  assert.match(JSON.stringify(context.VideoTaskProgress({ block: { phase: 'start', name: 'video_generate', args: { duration: 15 } }, callId: 'a', startedAt: 1 })), /mov-task-rail/);
});

test('execution source waits for real execution and clears on settlement or interrupted turns', () => {
  const context = vm.createContext({ Map });
  Object.assign(context, { videoExecutionSource: api.videoExecutionSource });
  let window = { entries: [] };
  const listeners = new Set();
  const source = context.videoExecutionSource({ getSnapshot: () => window, subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); } });
  const append = (type, data = {}, time = 1000) => { window = { entries: [...window.entries, { event: { type, data, time } }] }; for (const fn of listeners) fn(); };
  append('tool/call', { callId: 'a' });
  append('approval/asked', { callId: 'a' });
  assert.equal(source.getSnapshot().size, 0);
  append('approval/decided', { callId: 'a', outcome: 'allowed-once' });
  assert.equal(source.getSnapshot().size, 0, 'approval alone does not imply execution');
  append('plugin:metaontic-video/execution', { callId: 'a', phase: 'start' }, 2000);
  const running = source.getSnapshot();
  assert.equal(running.get('a'), 2000);
  assert.equal(source.getSnapshot(), running, 'snapshot remains stable between events');
  append('approval/asked', { callId: 'another-call' });
  assert.equal(source.getSnapshot(), running, 'unrelated events do not reset timing');
  append('plugin:metaontic-video/execution', { callId: 'a', phase: 'end' }, 3000);
  assert.equal(source.getSnapshot().size, 0);
  append('plugin:metaontic-video/execution', { callId: 'b', phase: 'start' });
  append('turn/end');
  assert.equal(source.getSnapshot().size, 0);
  const otherSession = context.videoExecutionSource({ getSnapshot: () => ({ entries: [] }), subscribe: () => () => {} });
  assert.equal(otherSession.getSnapshot().size, 0);
});

test('execution signals surround only the actual tool body and settle on errors', async () => {
  const signals = [];
  const report = async (exec, phase) => signals.push([exec.callId, phase]);
  const exec = { callId: 'test' };
  const tool = api.withVideoExecution({ execute: async () => { signals.push('body'); return 'ok'; } }, undefined, report);
  assert.equal(signals.length, 0, 'registration and approval do not emit execution');
  assert.equal(await tool.execute({}, exec), 'ok');
  assert.deepEqual(signals, ['body', ['test', 'end']]);
  signals.length = 0;
  const failure = new Error('failed before task creation');
  const failed = api.withVideoExecution({ execute: async () => { throw failure; } }, undefined, report);
  await assert.rejects(failed.execute({}, exec), error => error === failure);
  assert.deepEqual(signals, [['test', 'end']]);
});

test('estimated wait follows video duration and handles missing duration', () => {
  const context = vm.createContext({});
  Object.assign(context, {estimatedVideoWait: api.estimatedVideoWait});
  for (const [duration, wait] of [[5, 120], [10, 135], [15, 150], [30, 195]]) {
    assert.equal(context.estimatedVideoWait(duration), wait);

  }
  for (const duration of [undefined, '', 0, -1, 'bad', Infinity]) {
    assert.equal(context.estimatedVideoWait(duration), 180);
  }
  assert.equal(context.estimatedVideoWait('5'), 120);
});

test('outside progress tracks active nested calls without relying on expanded tool cards', () => {
  const context = vm.createContext({ Set });
  Object.assign(context, { activeVideoCalls: api.activeVideoCalls });
  const running = { callId: 'video-1', name: 'video_generate', args: { duration: 15 }, subCalls: [] };
  const root = { callId: 'dispatch', name: 'parallel', subCalls: [running] };
  const chat = { order: ['tool'], nodes: new Map([['tool', { kind: 'tool-call', data: { root } }]]) };
  assert.equal(context.activeVideoCalls(chat)[0].callId, 'video-1');
  chat.order = [];
  assert.equal(context.activeVideoCalls(chat)[0].callId, 'video-1', 'hidden running nodes remain tracked');
  root.subCalls = [{ kind: 'result', callId: 'video-1', call: running, subCalls: [] }];
  assert.equal(context.activeVideoCalls(chat).length, 0);
  assert.equal(context.activeVideoCalls(undefined).length, 0);
  const otherSession = { order: [], nodes: new Map() };
  assert.equal(context.activeVideoCalls(otherSession).length, 0);
});

test('outside progress dock is visible only while the current session has active video calls', () => {
  const context = vm.createContext({
    Set,
    h: (tag, props, ...children) => ({ tag, props, children }),
    VideoTaskProgress() {},
  });
  Object.assign(context, api.createVideoProgress({ ...context, React: {useEffect() {}}, TOKENS: {} }));
  const running = { phase: 'start', callId: 'video-2', name: 'video_extend', subCalls: [] };
  const chat = { order: ['tool'], nodes: new Map([['tool', { kind: 'tool-call', data: { root: running } }]]) };
  const hooks = { useChat: selector => selector(chat), useVideoExecutions: selector => selector(new Map([['video-2', 1234]])) };
  const dock = context.VideoProgressDock(hooks);
  assert.equal(dock.props['data-field'], 'video-progress-dock');
  assert.equal(dock.props.style.maxWidth, 'var(--dsh-composer-card-max-width, 100%)');
  assert.match(dock.props.style.width, /--dsh-composer-side-clearance/);
  assert.equal(dock.props.style.margin, '0 auto');
  assert.equal(dock.children[0][0].props.callId, 'video-2');
  assert.equal(dock.children[0][0].props.startedAt, 1234);
  assert.equal(context.VideoProgressDock({ ...hooks, useVideoExecutions: selector => selector(new Map()) }), null, 'call/start before approval does not show progress');
  running.phase = 'preparing';
  assert.equal(context.VideoProgressDock(hooks), null, 'streamed arguments never show progress');
  assert.equal(context.VideoProgressDock({ useChat: selector => selector(undefined) }), null);
});

 test('generation signals stop before delivery and always clear on failure', async () => {
  const signals = [];
  const report = async (_exec, phase) => signals.push(phase);
  await api.withGenerationProgress({}, async () => signals.push('generation'), report);
  signals.push('download', 'merge');
  assert.deepEqual(signals, ['start', 'generation', 'end', 'download', 'merge']);
  signals.length = 0;
  await assert.rejects(api.withGenerationProgress({}, async () => { throw Error('stopped'); }, report));
  assert.deepEqual(signals, ['start', 'end']);
 });

test('脚本审核与费用试算走插件摘要卡片，不再落到宿主默认卡片（JSON 代码块）', () => {
  const h = (tag, props, children) => ({ tag, props: props || {}, children: Array.isArray(children) ? children : children === undefined ? [] : [children] });
  const MediaPreview = () => {}; const VideoTaskProgress = () => {};
  const { ToolResultView } = api.createToolResultView({ h, MediaPreview, VideoTaskProgress });
  const walk = (node, visit) => { if (!node || typeof node !== 'object') return; visit(node); for (const child of node.children || []) walk(child, visit); };
  const texts = (tree) => { const out = []; walk(tree, (node) => { for (const child of node.children || []) if (typeof child === 'string') out.push(child); }); return out; };

  // 审核等待中：卡片标题 + 动作说明，不显示 JSON。
  const waiting = ToolResultView({ toolName: 'video_project', block: { phase: 'start', args: { action: 'review', projectId: 'p1' } } });
  assert.equal(waiting.tag, 'div');
  const waitingLabels = texts(waiting).filter((text) => !text.includes('.mov-summary'));
  assert.deepEqual(waitingLabels, ['脚本审核', '进行中', '动作', '脚本审核']);
  // 审核结果：关键字段分行展示，原始返回折叠在 details 里，没有 pre/code 代码块。
  const reviewed = ToolResultView({ toolName: 'video_project', block: { kind: 'result', content: [{ type: 'text', text: JSON.stringify({ projectId: 'p1', status: 'approved', nextAction: '直接调用 video_generate' }) }] } });
  const labels = texts(reviewed).filter((text) => !text.includes('.mov-summary'));
  assert.ok(labels.includes('已通过'), labels.join('|'));
  assert.ok(labels.includes('p1'));
  assert.ok(labels.includes('直接调用 video_generate'));
  assert.ok(labels.includes('查看完整返回'));
  let code = null; walk(reviewed, (node) => { if (['pre', 'code'].includes(node.tag)) code = node.tag; });
  assert.equal(code, null, '不能出现 pre/code 代码块');
  // 费用试算：两个方案金额直接给出。
  const estimate = ToolResultView({ toolName: 'video_estimate', block: { kind: 'result', content: [{ type: 'text', text: JSON.stringify({ duration: 30, ratio: '16:9', resolution: '720p', priceDate: '2026-11-07', official: { cny: 12.5 }, plugin: { cny: 8.75 } }) }] } });
  const estimateLabels = texts(estimate).filter((text) => !text.includes('.mov-summary'));
  for (const expected of ['费用试算', '已试算', '30 秒', '16:9 · 720P', '¥12.5000', '¥8.7500']) assert.ok(estimateLabels.includes(expected), `${expected} -> ${estimateLabels.join('|')}`);
  // 其它工具不受影响。
  assert.equal(ToolResultView({ toolName: 'video_generate', block: { kind: 'result' } }).tag, MediaPreview);
  assert.equal(ToolResultView({ toolName: 'video_status', block: { phase: 'start' } }), null);
  // 非法 JSON 时退回原文，不猜结论。
  const broken = ToolResultView({ toolName: 'video_project', block: { kind: 'result', content: [{ type: 'text', text: 'not json' }] } });
  assert.ok(texts(broken).some((text) => text.trim() === 'not json'));
});

test('completed tool results keep media while the composer dock owns active progress', () => {
 const h=(tag,props)=>({tag,props});
 const MediaPreview=()=>{};
 const {ToolResultView}=api.createToolResultView({h,MediaPreview});
 for(const toolName of ['video_generate','video_extend','video_status','video_prepare_image']) {
  const result=ToolResultView({toolName,block:{kind:'result'}});
  assert.equal(result.tag,MediaPreview);
  const running=ToolResultView({toolName,block:{phase:'start'}});
  assert.equal(running,null);
 }
});

test('产品建议仅在视频成功后出现，排除分段审核、待交付、失败与生成中', () => {
  const h = (type, props, ...children) => ({ type, props, children });
  const { ToolResultView } = api.createToolResultView({ h, MediaPreview:'preview', suggestion:()=> 'product-suggestion' });
  const render = (overrides) => JSON.stringify(ToolResultView({
    toolName:'video_generate',
    block:{kind:'result', content:[{type:'text',text:JSON.stringify({status:'succeeded',videoPath:'final.mp4',...overrides})}]},
  }));
  assert.match(render({}), /product-suggestion/);
  for (const state of [{paused:true},{partial:true},{deliveryError:'offline'},{status:'failed'},{pendingTaskId:'a'}]) {
    assert.doesNotMatch(render(state), /product-suggestion/);
  }
});

test('中文结果使用实际媒体元数据，区分续查、下载、审片与提交不明，保留播放器',()=>{
  const tool=api.withMediaPreview({name:'video_generate',output:{}});
  const h=(tag,props,children)=>({tag,props,children});
  const {ToolResultView}=api.createToolResultView({h,MediaPreview:'player'});
  for(const [value,expected] of [
    [{status:'timeout',pendingTaskId:'id'},'等待原任务'],
    [{status:'succeeded',ffmpegMissing:true},'待恢复交付'],
    [{status:'submission_unknown'},'提交待核实'],
    [{paused:true,remainingSeconds:15,segments:[{status:'succeeded',index:1,localPath:'/part.mp4'}]},'待审片'],
  ]){
    const meta=tool.output.presentationMeta({},{...value,resumeDir:'/private/path'});
    const node=ToolResultView({toolName:tool.name,block:{kind:'result',meta,content:[{type:'text',text:'任务返回中文正文。'}]}});
    assert.equal(node.children[0].tag,'player');
    const guide=JSON.stringify(node.children[1]);
    assert.ok(guide.includes(expected));
    assert.doesNotMatch(guide,/private|参考进度/);
    if(value.paused)assert.match(guide,/剩余片长.*15 秒/);
  }
});

test('项目卡按制作阶段展示，审核通过不能推断交付成功',()=>{
  const summary=production=>api.toolSummary('video_project',{kind:'result',content:[{type:'text',
    text:JSON.stringify({status:'approved',planning:{steps:[{},{}]},production})}]});
  const review=summary({phase:'segment_review',segment:{completed:1,remaining:12}});
  assert.equal(review.stateLabel,'待审片');
  assert.deepEqual(review.rows.slice(0,2),[['已生成','1 / 2 段'],['剩余片长','12 秒']]);
  assert.equal(summary({phase:'segment_approved'}).stateLabel,'本段已通过');
  assert.equal(summary({phase:'approved'}).stateLabel,'脚本已通过');
  assert.equal(summary({phase:'other'}).stateLabel,'进度待核实');
  assert.equal(summary({phase:'complete'}).stateLabel,'已完成');
});

test('脚本卡仅投影摘要、时长与检查统计，原稿保留在原有正文',()=>{
  const value={script:'用户原稿',direction:{mode:'quick'},totalSeconds:15,qualityCheck:{segments:1,shots:3,totalWarnings:2}};
  const meta=api.scriptTool({}).output.presentationMeta({},value);
  assert.doesNotMatch(JSON.stringify(meta),/用户原稿/);
  const summary=api.toolSummary('video_script',{kind:'result',meta,content:[{type:'text',text:value.script}]});
  assert.equal(summary.title,'视频脚本');
  assert.equal(summary.raw,value.script);
  assert.match(JSON.stringify(summary.rows),/3 镜.*2 条建议/);
});

test('分组任务隐藏时仍显示本段时长和序号，旧事件不得沿用上次段号',()=>{
  const events=[];
  const source=api.videoExecutionSource({getSnapshot:()=>events.slice()});
  const React={useState:v=>[v,()=>{}],useEffect(){}};
  const h=(tag,props,children)=>({tag,props,children});
  const {VideoTaskProgress,VideoProgressDock}=api.createVideoProgress({React,h,TOKENS:{}});
  const display=segment=>{
    events.push({type:'plugin:metaontic-video/execution',data:{callId:'a',toolName:'video_generate',phase:'start',startedAt:100,segment}});
    const dock=VideoProgressDock({useVideoExecutions:f=>f(source.getSnapshot())});
    return JSON.stringify(VideoTaskProgress(dock.children[0].props));
  };
  assert.match(display({index:2,total:3,seconds:10}),/第 2 \/ 3 段.*本段时长 10 秒/);
  assert.doesNotMatch(display({index:4,total:3,seconds:10}),/本段时长/);
  assert.doesNotMatch(display(undefined),/本段时长/);
});

test('卡片展示拍摄建议，隐藏内部写作深度',()=>{
  const direction=api.dialogueMode('民勤城市宣传片',60);
  const value={script:'原稿',direction,totalSeconds:60,qualityCheck:{segments:4,shots:8,totalWarnings:0}};
  const meta=api.scriptTool({}).output.presentationMeta({},value);
  const script=api.toolSummary('video_script',{kind:'result',meta,content:[{type:'text',text:value.script}]});
  const project=api.toolSummary('video_project',{kind:'result',content:[{type:'text',text:JSON.stringify({status:'prepared',direction})}]});
  assert.equal(script.title,'视频脚本');
  assert.deepEqual(project.rows.find(row=>row[0]==='拍摄建议'),['拍摄建议',direction.reason]);
  assert.ok(!project.rows.some(row=>row[0]==='创作模式'));
});
