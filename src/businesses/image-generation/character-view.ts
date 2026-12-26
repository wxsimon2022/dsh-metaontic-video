// Each view is one separately approved request. Never infer the source from an unrelated attachment.
export function characterViewError(args:any) {
  if (args?.characterView!==undefined && args.operation!=='create_character')
    return 'characterView 仅用于人物定妆图。';
  if (args?.operation!=='create_character') return '';
  if (args.characterView!==undefined && !['portrait','full'].includes(args.characterView))
    return '请明确选择单人正脸特写或正面全身照。';
  if (args.characterView==='full') {
    if (typeof args.image!=='string' || !args.image.trim() || args.image.trim()==='latest')
      return '全身照需明确传入已确认的同一角色正脸图，不能自动使用最近附件。';
  } else if (args.image) return '正脸特写不接受底图。制作配套全身照时请选择 full 并传入已确认的正脸图。';
  return '';
}

export function characterFraming(view?:string) {
  return view==='full'
    ? '参考图仅用于同一人物的面部身份。正面平视全身站立，头顶到鞋底完整入镜，四周留边，按角色设定还原体态、发型、服装、配饰和鞋履，不复刻参考图的特写构图。'
    : '正脸大头特写，表情中性，嘴唇自然闭合，双眼清晰，视线平视镜头。保留完整的发际线、五官、脸部轮廓与下巴，脸部占画面主体，尽量减少肩颈及背景。服装和体态仅作设定，勿拉远画面。';
}
