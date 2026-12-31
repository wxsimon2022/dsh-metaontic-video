import { presets } from '../director/coverage.js';

type Template = typeof presets[number];
export function templateHistory(value: unknown): Template[] {
  return Array.isArray(value) ? value.slice(-20).filter(id=>presets.includes(id)) : [];
}

export function rememberTemplate(state:any, id:Template) {
  if (state.enabled===false || !presets.includes(id)) return state;
  return {enabled:true, history:[...templateHistory(state.history),id].slice(-20)};
}

export function recommendedTemplates(state:any) {
  const history = state.enabled===false ? [] : templateHistory(state.history);
  const counts = new Map<Template,number>();
  for (const id of history) counts.set(id,(counts.get(id)??0)+1);
  const frequent = [...counts.keys()].filter(id=>counts.get(id)!>=2)
    .sort((a,b)=>counts.get(b)!-counts.get(a)! || history.lastIndexOf(b)-history.lastIndexOf(a))
    .slice(0,2);
  return { frequent, order:[...frequent,...presets.filter(id=>!frequent.includes(id))] };
}
