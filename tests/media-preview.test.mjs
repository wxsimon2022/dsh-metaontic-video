import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { sourceOf } from './source.mjs';
const c = vm.createContext({ URL });
vm.runInContext(sourceOf('businesses/video-generation/workflow/result-state', 'businesses/video-generation/client/media-preview', 'businesses/video-generation/client/conversation-media', 'businesses/video-generation/workflow/media-preview'), c);
test('local media uses host route for macOS and Windows paths', () => {
  for (const path of ['/Users/测试/视频 1.mp4', 'C:\\项目\\视频 1.mp4']) {
    const url = new URL(c.localMediaUrl(path, 'https://host/app/'));
    assert.equal(url.pathname, '/app/api/file');
    assert.equal(url.searchParams.get('path'), path);
  }
  assert.match(c.localMediaUrl('/a.mp4', 'dsh-app://app/'), /^dsh-app:\/\/app\/api\/file/);
  for (const path of ['relative.mp4', '//server/a', '\\\\server\\a', '/a\n.mp4']) assert.equal(c.localMediaUrl(path, 'https://host/'), '');
  assert.equal(c.remoteMediaUrl('https://secret:key@host/a'), '');
  assert.equal(c.remoteMediaUrl('javascript:alert(1)'), '');
});
test('metadata projects only completed media and keeps merged film first', () => {
  const value = { status: 'succeeded', merged: true, videoPath: '/full.mp4', apiKey: 'secret', segments: [
    { index: 1, status: 'succeeded', localPath: '/one.mp4', videoUrl: 'https://cdn/one.mp4' },
    { index: 2, status: 'failed', localPath: '/bad.mp4' },
  ] };
  const meta = c.mediaPreviewMeta(value, 'video_generate');
  assert.equal(meta.media.length, 2);
  assert.equal(meta.media[0].label, '已完成部分合并视频');
  assert.equal(c.mediaPreviewMeta({ ...value, segments: value.segments.slice(0, 1) }, 'video_generate').media[0].label, '完整视频');
  assert.equal(meta.media[1].url, 'https://cdn/one.mp4');
  assert.doesNotMatch(JSON.stringify(meta), /secret|bad/);
  assert.equal(c.mediaPreviewMeta({ ...value, paused: true }, 'video_generate').media[0].label, '已完成部分合并视频');
});
test('image metadata and old Markdown conversation links remain previewable', () => {
  const meta = c.mediaPreviewMeta({ imageUrl: 'https://cdn/image.png', localPath: '/图.png' }, 'video_prepare_image');
  assert.equal(meta.media[0].kind, 'image');
  assert.equal(c.previewMediaFromBlock({ kind: 'result', meta: { metaonticMedia: meta } }, 'video_prepare_image').length, 1);
  const block = { kind: 'result', content: [{ type: 'text', text: '[第一段](</视频 1.mp4>)\n[图片](https://cdn/a.png)' }] };
  const items = c.previewMediaFromBlock(block, 'video_generate');
  assert.equal(items[0].localPath, '/视频 1.mp4');
  assert.equal(items[1].kind, 'image');
  assert.equal(c.previewMediaFromBlock({ ...block, isError: true }, 'video_generate').length, 0);
});
test('chat image zoom reuses one loaded image and hides progressive rendering until load completes', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/businesses/video-generation/client/media-preview.ts', import.meta.url), 'utf8');
  const item = source.slice(source.indexOf('  function MediaItem('), source.indexOf('  function MediaPreview('));
  assert.equal((item.match(/h\('img'/g) || []).length, 1, 'zoom must not mount a second image element');
  assert.match(item, /onLoad: \(\) => setLoadedSource\(source\)/);
  assert.match(item, /className: zoom \? 'mov-media-surface is-zoom' : 'mov-media-surface'/);
  assert.match(source, /\.mov-media-image\{[^}]*opacity:0/);
  assert.match(source, /\.mov-media-image-button\.is-loaded \.mov-media-image\{opacity:1\}/);
  assert.match(source, /window\.addEventListener\('keydown', closeOnEscape\)/);
});
test('generated images use a local download button and hide online original links', () => {
  const React = { useState: value => [typeof value === 'function' ? value() : value, () => {}], useEffect: () => {} };
  const h = (tag, props, ...children) => ({ tag, props: props || {}, children });
  c.document = { baseURI: 'https://host.invalid/app/' };
  const { MediaPreview } = c.createMediaPreview({ React, h });
  const find = (node, predicate, found = []) => {
    if (Array.isArray(node)) node.forEach(child => find(child, predicate, found));
    else if (node && typeof node === 'object') {
      if (predicate(node)) found.push(node);
      find(node.children, predicate, found);
    }
    return found;
  };
  const preview = MediaPreview({ toolName: 'video_prepare_image', items: [{ kind: 'image', label: '生成图片', localPath: '/out/image.png', url: 'https://cdn.invalid/image.png' }] });
  const item = find(preview, node => node.tag?.name === 'MediaItem')[0].tag(find(preview, node => node.tag?.name === 'MediaItem')[0].props);
  const links = find(item, node => node.tag === 'a');
  assert.equal(links.length, 1);
  assert.equal(links[0].children[0], '下载图片');
  assert.match(links[0].props.href, /api\/file\?path=/);
  assert.equal(links[0].props.download, 'image.png');

  const ordinary = MediaPreview({ toolName: 'asset_library', items: [{ kind: 'image', label: '参考图', localPath: '/out/reference.png', url: 'https://cdn.invalid/reference.png' }] });
  const ordinaryItemNode = find(ordinary, node => node.tag?.name === 'MediaItem')[0];
  const ordinaryItem = ordinaryItemNode.tag(ordinaryItemNode.props);
  assert.ok(find(ordinaryItem, node => node.tag === 'a').some(node => node.children[0] === '打开原图'));
});
test('completed videos become visible conversation result rows', () => {
  const meta = c.mediaPreviewMeta({ status: 'succeeded', merged: true, videoPath: '/full.mp4', segments: [] }, 'video_generate');
  const event = { type: 'tool/result', seq: 7, data: { turn: 3, name: 'video_generate', meta: { metaonticMedia: meta } } };
  assert.equal(c.videoMediaFromEvent(event).length, 1);
  const definition = c.createVideoResultDefinition();
  const match = definition.match(event);
  assert.deepEqual(JSON.parse(JSON.stringify(match)), { id: 'result:7', role: 'start' });
  const state = definition.start({}, { event });
  const node = definition.buildViewNode({ key: 'k', id: 'n', state });
  assert.equal(node.location.kind, 'session');
  assert.equal(node.visibility, 'visible');
  assert.equal(node.data.media[0].localPath, '/full.mp4');
  assert.equal(definition.match({ ...event, data: { ...event.data, turn: undefined } }), null);
  assert.equal(definition.match({ ...event, data: { ...event.data, name: 'video_script' } }), null);
});
test('final result metadata is lossless and the delivered film gets one player', () => {
  const tool = c.withMediaPreview({ name: 'video_generate', output: {} });
  const value = {
    status: 'succeeded', merged: true, videoPath: '/full.mp4',
    segments: [
      { index: 1, status: 'succeeded', localPath: '/one.mp4', videoUrl: 'https://cdn/one.mp4' },
      { index: 2, status: 'succeeded', localPath: '/two.mp4', videoUrl: 'https://cdn/two.mp4' },
    ],
  };
  const meta = tool.output.presentationMeta({ projectId: 'p1' }, value);
  const hasUndefined = value => Array.isArray(value)
    ? value.some(hasUndefined)
    : value && typeof value === 'object' ? Object.values(value).some(hasUndefined) : value === undefined;
  assert.equal(hasUndefined(meta), false);
  assert.equal(Object.hasOwn(meta.metaonticWorkbench, 'remaining'), false);
  assert.equal(meta.metaonticMedia.media[0].localPath, '/full.mp4');
  const resultEvent = { type: 'tool/result', seq: 7, data: { turn: 3, name: 'video_generate', meta } };
  assert.deepEqual(JSON.parse(JSON.stringify(c.videoMediaFromEvent(resultEvent).map(item => item.localPath))), ['/one.mp4', '/two.mp4']);
  const delivered = { type: 'deliverables/presented', seq: 8, data: { turn: 3, files: [
    { path: '/full.mp4', description: '30秒完整成片' },
    { path: '/segments/one.mp4', description: '第1段' },
  ] } };
  assert.deepEqual(JSON.parse(JSON.stringify(c.deliveredVideoMedia(delivered).map(item => item.localPath))), ['/full.mp4']);
  const definition = c.createVideoDeliveryDefinition();
  assert.deepEqual(JSON.parse(JSON.stringify(definition.match(delivered))), { id: 'delivery:8', role: 'start' });
  const state = definition.start({}, { event: delivered });
  const node = definition.buildViewNode({ key: 'k', id: 'n', state });
  assert.equal(node.data.media[0].label, '完整成片 · 30秒完整成片');
  assert.equal(node.visibility, 'visible');
});

test('单段最终结果和旧会话只展示完整视频，暂停和多段仍显示分段', () => {
  const one = {index:1,status:'succeeded',localPath:'/segments/1.mp4',taskId:'one'};
  const result = {status:'succeeded',merged:true,videoPath:'/film.mp4',segments:[one]};
  const preview = value => c.mediaPreviewMeta(value,'video_generate').media;
  assert.equal(preview(result).length,1);
  assert.equal(preview(result)[0].localPath,'/film.mp4');
  assert.equal(preview({...result,merged:false,videoPath:null})[0].label,'完整视频');
  assert.equal(preview({...result,paused:true,remainingSeconds:5,merged:false})[0].label,'第1段');
  assert.equal(preview({...result,segments:[one,{...one,index:2,localPath:'/segments/2.mp4'}]}).map(v=>v.label).join(','),'完整视频,第1段,第2段');
  const meta={metaonticWorkbench:{phase:'complete',completed:1},metaonticMedia:{version:1,media:[...preview(result),{kind:'video',label:'第1段',localPath:one.localPath}]}};
  assert.equal(c.videoMediaFromMeta(meta).length,1);
  assert.equal(c.previewMediaFromBlock({kind:'tool-result',meta},'video_generate').length,1);
});
