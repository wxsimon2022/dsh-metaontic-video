/** Review hints only. Never replace locked dialogue, user-selected dialect or display text. */
const readings = new Map([
  ['民勤','mín qín，勤与琴同音，两字均为第二声'],
  ['重庆','chóng qìng'],['重新','chóng xīn'],['重量','zhòng liàng'],
  ['银行','yín háng'],['行长','háng zhǎng'],['行业','háng yè'],['行走','xíng zǒu'],
  ['还款','huán kuǎn'],['音乐','yīn yuè'],['快乐','kuài lè'],['角色','jué sè'],
  ['长大','zhǎng dà'],['长城','cháng chéng'],['乐器','yuè qì'],['便宜','pián yi'],
]);
const digits='零一二三四五六七八九';
const byDigit=(s:string)=>s.replace(/\d/g,d=>digits[Number(d)]);
function quantity(value:string) {
  const [whole,fraction]=value.split('.');
  let result='';
  for (let i=0;i<whole.length;i++) {
    const pos=whole.length-1-i;
    const digit=Number(whole[i]);
    if (!digit) continue;
    if (i && whole[i-1]==='0') result+='零';
    if (!(digit===1 && pos===1 && i===0)) result+=digits[digit];
    result+=['','十','百','千'][pos];
  }
  return (result || '零')+(fraction?'点'+byDigit(fraction):'');
}

export const dictionGuide='仅在有对白或旁白时校读。按原语言和口音分意群，普通话每秒约3至4字，给句尾和换人留时间。原句不改，数字、单位、多音字和缩写的读法与原文分列审核，未知专名先确认。发音说明不得混入台词或字幕。';

export function dictionReview(source:string,seconds:number) {
  const text=source.trim();
  if (!text || /^(无|无对白|无台词|静音|无声|[-—/]+)$/.test(text)) return null;
  const hints=new Set<string>();
  const han=/\p{Script=Han}/u.test(text);
  if (han) for (const [word,reading] of readings) {
    if (text.includes(word)) hints.add(word+'（'+reading+'）');
  }
  const units:Record<string,string>={'%':'','％':'',kg:'千克',km:'千米',cm:'厘米',mm:'毫米',mL:'毫升','℃':'摄氏度'};
  const measured=han?text.replace(/(?<![\dA-Za-z.,+\-])((?:0|[1-9]\d{0,3})(?:\.\d{1,4})?)\s*(年|元|秒|公里|千克|公斤|米|分钟|[%％℃]|(?:kg|km|cm|mm|mL)(?![a-zA-Z/]))/g,
    (token,n,unit)=>{
      if (unit==='年' && !/^(19|20)\d\d$/.test(n)) return token;
      const reading=unit==='年'?byDigit(n)+'年':/[%％]/.test(unit)?'百分之'+quantity(n):quantity(n)+(units[unit]??unit);
      hints.add(token+'读作'+reading);
      return reading;
    }):text;
  const abbreviations=measured.match(/\b[A-Z][A-Z0-9]{1,9}\b/g);
  if (abbreviations?.length) hints.add([...new Set(abbreviations)].slice(0,4).join('、')+'确认逐字母读或品牌读法');
  const count=(re:RegExp)=>measured.match(re)?.length || 0;
  const words:string[]=measured.match(/[a-zA-Z]+/g)||[];
  const latin=words.reduce((n,w)=>n+(/^[A-Z]{2,}$/.test(w)?w.length:1),0);
  const duration=(count(/[\p{Script=Han}\d]/gu)/4)+latin/2.5+count(/[，,、；;]/g)*0.15+count(/[。！？!?]/g)*0.28;
  const crowded=seconds>0 && duration>seconds;
  if (!crowded && !hints.size) return null;
  const advice=[...hints].slice(0,8);
  if (crowded) advice.push('含停顿约需'+duration.toFixed(1)+'秒，当前'+seconds+'秒。优先调整句间切点，勿抢读、删词');
  return {crowded,estimatedMs:Math.round(duration*1000),summary:'朗读复核（普通话参考，原文不变）'+advice.join('；')};
}

// Keep the approved spelling in both dialogue and captions. Only cue the voice track.
export function placeNameCue(prompt:string) {
  if (!prompt.includes('民勤')) return '';
  const lines=prompt.replace(/〖[^〗]*〗/g,'').split(/\r?\n|[；;]/);
  const voiced=lines.some(line=>{
    if (/^\s*【?(?:字幕|标题|画面文字|屏幕文字|招牌)】?\s*[：:]?/.test(line)) return false;
    return /[｛{][^{}｛｝]*民勤[^{}｛｝]*[}｝]/.test(line)
      || /(?<![无没])(?:旁白|口播|对白|台词|配音|解说|说|问|回答)\s*(?:】\s*[：:]?|[：:])\s*[^。！？〖】{}]{0,300}民勤/.test(line)
      || /[：:]\s*[“「"]([^”」"]*民勤[^”」"]*)[”」"]/.test(line);
  });
  return voiced ? '【读音指导，不朗读此说明】普通话地名“民勤”两字均读第二声，民同“民众”的民，勤同“琴”，收前鼻音。只按原句发声，字幕保留原字。' : '';
}
