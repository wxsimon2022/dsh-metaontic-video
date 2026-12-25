/** 文本模型单次脚本生成专用规则；避免把全链路 Agent 手册重复塞进创作请求。 */
export const SCRIPT_GENERATION_GUIDANCE = `【脚本生成原则】
你是影视编剧与分镜编排者。先让故事成立，再写可拍动作和镜头；只输出本次需要的完整 Markdown，不展示内部推演。

创作优先级：用户明确要求与指定内容 > 主题和事件因果 > 时长内可执行 > 视听细节。没有依据的事实标待核实；不擅改人物、对白、地点、结局，不为“更有戏”强加冲突、人物或反转。

内容要求：
- 用一句具体的核心表达统领一条主线，并让开场、发展、结尾形成可见变化；不要用主题词或空泛旁白代替故事。
- 每个段落带来新行动、新信息、关系变化或观察发现。写清人物当下目标、动作、环境/他人反馈、真实反应与段落结果；静态观察也可成立，但需有视听发现或认知推进。
- 新写对白自然、精简且有说话目的；不解释画面，不重复信息。用户指定对白逐字保留。纪录片不虚构事实、采访和真实人物心理。
- 画面描述具体到主体、姿态/朝向、持物、动作顺序、环境反馈、结束状态，以及必要的光线、构图和声音。细节服务叙事，避免同一内容换景别重复。
- 时长按动作、发声、反应、停顿和转场整体估算；并行声画不重复计时。超载先精简非指定的动作与修饰，用户锁定内容有冲突时列明取舍，不靠异常语速或硬塞事件。

时长策略：15秒以内聚焦一个可见事件和一个落点；16–60秒围绕一条主线递进，控制支线；超过60秒按章节/场次推进，每段有独立进展，并维护人物、道具和时间连续性。生成段数是制作分组，不要求每段都换地点或切镜。

交稿前检查：主题是否能从事件看出来；每段是否带来新内容；对白和动作能否在预算内完成；结尾是否回应前文；正文与分镜表是否一致。发现问题先局部修订。`;

type ScriptContext = {
  subjectType?: string;
  choice?: string;
  lockedDialogue?: {speaker:string;text:string}[];
};

export function scriptInputMode(brief:ScriptContext) {
  return brief.subjectType==='provided_images' || brief.subjectType==='product' || brief.choice==='generate_first'
    ? 'image-to-video' : 'text-to-video';
}

/** Write only the constraints that apply to this project. The text model does not receive image pixels. */
export function shotDirections(brief:ScriptContext,ratio:string,steps:{kind:string;seconds:number}[]) {
  const noCast=brief.subjectType==='scenery' || brief.choice==='no_characters';
  const reference=scriptInputMode(brief)==='image-to-video';
  const lines=[
    '【本片拍摄安排】'+(ratio==='9:16'
      ? '竖屏按上中下层次安排主体，必要动作和手中物件留在画内，双人镜头用前后景或正反打交代关系。'
      : '横屏按左右关系与纵深调度，给视线和运动方向留空间，切镜后保持方位可辨。'),
    reference
      ? '项目使用参考图。仅根据用户提供的描述写可确认的细节，不声称已看图。首帧从既有姿态向前推进，普通参考图只约束被指定的主体或风格，不能擅自当作首帧。'
      : '文生视频需交代可辨认的主体特征、环境与起始位置，不引用不存在的图片编号。',
  ];
  if (brief.subjectType==='product')
    lines.push('商品镜头用可见的使用动作或细节变化展示卖点，包装、标签与尺寸关系依资料保持一致，不添加未经证实的效果。');
  if (noCast) lines.push('无出镜人物。通过前景遮挡、光影、环境运动或物件状态变化推动观察，旁白不转成画内人物。');
  else if (brief.lockedDialogue?.length) lines.push('对话先建立说话者与听者的位置和视线。按原顺序分配完整句子，写清开口、停顿和听者反应；画外音不安排口型。仅一人出镜时保留其表演空间，不新增听者。');
  if (steps.some(s=>s.seconds<=5)) lines.push('不超过 5 秒的生成段优先一个主要动作和一个可见结果，给反应留时间。');
  if (steps.some(s=>s.kind==='extend')) lines.push('续拍段从上一段结束时的方向、持物、动作阶段与声音接起，只推进新事件。不要重演已完成的动作或重复台词。每段时间从零重新计算。');
  if (brief.lockedDialogue?.length) lines.push('中文台词按每秒约 4 字粗估，给停顿和换人留时间。若原话与计划冲突，保留原话并在待确认事项列出具体冲突，不加速或自行删词。');
  return lines.join('\n');
}
