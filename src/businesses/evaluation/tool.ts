import { SEEDANCE_PROMPT_REVISION } from '../video-generation/providers/seedance-prompt.js';
import { EVALUATION_CASES } from './schema.js';
import { approveExperiment, assertEvaluationResultReady, attachGenerationResult, calculateBudget, createExperiment, createPromptSnapshot, exportExperimentJson, exportExperimentMarkdown, getExperiment, listExperiments, prepareNextVariant, saveExperiment, scoreEvaluation } from './engine.js';
import { resolveModel } from '../video-generation/providers/connection.js';
import { PLUGIN_BUILD_ID } from '../../shared/constants/version.js';

/** Developer-only control surface. Returned request must still be sent through video_generate. */
export function evaluationTool(config){return {name:'video_quality_lab',description:'仅供开发者显式启用的本地视频质量实验室。生成请求只作为 video_generate 参数预览；真正生成仍走原脚本审核、费用确认、防重与恢复流程。',parameters:{type:'object',properties:{action:{type:'string',enum:['cases','create','confirm_budget','next','attach_result','report','list','score']},experimentId:{type:'string'},caseId:{type:'string'},projectIdsA:{type:'array',items:{type:'string'},description:'每个 A 重复样本各自已审核通过的项目ID。'},projectIdsB:{type:'array',items:{type:'string'},description:'每个 B 重复样本各自已审核通过的项目ID。'},referenceImages:{type:'array',items:{type:'string'}},promptA:{type:'string'},promptB:{type:'string'},modelParameters:{type:'object'},repetitions:{type:'integer',minimum:1,maximum:5},estimatedSingleVideoCost:{oneOf:[{type:'number'},{type:'null'}]},currency:{type:'string'},priceSource:{type:'string'},confirmBudget:{type:'boolean'},variantId:{type:'string',enum:['A','B']},repetition:{type:'integer',minimum:1},generationStatus:{type:'string',enum:['submitted','submission_unknown','succeeded','failed']},taskId:{type:'string'},artifactId:{type:'string'},errorCategory:{type:'string'},format:{type:'string',enum:['json','markdown']},scores:{type:'array',items:{type:'object',properties:{dimension:{type:'string'},score:{oneOf:[{type:'integer',minimum:0,maximum:5},{type:'null'}]},reason:{type:'string'},source:{type:'string',enum:['human','deterministic','multimodal','unevaluated']}}}},hardConstraints:{type:'array',items:{type:'object',properties:{constraint:{type:'string'},status:{type:'string',enum:['pass','fail']},severity:{type:'string',enum:['BLOCKER','MAJOR','MINOR']},evidence:{type:'string'}}}},issues:{type:'array',items:{type:'object'}},winner:{type:'string',enum:['A','B','tie']}},required:['action']},output:{schema:{type:'object'},render(_args,value){return [{type:'text',text:typeof value==='string'?value:JSON.stringify(value,null,2)}];}},isConcurrencySafe(){return false;},async execute(args){
 if(args.action==='cases')return EVALUATION_CASES;
 if(args.action==='list')return await listExperiments();
 if(args.action==='create'){
  const item=EVALUATION_CASES.find(x=>x.caseId===args.caseId);if(!item)throw Error('EVALUATION_CASE_NOT_FOUND');if(!/^[a-f0-9]{64}$/i.test(PLUGIN_BUILD_ID))throw Error('EVALUATION_RUNTIME_BUILD_ID_UNAVAILABLE');if(!args.promptA?.trim()||!args.promptB?.trim())throw Error('REAL_PROMPT_SNAPSHOTS_REQUIRED');
  const liveModel=resolveModel(config);if(liveModel!==item.targetModel)throw Error(`EVALUATION_MODEL_MISMATCH:测试案例要求${item.targetModel}，当前配置为${liveModel}。`);
  const params=args.modelParameters||{model:liveModel,duration:item.duration,ratio:item.aspectRatio,resolution:item.resolution,generateAudio:true};if(params.model&&params.model!==liveModel)throw Error('EVALUATION_MODEL_SNAPSHOT_MISMATCH');
  const base={sourceBuildId:PLUGIN_BUILD_ID,baselineSource:'current-source' as const,agentPromptVersions:{runtimeBuild:PLUGIN_BUILD_ID},promptComposerVersion:'9.0.0',creativeRulesVersion:'8.2.0',genreProfileVersion:'8.2.0',styleProfileVersion:'8.2.0',performanceRulesVersion:'8.4.0',soundRulesVersion:'8.5.0',modelAdapterVersion:SEEDANCE_PROMPT_REVISION,exampleLibraryVersion:'8.6.0',selectedExampleIds:[],modelParameters:params};
  const [variantA,variantB]=[args.promptA,args.promptB].map(finalPrompt=>createPromptSnapshot({...base,finalPrompt}));
  const budget=calculateBudget({caseItem:item,repetitions:args.repetitions||1,estimatedSingleVideoCost:args.estimatedSingleVideoCost??null,currency:args.currency||null,priceSource:args.priceSource||'未给出经核实单价，费用未知'});
  const experiment=createExperiment({caseId:item.caseId,variantA,variantB,repetitions:args.repetitions,estimatedCost:budget.estimatedCost,currency:budget.currency,priceSource:budget.priceSource,referenceAssets:args.referenceImages});experiment.budget=budget;return await saveExperiment(experiment);
 }
 if(args.action==='confirm_budget'){
  const experiment=await getExperiment(args.experimentId);if(!experiment)throw Error('EVALUATION_NOT_FOUND');if(args.confirmBudget!==true)throw Error('EVALUATION_BUDGET_CONFIRMATION_REQUIRED');return await saveExperiment(approveExperiment(experiment,true));
 }
 if(args.action==='next'){
  const experiment=await getExperiment(args.experimentId);if(!experiment)throw Error('EVALUATION_NOT_FOUND');const item=EVALUATION_CASES.find(x=>x.caseId===experiment.caseId)!;if(resolveModel(config)!==item.targetModel)throw Error('EVALUATION_MODEL_CHANGED_AFTER_SNAPSHOT');const index=(args.repetition||1)-1;const projectId=(args.variantId==='A'?args.projectIdsA:args.projectIdsB)?.[index];if(!projectId)throw Error('EVALUATION_REQUIRES_REVIEWED_PROJECT_PER_SAMPLE');const result=prepareNextVariant(experiment,args.variantId,args.repetition||1);const request={...result.request,projectId};await saveExperiment(result.experiment);return {experimentId:experiment.experimentId,variantId:args.variantId,warning:'每个样本必须对应一个已 review 通过、参数与快照完全一致的 video_project；video_generate 仍执行宿主脚本审核、费用确认和任务防重。',video_generate_arguments:request};
 }
 if(args.action==='attach_result'){
  const experiment=await getExperiment(args.experimentId);if(!experiment)throw Error('EVALUATION_NOT_FOUND');return await saveExperiment(attachGenerationResult(experiment,args.variantId,{status:args.generationStatus,taskId:args.taskId,artifactId:args.artifactId,errorCategory:args.errorCategory}));
 }
 if(args.action==='score'){
  const experiment=await getExperiment(args.experimentId);if(!experiment)throw Error('EVALUATION_NOT_FOUND');const item=EVALUATION_CASES.find(x=>x.caseId===experiment.caseId)!;const dimensions=item.evaluationDimensions;
  assertEvaluationResultReady(experiment,args.variantId);
  const validDimensions=new Set(dimensions.map(d=>d.id));const scored=(args.scores||[]).map(score=>score.dimension);if(new Set(scored).size!==scored.length||(args.scores||[]).some(score=>!validDimensions.has(score.dimension)||score.score!==null&&(!Number.isInteger(score.score)||score.score<0||score.score>5)))throw Error('EVALUATION_SCORE_INVALID');
  const expected=new Set(item.lockedConstraints);const hardConstraints=args.hardConstraints||[];if(hardConstraints.length!==expected.size||new Set(hardConstraints.map(value=>value.constraint)).size!==expected.size||hardConstraints.some(value=>!expected.has(value.constraint)))throw Error('EVALUATION_HARD_CONSTRAINT_COVERAGE_REQUIRED');
  const result=scoreEvaluation({dimensions,scores:(args.scores||[]).map(row=>({...row,source:row.source||'human'})),hardConstraints,issues:args.issues||[],winner:args.winner});experiment.evaluations[args.variantId]=result;if(experiment.variants.every(v=>experiment.evaluations[v.variantId]))experiment.status='completed';return await saveExperiment(experiment);
 }
 if(args.action==='report'){
  const experiment=await getExperiment(args.experimentId);if(!experiment)throw Error('EVALUATION_NOT_FOUND');return args.format==='json'?exportExperimentJson(experiment):exportExperimentMarkdown(experiment);
 }
 throw Error('EVALUATION_ACTION_UNSUPPORTED');
}};}
