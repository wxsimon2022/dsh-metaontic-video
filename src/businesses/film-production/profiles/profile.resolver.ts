/** 可组合的四维创作策略；不从用户自由文本风格推断类型。 */
import type { Dimension } from './profile.definition.js';
import { PROFILE_REGISTRY as REGISTRY } from './profile.registry.js';

export const DIMENSION_FIELDS = ['genre','format','purpose','style_profile','tone'] as const;
/** 创意细分 ID 与专业四维注册表并非同一组选项；仅规范化语义明确、无歧义的旧/跨表写法。 */
const DIMENSION_ALIASES: Partial<Record<Dimension, Record<string, string>>> = {
 genre: {
  short_drama: 'drama',
  emotional_drama: 'drama',
  portrait_documentary: 'documentary',
  rural_documentary: 'documentary',
  nature_documentary: 'documentary',
 },
};
export function canonicalDimensionId(dim: Dimension, id: string) {
 const text=id.trim();
 const lower=text.toLowerCase();
 const aliases=DIMENSION_ALIASES[dim];
 const aliased=aliases&&Object.hasOwn(aliases,lower)?aliases[lower]:lower;
 const ids=Object.keys(REGISTRY[dim]);
 const exact=ids.find(candidate=>candidate.toLowerCase()===aliased.toLowerCase());
 if(exact)return exact;
 // Only a unique, exact label in the requested dimension can stand in for an ID.
 const labels=ids.filter(key=>REGISTRY[dim][key].label===text);
 return labels.length===1?labels[0]:text;
}
/** 在写入项目前规范化已知别名，避免合法意图因两套注册表混用而失败。 */
export function normalizeDimensionFields(spec: any): any {
 let normalized = spec;
 for (const dim of Object.keys(REGISTRY) as Dimension[]) {
  if (typeof spec?.[dim] !== 'string') continue;
  const id = canonicalDimensionId(dim, spec[dim]);
  if (id === spec[dim]) continue;
  if (normalized === spec) normalized = { ...spec };
  normalized[dim] = id;
 }
 return normalized;
}
export function availableDimensions() {
 return Object.fromEntries(Object.entries(REGISTRY).map(([dim,items])=>[dim,Object.entries(items).map(([id,v])=>({id,label:v.label,revision:'1'}))]));
}
export function resolveDimensions(spec:any={}) {
 const profiles:any={};const warnings:string[]=[];
 if(spec.dimension_profile_revision!=null&&spec.dimension_profile_revision!=='1')throw Error('UNSUPPORTED_DIMENSION_PROFILE_REVISION');
 for(const dim of Object.keys(REGISTRY) as Dimension[]) {
  const rawId=spec[dim];if(rawId==null)continue;
  if(typeof rawId!=='string'||!rawId.trim())throw Error(`INVALID_PROFILE_DIMENSION:${dim}`);
  const id=canonicalDimensionId(dim,rawId);
  if(id!==rawId)warnings.push(`DIMENSION_ALIAS_NORMALIZED:${dim}:${rawId}->${id}`);
  if(!Object.hasOwn(REGISTRY[dim],id)) {
   // 历史 genre 是自由文本，保留其元数据，不冒充已解析策略。
   if(dim==='genre'&&!spec.dimension_profile_revision){warnings.push('LEGACY_GENRE_UNRESOLVED');continue;}
   const hint=dim==='style_profile'?'；自由描述请写入 visual_style，省略 style_profile，不要猜测风格 ID':dim==='genre'?'；若这是创意细分类型，请放入 creative_profile.genres，顶层 genre 只接受上述四维 ID；纪录片细分 portrait_documentary、rural_documentary、nature_documentary 会自动归一为 documentary':'';
   throw Object.assign(Error(`UNKNOWN_PROFILE_DIMENSION:${dim}:收到无效选项 ${JSON.stringify(rawId)}；可用 ID：${Object.keys(REGISTRY[dim]).join(', ')}${hint}`),{diagnosticField:dim});
  }
  const selected=REGISTRY[dim][id];
  profiles[dim]={id,revision:'1',label:selected.label,criterion:selected.criterion};
 }
 const conflicts:string[]=[];
 const creativeGenres = [spec.creative_profile?.genres].flat();
 const documentary = creativeGenres.some(id => ['portrait_documentary','rural_documentary','nature_documentary','interview'].includes(id));
 const workType=typeof spec.work_type==='string'?spec.work_type.trim().toUpperCase():spec.work_type;
 const narrativeMode=typeof spec.narrative_mode==='string'?spec.narrative_mode.trim().toUpperCase():spec.narrative_mode;
 const fact=profiles.genre?.id==='documentary'||profiles.format?.id==='interview'||workType==='DOCUMENTARY'||documentary;
 if(fact&&narrativeMode==='FICTION')conflicts.push('纪录或真实访谈不能将虚构材料标为真实事实；重现请明确标注并选择 MIXED。');
 if(profiles.style_profile?.id==='stylized_animation'&&fact)warnings.push('动画重现必须标 DRAMATIZATION，不能声称为真实拍摄。');
 return {status:conflicts.length?'PROFILE_CONFLICT':Object.keys(profiles).length?'RESOLVED':'UNSELECTED',revision:'1',profiles,tone:spec.tone||null,visual_style:spec.visual_style||null,warnings,conflicts,fact_provenance_required:fact,available_profiles:availableDimensions()};
}
export function assertDimensions(spec:any) {
 const resolved=resolveDimensions(spec);
 if(resolved.conflicts.length)throw Error('PROFILE_CONFLICT:'+resolved.conflicts.join('；'));
 return resolved;
}
export function hasContentProfile(spec:any) {
 const r=assertDimensions(spec);
 return !!spec?.work_type||!!spec?.creative_profile?.genres?.length||['genre','format','purpose'].some(k=>r.profiles[k]);
}
export function validateDimensionReview(value:any,spec:any) {
 const r=assertDimensions(spec);const selected=Object.entries(r.profiles);
 if(!selected.length)return;
 const review=value.dimension_review;
 if(!review||String(review.profile_revision)!=='1'||!Array.isArray(review.checks))throw Error(`DIMENSION_REVIEW_REQUIRED:expected=1 actual=${String(review?.profile_revision)}`);
 if(review.checks.length!==selected.length)throw Error('DIMENSION_REVIEW_COVERAGE');
 for(const [dim,p] of selected as [string,any][]) {
  const checks=review.checks.filter(c=>c.dimension===dim&&c.profile_id===p.id);
  if(checks.length!==1||!['PASS','CONCERN','NOT_EVALUATED'].includes(checks[0].status)||typeof checks[0].evidence!=='string'||!checks[0].evidence.trim())throw Error('DIMENSION_REVIEW_COVERAGE');
  const check=checks[0];
  if(check.status==='CONCERN'&&!value.issues?.some(i=>i.issue_id===check.issue_id))throw Error('DIMENSION_REVIEW_ISSUE_REQUIRED');
  if(check.status==='NOT_EVALUATED'&&['PASS','PASS_WITH_WARNINGS'].includes(value.review_status))throw Error('DIMENSION_REVIEW_NOT_EVALUATED');
 }
}
