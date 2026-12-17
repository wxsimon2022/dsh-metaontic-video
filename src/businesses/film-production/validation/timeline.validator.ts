export function validateTimeline(shots: any[], duration: number, start = 0) {
  let end = start;
  let previous: string | undefined;
  const ids = new Set();
  for (const shot of shots) {
    if (!shot.shot_id || ids.has(shot.shot_id)) throw Error('DUPLICATE_OR_MISSING_ID');
    ids.add(shot.shot_id);
    if (!Number.isSafeInteger(shot.start_ms) || !Number.isSafeInteger(shot.end_ms) || shot.end_ms <= shot.start_ms) {
      throw Error(`GAP_OR_OVERLAP:镜头 ${shot.shot_id} 的区间 ${shot.start_ms}–${shot.end_ms}ms 无效，起止时间必须是整数毫秒且结束晚于开始。`);
    }
    if (shot.start_ms !== end) {
      throw Error(`GAP_OR_OVERLAP:镜头 ${shot.shot_id} 从 ${shot.start_ms}ms 开始，应接在 ${previous ? '镜头 ' + previous + ' 的结束点' : '时间线起点'} ${end}ms。把受影响的相邻镜头放在同一次修订中，并同步 duration_ms。`);
    }
    if (shot.duration_ms !== undefined && shot.duration_ms !== shot.end_ms - shot.start_ms) {
      throw Error(`SHOT_DURATION_MISMATCH:镜头 ${shot.shot_id} 的 duration_ms 应为 ${shot.end_ms - shot.start_ms}。`);
    }
    end = shot.end_ms;
    previous = shot.shot_id;
  }
  if (end !== start + duration) throw Error(`DURATION_MISMATCH:时间线结束于 ${end}ms，目标结束点为 ${start + duration}ms。${previous ? `末镜 ${previous}，全片${end < start + duration ? "还差" : "超出"} ${Math.abs(start + duration - end)}ms。请按剧情调整镜头区间，同步相邻切点和 duration_ms。` : "请补齐镜头。"}`);
}
