import { canvasSpec } from '../../../businesses/image-spec.js';
import { versionKey, type ImageConfig, type ImageVersion } from '../../../businesses/canvas/types.js';
import { CanvasSelect } from './CanvasSelect.js';
import { ImageDownload } from './MediaPreview.js';

export function ImageHistory({ versions, shown, select, restore }: {
  versions:ImageVersion[]; shown:ImageVersion; select:(id:string)=>void; restore:(config:ImageConfig)=>void;
}) {
  return <details className="mov-canvas-history nodrag nopan">
    <summary>历史版本 · {versions.length}</summary>
    <div className="mov-canvas-history-body nowheel">
    <CanvasSelect label="展示的历史版本" value={versionKey(shown)} placeholder="选择历史版本" onChange={select}
      options={versions.map((version,index)=>({value:versionKey(version),
        label:`第 ${versions.length-index} 版${version.completedAt ? ' · ' + new Date(version.completedAt).toLocaleString() : ''}`}))} />
    <dl>
      <dt>描述</dt><dd>{shown.config.prompt}</dd>
      <dt>模型</dt><dd>{shown.config.model}</dd>
      <dt>规格</dt><dd>{canvasSpec(shown.config)?.size.replace('x',' × ') || '未记录'} · 1 张</dd>
      {shown.config.reference && <><dt>参考图</dt><dd>{shown.config.reference.name}</dd></>}
      {shown.taskId && <><dt>任务</dt><dd>{shown.taskId}</dd></>}
      <dt>费用</dt><dd>{shown.billing ? '按渠道计费，未返回实际金额' : '无可用费用记录'}</dd>
    </dl>
    <footer><ImageDownload image={shown.image} /><button onClick={() => restore(shown.config)}>恢复该版配置</button></footer>
    </div>
  </details>;
}
