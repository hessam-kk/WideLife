export type GoalStatus = 'idea' | 'active' | 'paused' | 'done' | 'archived';
export type GoalHorizon = '1 month' | '3 months' | '6 months' | '1 year' | '5 years' | 'life';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
}

export interface GoalRow {
  id: number;
  title: string;
  why: string;
  status: GoalStatus;
  priority: number;
  horizon: GoalHorizon;
  color: string;
  due_date: string | null;
  progress_manual: number | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface UserRow {
  id: number;
  email: string;
  password_hash: string;
  created_at: string;
  updated_at: string;
}

export interface SubtaskRow {
  id: number;
  goal_id: number;
  title: string;
  done: number;
  due_date: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface SubtaskDTO {
  id: number;
  goal_id: number;
  title: string;
  done: number;
  due_date: string | null;
  sort_order: number;
}

export interface GoalDTO extends Omit<GoalRow, 'created_at' | 'updated_at'> {
  progress: number;
  subtasks_total: number;
  subtasks_done: number;
  subtasks: SubtaskDTO[];
}

export const GOAL_STATUSES: GoalStatus[] = ['idea', 'active', 'paused', 'done', 'archived'];
export const GOAL_HORIZONS: GoalHorizon[] = ['1 month', '3 months', '6 months', '1 year', '5 years', 'life'];
export const PRESET_COLORS = [
  '#6366f1',
  '#10b981',
  '#06b6d4',
  '#f59e0b',
  '#ef4444',
  '#ec4899',
  '#8b5cf6',
  '#14b8a6',
];
