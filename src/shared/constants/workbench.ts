export const WORKBENCH_READ_PATH = 'api/metaontic-video/workbench';
export const WORKBENCH_STAGES = ['creative', 'script', 'assets', 'shots', 'prompts', 'review'];
export const WORKBENCH_PROJECT_ID = /^[a-f0-9-]{36}$/i;

export type WorkbenchProjectKind = 'film' | 'production';
export interface WorkbenchProjectRow {
  id: string;
  kind: WorkbenchProjectKind;
  sessionId: string;
  title: string;
  updatedAt: number;
  createdAt?: number;
  canvasEligible?: boolean;
  workType?: string;
  seconds?: number;
  video?: string;
  versions?: string[];
  progress?: { completed:number; total?:number; phase:string; error?:string };
  status?: 'completed' | 'pending' | 'failed' | 'draft' | 'review' | 'stopped' | 'production';
  cover?: string;
}
