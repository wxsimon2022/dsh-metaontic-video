import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import vm from 'node:vm';

// Render the panel with isolated hooks. Exercise the same handlers used by the dialog.
const {outputFiles}=await build({
  entryPoints:['src/ui/components/canvas/ShotDesk.tsx'],bundle:true,write:false,
  platform:'browser',format:'iife',globalName:'desk',external:['react','react/jsx-runtime'],
});

function fixture() {
  const calls=[], states=[];
  let cursor=0, accept=false;
  const hooks={
    useState(value) {
      const i=cursor++;
      if(!(i in states)) states[i]=value;
      return [states[i],next=>{states[i]=typeof next==='function'?next(states[i]):next;}];
    },
    useRef:()=>({}), useEffect(){},
  };
  const jsx=(type,props)=>({type,props});
  const context=vm.createContext({
    require:name=>name==='react'?hooks:{jsx,jsxs:jsx},
    window:{confirm(){calls.push('confirm');return accept;}},
  });
  vm.runInContext(outputFiles[0].text,context);
  const project={nodes:['a','b'].map(id=>({id,data:{video:{duration:5,prompt:id}}})),edges:[]};
  function render() {
    cursor=0;
    return context.desk.ShotDesk({project,workspace:'test',close:()=>calls.push('close'),
      locate:id=>calls.push('locate '+id),commit:()=>{calls.push('save');return accept;}});
  }
  function find(match) {
    function visit(node) {
      if(Array.isArray(node)) return node.map(visit).find(Boolean);
      if(!node?.props) return;
      return match(node)?node.props:visit(node.props.children);
    }
    return visit(render());
  }
  const input=()=>find(n=>n.props['aria-label']==='补拍草稿');
  return {calls,accept:()=>{accept=true;},input,
    type:()=>input().onChange({target:{value:'保留上一镜的光线'}}),
    click:label=>find(n=>n.type==='button' && n.props.children===label).onClick(),
    shot:id=>find(n=>n.type==='nav').children[id].props.onClick(),
    escape:()=>render().props.onCancel({preventDefault:()=>calls.push('prevent')}),
  };
}

for(const action of ['关闭','Esc','定位节点']) test('补拍草稿退出确认 · '+action,()=>{
  const h=fixture();
  h.type();
  const exit=()=>action==='Esc'?h.escape():h.click(action);
  const expected=action==='Esc'?['prevent','confirm']:['confirm'];
  exit();
  assert.deepEqual(h.calls,expected);
  assert.equal(h.input().value,'保留上一镜的光线');
  h.accept();exit();
  assert.deepEqual(h.calls,[...expected,...expected,'close',...(action==='定位节点'?['locate a']:[])]);
});

test('重选当前镜头保留草稿，切换镜头只在确认后清空',()=>{
  const h=fixture();
  h.type();h.shot(0);
  assert.deepEqual(h.calls,[]);
  h.shot(1);
  assert.equal(h.input().value,'保留上一镜的光线');
  h.accept();h.shot(1);
  assert.equal(h.input().value,'');
  h.click('关闭');
  assert.deepEqual(h.calls,['confirm','confirm','close']);
});

test('保存失败仍保护草稿，保存成功退出无需再次确认',()=>{
  const h=fixture();
  h.type();h.click('保存到当前节点');h.click('关闭');
  assert.equal(h.input().value,'保留上一镜的光线');
  h.accept();h.click('保存到当前节点');h.click('关闭');
  assert.deepEqual(h.calls,['save','confirm','save','close']);
});
