import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import OpenAI from "openai";
import { supabase } from "@/lib/db";
import { rowToTodo, TodoRow } from "@/lib/todosServer";
import { getServerGoogleToken, jstToday } from "@/lib/googleToken";
import { minToIso, createTaskEvent } from "@/lib/autoplace";

export const maxDuration = 30;

// 対話でタスクを修正：ユーザーの訂正文 → AIがパッチ → todo更新＆カレンダー再配置
export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { todoId, text } = await req.json();
  if (!todoId || !text?.trim()) return NextResponse.json({ error: "todoId/text required" }, { status: 400 });

  const { data: row } = await supabase().from("todos").select("*").eq("id", todoId).single();
  if (!row) return NextResponse.json({ error: "not found" }, { status: 404 });
  const cur = rowToTodo(row as TodoRow);

  const { data: projects } = await supabase().from("projects").select("id, name");
  const projectList = (projects ?? []).map((p) => `- ${p.id}: ${p.name}`).join("\n");
  const now = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 16).replace("T", " ");

  const client = new OpenAI({
    apiKey: process.env.OPENROUTER_API_KEY,
    baseURL: "https://openrouter.ai/api/v1",
    defaultHeaders: { "HTTP-Referer": "https://shohei-contoroller.vercel.app", "X-Title": "Shohei Controller" },
  });

  const prompt = `タスクの現在値をユーザーの指示で修正する。変更する項目だけ返す。
現在日時(JST): ${now}
既存プロジェクト:
${projectList || "(なし)"}

現在のタスク:
- title: ${cur.title}
- deadline: ${cur.deadline ?? "なし"}
- priority: ${cur.priority}
- category: ${cur.category}
- project_id: ${cur.project_id ?? "なし"}
- scheduled_at(配置時刻): ${cur.scheduledAt ?? "なし"}

ユーザーの指示: "${text.trim()}"

変更後の値をJSONで返す（変えない項目もそのままの値を入れる）:
{"title":"...","deadline":"ISO8601かnull","priority":"high|medium|low","category":"work|home|training|english|hobby|other","project_id":"idかnull","scheduled_at":"ISO8601(配置時刻を変える指示があれば)かnull","reply":"何をどう変えたかを一言（日本語・親しみやすく）"}`;

  let p: { title: string; deadline: string | null; priority: string; category: string; project_id: string | null; scheduled_at: string | null; reply: string };
  try {
    const res = await client.chat.completions.create({
      model: "google/gemini-2.0-flash-001",
      messages: [{ role: "user", content: prompt }],
      temperature: 0.1,
      response_format: { type: "json_object" },
    });
    p = JSON.parse(res.choices[0]?.message?.content ?? "{}");
  } catch {
    return NextResponse.json({ error: "AIの解釈に失敗しました" }, { status: 500 });
  }

  // AIがキーを落としても現状維持（データ消失防止）。「消す」意図が明示された時だけクリア。
  const wantsClear = /消|外|削除|なし|クリア|取り消/.test(text);
  const hasDeadlineKey = Object.prototype.hasOwnProperty.call(p, "deadline");
  const hasProjectKey = Object.prototype.hasOwnProperty.call(p, "project_id");
  const validProject = hasProjectKey
    ? ((projects ?? []).some((x) => x.id === p.project_id) ? p.project_id : (wantsClear ? null : cur.project_id ?? null))
    : (cur.project_id ?? null);
  const patch: Record<string, unknown> = {
    title: p.title || cur.title,
    deadline: hasDeadlineKey ? (p.deadline ?? (wantsClear ? null : cur.deadline ?? null)) : (cur.deadline ?? null),
    priority: ["high", "medium", "low"].includes(p.priority) ? p.priority : cur.priority,
    category: ["work", "home", "training", "english", "hobby", "other"].includes(p.category) ? p.category : cur.category,
    project_id: validProject,
  };

  // 配置時刻が変わったらカレンダーも動かす
  const newSched = p.scheduled_at || null;
  if (newSched && newSched !== cur.scheduledAt) {
    patch.scheduled_at = newSched;
    const endIso = new Date(new Date(newSched).getTime() + (cur.durationMin ?? 30) * 60000).toISOString();
    const gToken = await getServerGoogleToken();
    if (gToken) {
      if (cur.gcalEventId) {
        await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${cur.gcalEventId}`, {
          method: "PATCH", headers: { Authorization: `Bearer ${gToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({ summary: `[task] ${patch.title}`, start: { dateTime: new Date(newSched).toISOString(), timeZone: "Asia/Tokyo" }, end: { dateTime: endIso, timeZone: "Asia/Tokyo" } }),
        }).catch(() => {});
      } else {
        const evId = await createTaskEvent(gToken, patch.title as string, newSched, endIso);
        if (evId) patch.gcal_event_id = evId;
      }
    }
  } else if (cur.gcalEventId && (patch.title !== cur.title)) {
    // タイトル変更だけカレンダーに反映
    const gToken = await getServerGoogleToken();
    if (gToken) fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${cur.gcalEventId}`, {
      method: "PATCH", headers: { Authorization: `Bearer ${gToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ summary: `[task] ${patch.title}` }),
    }).catch(() => {});
  }

  const { data: updated } = await supabase().from("todos").update(patch).eq("id", todoId).select().single();
  const todo = rowToTodo(updated as TodoRow);
  const projectName = (projects ?? []).find((x) => x.id === validProject)?.name ?? null;
  return NextResponse.json({ todo: { ...todo, projectName }, reply: p.reply || "修正しました。" });
}
