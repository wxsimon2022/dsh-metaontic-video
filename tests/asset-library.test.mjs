import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { sourceOf } from './source.mjs';
const c = vm.createContext({ URL });
vm.runInContext(sourceOf('businesses/video-generation/client/media-preview', 'businesses/video-generation/assets/catalog', 'businesses/video-generation/client/asset-actions', 'businesses/video-generation/client/asset-library', 'businesses/video-generation/client/workbench-theme', 'shared/constants/workbench', 'businesses/video-generation/client/workbench-projection', 'businesses/video-generation/client/workbench-markdown', 'businesses/video-generation/client/workbench-detail-style', 'businesses/video-generation/client/project-workbench'), c);
const chat = (...nodes) => ({ nodes: new Map(nodes.map((node, i) => [i, node])) });
const result = (media, args = {}, name = 'video_generate') => ({ kind: 'tool-call', data: { root: { kind: 'tool-result', call: { name, argsRaw: JSON.stringify(args) }, meta: { metaonticMedia: { version: 1, media } } } } });

test('library collects uploaded images, references and completed results without configuration leakage', () => {
 const snapshot = chat({ kind: 'user', data: { content: [{ type: 'image', attachment: { attachmentId: 'a1', name: '产品.png' } }] } },
  result([{ kind: 'video', localPath: '/work/01.mp4', url: 'https://cdn/a.mp4', label: '第1段' }, { kind: 'video', localPath: '/work/film.mp4', label: '完整视频' }], { firstFrameUrl: 'ref.png', metaonticApiKey: 'SECRET' }));
 const assets = c.collectLibraryAssets(snapshot, '/work');
 assert.equal(assets.length, 4);
 assert.equal(assets.find(a => a.localPath === '/work/ref.png').category, 'reference');
 assert.equal(assets.find(a => a.localPath === '/work/film.mp4').category, 'film');
 assert.equal(assets.find(a => a.attachment).name, '产品.png');
 assert.doesNotMatch(JSON.stringify(assets), /SECRET|metaonticApiKey/);
 assert.equal(c.collectLibraryAssets(chat(), '/other').length, 0);
});

test('nested results and repeated status queries are deduplicated by explicit file or URL', () => {
 const item = { kind: 'image', localPath: '/work/ref.png', url: 'https://cdn/ref.png', label: '角色参考图' };
 const nested = result([]); nested.data.root.subCalls = [result([item], {}, 'video_prepare_image').data.root];
 const assets = c.collectLibraryAssets(chat(result([], { referenceImages: ['/work/ref.png'] }), nested, result([item], {}, 'video_status')), '/work');
 assert.equal(assets.length, 1);
 assert.equal(assets[0].category, 'image');
 assert.equal(assets[0].url, item.url);
});

test('library handles Windows and macOS paths and excludes unsafe or non-plugin material', () => {
 assert.equal(c.assetPath('images\\产品.png', 'C:\\项目'), 'C:/项目/images/产品.png');
 assert.equal(c.assetPath('./images/../ref.png', '/项目'), '/项目/ref.png');
 for (const value of ['javascript:bad', 'data:image/png;base64,a', 'asset://id', '//server/a', '/x\n.png']) assert.equal(c.assetPath(value, '/work'), '');
 const bad = result([{ kind: 'image', url: 'javascript:bad', label: 'bad' }]);
 const foreign = result([{ kind: 'video', localPath: '/foreign.mp4' }], {}, 'other_tool');
 const failed = result([{ kind: 'video', localPath: '/failed.mp4' }]); failed.data.root.isError = true;
 assert.equal(c.collectLibraryAssets(chat(bad, foreign, failed)).length, 0);
 const assets = c.collectLibraryAssets(chat(result([{ kind: 'video', localPath: 'C:\\项目\\ONE.mp4' }, { kind: 'video', localPath: 'c:\\项目\\one.mp4' }])));
 assert.equal(assets.length, 1);
});

test('library filters use labels and filenames, including historical markdown results', () => {
 const node = { kind: 'tool-call', data: { root: { kind: 'tool-result', call: { name: 'video_status' }, content: [{ type: 'text', text: '[第1段](</work/coffee 1.mp4>)\n[参考图](https://cdn/ref.png)' }] } } };
 const assets = c.collectLibraryAssets(chat(node), '/work');
 assert.equal(assets.length, 2);
 assert.equal(c.filterLibraryAssets(assets, 'video', 'COFFEE').length, 1);
 assert.equal(c.filterLibraryAssets(assets, 'film', '').length, 0);
});

test('generated image has a direct first-frame action that drafts the local asset into the active chat', () => {
 const h = (type, props, ...children) => ({ type, props: props || {}, children });
 const React = {
  useState: value => [value, () => {}], useRef: () => ({ current: null }),
  useEffect: () => {}, useMemo: fn => fn(),
 };
 const copy = chat(result([{ kind:'image', localPath:'/work/generated image.png', label:'生成图片' }], {}, 'video_prepare_image'));
 let draft = '请按这个方向继续'; let opened = '';
 const inputActions = { setDraft: value => { draft = value; }, persistDraft() {} };
 const MediaPreview = () => null;
 const Library = c.createAssetLibrary({ React, h, MediaPreview, t: key => key });
 const element = Library({
  useChat: selector => selector(copy), useSessions: selector => selector({ byId:{ session:{ cwd:'/work' } } }),
  useSession: selector => selector({ hasMore:false }), useInput: selector => selector({ draft, phase:'idle' }),
  inputActions, openView: view => { opened = view; }, sessionId:'session', loadImage:undefined,
 });
 const tree = element.type(element.props);
 const find = (node, predicate) => {
  if (!node || typeof node !== 'object') return null;
  if (predicate(node)) return node;
  for (const child of node.children || []) {
   const found = Array.isArray(child) ? child.map(item => find(item, predicate)).find(Boolean) : find(child, predicate);
   if (found) return found;
  }
  return null;
 };
 const preview = find(tree, node => node.type === MediaPreview);
 assert.ok(preview, 'asset library renders the shared media preview');
 const actions = preview.props.renderActions({ id:'/work/generated image.png', kind:'image', category:'image', localPath:'/work/generated image.png', label:'生成图片' });
 const firstFrame = find(actions, node => node.type === 'button' && node.children.includes('assetUse_videoFirst'));
 assert.ok(firstFrame, 'first-frame action is visible outside the more-actions menu');
 firstFrame.props.onClick();
 assert.match(draft,/使用 @"\/work\/generated image\.png" 作为首帧。/);
 assert.equal(opened,'chat');
});

test('host slot uses session-scoped attachment cache and explicit older-history loading', async () => {
 let options, loads = 0, consumed = 0, imageSession;
 const ctx = { slots: { register(o) { options = o; return () => {}; } }, get(name) {
  if (name === 'sessions') return { binding(id) { assert.equal(id, 'session-a'); return { session: { async loadOlder(args) { assert.equal(args.deferConsumption, true); loads++; }, consumeOlder() { consumed++; } } }; } };
  if (name === 'uiConversation') return { imageUrl(id, attachment) { imageSession = id; return attachment.attachmentId; } };
 } };
 const dispose = c.registerAssetLibrary(ctx, () => {}, key => key);
 assert.equal(options.name, 'conversation.view');
 const props = options.inject('session-a');
 assert.equal(await props.loadImage({ attachmentId: 'a1' }), 'a1');
 assert.equal(imageSession, 'session-a');
 await props.loadEarlier(); assert.equal(loads, 1); assert.equal(consumed, 1);
 assert.equal(typeof dispose, 'function');
});

test('asset library registers only while the current session is a video workbench session', () => {
 let currentId = 'ordinary';
 let projectionsReady = false;
 let registrations = 0;
 const currentListeners = new Set();
 const listListeners = new Set();
 const current = {
  getSnapshot: () => ({ key: currentId }),
  subscribe(listener) { currentListeners.add(listener); return () => currentListeners.delete(listener); },
 };
 const ctx = {
  get(name) {
   if (name === 'sessions') return { binding: () => ({ session: {} }) };
   if (name === 'uiConversation') return {};
  },
  slots: {
   register() { registrations++; return () => { registrations--; }; },
   inject(_name, callback) { return callback(); },
  },
 };
 const dispose = c.registerSessionAssetLibrary(ctx, () => {}, key => key, {
  current,
  sessions: { list: { subscribe(listener) { listListeners.add(listener); return () => listListeners.delete(listener); } } },
  isEligible: id => id === 'video' && projectionsReady,
 });
 const switchTo = id => { currentId = id; for (const listener of currentListeners) listener(); };
 const projectionsLanded = () => { projectionsReady = true; for (const listener of listListeners) listener(); };
 assert.equal(registrations, 0, '普通会话不注册资产库');
 switchTo('video');
 assert.equal(registrations, 0, '会话投影未就绪时保持等待');
 projectionsLanded();
 assert.equal(registrations, 1, '视频会话投影就绪后注册');
 switchTo('ordinary');
 assert.equal(registrations, 0, '切回普通会话立即注销');
 switchTo('video');
 assert.equal(registrations, 1, '切回视频会话重新注册');
 dispose();
 assert.equal(registrations, 0, '插件释放后注销');
});

test('asset library never falls back to a global entry without a current-session source', () => {
 let registrations = 0;
 const ctx = {
  slots: {
   register() { registrations++; return () => { registrations--; }; },
   inject(_name, callback) { return callback(); },
  },
 };
 const dispose = c.registerSessionAssetLibrary(ctx, () => {}, key => key, {
  current: null,
  sessions: {},
  isEligible: () => true,
 });
 assert.equal(registrations, 0, '拿不到当前会话时不注册全局资产库');
 dispose();
});

test('project workbench keeps current revisions and only advances the matching approved video checkpoint', () => {
 const id = '12345678-1234-1234-1234-123456789abc';
 const output = (name, value) => ({ kind: 'tool-call', data: { root: {
  kind: 'tool-result', call: { name }, content: [{ type: 'text', text: JSON.stringify(value) }],
 } } });
 const project = revision => output('film_project', { project_id: id, revision, title: '当前项目',
  artifact_summary: { script: { revision, stale: revision === 2 } }, approvals: { script: 1 },
  nextTask: { action: 'approve', stage: 'script' },
 });
 const video = result([{ kind: 'video', localPath: '/work/clip.mp4' }]);
 video.data.root.meta.metaonticWorkbench = { version: 1, phase: 'segment_review', completed: 1, remaining: 10, resume: 'C:\\制作\\片段' };
 const approval = resumeDir => output('video_project', { resumeDir, done: 1, status: 'approved' });
 const mismatch = c.collectProjectWorkbench(chat(project(2), project(1), video, approval('/other')));
 assert.equal(mismatch.film.revision, 2);
 assert.equal(mismatch.film.artifacts[0].stale, true);
 assert.equal(mismatch.film.artifacts[0].approved, false);
 assert.equal(mismatch.video.phase, 'segment_review');
 assert.equal(mismatch.video.media.length, 1);
 const page = (revision, part, markdown) => output('film_project', { project_id: id,
  approval_material: { stage: 'script', revision, part, parts: 2, markdown },
 });
 const board = output('video_project', { projectId: id, status: 'draft', version: 3, path: '/work/board.svg', scriptPath: '/work/script.md' });
 const incomplete = c.collectProjectWorkbench(chat(project(2), page(1, 1, 'old'), page(2, 2, 'B'), board));
 assert.equal(incomplete.previews.script, undefined);
 assert.equal(incomplete.production.storyboardPath, '/work/board.svg');
 assert.equal(incomplete.production.scriptPath, '/work/script.md');
 const complete = c.collectProjectWorkbench(chat(project(2), page(2, 2, 'B'), page(2, 1, 'A')));
 assert.equal(complete.previews.script, 'AB');
 const shotSummary = output('film_project', { project_id: id, revision: 3, title: '当前项目',
  artifact_summary: { shots: { revision: 2 }, script: { revision: 2 } }, nextTask: { action: 'submit', stage: 'prompts' },
 });
 const artifact = (stage, revision, data) => output('film_project', { project_id: id, stage, artifact: { revision, data } });
 const stock = c.collectProjectWorkbench(chat(shotSummary,
  artifact('script', 2, { screenplay: '# 剧本\n\n第一场' }),
  artifact('shots', 1, { shots: [{ shot_id: 'old' }] }),
  artifact('shots', 2, { shots: [{ shot_id: 'current', duration_ms: 3500, narrative_purpose: '切到远景' }] })));
 const steps = c.workbenchSteps(stock.film, null, { phase: 'complete', projectId: 'unrelated' });
 assert.equal(steps.find(step => step.stage === 'shots').state, 'done');
 assert.equal(steps.find(step => step.stage === 'video').state, 'waiting');
 assert.deepEqual(Array.from(stock.shots, shot => [shot.id, shot.seconds]), [['current', 3.5]]);
 assert.deepEqual(Array.from(c.workbenchDocument(stock.previews.script), part => [part.heading, part.body]), [['剧本', ''], ['', '第一场']]);
 const match = c.collectProjectWorkbench(chat(video, approval(video.data.root.meta.metaonticWorkbench.resume)));
 assert.equal(match.video.phase, 'segment_approved');
 assert.equal(c.collectProjectWorkbench(chat()).video, null);
});

test('project workbench renders script markdown as structured content instead of raw syntax', () => {
 const markdown = [
  '# 剧本', '',
  '> 30 秒 · 2 个章节', '',
  '## 第一章', '',
  '**环境**：清晨湖面', '',
  '- **林夏**：你好',
  '- 转身望向远方', '',
  '1. 第一镜',
  '2. 第二镜', '',
  '`scene_1` 与 [说明](https://example.com)', '',
  '| 镜头 | 时长 |',
  '| --- | --- |',
  '| 1 | 3 秒 |', '',
  '```text',
  'raw <script>alert(1)</script>',
  '```',
 ].join('\n');
 const blocks = c.workbenchMarkdown(markdown);
 assert.deepEqual(Array.from(blocks, block => block.type), ['heading', 'quote', 'heading', 'paragraph', 'list', 'list', 'paragraph', 'table', 'code']);
 assert.deepEqual(Array.from(blocks[4].items), ['**林夏**：你好', '转身望向远方']);
 assert.deepEqual(Array.from(blocks[7].rows, row => Array.from(row)), [['1', '3 秒']]);
 const h = (type, props, ...children) => ({ type, props: props || {}, children });
 const tree = c.renderWorkbenchMarkdown(h, markdown);
 assert.equal(tree[0].type, 'h2', '一级标题映射为正文 h2');
 assert.equal(tree[4].type, 'ul');
 assert.equal(tree[4].children[0].children[0].type, 'strong', '列表里的加粗不再显示星号');
 assert.equal(tree[4].children[0].children[0].children[0], '林夏');
 assert.equal(tree[7].type, 'div');
 assert.equal(tree[7].children[0].type, 'table');
 assert.doesNotMatch(JSON.stringify(tree), /\*\*林夏\*\*/);
 assert.match(JSON.stringify(tree[8]), /raw <script>alert\(1\)<\/script>/, '代码块只作为文本输出，不执行 HTML');
 const unsafe = c.renderWorkbenchMarkdown(h, '[点击](javascript:alert(1))');
 assert.equal(unsafe[0].children.every(child => typeof child === 'string'), true, '危险链接不生成可点击元素');
});
