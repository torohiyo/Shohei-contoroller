import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { supabase } from "@/lib/db";
import { rowToTodo, TodoRow } from "@/lib/todosServer";

// PATCH: 部分更新。完了時はWBSタスクにも同期
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const body = await req.json();

  const patch: Record<string, unknown> = {};
  if (body.title !== undefined) patch.title = body.title;
  if (body.category !== undefined) patch.category = body.category;
  if (body.priority !== undefined) patch.priority = body.priority;
  if (body.deadline !== undefined) patch.deadline = body.deadline;
  if (body.note !== undefined) patch.note = body.note;
  if (body.firstStep !== undefined) patch.first_step = body.firstStep;
  if (body.date !== undefined) patch.date = body.date;
  if (body.gcalEventId !== undefined) patch.gcal_event_id = body.gcalEventId;
  if (body.scheduledAt !== undefined) patch.scheduled_at = body.scheduledAt;
  if (body.durationMin !== undefined) patch.duration_min = body.durationMin;
  if (body.linkedEventId !== undefined) patch.linked_event_id = body.linkedEventId;
  if (body.deferCountDelta) {
    const { data: cur } = await supabase().from("todos").select("defer_count").eq("id", id).single();
    patch.defer_count = ((cur?.defer_count as number) ?? 0) + body.deferCountDelta;
  }
  if (body.status !== undefined) {
    patch.status = body.status;
    patch.completed_at = body.status === "completed" ? new Date().toISOString() : null;
  }

  const { data, error } = await supabase().from("todos").update(patch).eq("id", id).select().single();
  if (error || !data) return NextResponse.json({ error: error?.message ?? "not found" }, { status: 500 });
  const todo = rowToTodo(data as TodoRow);

  // WBSタスクへ完了状態を同期
  if (body.status !== undefined && todo.projectTaskId) {
    await supabase()
      .from("project_tasks")
      .update({ status: body.status === "completed" ? "completed" : "pending" })
      .eq("id", todo.projectTaskId);
  }
  return NextResponse.json(todo);
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  await supabase().from("todos").delete().eq("id", id);
  return NextResponse.json({ ok: true });
}
