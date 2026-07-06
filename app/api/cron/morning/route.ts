import { NextResponse } from "next/server";
import { kv } from "@/lib/kv";
import { supabase } from "@/lib/db";
import { sendPush } from "@/lib/push";
import { getServerGoogleToken, jstToday } from "@/lib/googleToken";
import { rowToTodo, TodoRow, insertTodo } from "@/lib/todosServer";
import { scoreTodo } from "@/lib/nowPick";
import { CATEGORY_LABEL, Category } from "@/lib/types";
import webpush from "web-push";

export const maxDuration = 60;

// 朝8:00 JST：①昨日以前の未完了を今日へ繰越 ②定期タスク生成 ③トップ3選定
// ④トップ3をGoogleカレンダーへ書込 ⑤Push配達（あなたが必ず見る場所へ届ける）

function slotToDeadlineISO(dateJst: string, slot: number): string {
  const h = slot >= 48 ? 23 : Math.floor(slot / 2);
  const m = slot >= 48 ? 59 : (slot % 2 === 0 ? 0 : 30);
  return `${dateJst}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+09:00`;
}

function shouldRunToday(rt: {
  recurring: string; week_days: number[] | null; month_day: number | null; created_at: string;
}, todayJst: string): boolean {
  const d = new Date(`${todayJst}T00:00:00+09:00`);
  const dow = d.getDay();
  if (rt.recurring === "daily") return true;
  if (rt.recurring === "weekly") return (rt.week_days ?? []).includes(dow);
  if (rt.recurring === "biweekly") {
    if (!(rt.week_days ?? []).includes(dow)) return false;
    const weeks = Math.floor((d.getTime() - new Date(rt.created_at).getTime()) / (7 * 86400_000));
    return weeks % 2 === 0;
  }
  if (rt.recurring === "monthly") return rt.month_day === d.getDate();
  return false;
}

export async function GET(req: Request) {
  const authHeader = req.headers.get("authorization");
  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const today = jstToday();
  const db = supabase();

  // ① 繰越：昨日以前のpendingを今日へ（deferCount+1）
  const { data: stale } = await db.from("todos").select("id, defer_count").eq("status", "pending").lt("date", today);
  let rolled = 0;
  for (const t of stale ?? []) {
    await db.from("todos").update({ date: today, defer_count: (t.defer_count ?? 0) + 1 }).eq("id", t.id);
    rolled++;
  }

  // ② 定期タスク生成（サーバー側＝端末非依存）
  const [{ data: recs }, { data: gen }] = await Promise.all([
    db.from("recurring_tasks").select("*"),
    db.from("recurring_generated").select("recurring_id").eq("date", today),
  ]);
  const generated = new Set((gen ?? []).map((g) => g.recurring_id));
  let created = 0;
  for (const rt of recs ?? []) {
    if (generated.has(rt.id) || !shouldRunToday(rt, today)) continue;
    await insertTodo({
      title: rt.title, category: rt.category, priority: rt.priority,
      deadline: rt.deadline_time_slot != null ? slotToDeadlineISO(today, rt.deadline_time_slot) : null,
      note: rt.note, date: today, source: "recurring",
    });
    await db.from("recurring_generated").insert({ date: today, recurring_id: rt.id });
    created++;
  }

  // ③ 今日のタスクを取得しトップ3選定
  const { data: rows } = await db.from("todos").select("*").eq("date", today).eq("status", "pending");
  const todos = ((rows ?? []) as TodoRow[]).map(rowToTodo);
  const now = new Date();
  const top3 = [...todos].sort((a, b) => scoreTodo(b, now) - scoreTodo(a, now)).slice(0, 3);

  // ④ トップ3をGoogleカレンダーに書込（未連携のみ）— 朝必ず見る場所に出す
  const gToken = await getServerGoogleToken();
  if (gToken) {
    for (const t of top3) {
      if (t.gcalEventId) continue;
      const isWork = t.category === "work";
      const label = isWork ? t.title : (CATEGORY_LABEL[t.category as Category] ?? "タスク");
      const body = t.deadline
        ? {
            summary: `[task] ${label}`,
            start: { dateTime: new Date(new Date(t.deadline).getTime() - 30 * 60000).toISOString(), timeZone: "Asia/Tokyo" },
            end: { dateTime: new Date(t.deadline).toISOString(), timeZone: "Asia/Tokyo" },
          }
        : {
            summary: `[task] ${label}`,
            start: { date: today },
            end: { date: jstToday(1) },
          };
      try {
        const res = await fetch("https://www.googleapis.com/calendar/v3/calendars/primary/events", {
          method: "POST",
          headers: { Authorization: `Bearer ${gToken}`, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const ev = await res.json();
        if (ev.id) await db.from("todos").update({ gcal_event_id: ev.id }).eq("id", t.id);
      } catch { /* カレンダー失敗でも配信は続行 */ }
    }
  }

  // ⑤ Push配達
  const subRaw = await kv.get<string>("push:subscription");
  let pushed = false;
  if (subRaw) {
    const subscription: webpush.PushSubscription = typeof subRaw === "string" ? JSON.parse(subRaw) : (subRaw as never);
    const lines = top3.map((t, i) => `${i + 1}. ${t.title}`);
    const first = top3[0];
    const bodyLines = [
      ...lines,
      first?.firstStep ? `▶ まず: ${first.firstStep}` : "",
      rolled > 0 ? `（昨日から${rolled}件繰越）` : "",
    ].filter(Boolean);
    // 月曜: 滞留タスクの棚卸しを促す
    const isMonday = new Date(`${today}T00:00:00+09:00`).getDay() === 1;
    const staleCount = todos.filter((t) => (t.deferCount ?? 0) >= 3).length;
    if (isMonday && staleCount > 0) bodyLines.push(`⚠ 3回以上転がってるのが${staleCount}件。やるか捨てるか決めよう`);

    try {
      await sendPush(subscription, {
        title: todos.length === 0 ? "☀️ 今日はタスクなし。1行だけ入れとく？" : `☀️ 今日のタスク ${todos.length}件`,
        body: bodyLines.join("\n") || "アプリを開いて確認",
        url: "/",
        tag: "morning",
      });
      pushed = true;
    } catch (e: unknown) {
      if ((e as { statusCode?: number }).statusCode === 410) await kv.del("push:subscription");
    }
  }

  return NextResponse.json({ ok: true, today, rolled, recurringCreated: created, total: todos.length, pushed });
}
