import type { GoalDTO, GoalRow, SubtaskDTO, SubtaskRow } from './types.ts';

export function computeProgress(
  progressManual: number | null,
  total: number,
  done: number,
  status: string,
): number {
  if (progressManual !== null && progressManual !== undefined) return progressManual;
  if (total === 0) return status === 'done' ? 100 : 0;
  return Math.round((done / total) * 100);
}

interface GoalWithCounts extends GoalRow {
  subtasks_total: number;
  subtasks_done: number;
}

export async function fetchState(db: D1Database, userId: number): Promise<{ goals: GoalDTO[] }> {
  // Scoped to one user. Sort: active first, higher priority first, due date ascending (nulls last), sort_order, id
  const goalsRes = await db
    .prepare(
      `SELECT g.*,
        (SELECT COUNT(*) FROM subtasks s WHERE s.goal_id = g.id) AS subtasks_total,
        (SELECT COUNT(*) FROM subtasks s WHERE s.goal_id = g.id AND s.done = 1) AS subtasks_done
       FROM goals g
       WHERE g.user_id = ?
       ORDER BY
         CASE g.status WHEN 'active' THEN 0 WHEN 'idea' THEN 1 WHEN 'paused' THEN 2 WHEN 'done' THEN 3 ELSE 4 END ASC,
         g.priority DESC,
         CASE WHEN g.due_date IS NULL THEN 1 ELSE 0 END ASC,
         g.due_date ASC,
         g.sort_order ASC,
         g.id ASC`,
    )
    .bind(userId)
    .all<GoalWithCounts>();

  const goals = goalsRes.results ?? [];
  if (goals.length === 0) return { goals: [] };

  const ids = goals.map((g) => g.id);
  const placeholders = ids.map(() => '?').join(',');
  const subsRes = await db
    .prepare(
      `SELECT id, goal_id, title, done, due_date, sort_order, created_at, updated_at
       FROM subtasks WHERE goal_id IN (${placeholders})
       ORDER BY sort_order ASC, id ASC`,
    )
    .bind(...ids)
    .all<SubtaskRow>();

  const byGoal = new Map<number, SubtaskDTO[]>();
  for (const s of subsRes.results ?? []) {
    const list = byGoal.get(s.goal_id) ?? [];
    list.push({
      id: s.id,
      goal_id: s.goal_id,
      title: s.title,
      done: s.done,
      due_date: s.due_date,
      sort_order: s.sort_order,
    });
    byGoal.set(s.goal_id, list);
  }

  return {
    goals: goals.map((g) => ({
      id: g.id,
      title: g.title,
      why: g.why ?? '',
      status: g.status,
      priority: g.priority,
      horizon: g.horizon,
      color: g.color,
      due_date: g.due_date,
      progress_manual: g.progress_manual,
      sort_order: g.sort_order,
      progress: computeProgress(g.progress_manual, g.subtasks_total, g.subtasks_done, g.status),
      subtasks_total: g.subtasks_total,
      subtasks_done: g.subtasks_done,
      subtasks: byGoal.get(g.id) ?? [],
    })),
  };
}
