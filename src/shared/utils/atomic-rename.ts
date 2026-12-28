import { rename } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';

// Only retry publishing the same temporary file, never the upstream task or the write.
// A sharing violation can be transient on Windows. Never unlink the destination first.
export async function publishFile(source:string, destination:string, move=rename, platform=process.platform) {
  return withFileLockRetry(() => move(source,destination), platform);
}

// Only for local reads, opening a handle or publishing a completed file. Never replay writes.
export async function withFileLockRetry<T>(operation:()=>Promise<T>, platform=process.platform):Promise<T> {
  const delays=[40,100,200,400];
  for(let attempt=0;;attempt++) {
    try {
      return await operation();
    } catch(error) {
      if(platform!=='win32'||!['EPERM','EBUSY','EACCES'].includes(error?.code)||attempt>=delays.length) throw error;
      await wait(delays[attempt]);
    }
  }
}
