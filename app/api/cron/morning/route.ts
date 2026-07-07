import { NextResponse } from "next/server";
import { kv } from "@/lib/kv";
import { supabase } from "@/lib/db";
import { sendPush } from "@/lib/push";
import { getServerGoogleToken, jstToday } from "@/lib/googleToken";
import { rowToTodo, TodoRow, insertTodo } from "@/lib/todosServer";
import { scoreTodo } from "@/lib/nowPick";
import { fetchBusy, findFreeSlot, minToIso, createTaskEvent } from "@/lib/autoplace";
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

  // ① 繰越：昨日以前のpendingを今日へ（deferCount+1）。古い配置は解除して④で再配置させる
  const gTokenEarly = await getServerGoogleToken();
  const { data: stale } = await db.from("todos").select("id, defer_count, gcal_event_id").eq("status", "pending").lt("date", today);
  let rolled = 0;
  for (const t of stale ?? []) {
    // 昨日のGCal[task]予定は消す（今日に置き直すため）
    if (t.gcal_event_id && gTokenEarly) {
      await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${t.gcal_event_id}`, {
        method: "DELETE", headers: { Authorization: `Bearer ${gTokenEarly}` },
      }).catch(() => {});
    }
    await db.from("todos").update({ date: today, defer_count: (t.defer_count ?? 0) + 1, scheduled_at: null, gcal_event_id: null }).eq("id", t.id);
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

  // ④ 【ルール】未配置の全タスクをカレンダーの空き時間へ配置（付随タスクは除く）
  const gToken = await getServerGoogleToken();
  if (gToken) {
    const busy = await fetchBusy(gToken, today); // [task]予定も含む
    for (const t of todos) {
      if (t.scheduledAt || t.gcalEventId || t.linkedEventId) continue;
      const dur = t.durationMin ?? 30;
      let slot = findFreeSlot(busy, dur, 9 * 60);
      if (slot === null) {
        if (t.deadline && t.deadline.slice(0, 10) === today) {
          const dm = new Date(new Date(t.deadline).getTime() + 9 * 3600_000);
          slot = Math.max(9 * 60, dm.getUTCHours() * 60 + dm.getUTCMinutes() - dur);
        } else { slot = 9 * 60; }
      }
      slot = Math.min(Math.max(slot, 9 * 60), 21 * 60 - dur);
      const startIso = minToIso(today, slot);
      const evId = await createTaskEvent(gToken, t.title, startIso, minToIso(today, slot + dur));
      if (!evId) continue; // GCal作成失敗時は未配置のまま（次回再試行）
      await db.from("todos").update({ scheduled_at: startIso, gcal_event_id: evId }).eq("id", t.id);
      busy.push({ start: slot, end: slot + dur }); busy.sort((a, b) => a.start - b.start);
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
