import { CREATIVE_GENRES } from '../genres/creative-profiles.js';
import { VISUAL_STYLES } from '../styles/index.js';
import { CINEMATOGRAPHY_PROFILES, MOOD_PROFILES, NARRATIVE_PROFILES } from './creative-dimensions.js';

export const CREATIVE_PROFILE_REVISION = '8.2.0';

const REGISTRY = {
  genres: CREATIVE_GENRES,
  styles: VISUAL_STYLES,
  narrative: NARRATIVE_PROFILES,
  cinematography: CINEMATOGRAPHY_PROFILES,
  mood: MOOD_PROFILES,
};
export const CREATIVE_PROFILE_OPTIONS = Object.fromEntries(
  Object.entries(REGISTRY).map(([dimension, options]) => [dimension, Object.keys(options)]),
);
type Dimension = keyof typeof REGISTRY;
export const CREATIVE_PROFILE_LIMITS: Record<Dimension, number> = {
  genres: 2,
  styles: 2,
  narrative: 1,
  cinematography: 2,
  mood: 1,
};
export const CREATIVE_PROFILE_SELECTION_GUIDANCE = 'creative_profile 是全片主导配置。各维度的不同 ID 数量上限：'
  + JSON.stringify(CREATIVE_PROFILE_LIMITS)
  + '。细分风格、叙事手法、机位及情绪可留在创作需求或对应场次与分镜。若同时提供 style_profile 和 creative_profile.styles，styles 首项必须与 style_profile 使用同一个已注册 ID；没有共同 ID 时仅提交一处主风格。'
  + '注意：顶层 genre/format/purpose/style_profile 使用专业四维注册表，creative_profile.genres 使用创意细分表；emotional_drama、short_drama 等细分只能放入 creative_profile.genres，专业项目顶层 genre 使用 drama。';

type Selection = Partial<Record<Dimension, string[]>>;

function canonicalDimensionKey(key:string) {
  return (Object.keys(REGISTRY) as Dimension[]).find(candidate=>candidate.toLowerCase()===key.trim().toLowerCase()) ?? key;
}

function canonicalOptionId(dimension:Dimension, value:unknown) {
  if (typeof value !== 'string') return value;
  const text=value.trim();
  const ids = Object.keys(REGISTRY[dimension]);
  const lower = text.toLowerCase();
  const canonical = lower.replace(/[ -]+/g, '_');
  return ids.find(id => id.toLowerCase() === lower)
    ?? ids.find(id => id.toLowerCase() === canonical)
    ?? text;
}

function selections(input: unknown): Selection {
  if (input === undefined || input === null) return {};
  if (typeof input !== 'object' || Array.isArray(input)) throw Error('INVALID_CREATIVE_PROFILE');
  const result: Selection = {};
  const problems: string[] = [];
  for (const [rawKey, value] of Object.entries(input)) {
    const key = canonicalDimensionKey(rawKey);
    if (!Object.hasOwn(REGISTRY, key)) throw Error('UNKNOWN_CREATIVE_DIMENSION:' + rawKey);
    const dimension = key as Dimension;
    const normalized = (Array.isArray(value) ? value : [value]).map(id=>canonicalOptionId(dimension,id));
    const values = [...new Set([...(result[dimension] || []), ...normalized])];
    const limit = CREATIVE_PROFILE_LIMITS[dimension];
    const invalid = values.some(id => typeof id !== 'string' || !Object.hasOwn(REGISTRY[dimension], id));
    if (invalid || values.length > limit) {
      const detail = values.length > limit ? `收到 ${values.length} 项，最多选择 ${limit} 项` : '包含未注册 ID 或非法值';
      const hint = dimension === 'genres'
        ? '；不要把顶层 genre 的 drama/documentary/romance/thriller 直接复制到这里；仅需顶层题材时省略 genres，纪录片细分可用 portrait_documentary、rural_documentary、nature_documentary'
        : '';
      problems.push(`${key}：${detail}；可用 ID：${CREATIVE_PROFILE_OPTIONS[dimension].join(', ')}${hint}`);
    } else if (values.length) result[dimension] = values as string[];
  }
  if (problems.length) throw Error(`INVALID_CREATIVE_SELECTION:${problems.join('；')}。同时修正上述维度，保留已确认的创作要求。`);
  return result;
}

const legacyGenres: Record<string, string> = {
  DRAMA: 'short_drama', COMEDY: 'comedy', COMMERCIAL: 'commercial_ad',
  DOCUMENTARY: 'DOCUMENTARY', PROMOTIONAL: 'PROMOTIONAL', LIFESTYLE: 'LIFESTYLE',
};

export function resolveCreativeProfile(input: unknown, context: {
  durationMs?: number;
  workType?: string;
  primaryStyle?: string;
  productionStrategy?: string;
  segmentCount?: number;
  allowSeparateShots?: boolean;
  hasReferences?: boolean;
  hardConstraints?: string[];
  softPreferences?: string[];
} = {}) {
  const selected = selections(input);
  const styles = selected.styles || [];
  const shots = selected.cinematography || [];
  const genres = selected.genres || [];
  const duration = Number(context.durationMs);
  const primaryStyle=typeof context.primaryStyle==='string'
    ? Object.keys(VISUAL_STYLES).find(id=>id.toLowerCase()===context.primaryStyle!.trim().toLowerCase()) ?? context.primaryStyle
    : context.primaryStyle;
  if (styles.length && primaryStyle && styles[0] !== primaryStyle)
    throw Error('CREATIVE_PROFILE_CONFLICT:主视觉风格冲突，style_profile 与 creative_profile.styles 首项必须使用相同的注册 ID；没有共同 ID 时仅提交一处主风格。');
  const separate = context.allowSeparateShots && !shots.includes('single_take') &&
    (context.segmentCount > 1 || selected.narrative?.includes('montage'));
  if (!separate && shots.includes('fixed') && shots.some(id => CINEMATOGRAPHY_PROFILES[id].movement))
    throw Error('CREATIVE_PROFILE_CONFLICT:固定机位与移动运镜同时用于同一范围，请明确选其一或分别指定镜头。');
  if (shots.includes('single_take') && (shots.includes('shot_reverse_shot') || selected.narrative?.includes('montage') ||
      context.productionStrategy === 'independent_shots'))
    throw Error('CREATIVE_PROFILE_CONFLICT:一镜到底与需剪辑的方案冲突，请明确保留哪项。');
  if (shots.includes('single_take') && context.segmentCount > 1)
    throw Error('CREATIVE_PROFILE_CONFLICT:已确认计划需要多次生成，无法按一次连续镜头交付；请核对时长、模型或镜头要求。');
  if (shots.some(id => CINEMATOGRAPHY_PROFILES[id].movement) &&
      context.hardConstraints?.some(value => /^(固定机位|不运镜|禁止运镜)[。！!]?$/u.test(value.trim())))
    throw Error('CREATIVE_PROFILE_CONFLICT:已锁定固定机位，不能使用移动运镜。');
  const legacyGenre = context.workType && legacyGenres[String(context.workType).toUpperCase()];
  const richness = duration > 0 && duration <= 10000 ? 'simple' : duration > 60000 ? 'deep' : 'standard';
  return {
    version: CREATIVE_PROFILE_REVISION,
    selected,
    genre: genres.length ? genres : [legacyGenre || 'free'],
    style: styles.length ? styles : context.primaryStyle ? [context.primaryStyle] : [],
    richness,
    requiredSkills: [...new Set(genres.flatMap(id => CREATIVE_GENRES[id].skills))],
    lockedConstraints: context.hardConstraints || [],
    inferredPreferences: context.softPreferences || [],
    hasReferences: context.hasReferences === true,
    creativeFreedom: '仅细化用户留白且不会改变已确认内容的表现细节。',
  };
}

type CreativeProfile = ReturnType<typeof resolveCreativeProfile>;

export function creativeProfileRules(profile: CreativeProfile, task: string) {
  const { selected } = profile;
  const writing = ['director', 'creative', 'screenwriter', 'quick'].includes(task);
  const visual = ['scene', 'storyboard', 'prompt-engineer', 'quick'].includes(task);
  const review = task === 'reviewer';
  const lines = [
    ...(writing || review ? (selected.genres || []).map(id => {
      const item = CREATIVE_GENRES[id];
      return `【类型 ${id}】${item.name}。${review ? item.quality : item.narrative}`;
    }) : []),
    ...(visual || review ? (selected.styles || []).map(id => {
      const item = VISUAL_STYLES[id];
      return `【视觉风格 ${id}】${item.label}。${review ? item.criterion : item.visual}`;
    }) : []),
    ...(writing || visual || review ? (selected.narrative || []).map(id => `【叙事 ${id}】${NARRATIVE_PROFILES[id]}`) : []),
    ...(visual || review ? (selected.cinematography || []).map(id => {
      const camera = CINEMATOGRAPHY_PROFILES[id];
      return `【摄影 ${id}】${camera.purpose}。${camera.framing}${camera.continuity}`;
    }) : []),
    ...(writing || visual || review || task === 'character' ?
      (selected.mood || []).map(id => `【情绪 ${id}】${MOOD_PROFILES[id]}`) : []),
  ];
  if (writing || visual) {
    const budget = {
      simple: '优先一个动作及清晰落点，保持完整主体，不额外安排机位切换。',
      standard: '围绕一个明确表达目标安排必要行动和反应，镜头只在有观察价值时变化。',
      deep: '按已有层次分配场次和节拍，保持跨章节人物、道具与因果连续。',
    };
    lines.push(`【丰富度 ${profile.richness}】${budget[profile.richness]}`);
    if (profile.hasReferences && visual) lines.push('已有参考素材时保留其确定的身份与空间锚点，只设计获准变化。');
    lines.push('不默认慢推、浅景深、夕阳、夸张表演、反转、产品环绕、纪录片航拍、配乐或复杂运镜。每个新增细节都须服务已确认画面。');
  }
  if (!lines.length) return '';
  if (profile.lockedConstraints.length) lines.unshift(`【锁定约束优先】${JSON.stringify(profile.lockedConstraints)}`);
  return [`【创作配置 ${profile.version}】用户硬约束和实际模型能力先核对，默认规则不得覆盖；有冲突先说明。`, ...new Set(lines)].join('\n');
}
