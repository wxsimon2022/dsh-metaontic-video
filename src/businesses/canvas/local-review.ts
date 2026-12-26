// Optional OpenAI-compatible service on the user's own loopback interface.
// No stored credentials, redirects, automatic retries or background uploads.
export function localReviewBase(port:string) {
  if(!/^\d{4,5}$/.test(port)||Number(port)<1024||Number(port)>65535) throw Error('请输入本机端口 1024–65535');
  return 'http://127.0.0.1:'+port+'/v1';
}
type Review={port:string;model:string;signal:AbortSignal};
async function call(options:Review,endpoint:string,body:BodyInit,json=false) {
  if(!options.model.trim()) throw Error('请输入本机服务提供的模型名称。');
  const response=await fetch(localReviewBase(options.port)+endpoint,{
    method:'POST',body,redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',
    headers:json?{'Content-Type':'application/json'}:{},signal:options.signal,
  });
  if(!response.ok) throw Error('本地模型返回 HTTP '+response.status);
  const result=await response.json();
  const answer=json?result.choices?.[0]?.message?.content:result.text;
  if(typeof answer!=='string'||!answer.trim()) throw Error('模型未返回可用文本。');
  return answer.trim().slice(0,3000);
}
export async function transcribeClip(file:File,options:Review) {
  if(file.size>25*1024*1024 || !file.size) throw Error('请选择 25 MB 以内的音频或视频。');
  const data=new FormData();
  data.set('model',options.model.trim());
  data.set('file',file,'clip.'+(file.name.split('.').pop()||'mp4').replace(/[^a-z0-9]/gi,'').slice(0,5));
  return call(options,'/audio/transcriptions',data);
}
export async function visualNotes(images:string[],options:Review) {
  if(!images.length || images.length>4 || !images.every(s=>s.startsWith('data:image/jpeg;base64,')))
    throw Error('请先完成本地抽帧。');
  const prompt=(images.length===4?'第一张为前一镜末帧，随后为本镜起、中、末帧。':'本镜起、中、末帧。')+
    '按画面顺序复核角色妆造、持物手、视线、轴线、灯光和构图的连续性。只描述可见证据，不识别人物身份，不推断声音。输出简短的中文问题清单与可执行的补拍建议，证据不足请说明。';
  return call(options,'/chat/completions',JSON.stringify({model:options.model.trim(),max_tokens:600,
    messages:[{role:'user',content:[{type:'text',text:prompt},...images.map(url=>({type:'image_url',image_url:{url}}))]}]}),true);
}
