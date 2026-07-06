import { NextResponse } from "next/server";
import { kv } from "@/lib/kv";
import { supabase } from "@/lib/db";
import { sendPush } from "@/lib/push";
import { jstToday } from "@/lib/googleToken";
import { rowToTodo, TodoRow } from "@/lib/todosServer";
import webpush from "web-push";

export const maxDuration = 30;

// 21:00 JST：今日の棚卸し。完了ゼロでも責めない（罪悪感はADHDの敵）。
// 未完了は明朝自動で繰り越されるので「安心して寝ろ」を伝える。
export async function GET(req: Request) {
  const authHeader = req.headers.get("authorization");
  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const today = jstToday();
  const { data: rows } = await supabase().from("todos").select("*").eq("date", today);
  const todos = ((rows ?? []) as TodoRow[]).map(rowToTodo);
  const done = todos.filter((t) => t.status === "completed");
  const remain = todos.filter((t) => t.status === "pending");

  const subRaw = await kv.get<string>("push:subscription");
  if (!subRaw) return NextResponse.json({ skipped: "no subscription" });
  const subscription: webpush.PushSubscription = typeof subRaw === "string" ? JSON.parse(subRaw) : (subRaw as never);

  let title: string; let body: string;
  if (todos.length === 0) {
    return NextResponse.json({ ok: true, skipped: "no todos today" });
  } else if (remain.length === 0) {
    title = `🎉 全${done.length}件コンプリート！`;
    body = "今日は完全勝利。ゆっくり休もう";
  } else {
    title = `🌙 今日 ${done.length}完了 / 残り${remain.length}件`;
    body = [
      ...remain.slice(0, 3).map((t) => `・${t.title}`),
      remain.length > 3 ? `…他${remain.length - 3}件` : "",
      "未完了は明朝そのまま繰り越すから安心していい。1件だけ片すなら今",
    ].filter(Boolean).join("\n");
  }

  try {
    await sendPush(subscription, { title, body, url: "/", tag: "evening" });
  } catch (e: unknown) {
    if ((e as { statusCode?: number }).statusCode === 410) await kv.del("push:subscription");
    return NextResponse.json({ error: "push failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, done: done.length, remain: remain.length });
}
