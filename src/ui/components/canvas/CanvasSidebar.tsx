import {CanvasIcon} from './CanvasIcon.js';
export function CanvasSidebar({quick,roles,merge,board,add,upload,browse,immersive,toggleScreen,motion,toggle,reduced}:{
  quick:(kind:'prompt'|'image'|'video')=>void;board:()=>void;roles:()=>void;merge:()=>void;
  immersive:boolean;toggleScreen:()=>void;browse:()=>void;add:(element:HTMLElement)=>void;upload:()=>void;motion:boolean;toggle:()=>void;reduced:boolean;
}) {
  return <aside>
    <button onClick={event=>add(event.currentTarget)} title="添加节点，也可双击画布空白处">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><small>添加节点</small>
    </button>
    <button onClick={()=>quick('prompt')}><CanvasIcon name="prompt"/><small>创意</small></button>
    <button onClick={board}><CanvasIcon name="storyboard"/><small>分镜</small></button>
    <button onClick={()=>quick('image')} title="添加图片节点 · I"><CanvasIcon name="image"/><small>图片</small></button>
    <button onClick={()=>quick('video')} title="添加视频节点 · V"><CanvasIcon name="video"/><small>视频</small></button>
    <button onClick={roles} title="角色库"><CanvasIcon name="character"/><small>角色</small></button>
    <button onClick={merge}><CanvasIcon name="layout"/><small>合并</small></button>
    <button onClick={upload} title="导入图片，也可拖入或粘贴图片">
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/>
        <circle cx="9" cy="10" r="1.5"/><path d="m4 18 5-4 3 2 5-5 4 4"/></svg><small>导入图片</small>
    </button>
    <button onClick={browse} title="查找并定位节点（/）" aria-keyshortcuts="/">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/></svg><small>节点目录</small>
    </button>
    <button onClick={toggleScreen} aria-pressed={immersive}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3H3v6m12-6h6v6M3 15v6h6m6 0h6v-6"/></svg>
      <small>{immersive?'退出全屏':'全屏画布'}</small>
    </button>
    <button onClick={toggle} disabled={reduced} aria-pressed={motion && !reduced} aria-label="连线动效"
      title={reduced?'系统已开启减少动态效果':motion?'暂停连线动效':'开启连线动效'}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 16h4c5 0 5-8 10-8h5m-4-4 4 4-4 4"/>
        <path d={motion && !reduced?'M15 15v5m5-5v5':'m15 15 5 3-5 3z'}/></svg><small>连线动效</small>
    </button>
  </aside>;
}
