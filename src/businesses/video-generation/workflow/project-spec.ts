/** 项目制作规格与真实生成计划：脚本、估价、审核和执行共用这一份快照。 */
import { normalizeResolution } from '../config.js';
import { resolveModel } from '../providers/connection.js';
import { resolveTargetPlan } from './planning.js';

export type ProductionStep = { kind: 'generate' | 'extend'; seconds: number };
export type ProjectPlanning = {
  version: 1;
  duration: number;
  ratio: '16:9' | '9:16';
  resolution: '480p' | '720p';
  workType?: string;
  productionStrategy?: 'independent_shots' | 'continuous_segments';
  segmentSeconds: number;
  model: string;
  steps: ProductionStep[];
  createdAt: string;
};

const ratioAliases = {
  '16:9':['16:9','16：9','１６：９','16/9','16x9','16×9','横屏','横版','横屏16:9','横版16:9','16:9横版','横版（16:9）','16:9（横版）','横版(16:9)','16:9(横版)','横屏（16:9）','16:9（横屏）','横屏(16:9)','16:9(横屏)','16:9横屏','landscape'],
  '9:16':['9:16','9：16','９：１６','9/16','9x16','9×16','竖屏','竖版','竖屏9:16','竖版9:16','9:16竖版','竖版（9:16）','9:16（竖版）','竖版(9:16)','9:16(竖版)','竖屏（9:16）','9:16（竖屏）','竖屏(9:16)','9:16(竖屏)','9:16竖屏','portrait'],
};
export const projectRatioOptions = Object.values(ratioAliases).flat();

export function normalizeProjectRatio(value: any): '16:9' | '9:16' | '' {
  const text = String(value ?? '').replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0)).trim().toLowerCase().replace(/：/g, ':').replace(/\s+/g, '');
  if (ratioAliases['16:9'].includes(text)) return '16:9';
  if (ratioAliases['9:16'].includes(text)) return '9:16';
  return '';
}

export function sameProductionPlan(left: any[] = [], right: any[] = []) {
  return left.length === right.length && left.every((step, index) => step?.kind === right[index]?.kind && Number(step?.seconds) === Number(right[index]?.seconds));
}

const planningError = (message: string, code: string, diagnosticField: string) =>
  Object.assign(new Error(message), { code, diagnosticField });

/** 由已确认规格生成唯一计划；超过单段上限时与真实生成同样拆成直出+续拍。 */
export function buildProjectPlanning(config: any, input: any): ProjectPlanning {
  const duration = Number(input?.duration);
  if (!Number.isSafeInteger(duration) || duration < 4) throw planningError('视频时长须为已确认的整数秒。', 'INVALID_DURATION', 'duration');
  const ratio = normalizeProjectRatio(input?.ratio);
  if (!ratio) throw planningError('请先由用户确认16:9或9:16画幅，再创建制作计划。', 'INVALID_RATIO', 'ratio');
  const resolution = normalizeResolution(input?.resolution) as '480p' | '720p' | '';
  if (!resolution) throw planningError('请先由用户确认480P或720P清晰度，再创建制作计划。', 'INVALID_RESOLUTION', 'resolution');
  if (input.shotDurations != null && input.productionStrategy !== 'independent_shots')
    throw planningError('请明确选择独立镜头后再传逐镜时长。','INVALID_INDEPENDENT_SHOT_PLAN','shotDurations');
  const target = resolveTargetPlan(config, {
    productionStrategy: input.productionStrategy, shotDurations: input.shotDurations,
    duration,
    ...(input?.segmentSeconds == null ? {} : { segmentSeconds: input.segmentSeconds }),
  });
  if (target.total !== duration) throw planningError(`当前模型无法按已确认时长排满计划：目标${duration}秒，实际${target.total}秒。`, 'PLAN_CAPACITY_EXCEEDED', 'duration');
  const workType = String(input?.workType ?? '').trim();
  return {
    version: 1,
    duration,
    ratio,
    resolution,
    ...(workType ? { workType } : {}),
    ...(input.productionStrategy ? {productionStrategy:input.productionStrategy} : {}),
    segmentSeconds: target.segmentSeconds,
    model: resolveModel(config),
    steps: target.plan.map((step: any) => ({ kind: step.kind as ProductionStep['kind'], seconds: Number(step.seconds) })),
    createdAt: new Date().toISOString(),
  };
}

/** 计划变化就清掉旧审核和分镜，避免旧材料继续对应新时长或画幅。 */
export function replaceProjectPlanning(project: any, planning: ProjectPlanning) {
  const previous = project.planning;
  project.planning = planning;
  if (previous && previous.duration === planning.duration && previous.ratio === planning.ratio
    && previous.resolution === planning.resolution && previous.workType === planning.workType
    && (previous.productionStrategy??'continuous_segments')===(planning.productionStrategy??'continuous_segments')
    && previous.model === planning.model && sameProductionPlan(previous.steps, planning.steps)) return false;
  project.approved = null;
  project.storyboard = null;
  return true;
}

/** 专业编译项目没有普通 planning；从编译源推导同一套段边界，供分镜和审核校验。 */
export function planningFromCompiledSource(source: any): ProjectPlanning | null {
  const production = source?.production;
  const spec = production?.specification;
  if (!production || !spec) return null;
  let steps: ProductionStep[] = [];
  if (Array.isArray(spec.shotDurations) && spec.productionStrategy === 'independent_shots') {
    steps = spec.shotDurations.map(seconds => ({ kind: 'generate' as const, seconds: Number(seconds) }));
  } else if (Array.isArray(production.segments)) {
    steps = production.segments.map((segment: any) => ({
      kind: Number(segment?.index) > 1 ? 'extend' as const : 'generate' as const,
      seconds: (Number(segment?.end_ms) - Number(segment?.start_ms)) / 1000,
    }));
  } else if (Array.isArray(spec.segmentPrompts)) {
    const total = Number(spec.duration);
    steps = spec.segmentPrompts.length === 1 ? [{ kind: 'generate', seconds: total }] : [];
  }
  if (!steps.length || steps.some(step => !Number.isFinite(step.seconds) || step.seconds <= 0)) return null;
  return {
    version: 1,
    duration: steps.reduce((sum, step) => sum + step.seconds, 0),
    ratio: normalizeProjectRatio(spec.ratio) as '16:9' | '9:16',
    resolution: normalizeResolution(spec.resolution) as '480p' | '720p',
    ...(source?.project_spec?.work_type ? { workType: String(source.project_spec.work_type) } : {}),
    segmentSeconds: Math.max(...steps.map(step => step.seconds)),
    model: String(spec.model || ''),
    steps,
    createdAt: String(production.createdAt || new Date().toISOString()),
  };
}

/** 编译结果本身就是已审核的生成计划；绑定项目时直接落盘，避免后续再推一套脚本计划。 */
export function planningFromCompiledPlan(plan: any, source: any = null): ProjectPlanning | null {
  const spec = plan?.specification;
  if (!spec) return planningFromCompiledSource(source);
  const independent = (spec.productionStrategy ?? plan?.strategy) === 'independent_shots';
  let steps: ProductionStep[] = [];
  if (independent && Array.isArray(spec.shotDurations)) {
    steps = spec.shotDurations.map((seconds: any) => ({ kind: 'generate' as const, seconds: Number(seconds) }));
  } else if (Array.isArray(plan?.segments)) {
    steps = plan.segments.map((segment: any, index: number) => ({
      kind: index === 0 ? 'generate' as const : 'extend' as const,
      seconds: (Number(segment?.end_ms) - Number(segment?.start_ms)) / 1000,
    }));
  }
  if (!steps.length || steps.some(step => !Number.isFinite(step.seconds) || step.seconds <= 0)) return planningFromCompiledSource(source);
  const ratio = normalizeProjectRatio(spec.ratio);
  const resolution = normalizeResolution(spec.resolution) as '480p' | '720p' | '';
  if (!ratio || !resolution) return planningFromCompiledSource(source);
  return {
    version: 1,
    duration: steps.reduce((sum, step) => sum + step.seconds, 0),
    ratio,
    resolution,
    ...(source?.project_spec?.work_type ? { workType: String(source.project_spec.work_type) } : {}),
    segmentSeconds: Math.max(...steps.map(step => step.seconds)),
    model: String(plan?.model_name || spec.model || ''),
    steps,
    createdAt: new Date().toISOString(),
  };
}
