import type { ImageRef } from '../../../../businesses/canvas/types.js';
import { ImageDownload, ImagePreview } from '../MediaPreview.js';

export function ImageAssetNode({ image, preview, useImage, animate }: { animate:()=>void; image: ImageRef; preview: (image:ImageRef)=>void; useImage:()=>void }) {
  return <>
    <ImagePreview image={image} preview={preview} />
    <footer className="nodrag nopan"><ImageDownload image={image} />
      <button onClick={useImage}>继续改图</button><button onClick={animate}>做成视频</button></footer>
  </>;
}
