/** workflow/script-capture：脚本只在用户可见正文里生成一次，插件据此落 script.md。
 *  以前助手先用写文件工具把脚本写一遍、再在正文里重贴一遍，同一段内容要模型输出两次（实测多花 10–25 秒
 *  和等量 token）。现在正文就是唯一来源：这里从正文里截出脚本本体，去掉寒暄、分镜图与链接。 */

import { inspectStoryboardTable } from './storyboard-shots.js';

const IMAGE_OR_LINK = /^!?\[[^\]]*\]\([^)]*\)$/;
const ONLY_TARGET = /^<[^>]+>$/;
const RULE = /^([-*_]\s*){3,}$/;
const FENCE_LANGUAGES = new Set(['', 'md', 'markdown', 'text', 'txt', 'plaintext', 'script']);

function stripFrontMatter(text: string) {
  if (!text.startsWith('---\n')) return text;
  const match = text.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  // 两条水平线也可能包住整篇可见脚本。只剥离带键值的元数据。
  if (match && (!/^[^\s#|:][^:\n]*:(?:\s|$)/m.test(match[1]) || /^ {0,3}\|/m.test(match[1]))) return text;
  return match ? text.slice(match[0].length).replace(/^\n+/, '') : text;
}

function fencedBlocks(source: string) {
  const lines = source.split('\n');
  const blocks: Array<{ language: string; content: string }> = [];
  for (let index = 0; index < lines.length; index++) {
    const open = lines[index].match(/^ {0,3}(`{3,}|~{3,})[ \t]*([^\s`]*)[ \t]*$/);
    if (!open) continue;
    const marker = open[1];
    for (let end = index + 1; end < lines.length; end++) {
      const close = lines[end].match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
      if (close && close[1][0] === marker[0] && close[1].length >= marker.length) {
        blocks.push({ language: open[2].toLowerCase(), content: lines.slice(index + 1, end).join('\n') });
        index = end;
        break;
      }
    }
  }
  return blocks;
}

/** 展开 Markdown 脚本围栏：兼容整段围栏，以及前置说明后的唯一脚本围栏；不接受普通代码块。 */
function unwrapScriptFence(source: string) {
  const trimmed = source.trim();
  const whole = trimmed.match(/^(`{3,}|~{3,})[ \t]*([A-Za-z]*)[ \t]*\n([\s\S]*?)\n *\1$/);
  if (whole && FENCE_LANGUAGES.has(whole[2].toLowerCase())) return whole[3];
  const blocks = fencedBlocks(source).filter(block => FENCE_LANGUAGES.has(block.language));
  if (!blocks.length) return source;
  const titleOf = (content: string) => /^ {0,3}#\s+\S/m.test(stripFrontMatter(content));
  const tableOf = (content: string) => inspectStoryboardTable(stripFrontMatter(content)).found;
  const scriptLike = blocks.filter(block => titleOf(block.content) || tableOf(block.content));
  if (!scriptLike.length) return source;
  const best = scriptLike.find(block => titleOf(block.content) && tableOf(block.content))
    || scriptLike.find(block => titleOf(block.content)) || scriptLike.at(-1);
  return best.content;
}

function prepareScriptSource(text: any) {
  const source = String(text ?? '').replace(/\r\n?/g, '\n');
  return stripFrontMatter(unwrapScriptFence(source)).trim();
}

/** 统一脚本入口格式：第一个一级标题就是片名；可选的待确认章节由生成入口补齐。 */
export function normalizeScriptContract(text: any, options: any = {}) {
  let body = prepareScriptSource(text);
  let lines = body.split('\n');
  let titleAt = lines.findIndex(line => /^#\s+\S/.test(line.trim()));
  if (titleAt < 0) {
    const first = lines.findIndex(line => line.trim() && !RULE.test(line));
    if (first < 0) return '';
    const raw = lines[first].trim()
      .replace(/^#+\s*/, '')
      .replace(/^\*\*(.*?)\*\*.*$/, '$1')
      .replace(/^(?:片名|标题|title)\s*[:：]\s*/i, '')
      .trim();
    lines.splice(first, 1, `# ${raw || '视频脚本'}`);
    titleAt = first;
  } else {
    lines = lines.slice(titleAt);
  }
  body = lines.join('\n').trim();
  if (options.ensurePendingSection === true && !/^##\s+.*(?:待确认|确认事项)/m.test(body)) {
    body = `${body}\n\n## 待确认事项\n无`;
  }
  return body.trim();
}

/** 只截脚本本体：从片名起，到末尾；结尾的图片、链接、分隔线与空行丢掉，寒暄不会写进脚本。 */
export function captureScriptResult(text: any) {
  const normalized = prepareScriptSource(text);
  if (!normalized) return { body: '', reason: 'NO_SCRIPT_TEXT' };
  const lines = normalized.split('\n');
  let start = lines.findIndex(line => /^ {0,3}#\s+\S/.test(line));
  // 保留正文中的片名，避免从后面的「## 分镜表」开始截断短稿。
  if (start < 0) {
    const first = lines.findIndex(line => line.trim() && !RULE.test(line));
    let title = first >= 0 && /^\*\*[^*]+\*\*$/.test(lines[first].trim()) ? first : -1;
    for (let i = first; i >= 0 && i < lines.length; i++) {
      const line = lines[i].trim();
      // 无空格的片名和 Setext 标题也须通过下方分镜表校验。
      if (/^#[^#\s]/.test(line) || (line && !/[|#]/.test(line) && /^={2,}$/.test(lines[i + 1]?.trim() || ''))) {
        title = i;
        break;
      }
      if (/^#|[|]/.test(line)) break;
      if (/^\*\*《[^《》]+》\*\*$/.test(line)) {
        title = i;
        break;
      }
      const label = line.replace(/^\*\*((?:片名|标题|title)\s*[:：]?)\*\*/i, '$1')
        .replace(/^\*\*((?:片名|标题|title)\s*[:：].+)\*\*$/i, '$1');
      if (/^(?:《[^《》]+》|(?:片名|标题|title)\s*[:：]\s*\S.*)$/i.test(label)) {
        title = i;
        break;
      }
    }
    if (title >= 0) {
      const table = inspectStoryboardTable(lines.slice(title + 1).join('\n'));
      if (table.rows.some(row => row.valid)) start = title;
    }
  }
  if (start < 0) {
    const heading = lines.findIndex(line => /^ {0,3}#{2,3}\s+\S/.test(line));
    if (heading >= 0 && inspectStoryboardTable(lines.slice(heading).join('\n')).found) start = heading;
  }
  if (start < 0) return { body: '', reason: 'NO_SCRIPT_TITLE' };
  const kept = lines.slice(start);
  while (kept.length) {
    const line = kept[kept.length - 1].trim();
    if (!line || RULE.test(line) || IMAGE_OR_LINK.test(line) || ONLY_TARGET.test(line)) { kept.pop(); continue; }
    break;
  }
  const body = kept.join('\n').trim();
  if (!body) return { body: '', reason: 'NO_SCRIPT_TITLE' };
  if (body.length >= 200) return { body, reason: undefined };
  // 短片稿可能不足 200 字。仅接收包含完整计时分镜和待确认章节的结构化稿件。
  const inlinePending = /^ {0,3}(?:#{2,6}[ \t]+|\*\*)?(?:用户)?(?:待(?:用户)?确认(?:事项|问题)?|确认事项)(?:\*\*)?[：:](?:\*\*)?[ \t]*[^\s*#|]/m;
  if (!inlinePending.test(body) && !/^ {0,3}(?:#{2,6}[ \t]+[^\n]*(?:待确认|确认事项)[^\n]*|\*\*(?:用户)?(?:待(?:用户)?确认(?:事项|问题)?|确认事项)[:：]?\*\*[:：]?)[ \t]*\n\s*\S/m.test(body)) {
    return { body: '', reason: 'MISSING_PENDING_SECTION' };
  }
  const table = inspectStoryboardTable(body);
  if (!table.found) return { body: '', reason: 'STORYBOARD_TABLE_MISSING' };
  return table.rows.length && !table.errors.length && table.rows.every(row => row.valid && row.duration > 0)
    ? { body, reason: undefined }
    : { body: '', reason: 'STORYBOARD_TABLE_INVALID' };
}

export function captureScriptBody(text: any) {
  return captureScriptResult(text).body;
}

/** 只修复同一条可见消息内部的分块。优先保留原有换行，不能跨消息拼稿。 */
export function visibleScriptMessage(content: any) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const blocks = content.filter(block => block?.type === 'text' && typeof block.text === 'string');
  const parts = blocks.map(block => block.text);
  const separated = parts.join('\n');
  if (parts.length < 2 || blocks.length !== content.length || !separated.includes('|')) return separated;
  const complete = (source: string) => {
    const body = captureScriptBody(source);
    if (!body) return false;
    const table = inspectStoryboardTable(body);
    return table.rows.length > 0 && !table.errors.length && table.rows.every(row => row.valid && row.duration > 0);
  };
  if (complete(separated)) return separated;
  const continuous = parts.join('');
  return complete(continuous) ? continuous : separated;
}
