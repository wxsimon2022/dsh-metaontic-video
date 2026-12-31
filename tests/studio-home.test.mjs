import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { api } from './module-test-api.mjs';

const { outputFiles } = buildSync({
  entryPoints:['src/businesses/video-generation/client/panel.ts'],
  platform:'browser', target:'es2022', bundle:true, format:'esm', write:false,
  loader:{ '.jpg':'dataurl' },
});
const { createSidebarPanel } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

for (const [lang, dictionary] of Object.entries(api.createDictionaries())) {
  test('video studio renders localized controls and a real empty state (' + lang + ')', () => {
    const render = CanvasPage => {
      const { VideoPanel } = createSidebarPanel({
        React, h:React.createElement, CanvasPage,
        t:key => { assert.ok(dictionary[key],key); return dictionary[key]; },
      });
      return renderToStaticMarkup(React.createElement(VideoPanel, {}));
    };
    const markup = render(() => null);
    for (const key of ['panelHomeHeadline','studioStart','studioRoles','panelContinueEmpty','studioAttach','studioRatio','studioDuration','studioQuality']) {
      assert.ok(markup.includes(dictionary[key]),key);
    }
    for (const key of ['studioCanvas','canvasOpen','canvasCreate','stMode_canvas','stBoardStart']) {
      assert.ok(!markup.includes('>' + dictionary[key] + '<'),key);
    }
    assert.doesNotMatch(markup,/value="canvas"/);
    assert.match(markup,/data:image\/jpeg;base64,/);
    assert.doesNotMatch(markup,/<aside|<li[ >]/);
    assert.ok(!render(undefined).includes('>' + dictionary.studioCanvas + '<'));
  });
}

test('template recommendations respect frequency, recency, reset and workspace history bounds',async()=>{
  const bundle=buildSync({entryPoints:['src/businesses/video-generation/client/template-memory.ts'],bundle:true,format:'esm',write:false});
  const {rememberTemplate:add,recommendedTemplates:rank}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
  let state=add({},'city');
  assert.deepEqual(rank(state).frequent,[]);
  for(const id of ['vlog','city','vlog']) state=add(state,id);
  assert.deepEqual(rank(state).order.slice(0,2),['vlog','city']);
  assert.equal(new Set(rank(state).order).size,8);
  assert.equal(rank(add(state,'city')).order[0],'city');
  for(let i=0;i<20;i++) state=add(state,'product');
  assert.equal(state.history.length,20);
  assert.deepEqual(rank(state).frequent,['product']);
  assert.deepEqual(rank({history:['unknown','unknown']}).frequent,[]);
  assert.deepEqual(add({enabled:false,history:[]},'city'),{enabled:false,history:[]});
  assert.equal(rank({history:[]}).order[0],'drama');
});
