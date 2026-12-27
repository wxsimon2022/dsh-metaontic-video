import { recoveryMode } from './recovery.js';
import path from 'node:path';
import { dshHome } from '../../../shared/paths/index.js';
import { DATA_DIR } from '../../../shared/constants/plugin.js';
import { approvedPlanReference, scriptDigest } from './project.js';
import { readOutcome } from './studio-outcome.js';
import { readPauseFile, resumeDirOf } from './resume.js';
import { readSegmentProgress } from './segment-review.js';

export async function dialogueStatus(project:any,current:boolean,exec:any) {
  const projectId=project.id;
  const board=project.storyboard;
  if(!current) {
    if(project.approved)return {phase:'stale',nextAction:'方案已变化，请重新核对材料并审核。'};
    if(!project.planning||!project.choice)return {phase:'requirements',nextTool:'video_project',nextArguments:{action:'prepare',projectId}};
    if(project.reviewFeedback||project.clarifications?.some(q=>q.status==='ANSWERED'||q.status==='PENDING'))
      return {phase:'revision',nextAction:'沿用已答需求，落实修改意见后展示新版脚本和分镜。'};
    if(!board)return {phase:'script',nextTool:project.filmSource?'video_project':'video_script',
      nextAction:project.filmSource?'使用已编译方案生成分镜。':'核对素材，已有脚本可直接生成分镜，无需重复写稿。'};
    if(await scriptDigest(board.scriptPath).catch(()=>null)!==board.scriptHash ||
      await scriptDigest(board.path).catch(()=>null)!==board.imageHash)
      return {phase:'stale',nextAction:'材料已变化，请重新展示脚本并生成分镜。'};
    return {phase:'script_review',scriptPath:board.scriptPath,storyboardPath:board.path,nextAction:'补齐展示后审核当前版。'};
  }
  const plan=approvedPlanReference(project);
  const result=await readOutcome(path.join(dshHome(),DATA_DIR),project,plan,true);
  if(!result && (!board || await scriptDigest(board.path).catch(()=>null)!==board.imageHash))
    return {phase:'stale',nextAction:'绑定分镜已变化，请重新生成并审核。'};
  if(!result)return {phase:'approved',nextAction:'仅确认脚本已批准。未找到本版交付记录，先核对原任务，避免重复扣费。'};
  if(result.status==='completed')return {phase:'complete',video:result.video,nextAction:'展示已交付视频。'};
  const resume=resumeDirOf(result.resume);
  const unknown={phase:'recovery_required',nextAction:'请核对原任务编号和暂停目录，不要重新提交。'};
  if(['submission_unknown','submission_in_progress','SUBMISSION_IN_PROGRESS'].includes(result.error))return unknown;
  if(!resume)return result.status==='failed'?{phase:'failed',error:result.error,nextAction:'先核对失败原因和原任务状态。'}:unknown;
  const saved=await readPauseFile(resume).catch(()=>null);
  if(!saved||saved.options?.projectId!==projectId||saved.toolName!==project.approved.name)return unknown;
  const progress={completed:saved.done,total:saved.plan.length,nextTool:saved.toolName,nextArguments:{resume}};
  const mode = recoveryMode(saved);
  if(mode==='unconfirmed')return unknown;
  if(mode==='query')return {...progress,phase:'task_pending',taskId:saved.pendingTask.taskId,nextAction:'仅续查原任务，不重复提交。'};
  if(mode==='deliver')return {...progress,phase:'delivery_pending',nextAction:'只恢复本地交付。'};
  const segment=await readSegmentProgress({...project,segmentResume:resume},exec);
  if(!segment)return unknown;
  if(segment.revisionFeedback)return {phase:'revision',segment,nextAction:'按本段反馈处理，暂不续拍。'};
  if(segment.phase==='segment_review')return {phase:segment.phase,segment,nextTool:'video_project',
    nextArguments:{action:'review_segment',resume},nextAction:'先展示本段，再发起审片。'};
  return {...progress,phase:segment.phase,segment,nextAction:'沿用原进度，下一段需确认费用。'};
}
