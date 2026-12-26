export function spokenText(prompt:string) {
  return [...prompt.matchAll(/[｛{]([^{}｛｝\r\n]+)[}｝]|(?:^|[\n；])(?:旁白|台词|口播|对白|配音|说|回答)[：:]\s*[“「"]([^”」"\r\n]+)[”」"]/gm)]
    .map(m=>m[1]||m[2]).join(' ');
}

export function transcriptCheck(expected:string,actual:string) {
  const clean=(s:string)=>[...s.toLowerCase().replace(/[\p{P}\s]/gu,'')];
  const a=clean(expected),b=clean(actual);
  if (!a.length || !b.length) return '需要原台词和转写文本';
  const i=a.findIndex((c,n)=>b[n]!==c);
  if (i<0 && a.length===b.length) return '转写文字一致，仍需听辨读音和口型';
  const at=i<0?a.length:i;
  return '第 '+(at+1)+' 字起有差异，原文「'+a.slice(at,at+12).join('')+'」，转写「'+b.slice(at,at+12).join('')+'」';
}

export function frameDistance(a:Uint8ClampedArray,b:Uint8ClampedArray) {
  let delta=0;
  for(let i=0;i<a.length;i+=4) for(let j=0;j<3;j++) delta+=Math.abs(a[i+j]-b[i+j]);
  return delta/(a.length*0.75);
}

export function sampleReport(frames:Uint8ClampedArray[],duration:number,planned:number) {
  const notes:string[]=[];
  if(Math.abs(duration-planned)>0.4) notes.push('实长 '+duration.toFixed(2)+' 秒，计划 '+planned+' 秒');
  const dark=new Uint8ClampedArray(frames[0].length);
  if(frames.some(f=>frameDistance(f,dark)<8)) notes.push('出现近黑采样帧，检查曝光或淡入淡出');
  if(frames.some((f,i)=>i>=2 && frameDistance(f,frames[i-1])<2 && frameDistance(f,frames[i-2])<2))
    notes.push('连续三次采样相似，复核定格或重复画面');
  return notes;
}

// Inspect a separate muted element. Canvas taint, timeout and decode failures never imply a pass.
export async function screenClip(url:string,planned:number,signal:AbortSignal) {
  const video=document.createElement('video'),canvas=document.createElement('canvas');
  canvas.width=64;canvas.height=36;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx) throw Error('浏览器不支持抽帧');
  video.muted=true;video.crossOrigin='anonymous';video.preload='metadata';
  const wait=(event:string,action:()=>void)=>new Promise<void>((resolve,reject)=>{
    if(signal.aborted) return reject(Error('已停止'));
    const clean=()=>{clearTimeout(timer);signal.removeEventListener('abort',fail);video.removeEventListener('error',fail);video.removeEventListener(event,done);};
    const done=()=>{clean();resolve();};
    const fail=()=>{clean();reject(Error('抽帧不可用，请手动播放检查视频权限或格式。'));};
    const timer=setTimeout(fail,8000);
    signal.addEventListener('abort',fail);video.addEventListener('error',fail);video.addEventListener(event,done);action();
  });
  try {
    await wait('loadedmetadata',()=>{video.src=url;});
    const duration=video.duration;
    if(!Number.isFinite(duration)||duration<=0) throw Error('无法读取视频时长');
    const frames:Uint8ClampedArray[]=[];
    const images:string[]=[];
    const sample=document.createElement('canvas');
    const scale=Math.min(1,640/Math.max(video.videoWidth,video.videoHeight));
    sample.width=Math.max(1,Math.round(video.videoWidth*scale));
    sample.height=Math.max(1,Math.round(video.videoHeight*scale));
    for(let i=0;i<9;i++) {
      await wait('seeked',()=>{video.currentTime=duration*(0.02+i*0.12);});
      if(i%4===0) {
        sample.getContext('2d')!.drawImage(video,0,0,sample.width,sample.height);
        images.push(sample.toDataURL('image/jpeg',0.78));
      }
      ctx.drawImage(video,0,0,64,36);
      frames.push(ctx.getImageData(0,0,64,36).data);
    }
    return {images,notes:sampleReport(frames,duration,planned),first:frames[0],last:frames[8]};
  } finally {video.removeAttribute('src');video.load();}
}
