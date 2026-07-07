import { supabase } from "@/lib/db";
import { Todo } from "@/lib/types";

// Supabase row (snake_case) <-> client Todo (camelCase)
export type TodoRow = {
  id: string;
  title: string;
  category: string;
  status: string;
  priority: string;
  deadline: string | null;
  note: string | null;
  first_step: string | null;
  project_id: string | null;
  project_task_id: string | null;
  gcal_event_id: string | null;
  date: string;
  scheduled_at: string | null;
  duration_min: number | null;
  linked_event_id: string | null;
  defer_count: number;
  source: string;
  created_at: string;
  completed_at: string | null;
};

export function rowToTodo(r: TodoRow): Todo {
  return {
    id: r.id,
    title: r.title,
    category: r.category as Todo["category"],
    status: r.status as Todo["status"],
    priority: r.priority as Todo["priority"],
    deadline: r.deadline ?? undefined,
    note: r.note ?? undefined,
    firstStep: r.first_step ?? undefined,
    project_id: r.project_id ?? undefined,
    projectTaskId: r.project_task_id ?? undefined,
    gcalEventId: r.gcal_event_id ?? undefined,
    date: r.date,
    scheduledAt: r.scheduled_at ?? undefined,
    durationMin: r.duration_min ?? 30,
    linkedEventId: r.linked_event_id ?? undefined,
    deferCount: r.defer_count,
    source: r.source as Todo["source"],
    createdAt: r.created_at,
    completedAt: r.completed_at ?? undefined,
  };
}

export async function insertTodo(params: {
  title: string;
  category?: string;
  priority?: string;
  deadline?: string | null;
  note?: string | null;
  firstStep?: string | null;
  projectId?: string | null;
  projectTaskId?: string | null;
  gcalEventId?: string | null;
  linkedEventId?: string | null;
  date: string;
  scheduledAt?: string | null;
  durationMin?: number | null;
  source?: string;
}): Promise<Todo | null> {
  const { data, error } = await supabase()
    .from("todos")
    .insert({
      title: params.title,
      category: params.category ?? "work",
      priority: params.priority ?? "medium",
      deadline: params.deadline ?? null,
      note: params.note ?? null,
      first_step: params.firstStep ?? null,
      project_id: params.projectId ?? null,
      project_task_id: params.projectTaskId ?? null,
      gcal_event_id: params.gcalEventId ?? null,
      linked_event_id: params.linkedEventId ?? null,
      date: params.date,
      scheduled_at: params.scheduledAt ?? null,
      duration_min: params.durationMin ?? 30,
      source: params.source ?? "manual",
    })
    .select()
    .single();
  if (error || !data) return null;
  return rowToTodo(data as TodoRow);
}

export async function listTodos(date: string): Promise<Todo[]> {
  const { data } = await supabase()
    .from("todos")
    .select("*")
    .eq("date", date)
    .order("created_at", { ascending: false });
  return ((data ?? []) as TodoRow[]).map(rowToTodo);
}

export async function listTodosRange(from: string, to: string): Promise<Todo[]> {
  const { data } = await supabase()
    .from("todos")
    .select("*")
    .gte("date", from)
    .lte("date", to)
    .order("created_at", { ascending: false });
  return ((data ?? []) as TodoRow[]).map(rowToTodo);
}
