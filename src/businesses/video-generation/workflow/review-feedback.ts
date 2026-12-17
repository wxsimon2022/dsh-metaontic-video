/** 同一稿件的补充意见按先后保留。重发相同答复不重复追加。 */
export function appendFeedback(previous: string | undefined, current: string) {
  if (!previous) return current;
  if (previous === current || previous.endsWith('\n补充：' + current)) return previous;
  return previous + '\n补充：' + current;
}
