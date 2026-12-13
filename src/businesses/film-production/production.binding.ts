import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

export async function readCompiledSource(file: string) {
  const content = await readFile(file, 'utf8').catch(error => {
    if (error?.code !== 'ENOENT') throw error;
    throw Object.assign(new Error('找不到绑定的专业创作项目文件。请在原项目恢复资料并重新编译制作方案。'), { code:'COMPILED_SOURCE_NOT_FOUND' });
  });
  return JSON.parse(content);
}
const KEYS=['prompt','segmentPrompts','duration','ratio','resolution','productionStrategy','shotDurations','mode','transitionDescription'];
const fieldValue=(spec:any,key:string)=>spec?.[key]??(key==='productionStrategy'?'continuous_segments':key==='mode'?'continuous':null);
export function productionDigest(spec:any) {
 return createHash('sha256').update(JSON.stringify(KEYS.map(k=>[k,fieldValue(spec,k)]))).digest('hex');
}
export function assertCompiledProduction(project:any,source:any,spec:any,actualModel?:string) {
 if(!project.filmSource)return;
 if(actualModel && project.filmSource.model_name && project.filmSource.model_name!==actualModel)throw Error('COMPILED_MODEL_MISMATCH:制作模型已改变，请修订项目模型并重新编译审核。');
 if(source.revision!==project.filmSource.revision)throw Error('创作项目已改稿，请重新编译制作计划并审核。');
 const expected=source.production;
 if(!expected||expected.videoProjectId!==project.id||expected.source_revision!==source.revision||!project.filmSource.plan_digest||productionDigest(expected.specification)!==project.filmSource.plan_digest)throw Error('COMPILED_PLAN_REQUIRED:请重新编译专业制作方案。');
 if(productionDigest(spec)!==project.filmSource.plan_digest) {
  const fields=KEYS.filter(key=>JSON.stringify(fieldValue(spec,key))!==JSON.stringify(fieldValue(expected.specification,key)));
  throw Object.assign(
   Error(`COMPILED_PLAN_MISMATCH: 与编译方案不同的字段为 ${fields.join('、')}。原方案可用 useCompiledPlan 审核，确需修改时回到专业项目修订并重审。`),
   {code:'COMPILED_PLAN_MISMATCH',diagnosticFields:fields},
  );
 }
}
