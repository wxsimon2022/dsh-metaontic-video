import { test } from 'node:test';
import assert from 'node:assert/strict';
import { api } from './module-test-api.mjs';

const SCRIPT = ['# 青旅晨光（15 秒宣传短片）', '', '清晨的天台，镜头缓慢推近，光线由冷转暖。', '',
  '## 一、规格与风格', '', '| 项目 | 内容 |', '| --- | --- |', '| 总时长 | 15 秒 |', '| 画幅 | 16:9 横屏 |', '',
  '## 二、分镜表', '', '| 镜号 | 画面 | 时长 |', '| --- | --- | --- |', '| 1 | 清晨天台的城市天际线 | 5秒 |', '',
  '## 三、费用预估', '', '火山官方方案与 MetaOnticVideo 方案约 ¥3.6，续拍含上一段完整视频输入，按渠道账单结算。'].join('\n');

test('脚本只在正文写一次：从标题起截出脚本，寒暄、示意图与链接都不写进 script.md', () => {
  const body = `项目已建好，脚本、分镜和费用都准备好了。\n\n---\n\n${SCRIPT}\n\n![分镜示意图](</tmp/storyboard-v1.svg>)\n[打开原图](</tmp/storyboard-v1.svg>)`;
  const captured = api.captureScriptBody(body);
  assert.equal(captured, SCRIPT, '只留脚本本体，标题前的寒暄与结尾的图/链接都丢掉');
});

test('尾部只贴图片或链接也不影响截取；正文里没有完整脚本时返回空交给调用方报错', () => {
  assert.equal(api.captureScriptBody(`${SCRIPT}\n\n![](/tmp/a.png)`), SCRIPT);
  assert.equal(api.captureScriptBody('本版要点：沙、苗、草方格、林带，详情见 script.md，按渠道账单结算，图片单独计费。'), '', '摘要不算脚本');
  assert.equal(api.captureScriptBody('[script.md](</tmp/script.md>)'), '', '只给链接不算脚本');
  assert.equal(api.captureScriptBody(SCRIPT.slice(0, 80)), '', '太短不算完整脚本');
  assert.equal(api.captureScriptBody(''), '');
});

test('CRLF 不影响截取，脚本里的表格与结尾说明原样保留', () => {
  const captured = api.captureScriptBody(`开场白。\r\n${SCRIPT.replace(/\n/g, '\r\n')}\r\n`);
  assert.ok(captured.startsWith('# 青旅晨光'));
  assert.ok(captured.includes('| 1 | 清晨天台的城市天际线 | 5秒 |'), '分镜表原样保留');
  assert.ok(captured.endsWith('按渠道账单结算。'), '结尾的费用说明不丢');
});

test('可见制作稿使用二级标题和「镜」也能按原文捕获', () => {
  const body = [
    '## 制作脚本｜桌边对话',
    '两个人围桌交谈。'.repeat(22),
    '| 镜 | 时间（秒） | 画面 | 台词与声音 |',
    '| --- | --- | --- | --- |',
    '| 01 | 0–5 | 父亲放下碗筷 | 父亲：「菜要凉了。」 |',
  ].join('\n\n').replaceAll('|\n\n|', '|\n|');
  assert.equal(api.captureScriptBody(body), body);
  assert.equal(api.scriptStoryboardShots(body).length, 1);
  assert.match(api.renderStoryboardSvg(body), /制作脚本｜桌边对话/);
  assert.equal(api.captureScriptBody('## 进度说明\n' + '仅有摘要，没有分镜表。'.repeat(25)), '');
});

test('短稿保留分镜章节前的片名，兼容三级标题和 Markdown 缩进', () => {
  const table = '| 镜号 | 画面 | 时长 |\n| --- | --- | --- |\n| 1 | 清晨天台 | 5秒 |';
  for (const title of ['**晨光**', '片名：晨光', '《晨光》', '### 晨光', '  # 晨光']) {
    const body = [title, '镜头推近。', '## 分镜表', table, '### 待确认事项', '无'].join('\n');
    assert.equal(api.captureScriptBody(body), body.trim());
    if (title.startsWith('《') || title.startsWith('片名')) assert.equal(api.captureScriptBody('以下是脚本。\n' + body), body);
    assert.equal(api.captureScriptBody(body.replace(table, '见附件')), '');
    assert.equal(api.captureScriptBody(body.split('### 待确认事项')[0]), '');
  }
});

test('短稿兼容加粗确认章节与 Markdown 围栏，空章节仍拒绝', () => {
  const body = '# 晨光\n| 镜号 | 画面 | 时长 |\n| --- | --- | --- |\n| 1 | 天台 | 5秒 |\n**待确认事项**';
  assert.equal(api.captureScriptBody('```md\n' + body + '\n无\n```'), body + '\n无');
  assert.equal(api.captureScriptBody('```md\n' + body + '\n```'), '');
});

test('短稿支持加粗分段编号表头和同行待确认内容，仍要求完整画面与计时',()=>{
  const body='# 海边\n| **分段编号** | 时间 | 画面 |\n| --- | --- | --- |\n| 1 | 0–5秒 | 海浪 |\n**待确认事项：** 无';
  assert.equal(api.captureScriptBody(body),body);
  assert.equal(api.captureScriptBody(body.replace('海浪','')),'');
  assert.equal(api.captureScriptBody(body.replace('0–5秒','')),'');
});

test('短稿识别加粗时长和表头显式标秒，未注明单位的数字不能当作秒',()=>{
 const body='# 茶叶\n| 镜号 | 时长（秒） | 画面 |\n| --- | --- | --- |\n| 1 | **5** | 茶叶舒展 |\n待确认事项：无';
 assert.equal(api.captureScriptBody(body),body);
 assert.equal(api.captureScriptBody(body.replace('（秒）','')),'');
 assert.equal(api.captureScriptBody(body.replace('（秒）','（分钟）')),'');
 const explicit=body.replace('（秒）','').replace('**5**','**5秒**');
 assert.equal(api.captureScriptBody(explicit),explicit);
});

test('说明文字后的加粗书名号片名保留在短稿中',()=>{
 const body='**《茶叶》**\n## 分镜表\n| 镜号 | 时长（秒） | 画面 |\n| --- | --- | --- |\n| 1 | 5 | 茶叶舒展 |\n待确认事项：无';
 assert.equal(api.captureScriptBody('以下为脚本。\n---\n'+body),body);
 assert.equal(api.captureScriptBody('以下为脚本。\n'+body.replace('## 分镜表','')),body.replace('## 分镜表',''));
});

test('脚本围栏允许前置说明与 front matter，普通代码块和 JSON 不会被误捕获',()=>{
 const fenced=['以下是脚本。','---','```markdown','---','title: 晨光','---',SCRIPT,'```'].join('\n');
 assert.equal(api.captureScriptBody(fenced),SCRIPT);
 for (const language of ['text','txt','plaintext','script']) {
  assert.equal(api.captureScriptBody('```'+language+'\n'+SCRIPT+'\n```'),SCRIPT);
 }
 const multiple=['说明','```json','{"title":"不是脚本"}','```','```markdown',SCRIPT,'```'].join('\n');
 assert.equal(api.captureScriptBody(multiple),SCRIPT);
 assert.equal(api.captureScriptBody('```json\n{"title":"不是脚本"}\n```'),'');
});

test('captureScriptResult 返回稳定的缺失原因',()=>{
 assert.deepEqual(api.captureScriptResult(''),{body:'',reason:'NO_SCRIPT_TEXT'});
 assert.equal(api.captureScriptResult('本版要点：只有摘要。').reason,'NO_SCRIPT_TITLE');
 const short='# 晨光\n| 镜号 | 画面 | 时长 |\n| --- | --- | --- |\n| 1 | 天台 | 5秒 |';
 assert.equal(api.captureScriptResult(short).reason,'MISSING_PENDING_SECTION');
 const pending=short+'\n待确认事项：无';
 assert.deepEqual(api.captureScriptResult(pending),{body:pending,reason:undefined});
 assert.equal(api.captureScriptResult(pending.replace('| 镜号 | 画面 | 时长 |\n| --- | --- | --- |\n| 1 | 天台 | 5秒 |','## 分镜表\n见附件')).reason,'STORYBOARD_TABLE_MISSING');
 assert.equal(api.captureScriptResult(pending.replace('| 5秒 |','|  |')).reason,'STORYBOARD_TABLE_INVALID');
});

test('分镜表兼容 #/无编号表头、GFM 短分隔行与合并时间列，不放松计时校验',()=>{
 const hashHeader='# 晨光\n| # | 画面 | 时长 |\n| - | - | - |\n| 1 | 天台 | 5秒 |\n待确认事项：无';
 assert.equal(api.captureScriptBody(hashHeader),hashHeader);
 assert.equal(api.inspectStoryboardTable(hashHeader).rows.length,1);
 const noTitle='# 晨光\n| 时间 | 画面 |\n| --- | --- |\n| 0–5秒 | 天台 |\n待确认事项：无';
 assert.equal(api.captureScriptBody(noTitle),noTitle);
 assert.equal(api.captureScriptBody('# 晨光\n| 画面 | 备注 |\n| --- | --- |\n| 天台 | 无 |\n待确认事项：无'),'');
 const merged='# 晨光\n| 全片时间 / 时长 | 画面 |\n| --- | --- |\n| 0–5秒 / 5秒 | 天台 |\n待确认事项：无';
 assert.equal(api.captureScriptBody(merged),merged);
 assert.equal(api.captureScriptBody(merged.replace('0–5秒 / 5秒','0–5秒 / 6秒')),'');
 assert.equal(api.captureScriptBody(merged.replace('0–5秒 / 5秒','5 / 5')),'');
 const secondsHeader=merged.replace('全片时间 / 时长','全片时间 / 时长（秒）').replace('0–5秒 / 5秒','5 / 5');
 assert.equal(api.captureScriptBody(secondsHeader),secondsHeader);
});

test('分镜校验在完全没有分镜表时标记 TABLE_NOT_FOUND',()=>{
 assert.throws(()=>api.validateStoryboardPlan('# 晨光\n没有分镜表',[{seconds:5}]),error=>error.code==='STORYBOARD_PLAN_INVALID'&&error.diagnosticReason==='TABLE_NOT_FOUND'&&error.expectedRows===1&&error.actualRows===0);
 assert.throws(()=>api.validateStoryboardTimeline('# 晨光\n没有分镜表',5),error=>error.code==='STORYBOARD_TIMELINE_INVALID'&&error.diagnosticReason==='TABLE_NOT_FOUND');
});

test('正文首尾分隔线不能吞掉片名和分镜，元数据仍需去除',()=>{
  assert.equal(api.captureScriptBody('---\n'+SCRIPT+'\n---'),SCRIPT);
  assert.equal(api.captureScriptBody('---\ntitle: 晨光\n---\n'+SCRIPT),SCRIPT);
});

test('开场说明后的加粗片名字段保留原文且必须有分镜',()=>{
  const shots='| 镜号 | 画面 | 时长 |\n| --- | --- | --- |\n| 1 | 天台 | 5秒 |\n待确认事项：无';
  for(const title of ['**片名：** 晨光','**片名**：晨光','**片名：晨光**','**Title:** Morning']){
    const body=title+'\n'+shots;
    assert.equal(api.captureScriptBody('以下是脚本。\n'+body),body);
    assert.equal(api.captureScriptBody('以下是脚本。\n'+title+'\n仅有摘要。'),'');
  }
});

test('无空格片名与 Setext 标题须有计时分镜，保留原片名',()=>{
  for(const title of ['#晨光','晨光\n====']){
    const script=title+'\n| 镜号 | 画面 | 时长 |\n| --- | --- | --- |\n| 1 | 天台 | 5秒 |\n## 待确认事项\n无';
    assert.equal(api.captureScriptBody(script),script);
    assert.equal(api.captureScriptBody(title+'\n'+'仅摘要'.repeat(90)),'');
  }
});
