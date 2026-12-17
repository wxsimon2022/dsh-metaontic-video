import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

test('Star is the last plugin action, links to the project and only appears on our bundle', async () => {
  const result = await build({
    stdin: { resolveDir: process.cwd(), contents: `
      export {createSupportAction} from './src/ui/components/support-action.ts';
      export {createDictionaries} from './src/businesses/video-generation/client/locale.ts';
    ` },
    bundle: true, write: false, format: 'esm', loader: { '.jpg': 'empty', '.png': 'empty' },
  });
  const { createSupportAction, createDictionaries } = await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));
  const React = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: value => [value], useRef: () => ({}), useEffect() {},
  };
  for (const [lang, label] of [['zh', '点 Star'], ['en', 'Star']]) {
    const dict = createDictionaries()[lang];
    const Action = createSupportAction({ React, t: key => dict[key] });
    const render = name => Action({ subject: { kind: 'bundle', pkg: { name } } });
    assert.equal(render('other'), null);
    const feedback = render('dsh-metaontic-video').children.find(child => child?.props?.['data-action'] === 'submit-feedback');
    assert.equal(feedback.children[0], lang === 'zh' ? '产品建议' : 'Product suggestions');
    assert.match(feedback.props['data-tooltip'], /采纳.*MetaOntic AI Token|MetaOntic AI token.*accepted/);
    assert.equal(feedback.props.href, 'https://gitee.com/hackloop/dsh-metaontic-video/issues/new');
    const link = render('dsh-metaontic-video').children.filter(Boolean).at(-1);
    assert.equal(link.type, 'a');
    assert.equal(link.children.at(-1), label);
    assert.match(link.props['aria-label'], /GitHub/);
    assert.equal(link.props.href, 'https://github.com/wxsimon2022/dsh-metaontic-video');
    assert.equal(link.props.target, '_blank');
    assert.equal(link.props.rel, 'noopener noreferrer');
  }
});
