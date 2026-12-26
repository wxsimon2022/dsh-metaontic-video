import { rename } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';

// Only retry publishing the same temporary file, never the upstream task or the write.
// A sharing violation can be transient on Windows. Never unlink the destination first.
export async function publishFile(source:string, destination:string, move=rename, platform=process.platform) {
  const delays=[40,100,200,400];
  for(let attempt=0;;attempt++) {
    try {
      await move(source,destination);
      return;
    } catch(error) {
      if(platform!=='win32'||!['EPERM','EBUSY','EACCES'].includes(error?.code)||attempt>=delays.length) throw error;
      await wait(delays[attempt]);
    }
  }
}
