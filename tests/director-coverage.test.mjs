import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildSync} from 'esbuild';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';

const dir=mkdtempSync(join(tmpdir(),'director-'));
function loadApi(){
  const outfile=join(dir,'api.cjs');
  try {
    buildSync({stdin:{resolveDir:process.cwd(),contents:`
      export { createDictionaries } from './src/businesses/video-generation/client/locale.ts';
      export * from './src/businesses/video-generation/director/coverage.ts';
      export { replaceTemplate } from './src/businesses/video-generation/client/studio-state.ts';
      export { scriptPrompt } from './src/businesses/video-generation/providers/text.ts';
      export { reviewTakes } from './src/businesses/video-generation/director/direction.ts';
      export { retakeDraft } from './src/businesses/video-generation/director/footage.ts';
    `},platform:'node',format:'cjs',bundle:true,outfile});
    return createRequire(import.meta.url)(outfile);
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
const {createDictionaries,coverage,presets,detectPreset,directorPlan,canvasBrief,
  replaceTemplate,scriptPrompt,reviewTakes,retakeDraft}=loadApi();

test('切换时保留用户写在填空处的内容，其他入口仍按整行替换',()=>{
  assert.equal(replaceTemplate('标题\n地点：民勤',['地点：'],'主题：',true),'标题\n民勤\n主题：');
  assert.equal(replaceTemplate('地点：民勤',['地点：'],'标题'),'地点：民勤\n标题');
});

test('中英文模板明确选择优先，时长无空洞和越界',()=>{
  assert.equal(presets.length,8);
  for(const dict of Object.values(createDictionaries())) for(const id of presets) {
    const idea='民勤喜剧预告片\n【'+dict.panelTemplate+' · '+dict['panelQuick_'+id]+'】'+dict['panelIdeaSeed_'+id];
    assert.equal(detectPreset(idea),id);
    for(const seconds of [4,5,8,12,15,30,60]) {
      const rows=coverage(idea,seconds);
      assert.equal(rows.at(-1).end,seconds);
      rows.forEach((r,i)=>{
        assert.equal(r.start,i?rows[i-1].end:0);
        assert.ok(r.start<r.end);
      });
    }
  }
});

test('空镜、静音、固定机位、一镜到底和已编排时间轴优先',()=>{
  const idea='无对白无口播，乡土纪录片，静音，空镜，固定机位';
  assert.equal(detectPreset(idea),'documentary');
  assert.equal(coverage(idea+'，一镜到底',15).length,1);
  assert.ok(coverage(idea,15).every(r=>r.camera.includes('锁定机位')));
  assert.doesNotMatch(directorPlan(idea,'',15),/手部|环境声|劳动/);
  assert.match(directorPlan('短剧 [0-5000ms]','',5),/不重新分配/);
  assert.match(directorPlan('城市宣传片','',15,false,'9:16'),/竖屏/);
  assert.equal(canvasBrief('原文',undefined,5),'原文');
  assert.match(canvasBrief('民勤','city',5),/^民勤\n0–3秒.*\n3–5秒/);
});

test('脚本、接缝和局部补拍共用真实制作模块，保留已审原文',()=>{
  const prompt=scriptPrompt({idea:'城市宣传片，原话「我爱民勤」',totalSeconds:15,ratio:'16:9',plan:[{kind:'generate',seconds:15}]});
  assert.match(prompt,/横屏给运动方向/);
  assert.match(prompt,/我爱民勤/);
  const take={id:'A',seconds:4,visual:'左手持瓜',camera:'固定机位',sound:'静音'};
  assert.match(reviewTakes([take,{...take,id:'B',visual:'右手持瓜'}]).summary,/A→B 持物手/);
  const draft=retakeDraft({id:'p',approved:{name:'video_generate',specification:{prompt:'old'}}},
    {steps:[{kind:'generate',seconds:15}],ratio:'16:9',resolution:'720p'},1,'人物换脸，运镜，台词发音');
  assert.equal(draft.retakeNotes.length,3);
  assert.equal(draft.originalPrompt,'old');
});
