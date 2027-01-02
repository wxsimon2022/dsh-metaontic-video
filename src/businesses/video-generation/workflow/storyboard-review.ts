import { inspectStoryboardTable } from './storyboard-shots.js';
import { pendingScriptQuestions } from './script-questions.js';
import { captureScriptResult, visibleScriptMessage } from './script-capture.js';
/** 监听当前会话的真实展示事件；审核提问不能仅凭 present 登记放行。 */
import path from 'node:path';
import { createHash } from 'node:crypto';
import { stat, readdir, readFile } from 'node:fs/promises';
import { appendRequestLog } from '../../../shared/utils/logging.js';

/** 分镜图：png/jpg/webp/svg，且文件名或描述里带「分镜/示意/storyboard」。 */
const STORYBOARD_FILE = /storyboard|分镜|示意/i;
const IMAGE_FILE = /\.(png|jpe?g|webp|svg)$/i;

/** 只比用户真正读到的字：Markdown 标记与空白不算差异，图片/链接语法留文字。 */
function readableText(value) {
  return String(value || '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#*`>|~_\-\s]/g, '');
}
/** 相邻两字集合：顺序与排版变化都不影响，只看这些字有没有出现在用户可见正文里。 */
function characterPairs(text) {
  const pairs = new Set();
  for (let index = 0; index + 2 <= text.length; index += 1) pairs.add(text.slice(index, index + 2));
  return pairs;
}
/** 本版脚本被本轮用户可见正文覆盖了多少：整理排版、补几句解说都不算差异；
 *  改写措辞、删段、只给摘要或文件链接会明显掉下来。 */
export const SCRIPT_COVERAGE_MIN = 0.7;
export function scriptCoverage(script, visible) {
  const target = readableText(script);
  if (!target) return 1;
  if (target.length < 2) return readableText(visible).includes(target) ? 1 : 0;
  const shown = characterPairs(readableText(visible));
  let hit = 0;
  for (const pair of characterPairs(target)) if (shown.has(pair)) hit += 1;
  return hit / characterPairs(target).size;
}

export function createStoryboardReviewGuard({ log = appendRequestLog } = {}) {
  const sessions = new WeakMap<object, {
    revision: number;
    draft?: { projectId: string; scriptPath: string; script: string };
    pending?: { stage: 'storyboard' | 'review'; image?: string; displayed: boolean };
    reminded?: Set<string>;
    sessionId?: string; turn: number; active: boolean; files: string[]; shown: Set<string>; awaitingReview: boolean; text: string; scriptText: string; captureReason?: string; messages:string[]; images:Map<string,Promise<string>> }>();
  /** 上一轮展示过本版脚本却没弹审核窗时留痕：正文单独成一条消息时助手常直接结束回合。 */
  async function reportMissing(state) {
    state.awaitingReview = false;
    await log({ event: 'storyboard_review_missing', reason: 'turn_ended_without_review_ask', sessionId: state.sessionId, turn: state.turn });
  }
  function stateFor(session, turn) {
    let state = sessions.get(session);
    if (state && Number.isInteger(turn) && turn !== state.turn && state.awaitingReview) void reportMissing(state);
    if (!state || (Number.isInteger(turn) && turn !== state.turn)) {
      state = { revision: 0, sessionId: session.id, turn, active: false, files: [], shown: new Set(), awaitingReview: false, text: '', scriptText: '', messages:state?.messages || [],images:state?.images || new Map() };
      sessions.set(session, state);
    }
    return state;
  }
  // 只跟踪本轮实际成功的普通项目工具，不从历史消息、工具文本或聊天内容恢复授权。
  function trackPresentation(tool) {
    return { ...tool, async execute(args, exec) {
      const session = exec?.agent?.session;
      const state = sessions.get(session);
      const revision = state?.revision;
      const result = await tool.execute(args, exec);
      if (state && sessions.get(session) === state && state.revision === revision) {
        if (tool.name === 'video_script' && result?.storyboardArguments?.captureScript) {
          // 新稿必须重新展示，不能沿用同轮上一稿的可见正文。
          state.scriptText = '';
          state.captureReason = undefined;
          const { projectId, scriptPath } = result.storyboardArguments;
          state.draft = result.script ? { projectId, scriptPath, script: result.script } : undefined;
          state.pending = { stage: 'storyboard', displayed: false };
        } else if (args.action === 'storyboard' && args.captureScript === true &&
                   result?.status === 'draft' && result.reviewPreparation && result.path) {
          state.pending = { stage: 'review', image: path.resolve(result.path), displayed: false };
        }
      }
      return result;
    }};
  }

  function continueReview({ agent, turn, signal }) {
    const state = sessions.get(agent?.session);
    const next = state?.pending;
    if (!state || state.turn !== turn || !next?.displayed || signal?.aborted ||
        typeof agent.steer !== 'function' || state.reminded?.has(next.stage)) return;
    state.pending = undefined;
    (state.reminded ??= new Set()).add(next.stage);
    const text = next.stage === 'storyboard'
      ? '本轮完整脚本已展示。沿用 video_script 返回的 storyboardArguments 调用 video_project(action:storyboard)，再展示分镜并发起 review。'
      : '本轮分镜已展示。按 reviewPreparation 补齐本版参数，调用 video_project(action:review) 打开脚本审核窗。';
    agent.steer({ source: { kind: 'metaontic-review' }, content: [{ type: 'text',
      text: text + '仅继续原审核流程。不要重写脚本、重复展示或代替用户确认。若用户要求暂停、仅写脚本或仍需澄清，遵从用户要求。' }] });
  }

  function observe(session, event) {
    if (!session || typeof session !== 'object') return;
    const data = event?.data || {};
    if (!Number.isInteger(data.turn)) return;
    const state = stateFor(session, data.turn);
    if ((event.type==='tool/call' && !['compress','video_estimate'].includes(data.name) && !(data.name==='video_setup' && /"install"\s*:\s*false/.test(data.arguments))) || event.type==='turn/end' ||
        (event.type === 'user/message' && data.source?.kind === 'user')) {
      state.revision++;
      if (event.type !== 'tool/call' || data.name !== 'video_project') state.draft = undefined;
      state.pending = undefined;
    }
    if (event.type === 'turn/end') {
      if (state.awaitingReview) void reportMissing(state);
      return;
    }
    if (event.type === 'tool/call' && ['video_estimate', 'video_stage', 'video_project'].includes(data.name)) state.active = true;
    if (event.type === 'deliverables/presented') {
      // present 只登记最终成片，分镜图不走卡片；这里仅把登记过的分镜图留作提示用。
      const files = (data.files || []).filter(file => typeof file.path === 'string'
        && IMAGE_FILE.test(file.path) && STORYBOARD_FILE.test(file.path + ' ' + (file.description || ''))).map(file => file.path);
      if (files.length) { state.active = true; state.files = files; }
    }
    if (event.type === 'assistant/message') {
      // reasoning、工具参数、工具看图结果都不是用户可见正文。
      const content = data.message?.content;
      const text = visibleScriptMessage(content);
      state.text = (state.text + '\n' + text).slice(-250000);
      state.messages.push(text);
      while(state.messages.length>1 && state.messages.join('').length>250000)state.messages.shift();
      // 捕获只使用最近一条完整脚本消息，不能将多版正文拼接落盘。
      const capture = captureScriptResult(text);
      if (capture.body) {
        state.draft = undefined;
        state.scriptText = text;
        state.captureReason = undefined;
      } else if (text.trim()) {
        // 新稿有计时表或明确的脚本章节却不完整时，禁止回退写入上一版。
        const revision = /(?:^|\n)\s*\|[^\n]*(?:画面|时长|镜号|时间|visual|duration)[^\n]*\||^#{1,3}\s+[^\n]*(?:分镜表|待确认事项)/im.test(text);
        if (revision) { state.scriptText = ''; state.draft = undefined; }
        if (!state.scriptText && (revision || !state.captureReason)) state.captureReason = capture.reason;
      }
      let storyboard = false, currentBoard = false;
      for (const match of text.matchAll(/!\[[^\]]*\]\(\s*(?:<([^>]+)>|([^\s)]+))\s*\)/g)) {
        const target = match[1] || match[2];
        try {
          const full = path.resolve(session.header?.cwd || process.cwd(), decodeURI(target));
          if (full === state.pending?.image) currentBoard = true;
          state.shown.add(full);
          state.images.set(full,readFile(full).then(bytes=>createHash('sha256').update(bytes).digest('hex')).catch(()=>''));
          if (STORYBOARD_FILE.test(path.basename(full))) storyboard = true;
        } catch { /* malformed image target */ }
      }
      // 正文已经发出分镜图：这一轮再不弹审核窗就要留痕，下一轮补弹。
      if (storyboard) state.awaitingReview = true;
      if (state.pending && text.trim()) {
        state.pending.displayed = state.pending.stage === 'storyboard'
          ? !!capture.body && capture.body.includes('费用预估') &&
            !pendingScriptQuestions(capture.body).length && inspectStoryboardTable(capture.body).rows.some(row => row.valid)
          : currentBoard;
      }
    }
  }

  /**
   * 改稿后必须展示当前版：同目录里还有比已内嵌那张更新的分镜图，就说明新版没发出来。
   * 只看分镜图所在目录，避免把别的项目或别的素材算进来。
   */
  async function newerVersion(embedded: string[]): Promise<string> {
    const fresh = new Map<string, number>();
    for (const file of embedded) {
      try { const info = await stat(file); if (info.isFile()) fresh.set(file, info.mtimeMs); } catch { /* 文件没了按未展示处理 */ }
    }
    const byDir = new Map<string, number>();
    for (const [file, time] of fresh) byDir.set(path.dirname(file), Math.max(byDir.get(path.dirname(file)) || 0, time));
    for (const [dir, time] of byDir) {
      let entries: string[];
      try { entries = await readdir(dir); } catch { continue; }
      let newest = '';
      for (const entry of entries) {
        if (!IMAGE_FILE.test(entry) || !STORYBOARD_FILE.test(entry)) continue;
        const full = path.join(dir, entry);
        if (fresh.has(full)) continue;
        try {
          const info = await stat(full);
          if (!info.isFile()) continue;
          if (info.mtimeMs > time && info.mtimeMs > (newest ? (await stat(newest)).mtimeMs : 0)) newest = full;
        } catch { /* 读不到的文件不算新版 */ }
      }
      if (newest) return newest;
    }
    return '';
  }

  const linkHint = (target: string) => target
    ? `请先在独立的用户可见正文内嵌 ![分镜示意图](<${target}>) 并附 [打开原图](<${target}>)。`
    : '请先确认本版分镜图文件存在，再在独立正文内嵌图片并附原图链接。';

  async function gate(exec) {
    if (exec?.name !== 'ask_user_question' || !exec.agent?.session) return null;
    let args = exec.arguments;
    if (typeof args === 'string') { try { args = JSON.parse(args); } catch { return null; } }
    const questions = args?.questions || [];
    const review = questions.some(question => /script[_-]?review|脚本.*(?:审核|可以|通过|确认)|(?:审核|确认).*脚本/i.test([question.id, question.header, question.question].join(' ')));
    const state = sessions.get(exec.agent.session);
    // 只要真的发起了审核提问就不再算漏问；放行与否仍由下面的展示检查决定。
    if (review && state) state.awaitingReview = false;
    if (!review || (!args.requireStoryboard && !state?.active)) return null;
    if (args.requiredScriptText && !args.requiredProjectId) {
      // 以前要求正文逐字包含 script.md：助手把脚本整理成带标题、加「· 第 1 版」的展示版就会被误拦，
      // 审核窗一直开不出来。改成按覆盖率判断，仍能挡下摘要、删段与只给链接。
      const coverage = scriptCoverage(args.requiredScriptText, args.requiredProjectId ? state?.messages.join('\n') : state?.text);
      if (coverage < SCRIPT_COVERAGE_MIN) {
        const percent = Math.round(coverage * 100);
        await appendRequestLog({ event: 'storyboard_review_blocked', sessionId: exec?.agent?.session?.id, callId: exec?.callId, reason: 'script_text_mismatch', coverage: Math.round(coverage * 1000) / 1000 });
        return { kind: 'deny', reason: `脚本审核暂未打开：本版script.md正文只在本轮用户可见正文里出现 ${percent}%。`
          + '请把script.md正文原样贴进本轮正文再单独调用review；标题、加粗、表格这类排版差异不算问题，但不要改写措辞、删段，也不要只给文件链接或摘要。' };
      }
    }
    if(args.requiredProjectId) {
      const binding=args.requiredStoryboard;
      const parts=Array.isArray(args.requiredScriptParts)&&args.requiredScriptParts.length
        ? args.requiredScriptParts : [args.requiredScriptText];
      const visible=(state?.messages||[]).map(readableText);
      let messageIndex=0;
      const missingIndex=parts.findIndex(part=>{
        const expected=readableText(part);
        const found=visible.findIndex((text,index)=>index>=messageIndex&&text.includes(expected));
        if(found<0)return true;
        messageIndex=found+1;
        return false;
      });
      const scriptShown=missingIndex===-1;
      if(!binding || binding.projectId!==args.requiredProjectId || binding.scriptHash!==args.requiredScriptHash
        || path.resolve(binding.scriptPath)!==path.resolve(args.requiredScriptPath)) {
        return {kind:'deny',missingMaterials:[...(scriptShown?[]:['script']),'storyboard'],reason:'本项目分镜未绑定当前脚本版本，请先调用storyboard生成并展示本版分镜。'};
      }
      const shownHash=await state?.images.get(binding.path);
      const currentHash=await readFile(binding.path).then(bytes=>createHash('sha256').update(bytes).digest('hex')).catch(()=>'');
      const storyboardShown=!!shownHash && shownHash===binding.imageHash && currentHash===binding.imageHash;
      const missingMaterials=[...(scriptShown?[]:['script']),...(storyboardShown?[]:['storyboard'])];
      if(!scriptShown) {
        return {kind:'deny',missingMaterials,missingScriptPart:missingIndex+1,
          reason:parts.length>1?`当前版本脚本缺少第 ${missingIndex+1}/${parts.length} 页，须按顺序完整展示。`:'当前版本脚本尚未完整展示，不能用旧稿或多条摘要拼接通过。请完整展示当前稿件一次。'};
      }
      if(!storyboardShown) {
        return {kind:'deny',missingMaterials,reason:'本项目当前版本分镜尚未实际展示，或图片已改变。'+linkHint(binding.path)+'当前剧本已完整展示，无需重复贴出。'};
      }
      return null;
    }
    const embedded = [...(state?.shown || [])].filter(target => STORYBOARD_FILE.test(path.basename(target)));
    let ready = embedded.length > 0;
    if (ready) {
      for (const file of embedded) {
        try { if (!(await stat(file)).isFile()) ready = false; } catch { ready = false; }
      }
    }
    const stale = ready ? await newerVersion(embedded) : '';
    if (ready && !stale) return null;
    const target = stale || state?.files[0] || '';
    await appendRequestLog({ event: 'storyboard_review_blocked', sessionId: exec?.agent?.session?.id, callId: exec?.callId, reason: !ready ? 'missing_inline_storyboard' : 'stale_storyboard_version' });
    return { kind: 'deny', reason: (!ready
      ? '脚本审核暂未打开：本版分镜图还没有在用户可见正文里内嵌展示。交付卡片只登记最终成片，分镜图不走卡片，'
      : `脚本审核暂未打开：改稿后的新版分镜图还没展示（${stale}）。`)
      + linkHint(target)
      + 'present 与模型看图都不等于用户看到图，只有正文里真实渲染的图片才算；'
      + '正文发送完成后再单独调用 ask_user_question，不能与展示并行；不要重画或调用付费生成。' };
  }
  /** 本轮用户可见正文（只含 text 块）：脚本落盘的唯一来源，与放行判断用的是同一份累计文本。 */
  function visibleText(session) {
    return sessions.get(session)?.scriptText || '';
  }
  // 仅供补展示一次，不能作为落盘或审核依据。
  function takeDraftForDisplay(session, projectId, scriptPath) {
    const state = sessions.get(session);
    const draft = state?.draft;
    if (!draft || draft.projectId !== projectId || draft.scriptPath !== scriptPath) return;
    state.draft = undefined;
    state.pending = { stage: 'storyboard', displayed: false };
    return draft.script;
  }
  return { takeDraftForDisplay, observe, gate, trackPresentation, continueReview, visibleText, captureReason: session => sessions.get(session)?.captureReason };
}
