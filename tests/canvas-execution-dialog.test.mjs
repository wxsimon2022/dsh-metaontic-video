import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { buildSync } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const {outputFiles}=buildSync({
  stdin:{resolveDir:process.cwd(),contents:`
    export {ExecutionDialog} from './src/ui/components/canvas/ExecutionDialog.tsx';
    export {planExecution} from './src/businesses/canvas/execution.ts';
  `},
  platform:'node',format:'cjs',jsx:'automatic',external:['react','react/*'],bundle:true,write:false,
});
const bundle={exports:{}};
new Function('module','require',outputFiles[0].text)(bundle,createRequire(import.meta.url));
const {ExecutionDialog,planExecution}=bundle.exports;
const render=(project,props={})=>renderToStaticMarkup(createElement(ExecutionDialog,{project,updatesCount:0,...props}));
const image={id:'img',type:'image-generation',selected:true,data:{config:{model:'test',prompt:'清晨',ratio:'16:9',quality:'preview'}}};

test('角色素材不计入可运行节点，空计划提供创建入口，不显示进度或暂停说明',()=>{
  const html=render({nodes:[{id:'actor',type:'character',data:{character:{}}}],edges:[]});
  for(const text of ['添加图片节点','添加视频节点','返回画布'])assert.ok(html.includes(text));
  assert.doesNotMatch(html,/0 \/ 0|暂停后|开始执行|type="radio"|<progress/);
});

test('运行范围互斥，未选中节点和无更新时禁用对应范围',()=>{
  const html=render({nodes:[{...image,selected:false}],edges:[]});
  assert.equal(html.match(/type="radio"/g).length,3);
  assert.equal(html.match(/<input[^>]+disabled/g).length,2);
  assert.equal(html.match(/checked=""/g).length,1);
  assert.match(html,/需生成 1 项/);
  assert.match(html,/开始执行/);
  assert.doesNotMatch(html,/暂停后|type="checkbox"/);
  const selected=render({nodes:[image],edges:[]},{selectedInitially:true});
  assert.match(selected,/<input(?=[^>]*checked)(?=[^>]*value="selected")/);
});

test('已保存的运行计划显示进度、暂停及继续，禁止切换范围',()=>{
  const project={nodes:[image],edges:[]};
  const html=render({...project,execution:planExecution(project)});
  assert.match(html,/<progress/);
  assert.match(html,/0 \/ 1 已完成/);
  assert.match(html,/暂停并返回画布/);
  assert.match(html,/继续执行/);
  assert.doesNotMatch(html,/type="radio"/);
});

test('old material needs an explicit decision before submitting a dependent video',()=>{
  const source={...image,data:{...image.data,results:[{id:'old',image:{runId:'old',url:'mock'},config:{...image.data.config,prompt:'夜晚'}}]}};
  const target={id:'v',type:'video-generation',data:{video:{prompt:'推近',model:'doubao-seedance-2-0-mini-260615',ratio:'16:9',duration:5,resolution:'720p',generateAudio:true}}};
  const html=render({nodes:[source,target],edges:[{id:'edge',source:'img',target:'v',targetHandle:'first'}]},{updatesCount:1});
  assert.match(html,/使用旧版/);
  assert.match(html,/重新生成变化内容/);
  assert.match(html,/<button[^>]*disabled[^>]*>开始执行/);
});
