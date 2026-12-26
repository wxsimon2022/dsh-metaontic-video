import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

// Keep these offline: replace only the host configuration and model-routing adapter.
const hooks=registerHooks({resolve(s,c,next){
  if (s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/src/')) {
    const url=new URL(s,c.parentURL);
    if (url.pathname.endsWith('/video-generation/config.js')) return next('data:text/javascript,export const FORWARD_TRANSITION="",CLOSEUP_TRANSITION="",CONTINUOUS_TRANSITION=""',c);
    if (url.pathname.endsWith('/video-generation/providers/connection.js')) return next('data:text/javascript,export const isOmniExtendModel=()=>false',c);
    return next(s.replace(/\.js$/,'.ts'),c);
  }
  return next(s,c);
}});
after(()=>hooks.deregister());
const {compileSeedancePrompt}=await import('../src/businesses/video-generation/providers/seedance-prompt.ts');
const {mentioned,roleReference,roleReferences}=await import('../src/businesses/video-generation/client/studio-state.ts');
const {dictionReview}=await import('../src/businesses/video-generation/director/diction.ts');

test('runtime and author review agree on spoken quantities, Latin words and silence',()=>{
  const compile=(line,seconds,generateAudio=true)=>compileSeedancePrompt({model:'doubao-seedance-2-0-mini-260615',
    mode:'generate',creativeIntent:'旁白：{'+line+'}',ratio:'16:9',resolution:'720p',referenceAssets:[],generateAudio,seconds});
  const budget=result=>result.issues.find(i=>i.code==='SEEDANCE_DIALOGUE_BUDGET');
  const line='2026年，民勤白兰瓜，今天只要19.9元，限量500公斤。';
  const check=dictionReview(line,5);
  const result=compile(line,5);
  assert.ok(check.estimatedMs>6250);
  assert.ok(budget(result).message.includes((check.estimatedMs/1000).toFixed(1)));
  assert.ok(result.prompt.includes(line));
  assert.equal(budget(compile(line,10)),undefined);
  assert.equal(budget(compile(line,5,false)),undefined);
  assert.ok(budget(compile('Welcome to Minqin where the desert meets the oasis and sweet melons grow today.',4)));
});

test('studio resolves names without matching email addresses and reports unavailable role images',t=>{
  const prior=Object.getOwnPropertyDescriptor(globalThis,'document');
  Object.defineProperty(globalThis,'document',{configurable:true,value:{baseURI:'https://mock.invalid/'}});
  t.after(()=>{if(prior) Object.defineProperty(globalThis,'document',prior);else delete globalThis.document;});
  const entry={data:{character:{profile:{name:'林知夏'},lockedId:'p'},results:[
    {id:'p',image:{url:'/api/file?path=face.jpg'},config:{model:'',prompt:''}},
    {id:'f',image:{url:'/api/file?path=look.jpg'},config:{model:'m',prompt:'短剧角色设定图 · 正面全身',reference:{url:'/api/file?path=face.jpg'}}}
  ]}};
  assert.deepEqual(mentioned('abc@domain.com @林知夏看镜头',[entry],true),[entry]);
  assert.throws(()=>mentioned('@未建角色',[entry],true),{key:'stRoleMissing'});
  assert.deepEqual(roleReferences(entry),['face.jpg','look.jpg']);
  entry.data.results[1].image.url='file:///bad';
  assert.equal(roleReference(entry),'face.jpg');
  assert.throws(()=>roleReferences(entry),{key:'stRoleInvalid'});
  entry.data.character.lockedId='gone';
  assert.throws(()=>roleReference(entry),{key:'stRoleInvalid'});
});

test('同一机位指令检查矛盾，保留分阶段移动和否定要求',()=>{
  const conflict=rule=>compileSeedancePrompt({model:'doubao-seedance-2-0-mini-260615',
    mode:'generate',creativeIntent:'【运镜】'+rule,ratio:'16:9',resolution:'720p',referenceAssets:[],generateAudio:false,seconds:5})
    .issues.some(i=>i.code==='SEEDANCE_CAMERA_CONFLICT');
  assert.ok(conflict('锁定机位，缓慢推近至眼睛'));
  for(const rule of ['固定镜头，禁止推进','固定机位，随后横移','固定机位，人物向前走']) assert.equal(conflict(rule),false);
});
