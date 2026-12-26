import { IMAGE_MODEL, RETIRED_IMAGE_MODELS, SEEDREAM_MODELS } from '../../shared/constants/plugin.js';
import { MAX_VIDEO_SECONDS } from '../../shared/constants/limits.js';
export { ref } from '../../platform/settings/value.js';
export { PLUGIN_VERSION } from '../../shared/constants/version.js';
import { METAONTIC_BASE_URL } from './connection-defaults.js';
import { PLUGIN_ID, RELAY, VIDEO_MODEL } from '../../shared/constants/plugin.js';
export { DATA_DIR, DEFAULT_OUTPUT_DIR } from '../../shared/constants/plugin.js';
/** config：从宿主入口拆出的独立职责模块。 */
import z from '@deepseek-ai/schemastery';

export const videoConfigFields = {
  sidebarAssistantEnabled: z.boolean().default(false).description('在左侧显示 MetaOntic 创作工作台（默认关闭）；仅控制侧栏与对应面板，不改变会话助手或已有任务。').volatile(),
  connectionMode: z.union(['metaontic', 'volcengine']).default('metaontic')
    .description('接入方式：MetaOntic AI（metaontic）；火山引擎直连（volcengine，当前设置页暂不提供选择）').volatile(),
  metaonticApiKey: z.string().default('').description('MetaOntic AI API密钥').volatile(),
  volcengineApiKey: z.string().default('').description('火山引擎直连模式的火山 API密钥').volatile(),
  entryId: z.string()
    .default(PLUGIN_ID)
    .description('本插件在 profile patch 里的条目 id；配置工具用它把改动写回')
    .volatile(),
  baseUrl: z.string()
    .default('')
    .description(
      `基础地址（中转站站址）；留空时读环境变量 NEWAPI_VIDEO_BASE_URL / NEWAPI_BASE_URL，再使用 ${RELAY.baseUrl}。`
      + `示例 ${RELAY.baseUrl}（不要带 /v1，也不要重复 /api/v3）`,
    )
    .volatile(),
  submitPath: z.string()
    .default('')
    .description('创建任务路径；留空用中转站默认值 /doubao/api/v3/contents/generations/tasks')
    .volatile(),
  queryPath: z.string()
    .default('')
    .description('查询任务路径，{task_id} 会被任务 ID 替换；留空用中转站默认值')
    .volatile(),
  imageUseVideoKey: z.boolean().default(true).description('图片模型与视频模型共用 API密钥').volatile(),
  imageApiKey: z.string().default('').description('不共用时填写的图片模型 API密钥').volatile(),
  // 文本模型（写脚本）：关闭共用密钥后跟图片一样单独配一把，没填只影响写脚本，不会改用别的密钥。
  textApiKey: z.string().default('').description('不共用时填写的文本模型 API密钥').volatile(),
  // 图片模型：doubao-seedream-5-0-260128 已下线，默认改用在售的 pro 版；旧型号仍允许写入校验，
  // 读取时由 connection-defaults 的 resolveImageModel 归一到在售型号。
  imageModel: z.union([...SEEDREAM_MODELS, ...RETIRED_IMAGE_MODELS]).default(IMAGE_MODEL).description('MetaOntic AI 图片模型').volatile(),
  // 文本模型：候选与中转站在售一致（deepseek v4.1 flash / deepseekv4pro），旧默认值已下线，
  // 读取时由 connection-defaults 的 normalizeTextModel 归一到当前默认。
  textModel: z.string()
    .default('')
    .description('写脚本用的文本模型（OpenAI 兼容 /v1/chat/completions）；候选与中转站在售文本模型一致，留空读 NEWAPI_TEXT_MODEL 或内置默认值')
    .volatile(),
  model: z.string()
    .default('')
    .description('视频生成用的模型 ID（seedance 2.0 / 2.5 系列）；留空读 NEWAPI_VIDEO_MODEL 或内置默认值')
    .volatile(),
  estimateGroupRatio: z.number().min(0).max(10)
    .default(0.8)
    .description('预估费用用的分组折扣（中转站 group_ratio：videosvip=0.8、default=1）')
    .volatile(),
  duration: z.number().step(1).min(4).max(30)
    .default(15)
    .description('兼容旧配置；分段默认按模型上限映射：2.0 为 15 秒、2.5 为 30 秒。需缩短分段时在工具调用中指定。')
    .volatile(),
  singleMaxSeconds: z.number().step(1).min(4).max(30)
    .default(15)
    .description('兼容旧配置；单次直出上限由模型决定：2.0 为 15 秒、2.5 为 30 秒。')
    .volatile(),
  seamTrimSeconds: z.string().default('').description('2.0 默认每接缝裁前段尾6帧、后段头1帧；填0关闭。覆盖为手动裁剪：逗号分隔秒数，对应第2、3…段开头，0–3秒；2.5留空不裁。先预览确认，避免切断对白。').volatile(),
  mergeMode: z.union(['seamless', 'copy', 'reencode'])
    .default('copy')
    .description(
      '合并方式：copy=直接拼接（默认，无画面叠化）；reencode=统一重编码后直接拼接；seamless为旧配置兼容值，按直接拼接处理。',
    )
    .volatile(),
  bgmFadeSeconds: z.number().min(0).max(3).default(0.8)
    .description('旧配置兼容字段，当前直接拼接不使用音频交叉淡化，修改此值不生效。').volatile(),
  outputDir: z.string()
    .default('')
    .description('成片输出目录；留空用会话工作目录下的 metaontic-video/')
    .volatile(),
  keepSegments: z.boolean()
    .default(true)
    .description('旧配置兼容字段；原始分段始终保留，此值不再控制删除。')
    .volatile(),
  resumeLockStaleMinutes: z.number().min(0)
    .default(60)
    .description(
      '旧配置兼容字段，不再按时间判定续做锁过期。仅同机且明确已退出进程的残留锁可自动恢复；活跃、异机或未知锁均保留。',
    )
    .volatile(),
  ffmpegBinary: z.string()
    .default('ffmpeg')
    .description('ffmpeg 可执行文件；PATH 里没有时填绝对路径')
    .volatile(),
  ffprobeBinary: z.string()
    .default('ffprobe')
    .description('ffprobe 可执行文件；PATH 里没有时填绝对路径')
    .volatile(),
  mode: z.union(['continuous', 'closeup'])
    .default('continuous')
    .description('旧配置兼容字段，新任务不再读取；续拍方式由已审核脚本的工具参数与过渡描述决定')
    .volatile(),
  ratio: z.union(['16:9', '9:16', '4:3', '3:4', '1:1', 'adaptive'])
    .default('adaptive')
    .description('画面比例；seedance 2.5 延长时固定改用 adaptive')
    .volatile(),
  generateAudio: z.boolean()
    .default(true)
    .description('是否生成音频')
    .volatile(),
  watermark: z.boolean()
    .default(false)
    .description('是否添加水印；部分中转站只接受 true')
    .volatile(),
  extraParams: z.string()
    .default('')
    .description('JSON 对象字符串，合并进请求体，用于中转站的特有字段')
    .volatile(),
  pollIntervalMs: z.natural().min(1000)
    .default(5000)
    .description('轮询任务状态的间隔（毫秒）')
    .volatile(),
  maxWaitMs: z.natural().min(1000)
    .default(600000)
    .description('单次调用最长等待时间（毫秒）')
    .volatile(),
  pollErrorRetries: z.natural().min(1).max(60)
    .default(5)
    .description(
      '轮询期间「查询失败」的容忍次数：网络抖动、中转站限流、API密钥中途被判无效都会让查询报错，'
      + '这些错误不表明任务终态；连续查询失败到这个次数才停止本次等待。'
      + '放弃时任务 ID 仍保留，可用 video_status 事后补查，不会把「查不到」当成「没生成」。'
      + '设置页不显示这一项：默认值 5 够用。',
    )
    .volatile(),
};

const DEFAULT_MODEL = VIDEO_MODEL;

export const MAX_SEGMENTS = 900;

export const MIN_SECONDS = 4;

export const MIN_SEGMENT_SECONDS = 4;

/** 单段延长（续拍）的秒数上限：Seedance 原生延长只接受 4 至模型上限（2.0 为 15、2.5 为 30） 秒。 */
export const MAX_SEGMENT_SECONDS = 15;

/**
 * 单条成片的目标时长上限：普通生成、专业项目与续拍统一为 300 秒。
 * 段数越少接缝越少，仍逐段审核与确认费用。
 */
export const MAX_TOTAL_SECONDS = MAX_VIDEO_SECONDS;

/** 旧导出保留为默认值，实际清晰度由 resolveResolution 统一解析。 */
export const FIXED_RESOLUTION = '720p';
/** 把清晰度写法归一：480 / '480P' / ' 480p ' 都算 480p；认不出来返回空串，由调用方决定报错还是用默认值。 */
export function normalizeResolution(value) {
  const text = String(value ?? '').trim().toLowerCase().replace(/\s+/g, '');
  const matched = /^(480|720)p?$/.exec(text.replace(/[０-９Ｐｐ]/g, ch => String.fromCharCode(ch.charCodeAt(0)-0xfee0)).toLowerCase());
  return matched ? `${matched[1]}p` : '';
}

export function resolveResolution(_config, args: any = {}) {
  const resolution = normalizeResolution(args?.resolution ?? FIXED_RESOLUTION);
  if (!resolution) throw Object.assign(new Error('视频清晰度仅支持 480P 或 720P。'), {
    code: 'INVALID_RESOLUTION',
    diagnosticField: 'resolution',
  });
  return resolution;
}

/** 输出目录的默认子目录名。 */


/** 判断续拍文件是增量还是累计时，按当前段时长计算容差。 */
export const CUMULATIVE_TOLERANCE_RATIO = 0.25;

export const CUMULATIVE_TOLERANCE_MIN_SECONDS = 1.5;

/** 会真正调用视频模型、因而必须人工确认的工具。 */
export const GATED_TOOLS = ['video_generate', 'video_extend', 'video_setup', 'video_prepare_image', 'media_submission'];

/**
 * 预估费用的价目表：照抄中转站 /api/pricing 里 seedance 的 billing_expr。
 *
 * 中转站按 token 计费：``tokens = 宽 × 高 × 帧率 × 秒数 ÷ 1024``
 * （720p/24fps 正好 21600 token/秒），再乘「每 100 万 token 的美元价」得到美元。
 * 实测 15 秒 720p 直出 = 324000 token → 408329 额度，与中转站日志里的预扣费一致，
 * 所以这套算法够用来做「够不够、大概多少钱」的预检。实际以中转站结算为准。
 */
export const ESTIMATE_PIXELS = { '480p': [864, 496], '720p': [1280, 720], '1080p': [1920, 1080] };

export const ESTIMATE_FPS = 24;

export const ESTIMATE_TOKEN_DIVISOR = 1024;

/** 每 100 万 token 的美元价：none = 无视频输入（包括参考图/首尾帧），video = 有视频输入。 */
export const ESTIMATE_RATES: Array<[string, { none: number; video: number }]> = [
  ['doubao-seedance-2-0-mini', { none: 3.150684931507, video: 1.917808219178 }],
  ['doubao-seedance-2-0-fast', { none: 5.068493150685, video: 3.013698630137 }],
];

/** provider 预设：字段留空时按这里的顺序回退到环境变量，再回退到预设默认值。 */
export const RELAY_PRESET = {
    baseUrl: METAONTIC_BASE_URL,
    submitPath: RELAY.submitPath,
    queryPath: RELAY.queryPath,
    model: DEFAULT_MODEL,
    baseEnv: RELAY.baseEnv,
    modelEnv: RELAY.modelEnv,
    textModelEnv: RELAY.textModelEnv,
};

export const SUCCESS_STATES = new Set(['succeeded', 'success', 'completed', 'complete', 'done', 'finished']);

export const FAILED_STATES = new Set(['failed', 'failure', 'error', 'cancelled', 'canceled', 'expired']);

export const CANCEL_STATES = new Set(['cancelled', 'canceled']);

export const QUOTA_HINTS = ['quota', 'insufficient', 'balance', '预扣费', '剩余额度'];

export const PRICE_HINTS = ['model_price_error', '阶梯计价', 'u("input_images")'];

export const CONTENT_HINTS = [
  'real person', 'privacyinformation', 'privacy information', 'content policy',
  'content_policy', 'contentpolicy', 'content safety', 'safety policy',
  'sensitive', '违规', '敏感', '涉政',
];

export const VIDEO_URL_KEYS = [
  'video_url', 'videourl', 'download_url', 'play_url', 'result_url', 'output_url',
];

export const GENERIC_URL_KEYS = new Set(['url', 'output', 'video', 'file']);

export const IMAGE_KEY_TOKENS = ['cover', 'image', 'thumb', 'poster', 'frame', 'snapshot', 'preview'];

export const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif'];

export const CONTINUOUS_TRANSITION =
  '本段第一帧必须紧接视频1最后一帧，保持同一构图、人物大小、左右位置、'
  + '头部朝向、视线、手部位置和动作阶段。接缝处沿用原有方向和速度，之后按本段动作变化，'
  + '不重复前段动作、不定格等待、不从画面另一侧重新入场；不擅自切镜或重新居中。';

export const FORWARD_TRANSITION =
  '向前延长时，本段最后一帧必须紧接视频1第一帧，保持同一构图、人物大小、左右位置、'
  + '头部朝向、视线、手部位置和动作阶段。动作朝向视频1的开场动作发展，'
  + '不重复前段动作、不定格等待、不从画面另一侧重新入场；不擅自切镜或重新居中。';

export const CLOSEUP_TRANSITION =
  '镜头衔接建议（仅在本段未明确指定运镜或切镜安排时采用）：在完整台词结束处自然切到'
  + '下一位说话人的近景或听话人的反应近景，再继续本段剧情。保持轴线、视线方向、'
  + '左右人物关系、服装和音色，不交换角色；只改变景别，不新增场景。';

export const CONTENT_REJECTION_HINT =
  '参考视频被上游内容审核拒绝，延长已停止。Seedance 含人脸续拍需使用同一上游账号的'
  + '受信原始视频或授权素材；请确认中转站透传了原始 video_url 与 reference_video，'
  + '且前后请求使用同一上游账号。不会自动去掉参考视频生成，以免人物不一致。';

/**
 * 读取一个配置字段。`.volatile()` 声明的字段由宿主包装成引用（`.get()` 取快照，
 * 改动后无需重启即可生效），未声明的普通配置是普通值；两种形态都能读。
 */

export function envValue(names) {
  for (const name of names) {
    const value = process.env[name];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}
