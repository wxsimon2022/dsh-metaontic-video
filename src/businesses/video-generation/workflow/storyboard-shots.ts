import { readable } from '../../film-production/approvals/approval.presenter.js';
/** workflow/storyboard-shots：从脚本正文里解析并校验真实分镜表。
 *  识别同时包含镜头或生成段编号与画面描述的 Markdown 表；没有就返回空，不编造镜头或秒数。
 *  渲染使用宽松解析；脚本审核和分镜生成使用严格校验，行数、逐行时长和总时长必须与同一份生成计划一致。 */

const isShotSizeColumn = (value: string) => /景别|镜别|shot\s*size/i.test(value);
const TITLE_COLUMN = /镜号|镜头|镜次|shot|^#\s*$|^镜$|^序号$|^编号$|^分镜(?:编号|序号|号)?$|^(?:生成)?(?:分段|段落|段)(?:编号|序号|号)?$/i;

const cells = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '')
  .split(/(?<!\\)\|/).map(value => value.trim().replace(/\\\|/g, '|'));

function parseDurationToken(value: string, allowBareSeconds: boolean) {
  const token = value.trim();
  if (!token) return null;
  const clock = token.match(/^(\d+):([0-5]\d(?:\.\d+)?)\s*[–—~～至-]\s*(\d+):([0-5]\d(?:\.\d+)?)$/);
  if (clock) return Number(((Number(clock[3])-Number(clock[1]))*60+Number(clock[4])-Number(clock[2])).toFixed(6));
  const range = token.match(/^(\d+(?:\.\d+)?)\s*(?:秒|s)?\s*[–—~～至-]\s*(\d+(?:\.\d+)?)\s*(?:秒|s)?$/i);
  if (range) return Number((Number(range[2]) - Number(range[1])).toFixed(6));
  const explicit = token.match(/^(\d+(?:\.\d+)?)\s*(?:秒|s)$/i);
  if (explicit) return Number(explicit[1]);
  return allowBareSeconds && /^\d+(?:\.\d+)?$/.test(token) ? Number(token) : null;
}

function durationOf(value: string, header: string) {
  value = value.replace(/^\*\*(.+)\*\*$/, '$1').trim();
  // Never treat a minute, frame count or part of a clock timestamp as seconds.
  if (/分钟|毫秒|分[）)]|帧|\b(?:min(?:utes?)?|ms|frames?)\b/i.test(header)) return null;
  const headerParts = header.split(/[\/／]/).map(part => part.trim()).filter(Boolean);
  const allowBareSeconds = /^(?:时长|时间|duration|time)\s*(?:[（(]\s*(?:秒|s)\s*[）)]|\s*秒|\s*s)$/i.test(header)
    || /^(?:时长|时间|duration|time)\s*[\/／]\s*(?:秒|s)$/i.test(header)
    || headerParts.some(part => /^(?:时长|时间|duration|time)\s*(?:[（(]\s*(?:秒|s)\s*[）)]|\s*秒|\s*s)$/i.test(part));
  // 合并时间列（如「全片时间 / 时长」）里的多个值必须各自有效且一致。
  const values = value.split(/\s*[\/／]\s*/).filter(Boolean);
  if (!values.length) return null;
  const parsed = values.map(item => parseDurationToken(item, allowBareSeconds));
  if (parsed.some(item => item == null || !Number.isFinite(item) || item <= 0)) return null;
  if (parsed.some(item => Math.abs(item - parsed[0]) > 1e-6)) return null;
  return parsed[0];
}

/** 解析第一张合格分镜表；保留坏行用于严格校验，渲染时只使用 valid 行。 */
export function inspectStoryboardTable(script: string) {
  const lines = script.split(/\r?\n/);
  const errors: string[] = [];
  let fenced = false;
  for (let i = 0; i < lines.length - 1; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) { fenced = !fenced; continue; }
    if (fenced || !lines[i].includes('|')) continue;
    const header = cells(lines[i]).map(value => value.replace(/^\*\*(.+)\*\*$/, '$1').trim()), separator = cells(lines[i + 1]);
    if (separator.length !== header.length || !separator.every(value => /^:?-+:?$/.test(value))) continue;
    const durationAt = header.findIndex(value => /时长|duration/i.test(value));
    const timeAt = durationAt >= 0 ? durationAt : header.findIndex(value => /时间|time/i.test(value));
    const titleAt = header.findIndex(value => !isShotSizeColumn(value) && TITLE_COLUMN.test(value));
    const visualAt = header.findIndex(value => /画面|visual|详情|描述|^分镜内容$/i.test(value));
    if (visualAt < 0 || titleAt === visualAt) continue;
    // 无编号列时，必须同时具备明确的时间/时长列和画面列，才认定为计时分镜表。
    if (titleAt < 0) {
      if (timeAt < 0) continue;
    } else if (header[titleAt].includes('段') && timeAt < 0) continue;
    const framingAt = header.findIndex(isShotSizeColumn);
    const viewAt = header.findIndex(value => /视角|机位角度|view\s*angle|angle|perspective/i.test(value));
    const moveAt = header.findIndex(value => /运镜|camera|movement/i.test(value));
    const cameraAt = [...new Set([framingAt, viewAt, moveAt].filter(index => index >= 0))].sort((a, b) => a - b);
    const soundAt = header.findIndex(value => /声音|音效|sound|sfx/i.test(value));
    const dialogueAt = header.findIndex(value => /台词|对白|dialogue/i.test(value));
    const rows: any[] = [];
    for (i += 2; i < lines.length && lines[i].includes('|') && lines[i].trim(); i++) {
      const row = cells(lines[i]);
      const rowNumber = i + 1;
      if (row.length !== header.length) {
        errors.push(`第${rowNumber}行列数为${row.length}，表头需要${header.length}列`);
        rows.push({ rowNumber, valid: false, raw: row, visual: row[visualAt] || '', title: titleAt >= 0 ? row[titleAt] || '' : '', duration: null, metaonticTime: '' });
        continue;
      }
      const visual = String(row[visualAt] || '').trim();
      const duration = timeAt >= 0 ? durationOf(String(row[timeAt] || ''),header[timeAt]) : null;
      if (!visual) errors.push(`第${rowNumber}行缺少画面描述`);
      rows.push({
        rowNumber,
        valid: Boolean(visual),
        raw: row,
        title: titleAt >= 0 ? row[titleAt] : '',
        visual,
        camera: cameraAt.map(index => index===framingAt?readable(row[index],0,'shot_size'):row[index]).filter(Boolean).join(' · '),
        sfx: soundAt >= 0 ? row[soundAt] || '' : '',
        dialogue: dialogueAt >= 0 && row[dialogueAt] ? [{ role: '剧本对白', line: row[dialogueAt] }] : [],
        ...(duration != null && duration > 0 ? { duration } : {}),
        metaonticTime: timeAt >= 0 ? row[timeAt] || '' : '',
        header,
      });
    }
    return { found: true, header, rows, errors };
  }
  return { found: false, header: [] as string[], rows: [] as any[], errors: ['没有找到带镜头编号（如镜号、序号、#）和「画面」列的分镜表'] };
}

/** 宽松解析：分镜示意图只画能解析到的有效行，不编造。 */
export function scriptStoryboardShots(script: string) {
  return inspectStoryboardTable(script).rows.filter(row => row.valid).map(row => ({
    title: row.title,
    visual: row.header.map((heading: string, index: number) => `${heading}：${isShotSizeColumn(heading)?readable(row.raw[index],0,'shot_size'):row.raw[index]}`).join('\n'),
    camera: row.camera,
    sfx: row.sfx,
    dialogue: row.dialogue,
    ...(row.duration > 0 ? { duration: row.duration } : {}),
    metaonticTime: row.metaonticTime,
  }));
}

/** Keep shot rows in the source storyboard. Project them onto the approved
 * generation boundaries only if every cut fits without splitting an action. */
function groupShots(rows: any[], plan: Array<{seconds:number}>) {
  const grouped = [];
  let index = 0;
  for (const step of plan) {
    let elapsed = 0;
    const shots = [];
    while (elapsed < step.seconds - 1e-6) {
      const shot = rows[index++];
      if (!shot || !(shot.duration > 0)) return rows;
      elapsed += shot.duration;
      shots.push(shot);
    }
    if (!shots.length || Math.abs(elapsed - step.seconds) > 1e-6) return rows;
    grouped.push(shots.length === 1 ? shots[0] : {
      ...shots[0], duration: Number(step.seconds), camera: shots[0].camera,
      visual: shots.map((shot,i) => `镜头${i+1}：${shot.duration}秒 ${shot.camera} ${shot.visual}`).join('；'),
      dialogue: shots.flatMap(shot => shot.dialogue), sfx: shots.map(shot => shot.sfx).filter(Boolean).join('；'),
    });
  }
  return index === rows.length ? grouped : rows;
}

/** 审核前必须闭合的结构契约；错误一次列清楚，避免用户批准一个执行不了的脚本。 */
export function validateStoryboardPlan(script: string, plan: Array<{ kind?: string; seconds: number }>, totalSeconds?: number) {
  const table = inspectStoryboardTable(script);
  const errors = [...table.errors];
  const expectedRows = Array.isArray(plan) ? plan : [];
  if (!errors.length && expectedRows.length && table.rows.length > expectedRows.length
      && table.header.some(value => /^(?:镜号|镜次|(?:镜头|分镜)(?:编号|序号|号)?|shot(?:\s*(?:no\.?|number|#))?)$/i.test(value))) {
    table.rows = groupShots(table.rows, expectedRows);
  }
  if (table.rows.length !== expectedRows.length) {
    errors.push(`分镜表有${table.rows.length}行，生成计划需要${expectedRows.length}行，逐行时长为 ${expectedRows.map(step=>step.seconds).join("、")} 秒。按生成段组织，一段内多个镜头写在同一行，保留原动作与对白，不新增生成段`);
  }
  table.rows.forEach((row, index) => {
    const expected = expectedRows[index];
    if (!expected) return;
    if (!(Number(row.duration) > 0)) errors.push(`第${index + 1}行缺少可识别的秒数`);
    else if (Number(row.duration) !== Number(expected.seconds)) errors.push(`第${index + 1}行是${row.duration}秒，计划要求${expected.seconds}秒`);
  });
  const actualTotal = table.rows.reduce((sum, row) => sum + (Number(row.duration) || 0), 0);
  const expectedTotal = totalSeconds == null ? expectedRows.reduce((sum, step) => sum + Number(step.seconds || 0), 0) : Number(totalSeconds);
  if (Math.abs(actualTotal - expectedTotal) > 1e-6) errors.push(`分镜表合计${actualTotal}秒，计划合计${expectedTotal}秒`);
  if (errors.length) {
    throw Object.assign(new Error(`分镜表未通过执行校验：${[...new Set(errors)].slice(0, 8).join('；')}。请按固定分段计划修订后重新展示。`), {
      code: 'STORYBOARD_PLAN_INVALID',
      diagnosticReason: !table.found ? 'TABLE_NOT_FOUND'
        : table.rows.length !== expectedRows.length ? 'ROW_COUNT'
        : table.errors.length ? 'TABLE_STRUCTURE'
        : table.rows.some((row,i) => Number(row.duration) !== Number(expectedRows[i].seconds)) ? 'ROW_DURATION'
        : 'TOTAL_DURATION',
      expectedRows: expectedRows.length,
      actualRows: table.rows.length,
    });
  }
  return { rows: table.rows, totalSeconds: actualTotal };
}

/** 专业编译项目的分镜按镜头拆分，不强求与生成段一一对应；仍要求结构完整、逐行有时长且总时长闭合。 */
export function validateStoryboardTimeline(script: string, totalSeconds: number) {
  const table = inspectStoryboardTable(script);
  const errors = [...table.errors];
  if (!table.rows.length) errors.push('分镜表没有有效行');
  table.rows.forEach((row, index) => {
    if (!(Number(row.duration) > 0)) errors.push(`第${index + 1}行缺少可识别的秒数`);
  });
  const actualTotal = table.rows.reduce((sum, row) => sum + (Number(row.duration) || 0), 0);
  if (Math.abs(actualTotal - Number(totalSeconds)) > 1e-6) errors.push(`分镜表合计${actualTotal}秒，项目时长${Number(totalSeconds)}秒`);
  if (errors.length) throw Object.assign(new Error(`分镜表未通过执行校验：${[...new Set(errors)].slice(0, 8).join('；')}。请按项目时长和真实镜头补全后重新展示。`), {
    code: 'STORYBOARD_TIMELINE_INVALID',
    diagnosticReason: !table.found ? 'TABLE_NOT_FOUND'
      : table.errors.length ? 'TABLE_STRUCTURE'
      : !table.rows.length ? 'ROW_COUNT'
      : table.rows.some(row => !(Number(row.duration) > 0)) ? 'ROW_DURATION' : 'TOTAL_DURATION',
  });
  return { rows: table.rows, totalSeconds: actualTotal };
}

/** 仅整理新生成的草稿。模型沿用旧表头时合并拍法，不改已审核的历史脚本。 */
export function compactCameraColumns(script: string) {
  const table = inspectStoryboardTable(script);
  if (!table.rows.length || table.errors.length) return script;
  const columns = [/^(镜别|景别)$/, /^视角$/, /^运镜$/].map(pattern => table.header.findIndex(name => pattern.test(name)));
  if (columns.includes(-1)) return script;
  const lines = script.split('\n');
  const start = table.rows[0].rowNumber - 3;
  const first = Math.min(...columns);
  for (let i = start; i < start + table.rows.length + 2; i++) {
    const row = cells(lines[i]);
    const camera = i === start ? '镜别 / 视角 / 运镜' : i === start + 1 ? '---'
      : columns.map(index => row[index] || '—').join(' / ');
    row[first] = camera;
    lines[i] = '| ' + row.filter((_, index) => index === first || !columns.includes(index))
      .map(value => value.replace(/\|/g, '\\|')).join(' | ') + ' |';
  }
  return lines.join('\n');
}
