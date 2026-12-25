import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { probeMedia } from '../media/assets/ffmpeg.js';
import { mergeClips } from '../video-generation/media/merge.js';
import type { ExportRun } from './types.js';

export const validId=(value:unknown):value is string=>typeof value==='string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(value);

export async function measureClip(file:string, config:any) {
  const media=await probeMedia(file,config,undefined);
  const seconds=media?.videoDurationSeconds || media?.durationSeconds;
  if (!media?.width || !media.height || !Number.isFinite(seconds) || seconds<=0) {
    throw Error('无法核实视频时长，请检查 FFprobe 和源片。');
  }
  return seconds;
}

// Only registered clip IDs are accepted. Paths and output names are host-owned.
export function createVideoExports(root:string, output:()=>string, config:any, download:(id:string)=>Promise<string>) {
  const jobs=new Map<string,ExportRun>();
  const folder=path.join(root,'canvas-exports');
  const file=(id:string)=>path.join(folder,id+'.json');
  async function save(run:ExportRun) {
    const temp=file(run.id)+'.'+randomUUID();
    try {
      await writeFile(temp,JSON.stringify(run),{mode:0o600,flag:'wx'});
      await rename(temp,file(run.id));
    } finally { await rm(temp,{force:true}).catch(()=>{}); }
  }
  async function work(run:ExportRun, out:string) {
    const files:string[]=[];
    const temp=out+'.partial.mp4';
    try {
      let expected=0;
      for (const id of run.clips) {
        run.message='准备片段 '+(files.length+1)+' / '+run.clips.length;
        const source=await download(id);
        expected+=await measureClip(source,config);
        files.push(source);
      }
      run.message='正在合并并校验成片…';
      // Normalize codecs, frame rates and mixed audio tracks from independent generations.
      await mergeClips({...config,mergeMode:'reencode'},files,temp);
      const seconds=await measureClip(temp,config);
      if (Math.abs(seconds-expected)>Math.max(.35,files.length*.08)) throw Error('duration mismatch');
      await rename(temp,out);
      Object.assign(run,{state:'complete',localPath:out,seconds,message:'成片已导出'});
    } catch {
      run.state='failed';
      run.message=files.length<run.clips.length
        ? '片段 '+(files.length+1)+' 无法下载或读取，请检查原片和 FFprobe。'
        : '合并或校验失败，请检查 FFmpeg、磁盘空间及输出目录。原片已保留。';
    } finally {
      await rm(temp,{force:true}).catch(()=>{});
      try { await save(run); } finally { jobs.delete(run.id); }
    }
  }
  return async (action:string,id:string,clips?:string[])=>{
    if (!validId(id)) return Response.json({rejected:true,message:'导出编号无效。'},{status:400});
    if (action==='export-status') {
      const active=jobs.get(id);
      if (active) return Response.json(active);
      const run:ExportRun | null=await readFile(file(id),'utf8').then(raw=>JSON.parse(raw)).catch(()=>null);
      if (run && run.state!=='running') return Response.json(run);
      return Response.json({id,state:'failed',clips:run?.clips || [],message:'导出已中断，可以重新合并，不会重新生成视频。'});
    }
    if (!Array.isArray(clips) || clips.length<2 || clips.length>30 || !clips.every(validId))
      return Response.json({rejected:true,message:'请按顺序连接 2–30 段已完成的视频。'},{status:400});
    const existing=jobs.get(id);
    if (existing) {
      if (existing.clips.length!==clips.length || existing.clips.some((clip,i)=>clip!==clips[i]))
        return Response.json({rejected:true,message:'导出编号已用于其他片段或顺序。'},{status:409});
      return Response.json(existing);
    }
    if (jobs.size>=2) return Response.json({rejected:true,message:'已有两个导出任务，请稍后重试。'},{status:429});
    const run:ExportRun={id,clips,state:'running',message:'正在准备本地文件…'};
    jobs.set(id,run);
    try {
      await mkdir(folder,{recursive:true,mode:0o700});
      await writeFile(file(id),JSON.stringify(run),{mode:0o600,flag:'wx'});
    } catch {
      jobs.delete(id);
      return Response.json({rejected:true,message:'无法创建导出任务，请核对记录或目录权限。'},{status:409});
    }
    void work(run,path.join(output(),'exports','canvas-'+id+'.mp4')).catch(()=>{});
    return Response.json(run);
  };
}
