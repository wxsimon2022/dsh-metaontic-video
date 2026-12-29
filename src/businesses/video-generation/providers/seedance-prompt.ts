import { renderActionTrack, continuityNotes } from '../director/execution.js';
import { cameraSequence, repeatedMoves } from '../director/direction.js';
import { dictionReview } from '../director/diction.js';
import { AUDIO_MARKER } from '../../../agents/audio/audio-timeline.js';
import { resolveAudioStrategy } from '../../../agents/audio/audio-strategy-resolver.js';
import { exceedsDialogueBudget } from '../../../agents/optimization/dialogue-budget.js';
import { isOmniExtendModel } from './connection.js';
import { videoCapabilities } from './capabilities.js';
import { buildExtensionPrompt, buildGenerationPrompt } from '../prompts/generation.js';

export const SEEDANCE_PROMPT_REVISION = '8.4.0';

type AssetRole = 'first_frame' | 'last_frame' | 'reference_image' | 'reference_video';
type Issue = { level: 'ERROR' | 'WARNING' | 'INFO'; code: string; message: string };
export interface VideoPromptSpecification {
  model: string;
  mode: 'generate' | 'extend';
  creativeIntent: string;
  seconds: number;
  ratio: string;
  resolution: string;
  generateAudio: boolean;
  referenceAssets: AssetRole[];
  lockedConstraints?: readonly string[];
  transitionDescription?: string;
  direction?: 'forward' | 'backward';
  transitionMode?: string;
  startAt?: number;
  wording?: string;
}

const aspectRatios = new Set(['adaptive', '16:9', '9:16', '4:3', '3:4', '1:1', '21:9']);
const frameAsset = (role: AssetRole) => role === 'first_frame' || role === 'last_frame';

/** Reuse the transport's documented task-mode constraint. The approval summarizes this same projection. */
export function seedanceAspectRatio(model: string, ratio: string, mode: VideoPromptSpecification['mode'], firstFrame: boolean) {
  return isOmniExtendModel(model) && (mode === 'extend' || firstFrame) ? 'adaptive' : ratio;
}

export function seedanceRatioNotice(model: string, ratio: string, mode: VideoPromptSpecification['mode'], firstFrame: boolean) {
  return ratio !== 'adaptive' && seedanceAspectRatio(model, ratio, mode, firstFrame) === 'adaptive'
    ? 'Seedance 2.5 此任务必须提交 adaptive，输出比例继承首帧或原视频，不能保证等于目标画幅。'
    : '';
}

/** Interpret only the line markers written by the professional compiler. Never parse numbers in dialogue. */
function timelineOf(source: string) {
  const ranges = [...source.matchAll(/^(?:【执行内容】)?\[(\d+)[–-](\d+)ms\](?=\s|$)/gm)];
  return ranges.map((match, index) => ({
    start: Number(match[1]), end: Number(match[2]), body: source.slice(match.index + match[0].length, ranges[index + 1]?.index ?? source.length),
  }));
}

function markedCameraConflict(text: string) {
  const groups = [...text.matchAll(/^\s*【(?:镜头运动|运镜|摄影)】([^\r\n]*)/gm)];
  return groups.some(([, rule]) => {
    if (/随后|然后|先固定|再切|转为|[“”「」"]/.test(rule)) return false;
    const instructions = rule.split(/[、，,；;·]/).map(value => value.trim());
    return instructions.some(value => /^(固定机位|固定镜头|锁定机位|固定|不运镜)$/.test(value)) &&
      instructions.some(value => /^(?:缓慢|快速)?(?:推进|推近|拉远|横移|环绕|升降|跟拍)(?:至.+|到.+)?$/.test(value));
  });
}

/** Resolve the audio switch from a reviewed segment's existing structured marker. */
export function reviewedSegmentAudio(prompt: string | undefined, fallback?: boolean): boolean | undefined {
  const lines = prompt?.split(/\r?\n/) ?? [];
  const audible = lines.includes(AUDIO_MARKER.native);
  const silent = lines.includes(AUDIO_MARKER.silent);
  if (audible !== silent && !lines.includes(AUDIO_MARKER.external)) return audible;
  return fallback;
}

/** Warnings are advisory. Ordinary text remains authoritative, including every quoted word. */
export function compileSeedancePrompt(spec: VideoPromptSpecification) {
  const capability = videoCapabilities(spec.model);
  const issues: Issue[] = [];
  const report = (level: Issue['level'], code: string, message: string) => issues.push({ level, code, message });
  const { creativeIntent, seconds, generateAudio, referenceAssets } = spec;
  const markers = Object.entries(AUDIO_MARKER).filter(([, marker]) => creativeIntent.split(/\r?\n/).includes(marker));
  const requested = markers.length ? markers[0][0] as keyof typeof AUDIO_MARKER : undefined;
  const strategy = resolveAudioStrategy(requested, capability.native_audio_supported);
  if (markers.length > 1 || strategy === 'silent' && generateAudio || strategy === 'native' && !generateAudio)
    report('ERROR', 'SEEDANCE_AUDIO_CONFLICT', '声音设计与实际音频开关不一致，请核对已审核的声音方案。');
  if (strategy === 'unsupported')
    report('ERROR', 'SEEDANCE_AUDIO_UNSUPPORTED', '当前模型原生声音能力未知或不可用，或要求了未接入的外部配音。请核对模型或经用户确认调整方案。');
  const first = referenceAssets.includes('first_frame');
  const last = referenceAssets.includes('last_frame');
  const refs = referenceAssets.filter(role => role === 'reference_image').length;
  const hasVideo = referenceAssets.includes('reference_video');
  const requestRatio = seedanceAspectRatio(spec.model, spec.ratio, spec.mode, first);
  const ratioNote = seedanceRatioNotice(spec.model, spec.ratio, spec.mode, first);
  const duration = capability.supported_durations_ms;
  if (!Number.isInteger(seconds) || seconds < 4 || (duration && seconds * 1000 > duration.max))
    report('ERROR', 'SEEDANCE_DURATION', '当前视频段时长不符合模型整数秒范围，请调整制作计划。');
  if (!aspectRatios.has(spec.ratio) || !['480p', '720p'].includes(spec.resolution))
    report('ERROR', 'SEEDANCE_SPEC', '当前画幅或清晰度不受插件支持，请先重新确认规格。');
  if ((last && !first) || (refs && referenceAssets.some(frameAsset)) ||
      (spec.mode === 'extend' ? (!hasVideo || first || last) : hasVideo) ||
      (capability.reference_image_limit && refs > capability.reference_image_limit))
    report('ERROR', 'SEEDANCE_ASSET_ROLES', '参考素材角色或数量不符合当前任务，请重新选择首尾帧、参考图片或原视频。');
  if (ratioNote) report('WARNING', 'SEEDANCE_ADAPTIVE_RATIO', ratioNote);
  if (!capability.seedance_family) report('INFO', 'SEEDANCE_CAPABILITY_UNKNOWN', '模型版本未归档，沿用现有兼容提示词，不推断专属能力。');

  const timeline = timelineOf(creativeIntent);
  const actionGroups = [...creativeIntent.matchAll(/^[ \t]*【(?:主体动作|动作)】([^\r\n]*)/gm)]
    .map(([, rule]) => rule.trim()).filter(Boolean);
  const parallelGroups = actionGroups.filter(rule => /同时|一边[^，。]+一边/.test(rule)).length;
  if (parallelGroups || (seconds <= 5 && actionGroups.length > 2))
    report('WARNING', 'SEEDANCE_ACTION_COMPLEXITY', '已标注动作存在并行要求或短段动作较多。请复核重心、接触和放手先后，不自动改写已确认动作。');

  if (timeline.length) {
    const valid = timeline.every(({ start, end }, index) => start === (index ? timeline[index - 1].end : 0) && end > start);
    if (!valid || timeline.at(-1).end !== seconds * 1000)
      report('ERROR', 'SEEDANCE_TIMELINE', '镜头区间有重叠、空档或与已审核段时长不一致，请修正当前段。');
    // Compare only explicitly marked movement. Shared dialogue, camera and
    // reference constraints are expected to recur across the approved shots.
    const movement=timeline.map(({body})=>({
      visual:[...body.matchAll(/^[ \t]*【(?:起幅|主体动作|动作|反馈|收幅)】([^\r\n]+)/gm)].map(match=>match[1]).join('→'),
    }));
    for(const note of continuityNotes(movement))
      report('WARNING','SEEDANCE_CONTINUITY',note.replace('段','镜'));
    if(timeline.some(shot=>shot.end-shot.start<1000 && /【动作】/.test(shot.body) && /【反馈】/.test(shot.body)))
      report('WARNING','SEEDANCE_REACTION_TIME','不足一秒的镜头同时要求动作和反馈，请确认是否有足够时间看清结果。');
    if (timeline.length > (seconds <= 5 ? 2 : Math.ceil(seconds / 2)))
      report('WARNING', 'SEEDANCE_ACTION_DENSITY', '短段内镜头密度偏高，请优先确认核心动作、交接和反应时间。');
  }
  if (markedCameraConflict(creativeIntent) || timeline.some(shot => markedCameraConflict(shot.body)))
    report('ERROR', 'SEEDANCE_CAMERA_CONFLICT', '同一运镜行同时要求固定和移动，请明确当前镜头的单一主要机位要求。');

  const dialogue = [...creativeIntent.matchAll(/\{([^{}\r\n]+)\}|(?:^|[\n；])(?!字幕[：:]|标题[：:]|画面[：:]|文字[：:])[^：:\r\n]{1,32}[：:]“([^”\r\n]+)”/gm)]
    .map(match => match[1] || match[2]);
  const spoken = dialogue.join(' ');
  if (generateAudio && spoken) {
    const reading=dictionReview(spoken,seconds);
    if (reading) {
      report('WARNING','SEEDANCE_DICTION',reading.summary);
      if (exceedsDialogueBudget(reading.estimatedMs,seconds*1000))
        report('ERROR','SEEDANCE_DIALOGUE_BUDGET','原台词含停顿约需 '+(reading.estimatedMs/1000).toFixed(1)+' 秒，超过本段 '+seconds+' 秒。请确认延长或精简，未自动删词。');
    }
  }
  if (dialogue.length && !generateAudio)
    report('WARNING', 'SEEDANCE_MUTED_DIALOGUE', '本段含已标注台词但音频关闭，模型不会输出对白音轨。');

  // 2.0 receives the same authored events in order. Do not rewrite any line carrying locked text.
  let shotNumber = 0;
  const authored = markers.length ? creativeIntent.split(/\r?\n/).filter(line => !markers.some(([, marker]) => marker === line)).join('\n') : creativeIntent;
  // Review motion per shot, never strip or rewrite the approved material or dialogue.
  const motionNote=repeatedMoves(cameraSequence(authored));
  if (motionNote) report('WARNING','REPEATED_CAMERA_MOVE',motionNote);
  const track = capability.seedance_family ? renderActionTrack(authored) : authored;
  if(!generateAudio && /^【声音】(?!静音|无声|无音频).+/m.test(track))
    report('WARNING','SEEDANCE_SILENT_CUE','此段包含声音设计但音频关闭，请核对原稿。保持静音设置，不自动开启声音。');
  const plot = capability.seedance_family === '2.0' && timeline.length && !issues.some(issue => issue.code === 'SEEDANCE_TIMELINE')
    ? track.replace(/^(【执行内容】)?\[\d+[–-]\d+ms\](?=\s|$)/gm, (_match, prefix) => `${prefix || ''}镜头${++shotNumber}：`)
    : track;
  const text = spec.mode === 'extend'
    ? buildExtensionPrompt({
      prompt: plot, seconds, generateAudio, direction: spec.direction || 'backward', startAt: spec.startAt,
      mode: spec.transitionMode, wording: spec.wording || 'extend', transitionDescription: spec.transitionDescription,
    })
    : buildGenerationPrompt({ prompt: plot, seconds, generateAudio, model: spec.model, imageRoles: referenceAssets });

  const prompt = [
    spec.mode === 'extend' && refs
      ? `固定主体外观以图片1至图片${refs}中的最初角色设定为准，按已确认编号区分面部与妆造，同一人的不同参考图不新增人物，保持对应主体的面部、发型、服饰与体型；图片仅约束主体外观，不重演图片中的动作或强制恢复其背景。视频1负责本段动作、机位与声音衔接。`
      : '',
    text,
    ...[...new Set(spec.lockedConstraints || [])].filter(line => !creativeIntent.includes(line)),
  ].filter(Boolean).join('\n');
  if (capability.seedance_family && ((prompt.match(/\p{Script=Han}/gu)?.length || 0) > 500 ||
      (prompt.match(/\b[A-Za-z]+(?:['-][A-Za-z]+)*\b/g)?.length || 0) > 1000))
    report('WARNING', 'SEEDANCE_PROMPT_GUIDANCE', '提示词长于方舟建议量级，宜复核重复细节；保留原话与必要约束，不强制截断。');
  return { revision: SEEDANCE_PROMPT_REVISION, prompt, requestRatio, timeline, issues };
}

export function assertSeedancePrompt(result: ReturnType<typeof compileSeedancePrompt>) {
  const error = result.issues.find(issue => issue.level === 'ERROR');
  if (error) throw Object.assign(Error(error.message), { code: error.code });
}
