import { canvasId } from './canvas-id.js';
import { displayedVersion, versionKey, type CanvasNodeData, type ImageConfig, type ImageRef, type ImageVersion } from './types.js';

export const profileFields={
  name:'角色名称',role:'身份与背景',age:'年龄',face:'面部特征',hair:'发型与发色',build:'身形与体态',
  costume:'服装与配饰',personality:'性格与气质',voice:'声线备注',style:'视觉风格',
} as const;
export const views={
  portrait:['人脸特写','1:1','仅一张单人正脸大头照。平视镜头，表情中性，嘴唇自然闭合，双眼清晰。完整保留发际线、脸部轮廓和下巴，脸部占据画面主体，尽量不露肩颈。无遮挡、无拼图，不展示服装或全身。'],
  full:['正面全身','9:16','正面平视站立，从头顶到鞋底完整入镜，双手自然垂放，双脚着地。头顶和鞋底均留出边距，清晰展示服饰、鞋履与身材比例。'],
  side:['侧面全身','9:16','严格的左侧面全身站姿，完整呈现鼻梁、发型、衣服与鞋履轮廓。'],
  back:['背面全身','9:16','正背面全身站姿，背朝镜头，不回头，完整展示发型及服装背部结构。'],
  turnaround:['角色三视图','16:9','同一角色正面、左侧面、背面全身三视图，从左至右等距排开，统一头顶线和脚底线、尺度、服装与光线。三个人像自然站立，手臂垂放，互不遮挡，头脚完整，无分隔线。'],
  expressions:['表情九宫格','1:1','同一角色等大正脸头像，严格三行三列九宫格，分别表现平静、微笑、大笑、惊讶、疑惑、愤怒、悲伤、紧张、坚定。'],
  looks:['服装造型','16:9','同一人物的三套不同服装设计，按服装要求依次呈现，三个人像均为正面全身，姿态、脸型、发型和比例一致。'],
} as const;

export interface Character {
  profile:Record<keyof typeof profileFields,string>;
  view:keyof typeof views;
  quality:'preview'|'high';
  model?:string;
  lockedId?:string;
  outfitId?:string;
  speech?:{accent?:string;pace?:string;emotion?:string};
  saved?:{id:string;revision:string};
}

export function newCharacter():Character {
  return {profile:{name:'',role:'',age:'',face:'',hair:'',build:'',costume:'',personality:'',voice:'',style:'真实摄影，电影质感'},
    view:'portrait',quality:'preview'};
}

export function characterCover(data:CanvasNodeData) {
  const id=data.character?.lockedId;
  return id?data.results?.find(v=>versionKey(v)===id):displayedVersion(data);
}

// Leave previous views readable in existing boards and saved image histories.
export const essentials = ['portrait','full'] as const;
export const designViews = [...essentials,'turnaround'] as const;
type Essential = typeof designViews[number];

export function essentialView(view:Character['view']):Essential {
  return view==='full' || view==='turnaround' ? view : 'portrait';
}

// Existing versions persist the render prompt and original reference, not the editor selection.
function renderedView(item:ImageVersion) {
  const title=item.config.prompt.split('\n',1)[0];
  if (title==='短剧角色设定图 · 正面半身') return 'portrait'; // Legacy locks remain usable.
  return Object.keys(views).find(key=>title==='短剧角色设定图 · '+views[key as Character['view']][0]);
}

export function canAnchor(item?:ImageVersion) {
  return Boolean(item && (!item.config.model || renderedView(item)==='portrait'));
}

function sameReference(a:ImageRef | undefined,b:ImageRef) {
  if (!a) return false;
  if (a.runId || b.runId) return !!a.runId && a.runId===b.runId;
  if (a.assetId || b.assetId) return !!a.assetId && a.assetId===b.assetId && a.workspace===b.workspace;
  return !!a.url && a.url===b.url;
}

export function outfits(data:CanvasNodeData) {
  const locked=data.character?.lockedId && characterCover(data);
  if (!locked || !canAnchor(locked)) return [];
  return (data.results || []).filter(v=>renderedView(v)==='full' && sameReference(v.config.reference,locked.image));
}

export function selectOutfit(data:CanvasNodeData,id:string):Partial<CanvasNodeData> {
  const c=data.character!;
  const variants=outfits(data);
  const item=id?variants.find(v=>versionKey(v)===id):variants[0];
  if(id && !item) throw Error('造型与当前主形象不匹配。');
  const costume=item?.config.prompt.match(/^服装与配饰：(.+)$/m)?.[1];
  return {displayVersion:item?versionKey(item):data.displayVersion,character:{...c,outfitId:id||undefined,
    profile:costume?{...c.profile,costume}:c.profile}};
}

export function voiceDirection(c:Character) {
  const {accent,pace,emotion}=c.speech || {};
  return [c.profile.voice,accent && '口音 '+accent,pace && '语速 '+pace,emotion && '情绪 '+emotion].filter(Boolean).join('，');
}

export function characterSet(data:CanvasNodeData) {
  const locked=data.character?.lockedId ? characterCover(data) : undefined;
  const portrait=canAnchor(locked) ? locked : undefined;
  const find=(view:Essential)=>portrait && data.results?.find(item=>
    renderedView(item)===view && sameReference(item.config.reference,portrait.image));
  const selected=data.character?.outfitId;
  const images={portrait,full:selected ? outfits(data).find(v=>versionKey(v)===selected) : find('full'),turnaround:find('turnaround')};
  const next=essentials.find(key=>!images[key]);
  return {images,next,count:essentials.filter(key=>images[key]).length};
}

// Only a full shot generated from the current locked face may accompany it.
// The displayed design sheet and unrelated historical versions are never cast.
export function castReferences(data:CanvasNodeData):ImageRef[] {
  const cover=characterCover(data);
  if (!cover && data.character?.lockedId) throw Error('锁定的版本已丢失，请重新选择。');
  if (!cover) return [];
  if (!canAnchor(cover)) throw Error('请锁定单人正脸图作为主形象。三视图和其他造型图不能作为人脸参考。');
  const full=characterSet(data).images.full?.image;
  return full && !sameReference(full,cover.image) ? [cover.image,full] : [cover.image];
}

export function characterModel(c:Character,models:string[]) {
  return c.model || models.find(m=>m.includes('seedream-5-5')) || models[0] || '';
}

export function characterConfig(data:CanvasNodeData,models:string[]):ImageConfig {
  const c=data.character!;
  if (!c.profile.name.trim()) throw Error('请填写角色名称。');
  const model=characterModel(c,models);
  if (!models.includes(model)) throw Error('请选择当前可用的图片模型。');
  const cover=characterCover(data);
  const reference=canAnchor(cover)?cover?.image:undefined;
  if (c.lockedId && !reference) throw Error('锁定的版本已丢失，请解除锁定后重新选择。');
  const view=essentialView(c.view);
  if (view!=='portrait' && !characterSet(data).images.portrait)
    throw Error('请先生成或导入单人正脸特写，并锁定为主形象。');
  const [label,ratio,direction]=views[view];
  const traits=(Object.keys(profileFields) as (keyof Character['profile'])[])
    .filter(key=>key!=='voice' && (view!=='portrait' || !['costume','build'].includes(key)) && c.profile[key].trim())
    .map(key=>profileFields[key]+'：'+c.profile[key].trim());
  const prompt=['短剧角色设定图 · '+label,...traits,direction,
    reference?'以参考图中人物为准，保留面部骨相、五官比例、发色、肤色与辨识特征。':'',
    view!=='portrait'?'按角色设定展示服装款式、配色、配饰与体态，保持主形象面容和年龄感，不改变身份。':'',
    '浅灰色无缝纯色背景（#E5E5E5），摄影棚柔和均匀布光，自然比例，避免过度美颜与强烈光影。无文字、标注、水印及无关人物。'].filter(Boolean).join('\n');
  return {prompt,quality:c.quality,ratio,model,reference};
}

export function addCharacterImage(data:CanvasNodeData,image:ImageRef):Partial<CanvasNodeData> {
  const id=canvasId();
  const item:ImageVersion={id,image,completedAt:new Date().toISOString(),config:{model:'',prompt:'导入形象'}};
  return {displayVersion:id,results:[item,...(data.results || [])]};
}

export function copyCharacter(data:CanvasNodeData):CanvasNodeData {
  if (!data.character) return {};
  return {character:{...data.character,profile:{...data.character.profile},saved:undefined},
    displayVersion:data.displayVersion,results:data.results?.map(v=>({...v}))};
}

const prefix='metaontic-video.characters.v1.';
export interface CharacterEntry { id:string; revision:string; updated:number; data:CanvasNodeData }

export function saveCharacter(data:CanvasNodeData,asNew=false,storage=localStorage):CharacterEntry {
  const c=data.character;
  if (!c?.profile.name.trim()) throw Error('请先填写角色名称。');
  if (data.pending && data.pending.run?.state!=='failed') throw Error('请先核对正在生成的形象。');
  if (c.lockedId && !characterCover(data)) throw Error('请先修复缺失的锁定形象。');
  const prior=asNew?undefined:c.saved;
  const id=prior?.id || canvasId();
  if (prior && JSON.parse(storage.getItem(prefix+id) || 'null')?.revision!==prior.revision)
    throw Error('角色库中的档案已更新或删除，请重新载入或另存为新角色。');
  const revision=canvasId();
  const snapshot=copyCharacter(data);
  snapshot.character.saved={id,revision};
  const entry={id,revision,updated:Date.now(),data:snapshot};
  storage.setItem(prefix+id,JSON.stringify(entry));
  return entry;
}

export function listCharacters(storage=localStorage) {
  const entries:CharacterEntry[]=[];
  for (let i=0;i<storage.length;i++) {
    const key=storage.key(i);
    if (!key?.startsWith(prefix)) continue;
    try {
      const entry:CharacterEntry=JSON.parse(storage.getItem(key));
      if (key===prefix+entry.id && entry.data.character?.profile?.name?.trim() &&
        (!entry.data.results || Array.isArray(entry.data.results))) entries.push(entry);
    } catch { /* One damaged record must not hide the rest of the library. */ }
  }
  return entries.sort((a,b)=>b.updated-a.updated);
}

export function removeCharacter(entry:CharacterEntry,storage=localStorage) {
  const key=prefix+entry.id;
  if (JSON.parse(storage.getItem(key) || 'null')?.revision!==entry.revision)
    throw Error('档案已发生变化，请重新打开角色库。');
  storage.removeItem(key);
}

// Only library jobs carry a pending record here. Normal canvas saves still strip all transient state.
export function beginLibraryImage(data:CanvasNodeData, id:string, config:ImageConfig, storage=localStorage) {
  if (!id || !data.character?.profile.name.trim() || data.pending) throw Error('请先核对当前角色任务。');
  const prior = data.character.saved;
  const key = prior?.id || canvasId();
  if (prior && JSON.parse(storage.getItem(prefix+key) || 'null')?.revision !== prior.revision)
    throw Error('档案已更新，请重新打开角色。');
  const snapshot = copyCharacter(data);
  const revision = canvasId();
  snapshot.character.saved = {id:key,revision};
  snapshot.pending = {id,config};
  const entry = {id:key,revision,updated:Date.now(),data:snapshot};
  storage.setItem(prefix+key,JSON.stringify(entry));
  return entry;
}

export function finishLibraryImage(entry:CharacterEntry, run:import('./types.js').CanvasRun, storage=localStorage) {
  const pending = entry.data.pending;
  if (!pending || pending.id !== run.id) return;
  const latest = JSON.parse(storage.getItem(prefix+entry.id) || 'null');
  if (latest?.revision !== entry.revision || latest.data.pending?.id !== run.id) return;
  const data = latest.data as CanvasNodeData;
  if (run.state==='complete' && run.image) {
    data.results = [{id:run.id, image:run.image,config:pending.config,taskId:run.taskId,completedAt:run.completedAt,billing:'channel'},
      ...(data.results || []).filter(item=>item.id!==run.id)];
    data.displayVersion = run.id;
    delete data.pending;
  } else {
    if (JSON.stringify(data.pending.run)===JSON.stringify(run)) return;
    data.pending.run = run;
  }
  latest.revision = canvasId();
  data.character.saved = {id:entry.id,revision:latest.revision};
  latest.updated = Date.now();
  storage.setItem(prefix+entry.id,JSON.stringify(latest));
  return latest as CharacterEntry;
}
