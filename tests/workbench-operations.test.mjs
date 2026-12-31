import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildSync} from 'esbuild';
import {api} from './module-test-api.mjs';

const {outputFiles}=buildSync({stdin:{contents:`
  export {taskPresentation} from './src/businesses/video-generation/client/studio-pages.ts';
  export {filterProjectLibrary} from './src/businesses/video-generation/client/project-library.ts';
  export {projectFromRecords} from './src/businesses/video-generation/client/workbench-projection.ts';
  export {revealCommand} from './src/app/workbench/project-reader.ts';
`,resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'esm'});
const helpers=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));

test('pending, uncertain, and delivery tasks show distinct next steps in both languages',()=>{
  for (const dictionary of Object.values(api.createDictionaries())) {
    const t=key=>{assert.ok(dictionary[key],key);return dictionary[key];};
    const view=phase=>helpers.taskPresentation({status:'review',progress:{phase,completed:1,total:4,error:'https://example.invalid/token'}},t);
    assert.equal(view('submission_unknown').status,'unknown');
    assert.ok(view('submission_unknown').detail.includes(t('wsVerify')));
    assert.equal(view('task_pending').status,'pending');
    assert.ok(view('task_pending').detail.includes('1 / 4'));
    assert.ok(view('delivery_pending').detail.includes(t('wsDelivery')));
    assert.doesNotMatch(view('unknown').detail,/example.invalid/);
    assert.equal(view('segment_review').status,'review');
  }
});

test('pinned rows sort before new projects and search words match across fields',()=>{
  const items=[{title:'西湖 夏天',projectId:'wx-1',updatedAt:5},{title:'西湖 日出',projectId:'wx-2',updatedAt:1,pinned:true}];
  assert.deepEqual(helpers.filterProjectLibrary(items,'西湖 WX',{}),[items[1],items[0]]);
  assert.deepEqual(helpers.filterProjectLibrary(items,'日出 wx-2',{}),[items[1]]);
});

test('recorded project outcome and segment review take precedence over chat',()=>{
  const production={id:'p',outcome:{phase:'task_pending',tool:'video_generate',resume:'/safe',completed:1}};
  const {video}=helpers.projectFromRecords({production},null);
  assert.equal(video.resume,'/safe');
  assert.equal(video.projectId,'p');
  assert.equal(helpers.projectFromRecords({production:{...production,segmentProgress:{phase:'segment_review'}}},null).video.phase,'segment_review');
});

test('folder reveal uses separate native arguments and rejects remote paths',()=>{
  assert.deepEqual(helpers.revealCommand('/tmp/成片 & demo.mp4','darwin'),['/usr/bin/open','-R','/tmp/成片 & demo.mp4']);
  assert.deepEqual(helpers.revealCommand('C:/成片 & demo.mp4','win32').slice(1),['/select,','C:\\成片 & demo.mp4']);
  for (const os of ['win32','darwin']) assert.equal(helpers.revealCommand('https://example.invalid/a.mp4',os),null);
});
