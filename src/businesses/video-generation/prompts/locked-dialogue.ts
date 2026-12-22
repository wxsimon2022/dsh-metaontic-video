import { estimateDialogueMs, exceedsDialogueBudget } from '../../../agents/optimization/dialogue-budget.js';
export interface LockedLine {
  speaker: string;
  text: string;
}

/** Only explicit structured user quotes are enforced. Free-form descriptions are never guessed. */
export function checkedDialogue(value: unknown, durationSeconds: number): LockedLine[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 100 || value.some(line =>
    typeof line?.speaker !== 'string' || !line.speaker.trim() || /[\r\n]/.test(line.speaker) ||
    typeof line?.text !== 'string' || !line.text.trim() || /[\r\n]/.test(line.text))) {
    throw Object.assign(new Error('锁定对白需要逐句提供单行说话人和原话，不能省略或改写原文。'), {
      code: 'TOOL_INPUT_INVALID', diagnosticField: 'lockedDialogue',
    });
  }
  const characters = value.reduce((sum, line) => sum + (line.text.match(/\p{Script=Han}/gu)?.length || 0), 0);
  // Leave room for natural differences in delivery. This gate is only for clear overflow.
  if (exceedsDialogueBudget(value.reduce((total, entry) => total + estimateDialogueMs(entry.text), 0), durationSeconds * 1000)) {
    throw Object.assign(new Error(`原对白至少含 ${characters} 个汉字，按每秒约 4 字初估超过 ${durationSeconds} 秒预算。请保留原文，等待用户选择延长视频或明确同意精简对白。本次未请求文本模型。`), {
      code: 'TOOL_INPUT_INVALID', diagnosticField: 'lockedDialogue',
    });
  }
  return value;
}

export function lockedSpeech(line: LockedLine) {
  return `${line.speaker}：“${line.text}”`;
}

/** Check only the actual segment dialogue cells, in order. The same quote in notes does not satisfy the check. */
export function assertLockedDialogue(lines: LockedLine[], dialogueCells: string[]) {
  const timeline = dialogueCells.join('\n');
  let cursor = 0;
  for (const [index, line] of lines.entries()) {
    const expected = lockedSpeech(line);
    const at = timeline.indexOf(expected, cursor);
    if (at === -1) throw Object.assign(new Error(`第 ${index + 1} 句锁定对白未在分镜台词列按原说话人与顺序保留。请仅修订受影响的台词，当前稿未通过校验。`), {
      code: 'LOCKED_DIALOGUE_MISMATCH', diagnosticField: 'lockedDialogue',
    });
    cursor = at + expected.length;
  }
}
