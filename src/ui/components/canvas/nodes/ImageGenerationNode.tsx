import { IMAGE_RATIOS, canvasSpec, type ImageRatio, type ImageQuality } from '../../../../businesses/image-spec.js';
import { useEffect, useRef, useState } from 'react';
import type { CanvasNodeData, ImageConfig, ImageRef } from '../../../../businesses/canvas/types.js';
import { displayedVersion } from '../../../../businesses/canvas/types.js';
import { ImagePreview, ImageDownload } from '../MediaPreview.js';
import { ReferenceImage } from '../ReferenceImage.js';
import { CanvasSelect } from '../CanvasSelect.js';
import { ImageHistory } from '../ImageHistory.js';

interface Props {
  animate:()=>void;
  shared?: string;
  data: CanvasNodeData;
  models: string[];
  modelMessage: string;
  reloadModels: () => void;
  focus: boolean;
  linked: boolean;
  waiting: boolean;
  restore: (config: ImageConfig) => void;
  clearReference: () => void;
  patch: (patch: Partial<CanvasNodeData>) => void;
  generate: () => void;
  resume: () => void;
  upload: (files: File[]) => void;
  choose: () => void;
  preview: (image: ImageRef) => void;
  useImage: (image: ImageRef) => void;
}

export function imageModelLabel(model: string) {
  return model === 'doubao-seedream-5-5-261028' ? 'Seedream 5.5' : 'Seedream 5.0 Pro';
}

export function ImageGenerationNode({ animate, shared, data, models, modelMessage, reloadModels, focus, linked, waiting, restore, clearReference, patch, generate, resume, upload, choose, preview, useImage }: Props) {
  const promptInput = useRef<HTMLTextAreaElement>(null);
  const focused = useRef(false);
  const composing = useRef(false);
  const [composition, setComposition] = useState<string>();

  useEffect(() => {
    if (!focus || focused.current) return;
    const frame = requestAnimationFrame(() => {
      focused.current = true;
      promptInput.current?.focus({preventScroll:true});
    });
    return () => cancelAnimationFrame(frame);
  }, [focus]);
  const config = data.config!;
  const update = (fields: Partial<ImageConfig>) => patch({ config:{ ...config, ...fields } });
  const shown = displayedVersion(data);
  const image = shown?.image;
  const pending = data.pending;
  const run = pending?.run;
  const locked = pending && run?.state !== 'failed';
  const status = waiting ? '等待费用确认'
    : run?.state === 'running' ? (run.taskId ? '渠道正在生成图片' : '等待渠道接收任务…')
    : run?.state === 'failed' ? '图片生成失败'
    : run?.state === 'unknown' ? '需要核对原任务'
    : pending ? '正在核对提交结果…'
    : image ? '图片已生成' : '写下图片描述，再点下方「生成图片」查看费用确认';
  return <>
    {image ? <ImagePreview image={image} preview={preview} />
      : <div className="mov-canvas-preview mov-canvas-preview-status" role="status">{status}</div>}
    {image && <footer className="nodrag">
      <ImageDownload image={image} />
      <button onClick={() => useImage(image)}>继续改图</button><button onClick={animate}>做成视频</button>
    </footer>}
    {shared && <div className="mov-shared nodrag nowheel" title={shared}><strong>共享提示词</strong> {shared}</div>}
    <textarea className="nodrag nopan nowheel" aria-label="图片描述" ref={promptInput} maxLength={5000}
      placeholder={shared ? '补充本镜头的景别、动作与构图…' : '描述你想生成的图片……'} value={composition ?? config.prompt}
      onKeyDown={event => event.stopPropagation()} onKeyUp={event => event.stopPropagation()}
      onCompositionStart={event => {
        composing.current = true;
        setComposition(event.currentTarget.value);
      }}
      onCompositionEnd={event => {
        composing.current = false;
        update({prompt:event.currentTarget.value});
        setComposition(undefined);
      }}
      onChange={event => {
        const prompt = event.currentTarget.value;
        if (composing.current) setComposition(prompt);
        else if (prompt !== config.prompt) update({prompt});
      }} />
    <ReferenceImage image={config.reference} linked={linked} upload={upload} choose={choose}
      preview={preview} remove={clearReference} />
    <div className="mov-canvas-settings nodrag nopan">
      <CanvasSelect label="图片模型" value={config.model} options={models.map(value=>({value,label:imageModelLabel(value)}))}
        placeholder={config.model ? '所选模型不可用' : '选择图片模型'} onChange={model=>update({model})} />
      <CanvasSelect label="图片比例" value={config.ratio ?? '1:1'} placeholder="选择比例"
        options={IMAGE_RATIOS.map(value => ({value,label:value}))} onChange={ratio => update({ratio:ratio as ImageRatio})} />
      <CanvasSelect label="图片规格" value={config.quality ?? 'high'} placeholder="选择规格"
        options={[{value:'preview',label:'1K 预览'},{value:'high',label:'2K 高清'}]}
        onChange={quality => update({quality:quality as ImageQuality})} />
      <span className="mov-canvas-muted">{canvasSpec(config)?.size.replace('x', ' × ')} · 1 张</span>
      <details className="mov-canvas-parameters"><summary>模型详情</summary><div>{config.model || '未选择模型'}</div></details>
    </div>
    {(!models.length || modelMessage || run?.state === 'failed') && <footer className="nodrag nopan">
      {(modelMessage || !models.length) && <small role="status">{modelMessage || '正在检查图片模型…'}</small>}
      {(modelMessage || run?.state === 'failed') && <button onClick={reloadModels}>重新检查模型</button>}
    </footer>}
    {shown && <ImageHistory versions={data.results!} shown={shown} select={displayVersion => patch({displayVersion})} restore={restore} />}
    <footer className="mov-canvas-generation-footer nodrag nopan">
      {(image || run?.message) && <span className="mov-canvas-generation-status" role="status">
        {image && status}
        {!waiting && run?.message && <small>{run.message}</small>}
      </span>}
      {run?.state === 'unknown' && <button onClick={resume}>查询原任务</button>}
      <button className="mov-canvas-primary" disabled={composition !== undefined || waiting || Boolean(locked) || !models.includes(config.model) || (!shared && !config.prompt.trim())}
        onClick={generate}>{image ? '重新生成' : '生成图片'}</button>
    </footer>
  </>;
}
