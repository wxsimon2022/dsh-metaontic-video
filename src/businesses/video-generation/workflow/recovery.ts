/** Keep the billing gate, review gate, status and executor on the same decision. */
export function recoveryMode(saved: any) {
  if (saved?.pendingTask) return saved.pendingTask.taskId && !saved.deliveryPending ? 'query' : 'unconfirmed';
  if (saved?.deliveryPending) return 'deliver';
  return 'produce';
}

export function recoveryOnly(saved: any) {
  const mode = recoveryMode(saved);
  if (mode === 'unconfirmed') throw Object.assign(new Error('原任务编号缺失或进度冲突，请先核对原提交，未重新生成。'), { code: 'RESUME_STATE_UNCONFIRMED' });
  return mode !== 'produce';
}

export function rebuildFailedStep(operation, pendingTask) {
  return !pendingTask && operation?.originalResult?.status === 'failed'
    && operation.originalResult.errorCode !== 'real_person_rejected' && !operation.retryUsed && !operation.phase;
}
