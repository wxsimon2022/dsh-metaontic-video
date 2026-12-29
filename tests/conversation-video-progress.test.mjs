import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { createVideoProgress, videoExecutionSource, visibleVideoCalls } from '../src/businesses/video-generation/client/progress.ts';
import { withGenerationProgress } from '../src/businesses/video-generation/workflow/execution.ts';

const hooks=registerHooks({resolve(specifier,context,next) {
  return next(context.parentURL?.includes('/businesses/') && specifier.endsWith('/result-state.js')
    ? specifier.replace(/\.js$/,'.ts') : specifier,context);
}});
after(()=>hooks.deregister());
const {createToolResultView}=await import('../src/businesses/video-generation/client/tool-result.ts');

const event=(callId,phase='start',toolName='video_generate')=>({
  event:{type:'plugin:metaontic-video/execution',data:{callId,phase,toolName},time:1234},
});
const chat=(...blocks)=>({nodes:new Map(blocks.map((root,i)=>[i,{kind:'tool-call',data:{root}}]))});
const block={callId:'a',name:'video_generate',phase:'start',args:{projectId:'p'}};

test('dock recovers grouped generation only with a real execution, respects project and terminal state',()=>{
  const events={entries:[event('a'),event('b','start','video_extend'),event('x','start','video_status')]};
  let tick;
  const source=videoExecutionSource({getSnapshot:()=>events,subscribe:fn=>{tick=fn;return ()=>{};}});
  source.subscribe(()=>{});
  const live=source.getSnapshot();
  assert.equal(live,source.getSnapshot());
  assert.deepEqual(visibleVideoCalls(chat(),live).map(c=>c.callId),['a','b']);
  assert.equal(visibleVideoCalls(chat(),live,'p').length,0);
  assert.equal(visibleVideoCalls(chat({name:'dispatch',subCalls:[block]}),live,'p').length,1);
  assert.equal(visibleVideoCalls(chat(block),live,'other').length,0);
  assert.equal(visibleVideoCalls(chat({...block,phase:'approval'}),live).length,1);
  assert.equal(visibleVideoCalls(chat({kind:'result',call:block}),live).some(c=>c.callId==='a'),false);
  events.entries.push(event('a','end'));
  tick();
  assert.deepEqual(visibleVideoCalls(chat(block),source.getSnapshot()).map(c=>c.callId),['b']);
  events.entries.push({event:{type:'turn/end'}});
  tick();
  assert.equal(source.getSnapshot().size,0);
});

test('legacy events match running nested calls, never approval, image, status or completed calls',()=>{
  const live=new Map([['a',1234]]);
  assert.equal(visibleVideoCalls(chat(),live).length,0);
  for(const name of ['video_status','video_prepare_image','video_project'])
    assert.deepEqual(visibleVideoCalls(chat({...block,name}),live),[]);
  assert.equal(visibleVideoCalls(chat({name:'dispatch',subCalls:[{...block,phase:'running'}]}),live).length,1);
  assert.deepEqual(visibleVideoCalls(chat(block),new Map()),[]);
  assert.deepEqual(visibleVideoCalls(chat({...block,phase:'approval'}),live),[]);
});

test('tool card takes over when composer unmounts without duplicating progress',()=>{
  const effects=[];
  const React={
    useEffect:fn=>effects.push(fn()),useSyncExternalStore:(_,read)=>read(),
    useState:v=>[v,()=>{}],
  };
  const h=(type,props,children)=>({type,props,children});
  const {InlineVideoProgress,VideoProgressDock,VideoTaskProgress}=createVideoProgress({React,h,TOKENS:{}});
  const {ToolResultView}=createToolResultView({h,InlineVideoProgress,MediaPreview:'media'});
  const live=new Map([['a',Date.now()]]);
  const props={block,toolName:block.name,useChat:fn=>fn(chat(block)),useVideoExecutions:fn=>fn(live)};
  const inline=ToolResultView(props);
  assert.equal(inline.type,InlineVideoProgress);
  assert.equal(InlineVideoProgress(inline.props).type,VideoTaskProgress);
  assert.equal(VideoProgressDock(props).props['data-field'],'video-progress-dock');
  assert.equal(InlineVideoProgress(inline.props),null);
  effects.pop()();
  assert.equal(InlineVideoProgress(inline.props).props.startedAt,live.get('a'));
  assert.equal(ToolResultView({...props,toolName:'video_status'}),null);
  assert.equal(ToolResultView({...props,block:{kind:'result',content:[]}}).type,'media');
  live.clear();
  assert.equal(InlineVideoProgress(inline.props),null);
});

test('progress closes after cancellation and failure without resubmitting',async()=>{
  for(const state of ['success','failed','cancelled']){
    const phases=[];
    const op=withGenerationProgress({callId:'a'},async()=>{
      phases.push('submit');
      if(state!=='success') throw Error(state);
    },async(_,phase)=>phases.push(phase));
    if(state==='success') await op;
    else await assert.rejects(op,new RegExp(state));
    assert.deepEqual(phases,['start','submit','end']);
  }
});

test('a remounted progress card keeps elapsed time and only shows estimated progress',()=>{
  const React={useState:value=>[value,()=>{}],useEffect:()=>{}};
  const h=(type,props,children)=>({type,props,children});
  const {VideoTaskProgress}=createVideoProgress({React,h,TOKENS:{}});
  const props={block,callId:'a',startedAt:Date.now()-240000,toolName:'video_extend'};
  const card=VideoTaskProgress(props);
  assert.equal(card.props['data-field'],'video-task-progress');
  const track=card.children.find(x=>x.props.key==='progress').children[0];
  assert.equal(track.props.role,'progressbar');
  assert.equal(track.props['aria-valuenow'],96);
  assert.match(track.props['aria-valuetext'],/参考进度/);
  assert.equal(VideoTaskProgress({...props,toolName:'video_status'}),null);
  assert.equal(VideoTaskProgress({...props,startedAt:undefined}),null);
  assert.equal(VideoTaskProgress({...props,block:{kind:'result'}}),null);
});

test('无插件事件时仅显示本会话实际生成，工具返回立即清除', async () => {
  const {createLiveProgress,withVideoExecution}=await import('../src/businesses/video-generation/workflow/execution.ts');
  const live=createLiveProgress();
  function read(id) {
    let result;
    live.handler({method:'GET',headers:{'x-metaontic-session':id}},{
      setHeader(){},end(body){result=JSON.parse(body);}
    });
    return result;
  }
  let update;
  const entries=[{type:'tool/call',data:{name:'video_generate',callId:'a'}}];
  const store=videoExecutionSource({getSnapshot:()=>entries,subscribe(fn){update=fn;return ()=>{};}},'s',
    async (_,opts)=>({ok:true,json:()=>read(opts.headers['x-metaontic-session'])}));
  const exec={agent:{session:{id:'s'}},callId:'a',videoStep:{index:1,total:7,seconds:15},prompt:'secret'};
  const tool=withVideoExecution({name:'video_generate',execute(_,context){
    assert.deepEqual(read('s'),[]);
    return withGenerationProgress(context,async()=>{
      assert.deepEqual(read('other'),[]);
      assert.deepEqual(Object.keys(read('s')[0]).sort(),['callId','segment','startedAt','toolName']);
      const stop=store.subscribe(()=>{});
      try {
        await new Promise(resolve=>setImmediate(resolve));
        assert.ok(store.getSnapshot().has('a'));
        entries.push({type:'tool/result',data:{message:{toolCallId:'a'}}});
        update();
        assert.equal(store.getSnapshot().size,0);
      } finally {stop();}
    });
  }},undefined,undefined,live.update);
  await tool.execute({},exec);
  assert.deepEqual(read('s'),[]);
});
