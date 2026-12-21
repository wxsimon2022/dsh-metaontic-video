/** workflow/script-capture：脚本只在用户可见正文里生成一次，插件据此落 script.md。
 *  以前助手先用写文件工具把脚本写一遍、再在正文里重贴一遍，同一段内容要模型输出两次（实测多花 10–25 秒
 *  和等量 token）。现在正文就是唯一来源：这里从正文里截出脚本本体，去掉寒暄、分镜图与链接。 */

import { inspectStoryboardTable } from './storyboard-shots.js';

const IMAGE_OR_LINK = /^!?\[[^\]]*\]\([^)]*\)$/;
const ONLY_TARGET = /^<[^>]+>$/;
const RULE = /^([-*_]\s*){3,}$/;

/** 统一脚本入口格式：第一个一级标题就是片名；可选的待确认章节由生成入口补齐。 */
export function normalizeScriptContract(text: any, options: any = {}) {
  let body = String(text ?? '').replace(/\r\n?/g, '\n').trim();
  const fenced = body.match(/^```[a-zA-Z]*\n([\s\S]*?)\n?```$/);
  if (fenced) body = fenced[1].trim();
  if (body.startsWith('---\n')) {
    const end = body.indexOf('\n---', 4);
    if (end >= 0) body = body.slice(end + 4).replace(/^\n+/, '').trim();
  }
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
export function captureScriptBody(text: any) {
  const source = String(text ?? '').replace(/\r\n?/g, '\n');
  const fenced = source.trim().match(/^```(?:markdown|md)?[ \t]*\n([\s\S]*?)\n```$/i);
  const lines = (fenced?.[1] ?? source).split('\n');
  let start = lines.findIndex(line => /^ {0,3}#\s+\S/.test(line));
  // 保留正文中的片名，避免从后面的「## 分镜表」开始截断短稿。
  if (start < 0) {
    const first = lines.findIndex(line => line.trim() && !RULE.test(line));
    let title = first >= 0 && /^\*\*[^*]+\*\*$/.test(lines[first].trim()) ? first : -1;
    for (let i = first; i >= 0 && i < lines.length; i++) {
      const line = lines[i].trim();
      if (/^#|[|]/.test(line)) break;
      if (/^\*\*《[^《》]+》\*\*$/.test(line)) {
        title = i;
        break;
      }
      if (/^(?:《[^《》]+》|(?:片名|标题|title)\s*[:：]\s*\S.*)$/i.test(line)) {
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
  if (start < 0) return '';
  const kept = lines.slice(start);
  while (kept.length) {
    const line = kept[kept.length - 1].trim();
    if (!line || RULE.test(line) || IMAGE_OR_LINK.test(line) || ONLY_TARGET.test(line)) { kept.pop(); continue; }
    break;
  }
  const body = kept.join('\n').trim();
  if (body.length >= 200) return body;
  // 短片稿可能不足 200 字。仅接收包含完整计时分镜和待确认章节的结构化稿件。
  const inlinePending = /^ {0,3}(?:#{2,6}[ \t]+|\*\*)?(?:用户)?(?:待(?:用户)?确认(?:事项|问题)?|确认事项)(?:\*\*)?[：:](?:\*\*)?[ \t]*[^\s*#|]/m;
  if (!inlinePending.test(body) && !/^ {0,3}(?:#{2,6}[ \t]+[^\n]*(?:待确认|确认事项)[^\n]*|\*\*(?:用户)?(?:待(?:用户)?确认(?:事项|问题)?|确认事项)[:：]?\*\*[:：]?)[ \t]*\n\s*\S/m.test(body)) return '';
  const table = inspectStoryboardTable(body);
  return table.rows.length && !table.errors.length && table.rows.every(row => row.valid && row.duration > 0) ? body : '';
}
