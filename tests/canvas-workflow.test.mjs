// node --experimental-strip-types --test tests/canvas-workflow.test.mjs
import { registerHooks } from 'node:module';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';

const hooks = registerHooks({
  resolve(specifier,context,next) {
    if (specifier.startsWith('.') && context.parentURL?.includes('/businesses/canvas/')) {
      return next(specifier.replace(/\.js$/,'.ts'),context);
    }
    return next(specifier,context);
  },
});
after(()=>hooks.deregister());
const base = '../src/businesses/canvas/';
const { alignDrag,groupSelection,quickLinks }=await import(base+'interactions.ts');
const { starter, shotsFor, moveShot, scriptFor, generationConfig, arrange } = await import(base+'workflow.ts');
const { replaceImageReference, removeImageLinks, connectionError } = await import(base+'image-connections.ts');
const { restoreGraph } = await import(base+'graph-history.ts');
const { saveCanvas, loadCanvas } = await import(base+'canvas-store.ts');

function example() {
  const blank = {id:'A', name:'demo', nodes:[],edges:[],viewport:{x:0,y:0,zoom:1}};
  const project = starter(blank,'model',{x:0,y:0});
  const [prompt,board,one,two,three] = project.nodes;
  return {blank,project,prompt,board,one,two,three};
}

test('template is offline, fans out to three prompts and snapshots the approved input',()=>{
  const {project,prompt,board,one,two,three} = example();
  assert.equal(project.edges.length,6);
  assert.equal(project.nodes.some(n=>n.data.pending),false);
  const saved = generationConfig(project,one.id);
  prompt.data.text='updated';
  for (const node of [one,two,three]) {
    assert.equal(generationConfig(project,node.id).prompt,'updated\n\n'+node.data.config.prompt);
  }
  assert.ok(!saved.prompt.includes('updated'));
  assert.equal(shotsFor(project,board.id).length,3);
  assert.match(scriptFor('demo',shotsFor(project,board.id)),/总时长 15 秒/);
});

test('text wires and image references can be changed independently',()=>{
  const {project,one,prompt} = example();
  const ref={name:'ref',url:'https://example.invalid/ref'};
  const linked = replaceImageReference(project,one.id,ref,{id:'ref',source:'asset',target:one.id,targetHandle:'reference'});
  const text = linked.edges.find(e=>e.source===prompt.id && e.target===one.id);
  const withoutText = removeImageLinks(linked,[text]);
  assert.equal(generationConfig(withoutText,one.id).reference,ref);
  assert.equal(generationConfig(withoutText,one.id).prompt,one.data.config.prompt);
  const withoutImage = replaceImageReference(linked,one.id);
  assert.equal(generationConfig(withoutImage,one.id).reference,undefined);
  assert.equal(generationConfig(withoutImage,one.id).prompt,generationConfig(project,one.id).prompt);
});

test('rejects incompatible links and cycles, allows a pending shot in a new storyboard',()=>{
  const {project,one,two,prompt,board} = example();
  const check = (source,target,targetHandle)=>connectionError(project,{source:source.id,target:target.id,targetHandle},['model']);
  assert.ok(check(prompt,board,'shot'));
  assert.ok(check(one,two,'prompt'));
  assert.ok(check(one,board,'shot'));
  assert.ok(check(one,one,'reference'));
  project.edges = [];
  assert.equal(check(one,board,'shot'),'');
  assert.ok(check(one,two,'reference'));
  one.data.results=[{image:{url:'one'}}];
  two.data.results=[{image:{url:'two'}}];
  project.edges.push({source:two.id,target:one.id,targetHandle:'reference'});
  assert.match(check(one,two,'reference'),/循环/);
});

test('shot order, duration and notes round trip without leaking signed URLs in script',t=>{
  const {project,one,board} = example();
  one.data.results=[{image:{name:'photo',url:'https://mock.invalid/?token=private'},config:one.data.config}];
  const first = project.edges.find(e=>e.target===board.id);
  first.data={seconds:9,note:'推镜'};
  const moved = moveShot(project,first.id,1);
  const store=new Map();
  const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>store.get(key),setItem:(key,v)=>store.set(key,v)}});
  t.after(()=>{ if (previous) Object.defineProperty(globalThis,'localStorage',previous); else delete globalThis.localStorage; });
  one.selected=board.selected=true;
  saveCanvas(groupSelection(moved,'镜头组'),'A');
  assert.equal(loadCanvas('A').nodes.find(n=>n.id===one.id).data.group.name,'镜头组');
  const shots=shotsFor(loadCanvas('A'),board.id);
  assert.equal(shots[1].id,first.id);
  assert.equal(shots[1].note,'推镜');
  const script=scriptFor('demo',shots);
  assert.match(script,/总时长 19 秒/);
  assert.doesNotMatch(script,/token=private/);
  assert.equal(shotsFor(restoreGraph(moved,moved,project),board.id)[0].id,first.id);
});

test('layout and undo keep live results and later quality edits, and protect running tasks',()=>{
  const {blank,project,one,board} = example();
  const arranged=arrange(project);
  assert.equal(new Set(arranged.nodes.map(n=>JSON.stringify(n.position))).size,5);
  assert.ok(arranged.nodes.find(n=>n.id===board.id).position.x>arranged.nodes.find(n=>n.id===one.id).position.x);
  const live=structuredClone(arranged);
  const data=live.nodes.find(n=>n.id===one.id).data;
  data.config.ratio='3:4';
  data.config.quality='high';
  data.results=[{id:'latest'}];
  data.pending={id:'busy'};
  assert.equal(restoreGraph(live,project,blank),null);
  const restored=restoreGraph(live,arranged,project).nodes.find(n=>n.id===one.id);
  assert.equal(restored.data.config.ratio,'3:4');
  assert.equal(restored.data.config.quality,'high');
  assert.equal(restored.data.results[0].id,'latest');
});

const { batchJobs, activities, openPosition }=await import(base+'workbench.ts');

test('batch snapshots shared prompts and ignores non-generators, blocks dependencies and pending tasks',()=>{
  const {project,one,two}=example();
  for (const n of project.nodes) n.selected=true;
  const jobs=batchJobs(project);
  assert.equal(jobs.length,3);
  assert.equal(jobs[0].config.prompt,generationConfig(project,one.id).prompt);
  one.data.pending={id:'running',config:jobs[0].config};
  assert.throws(()=>batchJobs(project),/未结束/);
  assert.equal(activities(project)[0].state,'running');
  one.data.pending.run={state:'unknown'};
  assert.equal(activities(project)[0].state,'unknown');
  one.data.pending.run.state='failed';
  assert.equal(batchJobs(project).length,3);
  project.edges.push({source:one.id,target:two.id});
  assert.throws(()=>batchJobs(project),/依赖/);
});

test('batch includes independent video, limits size and tracks latest result per node',()=>{
  const {project,one}=example();
  const video={model:'doubao-seedance-2-0-mini-260615',duration:5,prompt:'推镜头',resolution:'720p',ratio:'16:9',generateAudio:true};
  const clip={id:'v',type:'video-generation',data:{video},selected:true};
  one.selected=true;
  project.nodes.push(clip);
  assert.deepEqual(batchJobs(project).map(j=>j.kind),['image','video']);
  clip.data.clips=[{config:video}];
  assert.equal(activities(project)[0].state,'complete');
  clip.data.videoPending={config:video,run:{state:'failed',message:'失败'}};
  assert.equal(activities(project)[0].state,'failed');
  for (let i=0;i<5;i++) project.nodes.push({...clip,id:'v'+i});
  assert.throws(()=>batchJobs(project),/1–6/);
});

test('measured widths, heights and quick insert avoid overlap without changing graph order',()=>{
  const {project,prompt,one}=example();
  prompt.measured={width:610,height:200};
  one.measured={width:500,height:920};
  const next=arrange(project);
  assert.deepEqual(next.nodes.map(n=>n.id),project.nodes.map(n=>n.id));
  assert.ok(next.nodes[2].position.x>610);
  assert.ok(next.nodes[3].position.y>920);
  assert.ok(next.nodes[0].position.y>0);
  const point=openPosition(next,{x:next.nodes[2].position.x+180,y:220});
  assert.ok(point.y>next.nodes[4].position.y);
  assert.deepEqual(arrange(next),next);
});


test('groups persist, rename as a unit, dissolve and undo without losing live results',()=>{
  const {project,one,two}=example();
  one.selected=two.selected=true;
  const grouped=groupSelection(project,'  外景  ');
  assert.equal(grouped.nodes[2].data.group.name,'外景');
  assert.equal(grouped.nodes[2].data.group.id,grouped.nodes[3].data.group.id);
  grouped.nodes[3].selected=false;
  const renamed=groupSelection(grouped,'镜头一');
  assert.equal(renamed.nodes[3].data.group.name,'镜头一');
  const dissolved=groupSelection(renamed);
  assert.ok(dissolved.nodes.every(n=>!n.data.group));
  const live=structuredClone(dissolved);
  live.nodes[2].data.results=[{id:'latest'}];
  const restored=restoreGraph(live,dissolved,renamed);
  assert.equal(restored.nodes[2].data.group.name,'镜头一');
  assert.equal(restored.nodes[2].data.results[0].id,'latest');
  assert.ok(!one.data.group);
});

test('snap uses centers and edges, preserves group offsets and respects bypass',()=>{
  const node=(id,x,y,w,h,group)=>({id,position:{x,y},measured:{width:w,height:h},data:{group}});
  const group={id:'g'};
  const before={nodes:[node('a',10,20,100,80,group),node('b',50,320,100,80,group),node('c',200,100,200,120)]};
  const moved=structuredClone(before.nodes);
  moved[0].position={x:254,y:136};
  const snap=alignDrag(before,moved,'a',new Set(['a']),7);
  assert.deepEqual(snap.guides,{x:300,y:220});
  assert.deepEqual(snap.nodes[0].position,{x:250,y:140});
  assert.deepEqual(snap.nodes[1].position,{x:290,y:440});
  assert.deepEqual(snap.nodes[2],before.nodes[2]);
  const free=alignDrag(before,moved,'a',new Set(['a','b']),0);
  assert.deepEqual(free.guides,{});
  assert.deepEqual(free.nodes[1].position,{x:294,y:436});
});

test('quick links exclude occupied inputs and expose compatible targets only',()=>{
  const {project,one,two}=example();
  one.data.results=[{image:{url:'a'}}];
  const target={id:'v',type:'video-generation',data:{video:{}}};
  project.nodes.push(target);
  const links=()=>quickLinks(project,one,['model']).map(o=>o.link);
  assert.deepEqual(links().filter(l=>l.target==='v').map(l=>l.targetHandle),['first','references']);
  assert.ok(links().some(l=>l.target===two.id));
  two.data.config.reference={url:'keep'};
  project.edges.push({source:two.id,target:'v',targetHandle:'first'});
  assert.ok(!links().some(l=>l.target===two.id));
  assert.deepEqual(links().filter(l=>l.target==='v').map(l=>l.targetHandle),['last']);
  assert.equal(quickLinks(project,target,[]).length,0);
});

test('canvas IDs remain valid on webviews without randomUUID',async()=>{
  const {canvasId}=await import(base+'canvas-id.ts');
  const source={getRandomValues:crypto.getRandomValues.bind(crypto)};
  const ids=new Set(Array.from({length:1000},()=>canvasId(source)));
  assert.equal(ids.size,1000);
  for (const id of ids) assert.match(id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(canvasId({randomUUID:()=>'native'}),'native');
});

test('local speech hints catch muted lines and allow the user to keep exact wording',async()=>{
  const {dialogueHint,speechChanged,readPolish}=await import(base+'shot-writing.ts');
  const text='妈妈：“今天天气很好，我们一起去公园看看刚刚盛开的花儿吧。”';
  assert.match(dialogueHint(text,5,true),/拆镜/);
  assert.equal(dialogueHint(text,15,true),'');
  assert.match(dialogueHint(text,15,false),/关闭/);
  assert.equal(speechChanged(text,'镜头缓慢推进。\n'+text),false);
  assert.throws(()=>readPolish('她说“晚安”','她说“早安”'),/台词/);
  assert.throws(()=>readPolish('听见{你好}','听见{您好}'),/台词/);
});

const { creationSteps, directory, matchingNodes }=await import(base+'navigation.ts');

test('directory matches group, description and role while separating pending and failed jobs',()=>{
  const {project,one,two,three}=example();
  one.data.group={id:'a',name:'开场'};
  two.data.pending={id:'task',config:two.data.config};
  three.data.pending={id:'bad',config:three.data.config,run:{state:'failed',message:'失败'}};
  project.nodes.push({id:'actor',type:'character',data:{character:{profile:{name:'林夕',role:'记者'}}}});
  const rows=directory(project);
  assert.equal(matchingNodes(rows,'开场 田野','待生成')[0].id,one.id);
  assert.deepEqual(matchingNodes(rows,'','进行中').map(r=>r.id),[two.id]);
  assert.deepEqual(matchingNodes(rows,'','需处理').map(r=>r.id),[three.id]);
  assert.equal(matchingNodes(rows,'林夕 记者','素材与设定')[0].id,'actor');
  assert.equal(matchingNodes(rows,'开场','已完成').length,0);
  assert.equal(rows[1].inputs,3);
  assert.equal(rows[0].outputs,3);
});

test('next step follows dependencies and layout aligns branches without changing shot order',()=>{
  const {project,one,two,three,board}=example();
  const video=id=>({id,type:'video-generation',data:{video:{prompt:id}},position:{x:0,y:0}});
  project.nodes.unshift(video('bottom'),video('top'));
  project.edges.push({source:one.id,target:'top',targetHandle:'first'},{source:three.id,target:'bottom',targetHandle:'first'});
  const shots=shotsFor(project,board.id);
  assert.equal(creationSteps(project).missing.id,one.id);
  const arranged=arrange(project);
  assert.ok(arranged.nodes[0].position.y>arranged.nodes[1].position.y);
  assert.deepEqual(shotsFor(arranged,board.id),shots);
  assert.deepEqual(arrange(arranged),arranged);
  for(const node of [one,two,three]) node.data.results=[{image:{name:'result'}}];
  assert.equal(creationSteps(project).missing.id,'top');
});

test('card drops infer only compatible free inputs and preserve existing connections',()=>{
  const {project,one,prompt}=example();
  const target={id:'v',type:'video-generation',data:{video:{prompt:'慢推'}}};
  project.nodes.push(target);
  const options=source=>quickLinks(project,source,[],'v').map(item=>item.link.targetHandle);
  assert.deepEqual(options(one),['first','references']);
  assert.deepEqual(options(prompt),['prompt']);
  project.edges.push({source:one.id,target:'v',targetHandle:'first'},{source:prompt.id,target:'v',targetHandle:'prompt'});
  assert.deepEqual(options(prompt),[]);
  assert.deepEqual(options(one),['last']);
  assert.deepEqual(quickLinks(project,prompt,[],one.id),[]);
});

test('drag hints match the actual choices and avoid occupied inputs',async()=>{
  const {connectionHints}=await import(base+'interactions.ts');
  const {project,one,prompt}=example();
  project.nodes.push({id:'movie',type:'video-generation',data:{video:{prompt:'跟拍'}}});
  assert.equal(connectionHints(project,one,[]).get('movie'),'首帧 / 多图参考');
  assert.equal(connectionHints(project,prompt,[]).has(one.id),false);
  project.edges.push({source:one.id,target:'movie',targetHandle:'references'});
  assert.equal(connectionHints(project,one,[]).has('movie'),false);
});

test('task queue prioritizes uncertain runs without reordering graph nodes',async()=>{
  const {taskQueue}=await import(base+'navigation.ts');
  const {project,one,two,three}=example();
  one.data.pending={id:'a',config:one.data.config};
  two.data.pending={id:'b',config:two.data.config,run:{state:'failed'}};
  three.data.pending={id:'c',config:three.data.config,run:{state:'unknown'}};
  assert.deepEqual(taskQueue(project).map(item=>item.id),[three.id,two.id,one.id]);
  assert.equal(project.nodes[2].id,one.id);
});

const {revisions,adoptClip}=await import(base+'revisions.ts');
const {planExecution}=await import(base+'execution.ts');

test('incremental execution refreshes changed descendants but skips unrelated drafts and cached branches',()=>{
  const {project,one,two,three}=example();
  const image={name:'A',runId:'a',url:'https://example.org/a'};
  one.data.results=[{id:'a',image,config:generationConfig(project,one.id)}];
  project.edges.push({id:'ref',source:one.id,target:two.id,targetHandle:'reference'});
  two.data.results=[{id:'b',image:{...image,runId:'b'},config:generationConfig(project,two.id)}];
  assert.equal(revisions(project).size,0);
  assert.throws(()=>planExecution(project,false,true),/没有待更新/);
  one.data.title='开场';
  one.data.collapsed=true;
  one.data.favorites=['a'];
  assert.equal(revisions(project).size,0);
  one.data.config.prompt+=' 冬天';
  assert.deepEqual([...revisions(project).keys()],[one.id,two.id]);
  const plan=planExecution(project,false,true);
  assert.deepEqual(plan.steps.map(s=>s.node),[one.id,two.id]);
  assert.ok(!plan.steps.some(s=>s.reused || s.node===three.id));
  assert.equal(planExecution(project).steps.filter(s=>s.reused).length,2);
  assert.equal(one.data.results[0].image,image);
  assert.equal(matchingNodes(directory(project),'开场','待更新')[0].id,one.id);
});

test('switching a reference image updates the resolved input and reverting clears the warning',()=>{
  const {project,one,two}=example();
  const config=generationConfig(project,one.id);
  one.data.results=['a','b'].map(id=>({id,image:{runId:id,url:id},config}));
  project.edges.push({id:'ref',source:one.id,target:two.id,targetHandle:'reference'});
  two.data.config.reference=one.data.results[0].image;
  two.data.results=[{id:'out',config:generationConfig(project,two.id),image:{runId:'out'}}];
  one.data.displayVersion='b';
  assert.equal(generationConfig(project,two.id).reference.runId,'b');
  assert.deepEqual([...revisions(project).keys()],[two.id]);
  one.data.displayVersion='a';
  assert.equal(revisions(project).size,0);
});

test('video preview leaves cuts pinned until explicit adoption and blocks sync during execution',()=>{
  const {blank}=example();
  const video={model:'doubao-seedance-2-0-mini-260615',duration:5,prompt:'推镜头',resolution:'720p',ratio:'16:9',generateAudio:true};
  const clips=['v1','v2'].map(id=>({id,config:{...video,images:[]}}));
  const project={...blank,nodes:[{id:'v',data:{video,clips,selectedClip:'v2'},type:'video-generation'},
    {id:'m',type:'video-merge',data:{exports:[{id:'e',clips:['v1']}]}}],
    edges:[{id:'edge',source:'v',sourceHandle:'video',target:'m',targetHandle:'clip',data:{clipId:'v1',note:'保留'}}]};
  assert.equal(revisions(project).size,0);
  const next=adoptClip(project,'v','v2');
  assert.deepEqual(next.edges[0].data,{clipId:'v2',note:'保留'});
  assert.deepEqual([...revisions(next).keys()],['m']);
  assert.equal(project.edges[0].data.clipId,'v1');
  assert.equal(adoptClip(project,'v','missing'),project);
  assert.equal(adoptClip({...project,execution:{}},'v','v2').edges[0].data.clipId,'v1');
});

test('node preferences survive local save and reload',()=>{
  const {project,one}=example();
  const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  const map=new Map();
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)}});
  try {
    Object.assign(one.data,{title:'开场',collapsed:true,favorites:['v1']});
    saveCanvas(project,'prefs');
    assert.deepEqual(loadCanvas('prefs').nodes[2].data,one.data);
  } finally {
    if (old) Object.defineProperty(globalThis,'localStorage',old);
    else delete globalThis.localStorage;
  }
});

test('incremental plan follows the current cut but leaves other pinned clips alone',()=>{
  const {blank}=example();
  const video={model:'doubao-seedance-2-0-mini-260615',duration:5,prompt:'新镜头',resolution:'720p',ratio:'16:9',generateAudio:true};
  const clips=['v1','v2'].map(id=>({id,config:{...video,prompt:'旧镜头',images:[]}}));
  const project={...blank,nodes:[{id:'v',data:{video,clips,selectedClip:'v2'},type:'video-generation'},
    {id:'m',type:'video-merge',data:{exports:[{id:'e',clips:['v1','v2']}]}}],
    edges:clips.map(c=>({id:c.id,source:'v',sourceHandle:'video',target:'m',targetHandle:'clip',data:{clipId:c.id}}))};
  assert.deepEqual(planExecution(project,false,true).refreshEdges,['v2']);
  assert.deepEqual(project.edges.map(e=>e.data.clipId),['v1','v2']);
});

test('drop moves the whole selection clear of occupied cards without changing the group spacing',async()=>{
  const {clearDrop}=await import(base+'interactions.ts');
  const node=(id,x)=>({id,position:{x,y:0},measured:{width:250,height:236}});
  const before={nodes:[node('a',0),node('b',300),node('fixed',700)]};
  const nodes=[node('a',380),node('b',680),before.nodes[2]];
  const [a,b,fixed]=clearDrop(before,nodes);
  assert.equal(fixed,nodes[2]);
  assert.equal(b.position.x-a.position.x,300);
  assert.equal(a.position.y,b.position.y);
  assert.ok(Math.abs(b.position.y)>=252||Math.abs(b.position.x-fixed.position.x)>=266);
});
