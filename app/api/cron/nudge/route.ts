import { NextResponse } from "next/server";
import { kv } from "@/lib/kv";
import { supabase } from "@/lib/db";
import { sendPush } from "@/lib/push";
import { jstToday } from "@/lib/googleToken";
import { rowToTodo, TodoRow } from "@/lib/todosServer";
import webpush from "web-push";

export const maxDuration = 30;

// 30分毎（日中）：期限2時間前〜期限切れ直後のタスクだけを狙い撃ちでPush
// 通知しすぎは無視の元。1タスク1回だけ。
export async function GET(req: Request) {
  const authHeader = req.headers.get("authorization");
  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const today = jstToday();
  const now = new Date();
  const in2h = new Date(now.getTime() + 2 * 3600_000);

  const { data: rows } = await supabase()
    .from("todos").select("*")
    .eq("date", today).eq("status", "pending")
    .not("deadline", "is", null);
  const todos = ((rows ?? []) as TodoRow[]).map(rowToTodo);

  const notifiedKey = `nudge:sent:${today}`;
  const sentRaw = await kv.get<string>(notifiedKey);
  const sent = new Set<string>(sentRaw ? JSON.parse(sentRaw as string) : []);

  const due = todos.filter((t) => {
    if (sent.has(t.id)) return false;
    const d = new Date(t.deadline!);
    return d <= in2h && d > new Date(now.getTime() - 30 * 60000); // 期限2h前〜期限30分過ぎ
  });
  if (!due.length) return NextResponse.json({ ok: true, nudged: 0 });

  const subRaw = await kv.get<string>("push:subscription");
  if (!subRaw) return NextResponse.json({ skipped: "no subscription" });
  const subscription: webpush.PushSubscription = typeof subRaw === "string" ? JSON.parse(subRaw) : (subRaw as never);

  const t = due[0];
  const mins = Math.round((new Date(t.deadline!).getTime() - now.getTime()) / 60000);
  try {
    await sendPush(subscription, {
      title: mins > 0 ? `⏰ あと${mins}分: ${t.title}` : `🔥 期限きた: ${t.title}`,
      body: t.firstStep ? `▶ まず: ${t.firstStep}` : (due.length > 1 ? `他${due.length - 1}件も期限接近` : "今やれば間に合う"),
      url: "/",
      tag: "nudge",
    });
  } catch (e: unknown) {
    if ((e as { statusCode?: number }).statusCode === 410) await kv.del("push:subscription");
    return NextResponse.json({ error: "push failed" }, { status: 500 });
  }

  due.forEach((d) => sent.add(d.id));
  await kv.set(notifiedKey, JSON.stringify([...sent]));
  return NextResponse.json({ ok: true, nudged: due.length });
}
