import type { WorkbenchProjectRow } from '../../../shared/constants/workbench.js';
import { isVideoWorkbenchSession } from './workbench-sessions.js';

export function workbenchSessions(snapshot: any, eligible: ReadonlySet<string>) {
  return (snapshot?.ids || []).flatMap(id => {
    const row = snapshot.byId?.[id];
    if (!eligible.has(id) || !isVideoWorkbenchSession(row)) return [];
    return [{ id, title: row.displayTitle || row.title || '', updatedAt: row.updatedAt, running: row.running === true }];
  });
}

export type PanelProject = Pick<WorkbenchProjectRow, 'id' | 'title' | 'updatedAt' | 'workType' | 'status' | 'seconds' | 'video' | 'versions' | 'progress' | 'cover' | 'createdAt' | 'canvasEligible'> & {
  sessionId?: string;
  projectId?: string;
  kind?: string;
  running: boolean;
};

// Only collapse navigation entries. The project library and detail reads keep the original IDs.
export function projectsByConversation(rows: PanelProject[]) {
  const groups = new Map<string, PanelProject[]>();
  for (const row of [...rows].sort((a,b) => (b.updatedAt || 0) - (a.updatedAt || 0))) {
    const key = row.sessionId || row.id;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

function projectDay(timestamp: number) {
  const date = new Date(timestamp);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
}

export function groupRecentProjects<T extends { updatedAt: number }>(rows: T[], now = Date.now()) {
  const groups = [
    { label: 'panelGroupToday', rows: [] as T[] },
    { label: 'panelGroupYesterday', rows: [] as T[] },
    { label: 'panelGroupWeek', rows: [] as T[] },
    { label: 'panelGroupEarlier', rows: [] as T[] },
  ];
  const today = projectDay(now);
  for (const row of rows) {
    const age = row.updatedAt > 0 ? today - projectDay(row.updatedAt) : NaN;
    groups[age <= 0 ? 0 : age === 1 ? 1 : age < 7 ? 2 : 3].rows.push(row);
  }
  return groups.filter(group => group.rows.length);
}

/** Open just the selected conversation and release it when the selection changes. */
export async function connectWorkbenchSession(sessions: any, conversation: any, id: string, signal: AbortSignal) {
  const reference = sessions.retain(id, { source: 'metaonticVideoWorkbench', signal });
  try {
    const binding = await reference.ready;
    signal.throwIfAborted();
    const chat = conversation.binding(binding).target('chat');
    const sessionContext = binding?.ctx;
    const sessionConversation = sessionContext?.get?.('conversation');
    const input = typeof sessionConversation?.input?.for === 'function'
      ? sessionConversation.input.for(sessionContext) : null;
    let modelDirectory = null;
    try {
      const resolver = sessionContext?.get?.('modelDirectories');
      modelDirectory = resolver?.directoryFor?.(id) || null;
      if (modelDirectory) await modelDirectory.load();
    } catch { /* Model selection is optional; never block the in-workbench conversation. */ }
    return { binding, chat, input, modelDirectory, release: () => reference.release() };
  } catch (error) {
    reference.release();
    throw error;
  }
}
