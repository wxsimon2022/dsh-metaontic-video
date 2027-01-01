import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { api } from './module-test-api.mjs';
import { sourceOf } from './source.mjs';

const config = { connectionMode: 'metaontic', metaonticApiKey: 'secret-never-persist', baseUrl: 'https://relay.invalid', model: 'doubao-seedance-2-0-mini-260615' };

function response(body, ok = true, status = 200) {
  return { ok, status, json: async () => body };
}

test('文本模型写脚本：请求走同一中转站的 chat 接口，提示词把分镜表列名与段数写死', async () => {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({ url, options, body: JSON.parse(options.body) });
    return response({ model: 'deepseek v4.1 flash', choices: [{ message: { content: '```markdown\n# 青旅的清晨\n\n| 镜号 | 镜别 | 视角 | 运镜 | 画面 | 时长 | 台词 |\n| --- | --- | --- | --- | --- | --- | --- |\n| 1 | 远景 | 平视 | 固定镜头 | 天台晨光 | 15秒 | — |\n| 2 | 中景 | 过肩 | 缓慢推近 | 前台接待 | 15秒 | — |\n```' } }], usage: { prompt_tokens: 120, completion_tokens: 300 } });
  };
  const result = await api.writeScript(config, { idea: '青旅天台的清晨', totalSeconds: 30, segmentSeconds: 15, segments: 2, ratio: '9:16' }, { fetcher });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://relay.invalid/v1/chat/completions');
  assert.equal(calls[0].options.headers.authorization, 'Bearer secret-never-persist');
  assert.equal(calls[0].body.model, api.resolveTextModel(config));
  const prompt = calls[0].body.messages[1].content;
  assert.ok(prompt.includes('青旅天台的清晨') && prompt.includes('9:16'), prompt.slice(0, 80));
  assert.ok(prompt.includes('| 镜号 | 镜别 / 视角 / 运镜 | 画面 | 时长 | 台词 |'), '把分镜表表头写死，分段解析才有依据');
  assert.ok(prompt.includes('近景 / 平视 / 缓慢推近'), '景别字段使用明确选项');
  assert.ok(prompt.includes('视角只选平视、俯视、仰视') && prompt.includes('根据主体运动和表达意图选择视角及机位，用户要求固定时保持固定'), '按场景选择机位并保留用户锁定约束');
  assert.ok(prompt.includes('不组合互斥视角或添加不存在的机位条件'), '避免互斥或无法执行的机位要求');
  assert.ok(prompt.includes('动作起点→过程→环境或道具反馈→结束状态'), '画面细节遵循可观察动作顺序');
  assert.ok(prompt.includes('不写“同上”，不堆形容词，不重复展示同一信息'), '避免跨段省略和重复填充');
  assert.ok(prompt.includes('每行对应一个生成段') && prompt.includes('不因切镜增加生成段'), '段落对应实际生成分段而非镜头数');
  assert.ok(prompt.includes('恰好 2 行'), '分镜表行数与生成段数一致');
  assert.equal(result.script.startsWith('# 青旅的清晨'), true, '去掉代码块围栏');
  assert.equal(result.script.includes('```'), false);
  assert.equal(result.model, 'deepseek v4.1 flash');
  assert.deepEqual(result.usage, { promptTokens: 120, completionTokens: 300 });
  assert.equal(result.performance.tokenSource, 'provider_actual');
  assert.equal(result.performance.modelRequestCount, 1);
  assert.ok(result.performance.requestDurationMs >= 0);
});

test('文本模型写脚本：空想法、缺密钥、上游报错与空正文都直接报错，不伪造脚本', async () => {
  await assert.rejects(() => api.writeScript(config, { idea: '   ', totalSeconds: 15 }, { fetcher: async () => response({}) }), /请先写下想拍什么/);
  await assert.rejects(() => api.writeScript({ ...config, metaonticApiKey: '' }, { idea: 'x' }, { fetcher: async () => response({}) }), /API密钥/);
  await assert.rejects(() => api.writeScript(config, { idea: 'x' }, { fetcher: async () => response({ error: { message: 'route not found' } }, false, 404) }), /接口地址、模型名称和渠道路由/);
  await assert.rejects(() => api.writeScript(config, { idea: 'x' }, { fetcher: async () => response({ choices: [{ message: { content: '   ' } }] }) }), /空脚本/);
  await assert.rejects(() => api.writeScript(config, { idea: 'x' }, { fetcher: async () => { throw new Error('socket hang up'); } }), /socket hang up/);
});

test('商品广告在同一写作请求动态加载商业规则和商品原始资料',()=>{
  const prompt=api.scriptPrompt({idea:'15秒民勤蜜瓜展示广告，保留绿色椭圆外观',productInfo:'用户资料：品牌未知；包装标签参考图可读；未提供甜度、产地认证和价格。',totalSeconds:15,segments:1,ratio:'9:16',creative_profile:{genres:['product_sales'],narrative:['product_demo']}});
  assert.match(prompt,/商品事实分来源记录/);
  assert.match(prompt,/农产品：让产品与真实提供的产地/);
  assert.match(prompt,/用户资料：品牌未知/);
  assert.match(prompt,/商品资料与主张依据/);
  assert.match(prompt,/不臆造地理环境、等级、甜度或有机认证/);
  const normal=api.scriptPrompt({idea:'清晨湖面的视频',totalSeconds:15,segments:1,ratio:'16:9'});
  assert.doesNotMatch(normal,/商品事实分来源记录/);
  assert.equal(api.resolveCommercialStrategy('真人普通话口播介绍商品'),'TALKING_HEAD');
  assert.equal(api.resolveCommercialStrategy('民勤蜜瓜商品短视频','agriculture'),'AGRICULTURAL_PRODUCT');
  const safe=api.ensureCommercialEvidenceSection('# 商品展示\n\n## 待确认事项\n无',true);
  assert.equal(safe.added,true);assert.match(safe.script,/未提供依据的功效、参数、价格、产地/);
  assert.ok(safe.script.indexOf('商品资料与主张依据')<safe.script.indexOf('待确认事项'));
  assert.equal(api.ensureCommercialEvidenceSection(safe.script,true).added,false);
  const preserved=api.preserveProductInfoText(safe.script,'品牌未知\n价格：未提供',true);
  assert.equal(preserved.added,true);assert.match(preserved.script,/> 品牌未知\n> 价格：未提供/);
  assert.equal(api.preserveProductInfoText(preserved.script,'品牌未知\n价格：未提供',true).added,false);
});

function sseResponse(chunks, { status = 200, headers = { 'content-type': 'text/event-stream' } } = {}) {
  const payload = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n';
  return new Response(payload, { status, headers });
}

test('文本模型写脚本：默认流式增量收正文，按段数给输出上限，被截断时回报 truncated', async () => {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push(JSON.parse(options.body));
    return sseResponse([
      { model: 'deepseek v4.1 flash', choices: [{ delta: { content: '# 青旅的清晨\n\n' } }] },
      { choices: [{ delta: { content: '| 镜号 | 镜别 | 视角 | 运镜 | 画面 | 时长 | 台词 |\n' } }] },
      { choices: [{ delta: { content: '| 1 | 远景 | 平视 | 固定镜头 | 天台晨光 | 15秒 | — |' } }], usage: { prompt_tokens: 12, completion_tokens: 34 } },
      { choices: [{ delta: {}, finish_reason: 'length' }] },
    ]);
  };
  const seen = [];
  const result = await api.writeScript(config, { idea: '青旅天台的清晨', totalSeconds: 30, segments: 2, ratio: '9:16' },
    { fetcher, onProgress: (progress) => seen.push(progress.characters) });
  assert.equal(calls[0].stream, true, '默认流式：能报进度，也能尽早发现连接假死');
  assert.deepEqual(calls[0].stream_options, { include_usage: true }, '流式里也要 usage，费用与用量才可核对');
  assert.equal(calls[0].max_tokens, api.textMaxTokens(2), '按段数给输出上限，既够长又有封顶');
  assert.ok(calls[0].max_tokens >= 3000, `上限要装得下带分镜表的整份脚本：${calls[0].max_tokens}`);
  assert.equal(result.script, '# 青旅的清晨\n\n| 镜号 | 镜别 | 视角 | 运镜 | 画面 | 时长 | 台词 |\n| 1 | 远景 | 平视 | 固定镜头 | 天台晨光 | 15秒 | — |', '把增量按顺序拼回正文');
  assert.equal(result.model, 'deepseek v4.1 flash');
  assert.deepEqual(result.usage, { promptTokens: 12, completionTokens: 34 });
  assert.equal(result.performance.tokenSource, 'provider_actual');
  assert.equal(result.performance.modelRequestCount, 1);
  assert.ok(result.performance.firstTokenMs >= 0, '首段响应时间从请求开始计量');
  assert.equal(result.truncated, true, '写到输出上限要回报，客户端据此提醒用户补写而不是当完整脚本用');
  assert.ok(seen.length >= 1 && seen.every((count) => count > 0), `读到增量就要报进度：${seen.join(',')}`);
  assert.ok(seen.every((count, index) => index === 0 || count > seen[index - 1]), `进度只增不减：${seen.join(',')}`);
  assert.ok(seen[seen.length - 1] >= result.script.length, '最后一次进度就是正文长度');
  assert.equal(result.characters, result.script.length);
});

test('仅记录上游实际返回的缓存Token，未提供时保持未知', async () => {
  const cached = await api.writeScript(config, { idea: 'x' }, { stream: false, fetcher: async () => response({
    choices: [{ message: { content: '# 正文' } }],
    usage: { prompt_tokens: 100, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 60 } },
  }) });
  assert.deepEqual(cached.usage, { promptTokens: 100, completionTokens: 20, cachedTokens: 60 });
  assert.equal(cached.performance.tokenSource, 'provider_actual');
  const missing = await api.writeScript(config, { idea: 'x' }, { stream: false, fetcher: async () => response({
    choices: [{ message: { content: '# 正文' } }],
  }) });
  assert.equal(missing.performance.tokenSource, 'unknown');
  assert.equal(missing.performance.firstTokenMs, undefined, '非流式响应不伪称首Token时间');
});

test('文本模型写脚本：流式里上游报错、空正文、写不满一半就断都要报错，不伪造脚本', async () => {
  const failing = async () => sseResponse([{ error: { message: 'rate limit exceeded' } }]);
  await assert.rejects(() => api.writeScript(config, { idea: 'x' }, { fetcher: failing }), /rate limit exceeded/);
  await assert.rejects(() => api.writeScript(config, { idea: 'x' }, { fetcher: async () => sseResponse([{ choices: [{ delta: { content: '   ' } }] }]) }), /空脚本/);
  await assert.rejects(() => api.writeScript(config, { idea: 'x' }, { fetcher: async () => sseResponse([{ choices: [{ delta: {} }] }]) }), /空脚本/);
  const bad = async () => sseResponse([], { status: 502 });
  await assert.rejects(() => api.writeScript(config, { idea: 'x' }, { fetcher: bad }), /文本模型调用失败：502/);
});

test('文本模型写脚本：连接假死按增量上限提前报错，不必等满总超时', async () => {
  assert.ok(api.TEXT_IDLE_TIMEOUT_MS < api.TEXT_TIMEOUT_MS, '增量上限要严于总上限，否则等于没兜住');
  // 真实 fetch 在 signal 中止时会打断 body；桩里照做，否则挂住的流永远读不完。
  const stalled = async (url, options) => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('data: '));
      options.signal.addEventListener('abort', () => controller.error(new Error('文本模型连接被中止')), { once: true });
    },
  }), { headers: { 'content-type': 'text/event-stream' } });
  const started = Date.now();
  await assert.rejects(() => api.writeScript(config, { idea: 'x' }, { fetcher: stalled, idleTimeoutMs: 80 }), {code:'TIMEOUT',message:/没有输出/});
  assert.ok(Date.now() - started < 5000, '卡住时按增量上限立刻报错');
});

test('文本模型带宿主信号时仍受总超时约束', async () => {
  const stalled = async (url, options) => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('data: '));
      options.signal.addEventListener('abort', () => controller.error(new Error('文本模型连接被中止')), { once: true });
    },
  }), { headers: { 'content-type': 'text/event-stream' } });
  const started = Date.now();
  await assert.rejects(() => api.writeScript(config, { idea: 'x' }, { fetcher: stalled, signal: new AbortController().signal, idleTimeoutMs: 10000, timeoutMs: 80 }), /没有完成/);
  assert.ok(Date.now() - started < 5000, '宿主信号不能覆盖总超时');
});

test('文本模型默认值：设置页选的型号优先，其次环境变量，最后内置默认值', () => {
  assert.equal(api.resolveTextModel({ ...config, textModel: 'my-relay-model' }), 'my-relay-model');
  assert.equal(api.resolveTextModel(config), 'deepseek v4.1 flash');
  assert.equal(api.textEndpoint({ ...config, baseUrl: 'https://relay.invalid/' }), 'https://relay.invalid/v1/chat/completions');
  assert.equal(api.textEndpoint({ ...config, baseUrl: 'https://relay.invalid/v1' }), 'https://relay.invalid/v1/chat/completions');
  assert.equal(api.stripFence('正文'), '正文');
});

test('文本模型候选与中转站在售一致：设置页下拉可选，已下线的旧默认值读到就归一到默认项', () => {
  const ctx = vm.createContext({});
  vm.runInContext(sourceOf('businesses/video-generation/connection-defaults', 'businesses/video-generation/client/config') + '\nObject.assign(globalThis, createClientConfig());\nObject.assign(globalThis, { TEXT_MODELS, TEXT_MODEL, normalizeTextModel, connectionDefaults });', ctx);
  assert.deepEqual(Array.from(ctx.TEXT_MODELS), ['deepseek v4.1 flash', 'deepseekv4pro', 'GLM5.3flash', 'GLMv5.2', 'GLM-5.3'], '候选包含设置中已支持的在售文本模型');
  assert.deepEqual(Array.from(ctx.SELECTS.textModel), Array.from(ctx.TEXT_MODELS), '设置页按同一份候选做下拉');
  assert.equal(ctx.FIELD_BY_KEY.textModel.kind, 'select', '文本模型和视频/图片模型一样用下拉选择');
  assert.equal(ctx.SECTIONS.find((section) => section.key === 'sectionModels').fields.includes('textModel'), true);
  assert.equal(ctx.normalizeTextModel(''), ctx.TEXT_MODEL);
  assert.equal(ctx.normalizeTextModel('   '), ctx.TEXT_MODEL);
  assert.equal(ctx.normalizeTextModel('doubao-seed-1-6-250615'), ctx.TEXT_MODEL, '已下线的旧默认值归一到默认项');
  assert.equal(ctx.normalizeTextModel('deepseekv4pro'), 'deepseekv4pro', '候选里的型号原样保留');
  assert.equal(ctx.connectionDefaults({ textModel: 'doubao-seed-1-6-250615' }).textModel, ctx.TEXT_MODEL);
  assert.equal(ctx.connectionDefaults({}).textModel, ctx.TEXT_MODEL);
});

test('设置页文本模型是下拉：候选就是视频/图片模型那种在售列表，旧默认值显示成默认项', () => {
  const scope = vm.createContext({});
  vm.runInContext(sourceOf('businesses/video-generation/connection-defaults', 'businesses/video-generation/client/config', 'businesses/video-generation/client/settings-actions')
    + '\nObject.assign(globalThis, createClientConfig());\nObject.assign(globalThis, { createSettingsActions });', scope);
  const h = (type, props, children) => ({ type, props: props || {}, children: Array.isArray(children) ? children.filter(Boolean) : children === undefined ? [] : [children] });
  const context = {
    draft: {}, value: {}, h, SELECTS: scope.SELECTS, inputStyle: {}, t: (key) => key, snapshot: { secrets: {} },
    visibleKey: '', setVisibleKey: () => {}, edit: () => {}, optionLabel: scope.optionLabel,
  };
  const { control } = scope.createSettingsActions(context);
  const field = scope.FIELD_BY_KEY.textModel;
  assert.equal(field.kind, 'select', '文本模型跟视频/图片模型一样是下拉，不是自由填写');
  const rendered = control(field);
  assert.equal(rendered.type, 'select');
  assert.deepEqual([...rendered.children].map((option) => option.props.value), ['deepseek v4.1 flash', 'deepseekv4pro', 'GLM5.3flash', 'GLMv5.2', 'GLM-5.3'], '下拉包含支持的文本模型');
  assert.equal(rendered.props.value, 'deepseek v4.1 flash', '没配过时下拉就落在默认项上');
  const stored = { ...context, value: { textModel: 'doubao-seed-1-6-250615' } };
  const withRetired = scope.createSettingsActions(stored).control(field);
  assert.deepEqual([...withRetired.children].map((option) => option.props.value), ['deepseek v4.1 flash', 'deepseekv4pro', 'GLM5.3flash', 'GLMv5.2', 'GLM-5.3'], '已下线的旧型号不再作为候选出现');
  assert.equal(withRetired.props.value, 'deepseek v4.1 flash', '存量旧型号按实际生效的默认项显示');
  const custom = { ...context, value: { textModel: 'my-relay-model' } };
  const withCustom = scope.createSettingsActions(custom).control(field);
  assert.ok([...withCustom.children].map((option) => option.props.value).includes('my-relay-model'), '手填过的其它型号仍在下拉里看得到，不会被静默换掉');
});

test('关了共用密钥以后文本模型用自己那把 API密钥，没填就停下来提示补填', async () => {
  const own = { ...config, imageUseVideoKey: false, textApiKey: 'text-key' };
  assert.equal(api.resolveTextApiKey(config), 'secret-never-persist', '共用时仍用视频模型那把');
  assert.equal(api.resolveTextApiKey(own), 'text-key');
  assert.equal(api.resolveApiKey(api.textConfig(own)), 'text-key', '文本调用的连接快照换成文本密钥');
  assert.equal(api.textConfig(own).metaonticApiKey, 'text-key');
  assert.equal(api.textConfig(own).baseUrl, 'https://relay.invalid', '地址仍沿用当前 MetaOntic AI 连接');
  const blank = { ...config, imageUseVideoKey: false, textApiKey: '  ' };
  assert.equal(api.resolveTextApiKey(blank), '', '没填时不会退回视频密钥');
  assert.throws(() => api.textConfig(blank), /单独填写文本模型 API密钥/);
  await assert.rejects(() => api.writeScript(blank, { idea: 'x' }, { fetcher: async () => response({}) }), /文本模型 API密钥/);

  // 真调用时请求头里带的就是文本模型那把密钥。
  const calls = [];
  const fetcher = async (url, options) => { calls.push(options.headers.authorization); return response({ choices: [{ message: { content: '# 片名' } }] }); };
  await api.writeScript(own, { idea: '青旅天台的清晨' }, { fetcher });
  assert.deepEqual(calls, ['Bearer text-key']);
});

test('独立脚本提示词聚焦故事、时长策略、动作细节与制作分镜', async () => {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push(JSON.parse(options.body));
    return response({ model: 'deepseek v4.1 flash', choices: [{ message: { content: '# 深夜面馆\n\n| 镜号 | 镜别 | 视角 | 运镜 | 画面 | 时长 | 台词 |\n| --- | --- | --- | --- | --- | --- | --- |\n| 1 | 中景 | 平视 | 缓慢推近 | 面汤冒气，老板抬头看门口 | 15秒 | — |\n' } }], usage: { prompt_tokens: 90, completion_tokens: 180 } });
  };
  await api.writeScript(config, { idea: '深夜面馆的最后一碗面', totalSeconds: 15, segmentSeconds: 15, segments: 1 }, { fetcher });
  const prompt = calls[0].messages[1].content;
  assert.ok(prompt.includes('先让故事成立') && prompt.indexOf('故事与场景剧本') < prompt.indexOf('固定表头的 Markdown 分镜表'), '先写完整场景剧本，再编排制作表格');
  for (const needle of ['核心表达', '内容主线', '结尾变化', '聚焦一个核心事件']) {
    assert.ok(prompt.includes(needle), needle);
  }
  for (const needle of ['动作起点→过程→环境或道具反馈→结束状态', '对白自然、完整',
    '预算包括发声、停顿、动作与反应', '交稿前检查主题是否能从事件看出']) {
    assert.ok(prompt.includes(needle), needle);
  }
  const longPrompt = api.scriptPrompt({ idea: '人物多年的愿望', totalSeconds: 180, segmentSeconds: 15, segments: 12 });
  assert.ok(longPrompt.includes('按章节和场次推进'), '长片按章节规划内容');
  assert.ok(!longPrompt.includes('聚焦一个核心事件和一个情绪落点'), '长片不套短视频的单事件约束');
});

test('流式尾行无换行且中文跨字节传输时保留正文，不重复请求',async()=>{
 const bytes=new TextEncoder().encode('data: '+JSON.stringify({choices:[{delta:{content:'# 兰州清晨'},finish_reason:'stop'}]}));
 let calls=0;
 const result=await api.writeScript(config,{idea:'兰州'}, {fetcher:async()=>{
  calls++;return new Response(new ReadableStream({start(c){for(let i=0;i<bytes.length;i++)c.enqueue(bytes.slice(i,i+1));c.close();}}),{headers:{'content-type':'text/event-stream'}});
 }});
 assert.equal(result.script,'# 兰州清晨');assert.equal(calls,1);
});

test('空文本区分推理、输出上限和内容策略，推理不充当正文且不自动重试',async()=>{
 for(const stream of [true,false])for(const [message,finish,reason] of [
  [{content:null,reasoning_content:'internal reasoning'},'stop','只返回了推理过程'],
  [{content:null,reasoning_content:'internal reasoning'},'length','已达到输出上限'],
  [{content:null},'content_filter','正文被上游内容策略拦截'],
 ]){
  let calls=0;
  await assert.rejects(()=>api.writeScript(config,{idea:'x'},{stream,fetcher:async()=>{
   calls++;return stream?sseResponse([{choices:[{delta:message,finish_reason:finish}]}]):response({choices:[{message,finish_reason:finish}]});
  }}),error=>error.message.includes(reason)&&!error.message.includes('internal reasoning'));
  assert.equal(calls,1);
 }
});

test('可切换思考的DeepSeek型号请求正文，未知模型与reasoner不发送专有参数',async()=>{
 for(const [model,disabled] of [['deepseek v4.1 flash',true],['deepseek-v4-pro',true],['deepseek-flash',true],['deepseek-reasoner',false],['other-model',false]]){
  let body;
  await api.writeScript({...config,textModel:model},{idea:'x'},{fetcher:async(_url,opts)=>{body=JSON.parse(opts.body);return response({choices:[{message:{content:'# 正文'}}]});}});
  assert.equal(body.model,model);
  assert.deepEqual(body.thinking,disabled?{type:'disabled'}:undefined);
 }
});

test('文本模型按故障分类且不自动重试',async()=>{
  for(const [status,code] of [[401,'provider_auth'],[403,'provider_auth'],[402,'provider_quota_exceeded'],[429,'provider_rate_limited'],[502,'provider_failed'],[200,'provider_bad_response'],[0,'provider_network_error']]){
    let calls=0;
    await assert.rejects(()=>api.writeScript(config,{idea:'清晨',totalSeconds:15},{fetcher:async()=>{
      calls++;
      if(!status) throw Error('socket hang up');
      return response({choices:[]},status===200,status);
    }}),{code});
    assert.equal(calls,1);
  }
});

test('流式请求兼容错标类型的 JSON 和 SSE，保留用量且不重发', async () => {
  const part = {choices:[{message:{content:'完整正文'}}],usage:{completion_tokens:8}};
  for (const reply of [
    new Response(JSON.stringify(part,null,2),{headers:{'content-type':'text/event-stream'}}),
    sseResponse([part],{headers:{'content-type':'application/json'}})
  ]) {
    let calls = 0;
    const result = await api.writeScript(config,{idea:'x'},{fetcher:async()=>{calls++;return reply;}});
    assert.equal(result.script,'# 完整正文');
    assert.equal(result.usage.completionTokens,8);
    assert.equal(calls,1);
  }
});

test('流中出现损坏的数据时不交付残缺正文',async()=>{
  const fetcher = async()=>new Response('data: {"choices":[{"delta":{"content":"片段"}}]}\n\ndata: {\n\n');
  await assert.rejects(api.writeScript(config,{idea:'x'},{fetcher}),/格式不完整/);
});

test('仅有 SSE 保活和空增量时按无输出时限停止，不等到总超时',async()=>{
 const fetcher=async(_url,options)=>new Response(new ReadableStream({
  start(controller){
   const timer=setInterval(()=>controller.enqueue(new TextEncoder().encode(': heartbeat\n\ndata: {"choices":[{"delta":{}}]}\n\n')),10);
   options.signal.addEventListener('abort',()=>{clearInterval(timer);controller.error(options.signal.reason);},{once:true});
  }
 }),{headers:{'content-type':'text/event-stream'}});
 await assert.rejects(api.writeScript(config,{idea:'x'},{fetcher,idleTimeoutMs:80,timeoutMs:800}),/没有输出/);
});

test('文本鉴权失败定位本次密钥来源，不回显凭据或响应正文',async()=>{
 for(const imageUseVideoKey of [true,false]) {
   const cfg={...config,imageUseVideoKey,textApiKey:'private-text'};
   await assert.rejects(()=>api.writeScript(cfg,{idea:'清晨',totalSeconds:15},{
     fetcher:async()=>response({error:{message:'private-upstream'}},false,401)
   }),error=>{
     assert.equal(error.code,'provider_auth');
     assert.match(error.message,imageUseVideoKey?/与视频共用/:/文本模型独立/);
     assert.doesNotMatch(error.message,/private-|secret-never-persist/);
     return true;
   });
 }
});

test('完整对话地址只请求一次，模型不存在时不回显渠道原文', async () => {
  const baseUrl = 'https://relay.invalid/api/v3/chat/completions/';
  const calls = [];
  await assert.rejects(api.writeScript({ ...config, baseUrl }, { idea: 'x' }, {
    fetcher: async url => {
      calls.push(url);
      return response({ error: { code: 'model_not_found', message: 'secret-never-persist' } }, false, 404);
    },
  }), error => {
    assert.equal(error.code, 'MODEL_NOT_FOUND');
    assert.equal(error.status, 404);
    assert.doesNotMatch(error.message, /secret-never-persist/);
    return true;
  });
  assert.deepEqual(calls, [baseUrl.slice(0, -1)]);
});

test('无视觉模型的文字提示保留规格并移除中英文路径',()=>{
  const prompt=api.scriptPrompt({idea:'民勤蜜瓜 16:9 / 480p 参考图：/Users/private/test 1.jpg 和 C:\\private\\蜜瓜 2.png。保留晨光。',totalSeconds:15,segments:1,ratio:'16:9'});
  assert.doesNotMatch(prompt,/private/);
  assert.match(prompt,/16:9 \/ 480p 参考图/);
  assert.match(prompt,/沿用参考图/);
});
