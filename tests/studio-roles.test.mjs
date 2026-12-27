import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createDictionaries } from '../src/businesses/video-generation/client/locale.ts';

const { outputFiles } = buildSync({
  entryPoints:['src/businesses/video-generation/client/studio-roles.ts'],
  platform:'browser', target:'es2022', bundle:true, format:'esm', write:false,
});
const { createStudioRoles } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

for (const [lang, dictionary] of Object.entries(createDictionaries())) {
  test('roles are visible and searchable without any project (' + lang + ')', () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const key = 'metaontic-video.characters.v1.test';
    const profile = { name:'林夕', role:'记者', costume:'风衣' };
    const storage = { length:1, key:() => key, getItem:() => JSON.stringify({ id:'test', data:{ character:{ profile } } }) };
    const Roles = createStudioRoles({ React, h:React.createElement, t:id => dictionary[id] });
    const render = query => renderToStaticMarkup(React.createElement(Roles, { query }));
    try {
      Object.defineProperty(globalThis, 'localStorage', { value:storage, configurable:true });
      for (const query of ['', '记者', '风衣']) {
        const html = render(query);
        assert.match(html,/林夕/);
        assert.ok(!html.includes(dictionary.roleAdd));
        assert.ok(html.includes(dictionary.stDesign));
        assert.doesNotMatch(html,/mov-project-library/);
      }
      assert.ok(render('不匹配').includes(dictionary.roleNoMatch));
      storage.length = 0;
      assert.ok(render('').includes(dictionary.roleEmpty));
      storage.length = 1;
      storage.key = () => { throw Error('unavailable'); };
      assert.ok(render('').includes(dictionary.roleUnavailable));
    } finally {
      if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
      else delete globalThis.localStorage;
    }
  });
}
