import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { listTodos, listTodosRange, insertTodo } from "@/lib/todosServer";
import { jstToday } from "@/lib/googleToken";

export async function GET(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const from = searchParams.get("from");
  const to = searchParams.get("to");
  if (from && to) return NextResponse.json(await listTodosRange(from, to));
  const date = searchParams.get("date") ?? jstToday();
  const todos = await listTodos(date);
  return NextResponse.json(todos);
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json();
  if (!body.title?.trim()) return NextResponse.json({ error: "title required" }, { status: 400 });
  // WBS由来は同日重複を防ぐ
  if (body.projectTaskId) {
    const { supabase } = await import("@/lib/db");
    const { data: dup } = await supabase()
      .from("todos").select("id")
      .eq("project_task_id", body.projectTaskId)
      .eq("date", body.date ?? jstToday())
      .maybeSingle();
    if (dup) return NextResponse.json({ ok: true, duplicated: true });
  }
  const todo = await insertTodo({
    title: body.title.trim(),
    category: body.category,
    priority: body.priority,
    deadline: body.deadline ?? null,
    note: body.note ?? null,
    firstStep: body.firstStep ?? null,
    projectId: body.project_id ?? body.projectId ?? null,
    projectTaskId: body.projectTaskId ?? null,
    gcalEventId: body.gcalEventId ?? null,
    linkedEventId: body.linkedEventId ?? null,
    date: body.date ?? jstToday(),
    scheduledAt: body.scheduledAt ?? null,
    durationMin: body.durationMin ?? null,
    source: body.source ?? "manual",
  });
  if (!todo) return NextResponse.json({ error: "insert failed" }, { status: 500 });
  return NextResponse.json(todo);
}

// WBSの「今日から外す」用：projectTaskId 指定で当日分を削除
export async function DELETE(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const projectTaskId = searchParams.get("projectTaskId");
  if (!projectTaskId) return NextResponse.json({ error: "projectTaskId required" }, { status: 400 });
  const { supabase } = await import("@/lib/db");
  await supabase()
    .from("todos").delete()
    .eq("project_task_id", projectTaskId)
    .eq("date", searchParams.get("date") ?? jstToday());
  return NextResponse.json({ ok: true });
}
