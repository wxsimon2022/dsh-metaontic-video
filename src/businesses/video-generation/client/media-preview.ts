/** 使用宿主已鉴权api/file路由，不能直接给WebView传本机file://地址。 */
export function localMediaUrl(file, base) {
  if (typeof file !== 'string' || /[\u0000-\u001f\u007f]/.test(file) || !/^(?:\/(?!\/)|[a-z]:[/\\])/i.test(file)) return '';
  if (typeof base !== 'string' || (!/^https?:/i.test(base) && !base.startsWith('dsh-app://app/'))) return '';
  try { return new URL(`api/file?path=${encodeURIComponent(file)}`, base).href; } catch { return ''; }
}
export function remoteMediaUrl(value) {
  try { const url = new URL(String(value || '')); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : ''; } catch { return ''; }
}
export function previewMediaFromBlock(block, toolName) {
  if (!block || !('kind' in block) || block.isError) return [];
  const projected = block.meta?.metaonticMedia;
  if (projected?.version === 1 && Array.isArray(projected.media)) return visibleResultMedia(block.meta).filter(item => item && ['video', 'image'].includes(item.kind)).slice(0, 40);
  // 旧会话没有结构化展示元信息时，只解析已有结果里的真实Markdown媒体链接。
  const text = (Array.isArray(block.content) ? block.content : []).filter(p => p.type === 'text').map(p => p.text || '').join('\n');
  const media = [], seen = new Set();
  for (const match of text.matchAll(/\[([^\]]*)\]\(\s*(?:<([^>]+)>|([^\s)]+))\s*\)/g)) {
    const source = match[2] || match[3];
    if (seen.has(source)) continue;
    let kind = /\.(png|jpe?g|webp|gif|svg)(?:[?#]|$)/i.test(source) || /图片|参考图/.test(match[1]) || toolName === 'video_prepare_image' ? 'image'
      : /\.(mp4|webm|mov|m4v)(?:[?#]|$)/i.test(source) || /视频|第.*段/.test(match[1]) ? 'video' : '';
    if (!kind) continue;
    seen.add(source);
    let url = remoteMediaUrl(source);
    let file = '';
    if (!url) { try { file = decodeURI(source); } catch { continue; } }
    media.push({ kind, label: match[1] || (kind === 'image' ? '图片' : '视频'), ...(url ? { url } : { localPath: file }) });
    if (media.length >= 40) break;
  }
  return media;
}
export function createMediaPreview({ React, h }: any) {
  function MediaVideo({ source, label, error }: any) {
    const ref = React.useRef(null);
    const [playing, setPlaying] = React.useState(false);
    React.useEffect(() => { setPlaying(false); }, [source]);
    return h('div', { className: 'mov-media-video-shell' }, [
      h('video', {
        key: source, ref, src: source, controls: true, playsInline: true, preload: 'metadata', onError: error,
        onPlay: () => setPlaying(true), onPause: () => setPlaying(false), onEnded: () => setPlaying(false),
        className: 'mov-media-video', 'aria-label': label, referrerPolicy: 'no-referrer',
      }),
      !playing ? h('button', {
        key: 'play', type: 'button', className: 'mov-media-play', 'aria-label': `播放${label}`,
        onClick: () => { const video = ref.current; if (video) Promise.resolve(video.play()).catch(() => {}); },
      }, [h('span', { key: 'icon', className: 'mov-media-play-icon', 'aria-hidden': true }, '▶'), h('span', { key: 'text' }, '播放')]) : null,
    ]);
  }
  function MediaItem({ item, toolName, loadImage, onUse, renderActions }: any) {
    const [attachmentUrl, setAttachmentUrl] = React.useState('');
    React.useEffect(() => {
      let active = true;
      setAttachmentUrl('');
      if (item.attachment && typeof loadImage === 'function') {
        Promise.resolve().then(() => loadImage(item.attachment)).then(url => {
          if (active && typeof url === 'string' && (/^blob:/.test(url) || /^data:image\/(?:png|jpeg|webp|gif|avif);/i.test(url) || remoteMediaUrl(url))) setAttachmentUrl(url);
        }).catch(() => {});
      }
      return () => { active = false; };
    }, [item.attachment, loadImage]);
    const sources = [...new Set([localMediaUrl(item.localPath, document.baseURI), remoteMediaUrl(item.url), attachmentUrl].filter(Boolean))];
    const signature = sources.join('\n');
    const [index, setIndex] = React.useState(0);
    const [failed, setFailed] = React.useState(false);
    const [zoom, setZoom] = React.useState(false);
    const [loadedSource, setLoadedSource] = React.useState('');
    React.useEffect(() => { setIndex(0); setFailed(false); setZoom(false); }, [signature]);
    React.useEffect(() => {
      if (!zoom) return;
      const previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      const closeOnEscape = event => { if (event.key === 'Escape') setZoom(false); };
      window.addEventListener('keydown', closeOnEscape);
      return () => {
        document.body.style.overflow = previousOverflow;
        window.removeEventListener('keydown', closeOnEscape);
      };
    }, [zoom]);
    const source = sources[index] || '';
    const error = () => { if (index + 1 < sources.length) setIndex(index + 1); else setFailed(true); };
    const label = String(item.label || (item.kind === 'image' ? '图片' : '视频'));
    const generatedImage = item.kind === 'image' && toolName === 'video_prepare_image';
    const media = !source || failed ? h('p', { role: 'status', className: 'mov-media-error' }, item.kind === 'image'
      ? generatedImage ? '图片预览无法加载，本地文件可能已移动或图片链接已过期。' : '图片预览无法加载，文件可能已移动或链接已过期。请尝试打开原图。'
      : '视频预览无法播放，可能是文件已移动、链接已过期或编码不受支持。请尝试打开原视频或下载后播放。')
      : item.kind === 'image' ? h('button', {
        type: 'button', className: `mov-media-image-button${loadedSource === source ? ' is-loaded' : ''}`,
        onClick: () => setZoom(value => !value), 'aria-label': zoom ? `关闭${label}放大预览` : `放大${label}`,
      }, h('img', {
        src: source, alt: label, loading: 'lazy', onLoad: () => setLoadedSource(source), onError: error,
        className: 'mov-media-image', referrerPolicy: 'no-referrer',
      }))
      : h(MediaVideo, { source, label, error });
    return h('figure', { className: 'mov-media-item', 'data-media-kind': item.kind }, [
      h('figcaption', { key: 'caption', className: 'mov-media-caption' }, label),
      h('div', {
        key: 'body', className: zoom ? 'mov-media-surface is-zoom' : 'mov-media-surface',
        ...(zoom ? { role: 'dialog', 'aria-modal': 'true', 'aria-label': `${label}放大预览` } : {}),
        onClick: event => { if (zoom && event.target === event.currentTarget) setZoom(false); },
      }, [
        media,
        zoom ? h('button', { key: 'close', type: 'button', className: 'mov-media-close', onClick: () => setZoom(false), 'aria-label': '关闭图片预览' }, '关闭') : null,
      ]),
      sources.length || generatedImage ? h('div', { key: 'links', className: 'mov-media-links' }, [
        generatedImage
          ? item.localPath && localMediaUrl(item.localPath, document.baseURI)
            ? h('a', { key: 'download', className: 'mov-media-download', href: localMediaUrl(item.localPath, document.baseURI), download: String(item.localPath).split(/[\\/]/).filter(Boolean).at(-1) || 'image' }, '下载图片')
            : h('span', { key: 'unavailable', role: 'status', className: 'mov-media-download-unavailable' }, '本地图片暂不可下载')
          : h('a', { key: 'open', href: source || sources[0], target: '_blank', rel: 'noopener noreferrer', referrerPolicy: 'no-referrer' }, item.kind === 'image' ? '打开原图' : '打开原视频'),
        item.localPath && onUse ? h('button', { key: 'use', type: 'button', onClick: () => onUse(item) }, '用于当前对话') : null,
        !generatedImage && item.localPath && remoteMediaUrl(item.url) ? h('a', { key: 'remote', href: remoteMediaUrl(item.url), target: '_blank', rel: 'noopener noreferrer', referrerPolicy: 'no-referrer' }, '上游链接') : null,
      ]) : null,
      renderActions ? renderActions(item) : null,
    ]);
  }
  function MediaPreview({ block, toolName, items: suppliedItems, initialLimit = 2, loadImage, onUse, renderActions }: any) {
    const items = suppliedItems || previewMediaFromBlock(block, toolName);
    const [expanded, setExpanded] = React.useState(false);
    if (!items.length) return null;
    const visible = expanded ? items : items.slice(0, initialLimit);
    return h('section', { className: 'mov-media-preview', 'aria-label': '生成结果预览', 'data-field': 'media-preview' }, [
      h('style', { key: 'styles' }, `
        .mov-media-preview{margin-top:12px;min-width:0;color:var(--dsw-alias-label-primary,inherit)}
        .mov-media-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:12px;min-width:0}
        .mov-media-item{margin:0;min-width:0;border:1px solid var(--dsw-alias-border-l2,#dfe3eb);border-radius:10px;overflow:hidden}
        .mov-media-caption{padding:8px 12px;font-size:13px;font-weight:600;overflow-wrap:anywhere}
        .mov-media-surface{min-width:0;background:var(--dsw-specific-input-major,#f5f6f8)}
        .mov-media-image-button{position:relative;display:flex;align-items:center;justify-content:center;width:100%;min-height:180px;padding:0;border:0;background:var(--dsw-specific-input-major,#f5f6f8);cursor:zoom-in}
        .mov-media-image-button:not(.is-loaded)::after{content:'';position:absolute;width:22px;height:22px;border:2px solid rgba(100,110,125,.22);border-top-color:#247bbf;border-radius:50%;animation:mov-media-spin .8s linear infinite}
        .mov-media-image{display:block;width:100%;max-height:320px;object-fit:contain;opacity:0;transition:opacity 160ms ease-out}
        .mov-media-image-button.is-loaded .mov-media-image{opacity:1}
        .mov-media-surface.is-zoom{position:fixed;z-index:2147483000;inset:0;display:grid;place-items:center;box-sizing:border-box;width:100vw;height:100vh;padding:52px 16px 16px;background:rgba(0,0,0,.82)}
        .mov-media-surface.is-zoom .mov-media-image-button{width:100%;height:100%;min-height:0;background:transparent;cursor:zoom-out}
        .mov-media-surface.is-zoom .mov-media-image{width:auto;max-width:100%;max-height:100%;object-fit:contain}
        .mov-media-video-shell{position:relative;background:#10131a}
        .mov-media-video{display:block;width:100%;max-height:420px;background:#10131a;object-fit:contain}
        .mov-media-play{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:inline-flex;align-items:center;gap:8px;padding:8px 14px;border:1px solid rgba(255,255,255,.55);border-radius:999px;background:rgba(16,19,26,.76);color:#fff;font-size:13px;font-weight:500;line-height:1;cursor:pointer;transition:background-color 140ms ease,border-color 140ms ease}
        .mov-media-play:hover{background:rgba(16,19,26,.92);border-color:#fff}
        .mov-media-play-icon{font-size:11px;transform:translateX(1px)}
        .mov-media-links{display:flex;gap:16px;flex-wrap:wrap;padding:8px 12px;font-size:12px}
        .mov-media-links a{color:var(--dsw-alias-link,#247bbf);text-decoration:underline;overflow-wrap:anywhere}
        .mov-media-download{display:inline-flex;align-items:center;border:1px solid var(--dsw-alias-border-l2,#dfe3eb);border-radius:6px;padding:5px 10px;background:var(--dsw-alias-settings-card-fill,#fff);font-weight:600;text-decoration:none!important}
        .mov-media-download-unavailable{color:var(--dsw-alias-label-caption,#737b8b)}
        .mov-media-error{margin:0;padding:18px 12px;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-caption,#737b8b)}
        .mov-media-more{margin-top:10px;border:1px solid var(--dsw-alias-border-l2,#dfe3eb);border-radius:6px;padding:6px 10px;background:transparent;color:inherit;cursor:pointer}
        @keyframes mov-media-spin{to{transform:rotate(360deg)}}
        .mov-media-close{position:fixed;z-index:1;top:12px;right:16px;background:rgba(20,24,32,.72);color:#fff;border:1px solid rgba(255,255,255,.42);border-radius:6px;padding:6px 12px;cursor:pointer}
        .mov-media-image-button:focus-visible,.mov-media-play:focus-visible,.mov-media-more:focus-visible,.mov-media-close:focus-visible{outline:2px solid #247bbf;outline-offset:2px}
      `),
      h('div', { key: 'grid', className: 'mov-media-grid' }, visible.map(item => h(MediaItem, { key: `${item.kind}:${item.id || item.localPath || item.url}`, item, toolName, loadImage, onUse, renderActions }))),
      items.length > initialLimit ? h('button', { key: 'more', type: 'button', className: 'mov-media-more', onClick: () => setExpanded(!expanded), 'aria-expanded': expanded }, expanded ? '收起其他成果' : `展开其他成果（${items.length - initialLimit}）`) : null,
    ]);
  }
  return { MediaPreview };
}

// 旧会话曾同时保存单段成片与中间文件，只在明确完成一段时折叠。
export function visibleResultMedia(meta: any) {
  const items = meta.metaonticMedia.media;
  const state = meta.metaonticWorkbench;
  if (state?.phase !== 'complete' || state.completed !== 1 || state.remaining > 0) return items;
  const videos = items.filter(item => item?.kind === 'video');
  if (videos.length !== 2 || !videos.some(item => item.label === '完整视频' && (item.localPath || item.url))) return items;
  return items.filter(item => item?.kind !== 'video' || item.label !== '第1段');
}
