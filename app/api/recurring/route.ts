import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { supabase } from "@/lib/db";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { data } = await supabase().from("recurring_tasks").select("*").order("created_at");
  return NextResponse.json(data ?? []);
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const b = await req.json();
  if (!b.title || !b.recurring) return NextResponse.json({ error: "title/recurring required" }, { status: 400 });
  const { data, error } = await supabase()
    .from("recurring_tasks")
    .insert({
      title: b.title,
      category: b.category ?? "work",
      priority: b.priority ?? "medium",
      recurring: b.recurring,
      week_days: b.weekDays ?? null,
      month_day: b.monthDay ?? null,
      deadline_time_slot: b.deadlineTimeSlot ?? null,
      note: b.note ?? null,
    })
    .select()
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

export async function DELETE(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  await supabase().from("recurring_tasks").delete().eq("id", id);
  return NextResponse.json({ ok: true });
}
