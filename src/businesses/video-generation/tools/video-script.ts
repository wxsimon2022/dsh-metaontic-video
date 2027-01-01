import { referenceText } from '../prompts/reference-text.js';
import { commission, levels, readProposals } from '../director/studio.js';
import { concepts } from '../director/creative.js';
import { dialogueMode, qualityCheck } from '../workflow/dialogue.js';
import { reviewTakes } from '../director/direction.js';
import path from 'node:path';
import { CREATIVE_PROFILE_OPTIONS } from '../../../agents/core/creative-profile.js';
import { WORK_TYPES, canonicalWorkType } from '../../film-production/profiles/index.js';
import { PROFILE_REGISTRY } from '../../film-production/profiles/profile.registry.js';
import { assertLockedDialogue, checkedDialogue } from '../prompts/locked-dialogue.js';
import { connectionLabel, isMetaontic, snapshotConfig, resolveTextApiKey, resolveTextModel } from '../providers/connection.js';
import { writeScript } from '../providers/text.js';
import { MIN_SECONDS } from '../config.js';
import { appendRequestLog } from '../../../shared/utils/logging.js';
import { diagnosticError } from '../../../shared/utils/timing.js';
import { normalizeProjectId, readProject } from '../workflow/project.js';
import { normalizeScriptContract } from '../workflow/script-capture.js';
import { compactCameraColumns, validateStoryboardPlan } from '../workflow/storyboard-shots.js';
import { buildProjectPlanning, normalizeProjectRatio } from '../workflow/project-spec.js';
import { ensureCommercialEvidenceSection, isCommercialRequest, preserveProductInfoText } from '../../../agents/skills/commercial-product.js';
import { jsonParseDiagnostic, parseJsonContent } from '../../film-production/contracts/json-content.js';

// These legacy presets have no identically named entry in the creative styles registry.
// When duplicated, keep the full preset instead of expanding it into conflicting styles.
const LEGACY_STYLES = new Set(['cinematic_realism','rural_documentary','minidv','stylized_animation']);
export function scriptCreativeProfile(value:unknown,styleProfile:string) {
  const profile=parseCreativeProfileArgument(value);
  if(!profile || !LEGACY_STYLES.has(styleProfile)) return profile;
  const styles=Array.isArray(profile.styles)?profile.styles:[profile.styles];
  if(styles.length && styles.every(style=>typeof style==='string' && style.trim().toLowerCase()===styleProfile))
    delete profile.styles;
  return profile;
}

export function parseCreativeProfileArgument(value: unknown) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw Error('INVALID_CREATIVE_PROFILE_JSON:creativeProfile 必须是 JSON 字符串，不能直接传对象；只修正参数形状，保留原内容。');
  let parsed;
  try { parsed = parseJsonContent(value); }
  catch (error:any) { throw Error(`INVALID_CREATIVE_PROFILE_JSON:${jsonParseDiagnostic(value,error,'creativeProfile')}`); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw Error('INVALID_CREATIVE_PROFILE_JSON:creativeProfile 顶层必须是 JSON 对象；只修正 JSON 结构，保留原创作配置。');
  return parsed;
}

/** 使用插件设置的文本模型生成脚本；文本调用按渠道实际用量计费，不单独弹费用审批。 */
export function scriptTool(config: any) {
  return {
    name: 'video_script',
    description: '在已prepare的普通短片项目里调用插件设置页选定的文本模型生成完整脚本与分镜，不弹文本调用审批；普通对话仍由当前会话模型处理。可附用户提供的商品资料原文productInfo，商品规则按品类动态加载到同一次请求。按文本模型渠道实际用量计费。脚本严格使用项目保存的时长、画幅、清晰度和真实生成计划，输出前会校验分镜表行数与逐段时长；只生成待审核材料，不代表已批准或允许生成视频。生成结果包含完整脚本和storyboardArguments。video_script 不写文件，scriptPath 是待保存路径，禁止提前查找目录或读取脚本。完整脚本作为用户可见正文发出后，同一轮立即调用video_project生成分镜，展示分镜后继续review，不能停在脚本或分镜展示处；工具结果或摘要不算已展示。若分镜返回SCRIPT_CAPTURE_MISSING，不要重复同一调用，先补发完整脚本正文后再重试一次。',
    parameters: { type: 'object', properties: {
      projectId: { type: 'string', description: 'video_project(action:prepare)返回的项目ID；脚本计划绑定该项目，不能用另一份时长或画幅覆盖。' },
      intensity:{type:'string',enum:[...levels],description:'创作强度，默认 auto。quick 快速、professional 专业、master 大师、free 忠于原稿。'},
      chosenIdea:{type:'string',maxLength:600,description:'仅用户明确改选时，传所选方案原文，不传字母。'},
      referenceNotes:{type:'string',maxLength:800,description:'用户提供或经看图核实的参考片摄影、色彩、节奏观察。'},
      conceptId: {type:'string',enum:[...concepts],description:'可选。仅兼容用户此前明确选定的旧版方向。'},
      idea: { type: 'string', minLength: 1, maxLength: 4000, description: '用户确认后的创意与约束，优先复用 prepare 已存创意。不要传图片路径或猜测图片内容。' },
      productInfo: { type: 'string', maxLength: 6000, description: '可选商品资料原文，只传用户明确提供的信息；未知信息留空，图片是否可读由当前真实模型能力决定。' },
      lockedDialogue: { type: 'array', maxItems: 100, description: '用户明确要求逐字保留的对白，按原顺序逐句传说话人和原话；未提供时不猜。', items: { type: 'object', properties: { speaker: { type: 'string' }, text: { type: 'string' } }, required: ['speaker', 'text'] } },
      totalSeconds: { type: 'integer', minimum: MIN_SECONDS, description: '可选，必须与项目已确认时长一致；以项目保存值为准。' },
      segmentSeconds: { type: 'integer', minimum: 4, maximum: 30, description: '可选；项目会按当前模型真实单段上限归一，传入值不会另建一套计划。' },
      ratio: { type: 'string', enum: ['16:9', '9:16'] },
      creativeProfile: { type: 'string', description: '可选创作配置JSON，按已解析用户意图指定 genres/styles/narrative/cinematography/mood；不要要求用户逐项填写。可用ID：' + JSON.stringify(CREATIVE_PROFILE_OPTIONS) },
      styleProfile: { type: 'string', enum: Object.keys(PROFILE_REGISTRY.style_profile), description: '用户已明确选择的视觉风格，可独立于作品类型；未指定时省略。' },
    }, required: ['projectId'] },
    output: {
      schema: { type: 'object' },
      presentationMeta(_args:any,value:any) {
        // The visible script stays in the existing text channel. No second copy in session metadata.
        const check=value?.qualityCheck;
        return {metaonticScript:{version:1,mode:value?.direction?.mode||'',seconds:value?.totalSeconds||0,
          segments:check?.segments||0,shots:check?.shots||0,warnings:check?.totalWarnings||0}};
      },
      render(_args: any, value: any) {
        const plan = Array.isArray(value?.plan) ? value.plan.map((step: any) => `${step.seconds}秒`).join(' + ') : '';
        const header = [`文本模型：${String(value?.model || '未注明')}`, `目标时长：${Number(value?.totalSeconds) || 0} 秒`, `生成计划：${plan || '未注明'}`, `画幅/清晰度：${String(value?.ratio || '')} / ${String(value?.resolution || '')}`];
        if(value?.proposals?.warnings?.length)header.push(...value.proposals.warnings);
        if(value?.qualityCheck)header.push('生成前检查 · '+value.qualityCheck.segments+'段，识别到'+value.qualityCheck.shots+'镜',...value.qualityCheck.warnings);
        if (value?.directorReview) header.push(value.directorReview);
        if (value?.storyboardArguments) header.push(`本次未写入文件，scriptPath 是待保存路径，目录可能尚未创建。storyboard 成功前不要查找目录、读取文件或因路径不存在重调 video_script。先在用户可见正文完整展示下方脚本和费用，随后在同一轮按下列参数调用 video_project 保存脚本并生成分镜。展示分镜后继续 review，不要结束本轮或等待用户催促。若返回 SCRIPT_CAPTURE_MISSING，先补发正文，不要原样重试。参数：${JSON.stringify(value.storyboardArguments)}`);
        const note=value?.commercialDisclosureStatus==='SAFE_DISCLOSURE_ADDED'?'\n注意：脚本未提供可追溯商品资料清单，已加入安全占位说明，商品主张需按原始资料核对。':'';
        return [{ type: 'text', text: `${header.join('\n')}${note}\n\n${String(value?.script || '')}` }];
      },
    },
    isConcurrencySafe() { return true; },
    async execute(args: any, exec: any) {
      const live = snapshotConfig(config);
      const model = resolveTextModel(live);
      if (!resolveTextApiKey(live)) {
        const independent = isMetaontic(live) && live.imageUseVideoKey === false;
        const field = independent
          ? '文本模型 API密钥'
          : `${connectionLabel(live)} API密钥`;
        throw Object.assign(new Error(`请到插件设置页填写并保存${field}。本次未请求文本模型，保存前请勿重复调用 video_script，也不要在聊天中发送密钥。`), { code: 'CONFIG_MISSING', missingField: independent ? 'textApiKey' : isMetaontic(live) ? 'metaonticApiKey' : 'volcengineApiKey' });
      }
      const project = await readProject(normalizeProjectId(args.projectId), exec);
      if (project.filmSource) throw Object.assign(new Error('专业项目不使用video_script；请按film_project当前角色任务创作并submit。'), {
        code: 'TOOL_INPUT_INVALID', diagnosticField: 'projectId',
      });
      const idea=referenceText(args.idea?.trim()||project.brief?.idea||'');
      if(!idea)throw Object.assign(Error('请先确认创意并提供 idea。'),{code:'TOOL_INPUT_INVALID',diagnosticField:'idea'});
      const direction=dialogueMode(idea,project.duration,project.brief?.creationMode);
      let planning = project.planning;
      if (!planning) {
        const spec = project.approved?.specification;
        if (!spec || project.duration == null) throw Object.assign(new Error('项目还没有已确认的时长、画幅和清晰度，请先重新调用video_project(action:prepare)。'), {
          code: 'TOOL_INPUT_INVALID', diagnosticField: 'planning',
        });
        planning = buildProjectPlanning(live, { ...spec, duration: project.duration });
      }
      if (args.totalSeconds != null && Number(args.totalSeconds) !== Number(planning.duration)) {
        throw Object.assign(new Error(`脚本时长${args.totalSeconds}秒与项目已确认的${planning.duration}秒不一致，请先重新prepare并审核变更。`), {
          code: 'TOOL_INPUT_INVALID', diagnosticField: 'totalSeconds',
        });
      }
      if (args.ratio != null && normalizeProjectRatio(args.ratio) !== planning.ratio) {
        throw Object.assign(new Error(`脚本画幅${args.ratio}与项目已确认的${planning.ratio}不一致，请先重新prepare并审核变更。`), {
          code: 'TOOL_INPUT_INVALID', diagnosticField: 'ratio',
        });
      }
      const totalSeconds = planning.duration;
      const ratio = planning.ratio;
      const resolution = planning.resolution;
      const lockedDialogue = checkedDialogue(args.lockedDialogue, totalSeconds);
      const startedAt = Date.now();
      try {
        const creativeProfile=scriptCreativeProfile(args.creativeProfile,args.styleProfile);
        // Historical projects may contain a retired profile. Keep their stored planning intact.
        const candidate = canonicalWorkType(planning.workType);
        const workType = typeof candidate === 'string' && WORK_TYPES.includes(candidate) ? candidate : undefined;
        const commercial=isCommercialRequest({work_type:workType,idea,productInfo:args.productInfo,creative_profile:creativeProfile});
        const design=commission({idea,seconds:totalSeconds,ratio,kind:project.subjectType==='product'?'product':workType,
          scenery:project.subjectType==='scenery'||project.choice==='no_characters',style:args.styleProfile,
          intensity:args.intensity??(project.brief?.creationMode==='quick'?'quick':'auto'),
          conceptId:args.conceptId,chosenIdea:args.chosenIdea,referenceNotes:args.referenceNotes,
          revision:!!project.retake||!!project.reviewFeedback?.text&&!args.chosenIdea});
        const result = await writeScript(live, {
          directorPlan:design,
          idea, creationMode:design.level==='master'?'deep':design.level==='quick'?'quick':
            design.level==='free'?'free':direction.mode==='quick'?'standard':direction.mode,
          work_type: workType,
          subjectType: project.subjectType,
          referenceCount:project.referencePaths?.length,
          choice: project.choice,
          revisionFeedback: project.reviewFeedback?.text,
          characterFeedback: project.choice==='no_characters' || project.subjectType==='scenery'
            ? '画面不安排人物或角色，不生成角色图。用户要求的旁白可保留，不为旁白添加出镜人物。'
            : project.characterFeedback,
          clarifications: project.clarifications?.filter(item=>item.answer),
          productInfo: args.productInfo,
          lockedDialogue,
          style_profile: args.styleProfile,
          creative_profile: creativeProfile,
          totalSeconds,
          segmentSeconds: planning.segmentSeconds,
          plan: planning.steps,
          segments: planning.steps.length,
          ratio,
          resolution,
        }, { signal: exec?.signal });
        await appendRequestLog({ event: 'text_model_done', action: 'conversation_script', model: result.model || model,
          elapsedMs: Date.now() - startedAt, requestDurationMs: result.performance?.requestDurationMs,
          firstTokenMs: result.performance?.firstTokenMs, modelRequestId: result.performance?.modelRequestId,
          modelRequestCount: result.performance?.modelRequestCount || 1,
          ...(result.performance?.tokenSource === 'provider_actual' ? {
            promptTokens: result.usage?.promptTokens, completionTokens: result.usage?.completionTokens,
            cachedTokens: result.usage?.cachedTokens, tokenSource: 'provider_actual',
          } : { tokenSource: 'unknown' }),
          characters: result.characters, truncated: result.truncated === true }).catch(() => {});
        if (result.truncated) {
          throw Object.assign(new Error('文本模型输出已被截断，脚本分镜不完整，请重新生成。更长内容请使用专业 film_project 分章流程。'), {
            code: 'SCRIPT_OUTPUT_TRUNCATED',
          });
        }
        const normalized = normalizeScriptContract(result.script, { ensurePendingSection: true });
        const disclosure=ensureCommercialEvidenceSection(normalized,commercial);
        const preservedInfo=preserveProductInfoText(disclosure.script,args.productInfo,commercial);
        const script=compactCameraColumns(preservedInfo.script);
        const { rows } = validateStoryboardPlan(script, planning.steps, totalSeconds);
        assertLockedDialogue(lockedDialogue, rows.flatMap(row => row.dialogue.map(entry => entry.line)));
        // 这里只提供项目独立的目标路径，待可见正文和分镜计划校验通过后再写入。
        const scriptPath = path.resolve(exec?.agent?.session?.header?.cwd || process.cwd(), 'metaontic-video', project.id, 'script.md');
        const check=qualityCheck(rows);
        return {
          projectId: project.id,
          scriptPath,
          directorPlan:design,proposals:readProposals(script,design,rows.map(row=>row.visual)),direction,qualityCheck:check,dictionNotes:check.dictionNotes,
          directorReview: reviewTakes(rows.map((row,i)=>({id:'第'+(i+1)+'段',visual:row.visual,camera:row.camera,
            seconds:row.duration,sound:row.sfx,spoken:row.dialogue.map(d=>d.line).join('')})),
            project.subjectType==='scenery'||project.choice==='no_characters')?.summary,
          storyboardArguments: { action: 'storyboard', projectId: project.id, scriptPath, captureScript: true },
          script,
          model: result.model || model,
          usage: result.usage,
          totalSeconds,
          segmentSeconds: planning.segmentSeconds,
          segments: planning.steps.length,
          plan: planning.steps,
          ratio,
          resolution,
          ...(commercial?{commercialDisclosureStatus:disclosure.added?'SAFE_DISCLOSURE_ADDED':'MODEL_SECTION_PRESENT',productInfoPreserved:preservedInfo.added}:{}),
          truncated: false,
        };
      } catch (error) {
        await appendRequestLog({ event: 'text_model_failed', action: 'conversation_script', model,
          elapsedMs: Date.now() - startedAt, ...diagnosticError(error) }).catch(() => {});
        throw error;
      }
    },
  };
}
