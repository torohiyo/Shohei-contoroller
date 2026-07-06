import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { NextResponse } from "next/server";
import { CATEGORY_LABEL } from "@/lib/types";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const { title, deadline, note, category, start: explicitStart, end: explicitEnd } = await req.json();
  const token = session.accessToken as string;

  const isWork = category === "work";
  const summaryLabel = isWork ? title : (CATEGORY_LABEL[category as keyof typeof CATEGORY_LABEL] ?? category ?? "タスク");
  const patch: Record<string, unknown> = {
    summary: `[task] ${summaryLabel}`,
  };

  if (explicitStart && explicitEnd) {
    // タイムブロックの移動・リサイズ（実時間指定）
    patch.start = { dateTime: new Date(explicitStart).toISOString(), timeZone: "Asia/Tokyo" };
    patch.end = { dateTime: new Date(explicitEnd).toISOString(), timeZone: "Asia/Tokyo" };
  } else if (deadline) {
    const end = new Date(deadline);
    const start = new Date(end.getTime() - 30 * 60 * 1000);
    patch.start = { dateTime: start.toISOString(), timeZone: "Asia/Tokyo" };
    patch.end = { dateTime: end.toISOString(), timeZone: "Asia/Tokyo" };
  }

  if (note !== undefined) {
    patch.description = isWork
      ? [note, `カテゴリ: ${CATEGORY_LABEL[category as keyof typeof CATEGORY_LABEL]}`].filter(Boolean).join("\n")
      : note ?? "";
  }

  try {
    const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${id}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (data.error) return NextResponse.json({ error: data.error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (e: unknown) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  try {
    await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${session.accessToken as string}` },
    });
    return NextResponse.json({ ok: true });
  } catch (e: unknown) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
