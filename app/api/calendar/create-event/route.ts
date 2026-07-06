import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { NextResponse } from "next/server";
import { CATEGORY_LABEL } from "@/lib/types";

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { title, deadline, note, category, start: explicitStart, end: explicitEnd } = await req.json();
  const token = session.accessToken as string;

  // 仕事カテゴリのみタイトルをそのまま使用。それ以外はカテゴリ名のみ
  const isWork = category === "work";
  const summaryLabel = isWork ? title : (CATEGORY_LABEL[category as keyof typeof CATEGORY_LABEL] ?? category ?? "タスク");
  const summary = `[task] ${summaryLabel}`;
  const description = isWork
    ? [note, category ? `カテゴリ: ${CATEGORY_LABEL[category as keyof typeof CATEGORY_LABEL]}` : ""].filter(Boolean).join("\n")
    : note ?? "";

  let eventBody: any;

  if (explicitStart && explicitEnd) {
    // タイムブロック配置：指定された実時間そのまま
    eventBody = {
      summary,
      description,
      start: { dateTime: new Date(explicitStart).toISOString(), timeZone: "Asia/Tokyo" },
      end: { dateTime: new Date(explicitEnd).toISOString(), timeZone: "Asia/Tokyo" },
    };
  } else if (deadline) {
    // 期限ありタスク: 期限の30分前〜期限時刻のイベント
    const end = new Date(deadline);
    const start = new Date(end.getTime() - 30 * 60 * 1000);
    eventBody = {
      summary,
      description,
      start: { dateTime: start.toISOString(), timeZone: "Asia/Tokyo" },
      end: { dateTime: end.toISOString(), timeZone: "Asia/Tokyo" },
    };
  } else {
    // 期限なし: 今日の終日イベント
    const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
    const tomorrow = new Date(new Date(today).getTime() + 24 * 60 * 60 * 1000)
      .toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
    eventBody = {
      summary,
      description,
      start: { date: today },
      end: { date: tomorrow },
    };
  }

  try {
    const res = await fetch("https://www.googleapis.com/calendar/v3/calendars/primary/events", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(eventBody),
    });
    const data = await res.json();
    if (data.error) return NextResponse.json({ error: data.error.message }, { status: 400 });
    return NextResponse.json({ id: data.id, htmlLink: data.htmlLink });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
