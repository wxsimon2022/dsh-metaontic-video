import { IMAGE_RATIOS } from '../../image-spec.js';
/** The returned text is a proposal, never a replacement for an approved specification. */
type Row={visual:string;camera?:string;header?:string[];raw?:string[];sfx?:string;dialogue?:{line:string}[];duration?:number};
const meaningful=(s?:string)=>s && !/^(?:[—–-]+|无|暂无)$/.test(s.trim())?s.trim():'';

export function actionLine(source:string) {
  // Split only an explicit action chain. Quoted text and timelines are indivisible.
  if (/(?:镜头|分镜)\s*[一二三四五六七八九十0-9]+/.test(source) || !source.includes('→') || /[“”"{}「」\n]|\[\d+[-–]\d+ms\]/.test(source)) return source;
  const states=source.split('→').map(x=>x.trim());
  if (states.some(x=>!x) || ![3,4].includes(states.length)) return source;
  const tags=states.length===4?['起幅','动作','反馈','收幅']:['起幅','动作','收幅'];
  return states.map((state,i)=>'【'+tags[i]+'】'+state).join('\n');
}

function field(row:Row,pattern:RegExp) {
  const index=row.header?.findIndex(name=>pattern.test(name))??-1;
  return index<0?'':meaningful(row.raw?.[index]);
}

// Only parse the explicit single-shot grammar. Keep quoted prose, timelines
// and malformed or repeated tags intact so the reviewer sees the original.
export function shotParts(visual:string) {
  const raw={action:visual,fields:new Map<string,string>()};
  if(!visual.includes('〔')||/[“”"{}「」\n]|镜头\s*\d|\[\d+[–-]\d+ms\]/.test(visual))return raw;
  const [action,...parts]=visual.split('〔');
  if(!action.trim())return raw;
  const fields=new Map<string,string>();
  for(const part of parts){
    const match=part.match(/^(空间|光影|表演|声音|衔接)〕([^〕]+)$/);
    if(!match||!match[2].trim()||fields.has(match[1]))return raw;
    fields.set(match[1],match[2].trim());
  }
  return {action:action.trim(),fields};
}

export function shotDraft(row:Row) {
  const {action,fields}=shotParts(row.visual);
  const light=field(row,/^(光线|光影|灯光|布光|lighting)$/i);
  const transition=field(row,/^(衔接|转场|接点|transition)$/i);
  const lines=(row.dialogue||[]).map(item=>meaningful(item.line)).filter(Boolean);
  const cue=(key:string)=>fields.has(key)?'【'+key+'】'+fields.get(key):'';
  return [
    cue('空间'),
    meaningful(row.camera)&&'【摄影】'+row.camera,
    light&&'【光线】'+light,
    fields.get('光影')!==light&&cue('光影'),
    actionLine(action),
    cue('表演'),
    ...lines,
    meaningful(row.sfx)&&'【声音】'+row.sfx,
    fields.get('声音')!==meaningful(row.sfx)&&cue('声音'),
    fields.get('衔接')!==transition&&cue('衔接'),
    transition&&'【转场】'+transition,
  ].filter(Boolean).join('\n');
}

// Compare scenes after removing formatting. A callback is useful when the end state changes.
function pairs(text:string) {
  const plain=text.replace(/[\p{P}\p{Z}\s]/gu,'');
  return new Set(Array.from(plain.slice(1),(_,i)=>plain.slice(i,i+2)));
}
export function continuityNotes(rows:Row[]) {
  const notes:string[]=[];
  const seen=rows.map(row=>pairs(row.visual));
  for(let i=1;i<rows.length;i++){
    const prior=seen[i-1],current=seen[i];
    if(current.size>=5 && [...current].filter(x=>prior.has(x)).length>=.8*Math.max(current.size,prior.size))
      notes.push('第'+i+'、'+(i+1)+'段画面高度相似。若为回环，明确第二次出现时哪一处状态发生了变化。');
    const left=rows[i-1].visual.split('→').at(-1)||'';
    const right=rows[i].visual.split('→')[0];
    if (/向左/.test(left)&&/向右/.test(right)||/向右/.test(left)&&/向左/.test(right))
      notes.push('第'+i+'→'+(i+1)+'段方向改变，核对是否有转身或换轴依据。');
  }
  return notes.slice(0,4);
}

export function stageBoard(rows:Row[],ratio:string,subject:string,version:number,scriptHash:string) {
  const drafts=rows.map(shotDraft);
  const states=rows.flatMap((row,i)=>{
    const {action,fields}=shotParts(row.visual);
    const chain=actionLine(action)===action?[action]:action.split('→');
    return chain.map((text,j)=>({segment:i+1,frame:j+1,visual:text.trim(),camera:meaningful(row.camera),space:fields.get('空间'),light:fields.get('光影')||field(row,/^(光线|光影|灯光|布光|lighting)$/i)}));
  });
  const compatible=IMAGE_RATIOS.some(value=>value===ratio);
  const peak=states.findIndex((state,i)=>i>0 && i<states.length-1 && /揭晓|揭开|反转|高潮|爆发|定格|记忆点/.test(state.visual));
  const frames=[...new Set([0,peak>0?peak:Math.floor(states.length*.62),states.length-1])].filter(i=>states[i]);
  const references=['product','person','fixed_subject','provided_images'].includes(subject);
  return {
    version,scriptHash,continuity:continuityNotes(rows),
    draft:{prompt:drafts[0],...(drafts.length>1?{segmentPrompts:drafts}:{})},
    use:'先核对整片约束、转场、角色与对白。draft 仅含分镜表中的内容，补齐缺项及参考素材后才交给 review，禁止直接生成。',
    preview:{
      status:compatible?'not_requested':'confirm_image_ratio',tool:'video_prepare_image',
      instructions:'可跳过。如需确认图片画幅，先取得用户选择，不更改视频画幅。需要参考时补入已确认的 image 或 sourceTaskId。先展示候选帧及每张另计费说明，仅对用户选定的帧逐张征得授权。修改时沿用已确认底图走 edit_image。预演不能代替原分镜展示和费用审核。',
      frames:frames.map(i=>{
        const frame=states[i];
        const prompt=['单幅取景预演，服从本版原定媒介和风格，不做拼贴、分镜格或文字标注。',frame.space,frame.camera,frame.light,frame.visual,
          references?'严格保留已确认参考中的身份、轮廓、颜色与比例。':''].filter(Boolean).join('\n');
        return {...frame,requiresReference:references,
          arguments:{operation:references?'edit_image':'create_image',quality:'preview',...(compatible?{ratio}:{}),prompt,
            subjectKind:subject==='product'?'product':subject==='person'?'person':subject==='fixed_subject'?'prop':'scene'}};
      }),
    },
  };
}

// Only project the explicit, contiguous draft grammar. Free prose, timing,
// references and locked lines are opaque, even when they contain arrows.
export function renderActionTrack(text:string) {
  if (/[“「{][^”」}]*\r?\n[^”」}]*[”」}]/.test(text)) return text;
  // A caller may pass the board's visual cell directly instead of its draft.
  // Never interpret free text or quoted lines as instructions.
  if(!text.includes('\n') && text.includes('→') && shotParts(text).fields.size)
    text=shotDraft({visual:text});
  return text.replace(/^(【执行内容】)?(\[\d+[–-]\d+ms\][ \t]*)?【起幅】([^\r\n]+)\r?\n【动作】([^\r\n]+)\r?\n(?:【反馈】([^\r\n]+)\r?\n)?【收幅】([^\r\n]+)/gm,
    (block,prefix,time,start,action,response,end)=>{
      if (/[“”"{}「」《》]|对白|旁白|字幕|台词/.test(block)) return block;
      const parts=[start,action,response,end].filter(Boolean);
      if(parts.some(value=>!value.trim()||/[【】]/.test(value))) return block;
      return (prefix||'')+(time||'')+['起幅：'+start,'随后：'+action,response&&'可见反馈：'+response,'收幅停在：'+end].filter(Boolean).join('；');
    });
}
