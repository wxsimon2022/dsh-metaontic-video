/** Agent 描述不依赖具体业务；当前模式只读宿主预设，不从历史消息推断。 */
import type { AgentDefinition } from '../../agents/contracts/agent-definition.js';
export type { AgentDefinition } from '../../agents/contracts/agent-definition.js';
export function selectedAgentId(context: any, ctx?: any): string | null {
  const agent = context?.agent;
  const session = agent?.session;
  if (!session) return null;
  for (const owner of [agent?.ctx, ctx]) {
    try {
      const registry = owner?.get?.('agentPresets');
      if (typeof registry?.presetForSession === 'function') return registry.presetForSession(session) ?? null;
    } catch { return null; }
  }
  return session.header?.agentPreset ?? null;
}
export function createAgentRegistry(definitions: readonly AgentDefinition[], retiredPresets: readonly AgentDefinition[] = []) {
  const agents = new Map<string, AgentDefinition>();
  for (const definition of definitions) {
    if (!definition.id || agents.has(definition.id)) throw new Error(`重复或无效的 Agent：${definition.id}`);
    agents.set(definition.id, Object.freeze({ ...definition, businesses: Object.freeze([...definition.businesses]), skills: Object.freeze([...definition.skills]) }));
  }
  // Unknown host presets allow manual tools. Retired presets must never fall through to that default.
  const retired = new Map<string, AgentDefinition>();
  for (const preset of retiredPresets) {
    if (!preset.id || agents.has(preset.id) || retired.has(preset.id)) throw Error('重复或无效的历史预设：'+preset.id);
    retired.set(preset.id, Object.freeze({...preset, businesses:Object.freeze([]), skills:Object.freeze([])}));
  }
  const resolve = (context: any, ctx?: any) => {
    const id = selectedAgentId(context,ctx);
    if (id) return agents.get(id) ?? retired.get(id) ?? null;
    // The host may no longer resolve a removed preset. Only restore restricted identities from headers.
    return retired.get(context?.agent?.session?.header?.agentPreset) ?? null;
  };
  return Object.freeze({
    list: () => [...agents.values()],
    get: (id: string) => agents.get(id) ?? null,
    resolve,
    hasBusiness: (context: any, ctx: any, business: string) => resolve(context, ctx)?.businesses.includes(business) ?? false,
  });
}
export type AgentRegistry = ReturnType<typeof createAgentRegistry>;
const active = new WeakMap<object, Array<{ registry: AgentRegistry }>>();
export function registryForContext(ctx: object, fallback: AgentRegistry): AgentRegistry {
  return ctx && active.get(ctx)?.at(-1)?.registry || fallback;
}
export function bindAgentRegistry(ctx: object, registry: AgentRegistry) {
  const stack = active.get(ctx) || [];
  const entry = { registry };
  stack.push(entry);
  active.set(ctx, stack);
  return () => {
    const index = stack.indexOf(entry);
    if (index >= 0) stack.splice(index, 1);
    if (!stack.length && active.get(ctx) === stack) active.delete(ctx);
  };
}
