import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createDictionaries } from '../src/businesses/video-generation/client/locale.ts';

const { outputFiles } = buildSync({
  entryPoints:['src/businesses/video-generation/client/panel.ts'],
  platform:'browser', target:'es2022', bundle:true, format:'esm', write:false,
  loader:{ '.jpg':'dataurl' },
});
const { createSidebarPanel } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

for (const [lang, dictionary] of Object.entries(createDictionaries())) {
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
