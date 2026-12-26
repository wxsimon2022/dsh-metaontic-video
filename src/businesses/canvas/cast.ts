import { maxImageInputs } from './image-inputs.js';
import type { CanvasProject } from './canvas-store.js';
import { castReferences, voiceDirection, characterCover, profileFields } from './characters.js';
import type { ImageRef } from './types.js';

// Resolve names only in this canvas. Explicit edges retain identity across renames.
export function resolveCast(project:CanvasProject,id:string,prompt:string,boardId?:string) {
  const actors=project.nodes.filter(n=>n.data.character);
  const selected=new Map<string,typeof actors[number]>();
  const errors=new Set<string>();
  const links=project.edges.filter(e=>e.source===id && e.targetHandle==='shot');
  // A shared frame cannot inherit the cast of multiple independent scenes.
  const shots=boardId?links.filter(e=>e.target===boardId):links.length>1?[]:links;
  const boards=new Set(shots.map(e=>e.target));
  for (const edge of project.edges) {
    if (edge.targetHandle!=='cast' || (edge.target!==id && !boards.has(edge.target))) continue;
    const actor=actors.find(n=>n.id===edge.source);
    if (actor) selected.set(actor.id,actor);
    else errors.add('角色节点已丢失，请重新选择。');
  }
  const names=actors.map(n=>n.data.character.profile.name.trim()).filter(Boolean).sort((a,b)=>b.length-a.length);
  const mention=(text:string)=>text.replace(/(?<![\w.])@([^@，。！？、,!?\s]+)/gu,(all,word:string,offset:number)=>{
    const name=names.find(n=>text.startsWith('@'+n,offset));
    if (!name) { errors.add('找不到角色 @'+word.slice(0,20)+'，请先从角色库加入画布或删除该引用。');return all; }
    const matches=actors.filter(n=>n.data.character.profile.name.trim()===name);
    if (matches.length>1) { errors.add('有多个角色叫“'+name+'”，请改名或去掉 @ 后用连线指定。');return all; }
    selected.set(matches[0].id,matches[0]);
    return word;
  });
  const text=mention(prompt);
  for (const shot of shots) mention(String(shot.data?.note || ''));
  for (const actor of selected.values()) {
    const c=actor.data.character;
    if (!c.profile.name.trim()) errors.add('请先填写已连接角色的名称。');
    if (c.lockedId && !characterCover(actor.data)) errors.add(c.profile.name+' 的锁定形象已丢失，请重新锁定。');
  }
  return {text,actors:[...selected.values()],error:[...errors].join(' ')};
}

export function castPrompt(project:CanvasProject,id:string,prompt:string,existing:ImageRef[],video=false) {
  const cast=resolveCast(project,id,prompt);
  if (cast.error) throw Error(cast.error);
  const images:ImageRef[]=[];
  const lines=cast.actors.map(({data})=>{
    const p={...data.character.profile,voice:voiceDirection(data.character)};
    const numbers=castReferences(data).map(ref=>{
      const index=[...existing,...images].findIndex(r=>ref.assetId?
        r.assetId===ref.assetId && r.workspace===ref.workspace:ref.runId?r.runId===ref.runId:r.url===ref.url);
      if (index>=0) return index+1;
      images.push(ref);
      return existing.length+images.length;
    });
    const label=numbers.length===2
      ? '（面部特征参考图片'+numbers[0]+'，身形、服装与配饰参考图片'+numbers[1]+'，两图是同一个人）'
      : numbers.length?'（参考图'+numbers[0]+'）':'';
    const traits=(Object.keys(profileFields) as (keyof typeof p)[]).filter(k=>k!=='name' && (video || k!=='voice') && p[k]?.trim());
    return p.name.trim()+label+' '+traits.map(k=>profileFields[k]+'：'+p[k].trim()).join('，');
  });
  if (!lines.length) return {prompt,images};
  if (!prompt.trim()) throw Error('请描述镜头中发生的事。');
  const result='出镜角色（保持各自的五官、发型和服装，不互换身份）\n'+lines.join('\n')+'\n\n'+cast.text;
  if (result.length>5000) throw Error('加入角色档案后描述超过 5000 字，请精简档案或镜头描述。');
  if (!video && existing.length+images.length>maxImageInputs) throw Error('普通参考图和角色图合计最多 6 张，请减少角色或参考图。');
  return {prompt:result,images};
}
