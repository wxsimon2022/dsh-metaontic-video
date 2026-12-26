import {test} from 'node:test';
import assert from 'node:assert/strict';
import {edgeAppearance,edgeFocus,edgeTheme} from '../src/ui/components/canvas/edge-state.ts';

const links=['cast','prompt','first','shot','reference'].map((targetHandle,i)=>({
  id:String(i),source:'start'+i,target:'end'+i,targetHandle,
}));
const node=(id,selected=false,data={})=>({id,selected,data});
const has=(link,name)=>link.classes.split(' ').includes(name);

test('focus marks incoming and outgoing edges without modifying stored graph fields',()=>{
  const edges=[...links,{...links[0],id:'next',source:'end0',target:'next'}];
  const focus=edgeFocus([node('end0',true)]);
  assert.equal(focus,edgeFocus([{...node('end0',true),position:{x:10,y:200}}]));
  const views=edgeAppearance(edges,focus);
  assert.ok(has(views[0],'is-related') && has(views.at(-1),'is-related'));
  assert.ok(has(views[1],'is-muted') && !has(views[1],'is-flowing'));
  assert.equal(new Set(views.map(v=>v.color)).size,5);
  assert.equal(edgeTheme('first').label,'首帧');
  assert.equal(edges[0].classes,undefined);
});

test('edge selection takes priority and running inputs stay visible until resolved',()=>{
  const edges=links.map((e,i)=>({...e,selected:i===2}));
  const views=edgeAppearance(edges,edgeFocus([
    node('end0',true),node('end1',false,{pending:{}}),
    node('end3',false,{videoPending:{run:{state:'unknown'}}}),node('end4',false,{exportRun:{state:'running'}}),
  ]));
  assert.ok(has(views[0],'is-muted'));
  assert.ok(has(views[2],'is-related'));
  assert.ok(has(views[1],'is-running') && has(views[4],'is-running'));
  assert.ok(!has(views[3],'is-running'));
});

test('large canvases animate only focused or active lines, ignoring isolated selections',()=>{
  const edges=Array.from({length:90},(_,i)=>({id:String(i),source:'a'+i,target:'b'+i,targetHandle:'previous'}));
  const idle=edgeAppearance(edges,edgeFocus([node('other',true)]));
  assert.ok(idle.every(l=>!has(l,'is-muted') && !has(l,'is-flowing')));
  const views=edgeAppearance(edges,edgeFocus([node('a0',true),node('b2',false,{videoPending:{run:{state:'running'}}})]));
  assert.deepEqual(views.filter(l=>has(l,'is-flowing')).map(l=>l.edge.id),['0','2']);
});

test('hover follows both directions through a fork without including sibling shots',()=>{
  const edges=[['idea','board'],['board','frame'],['frame','video'],['video','cut'],['board','other'],['other','cut']]
    .map(([source,target],i)=>({id:String(i),source,target}));
  const focus=edgeFocus([node('other',true)]);
  assert.deepEqual(edgeAppearance(edges,focus,'video').map(e=>has(e,'is-related')),[true,true,true,true,false,false]);
  assert.deepEqual(edgeAppearance(edges,focus,'').map(e=>has(e,'is-related')),[false,false,false,false,true,true]);
});
