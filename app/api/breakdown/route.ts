import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import OpenAI from "openai";
import { supabase } from "@/lib/db";
import { FAST_MODEL } from "@/lib/ai";

export const maxDuration = 30;

// タスクを「最初の一歩」3つに分解（着手ハードルを砕く）
export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { todoId, title, note } = await req.json();
  if (!title) return NextResponse.json({ error: "title required" }, { status: 400 });

  const client = new OpenAI({
    apiKey: process.env.OPENROUTER_API_KEY,
    baseURL: "https://openrouter.ai/api/v1",
    defaultHeaders: {
      "HTTP-Referer": "https://shohei-contoroller.vercel.app",
      "X-Title": "Shohei Controller",
    },
  });

  const res = await client.chat.completions.create({
    model: FAST_MODEL,
    messages: [{
      role: "user",
      content: `タスク「${title}」${note ? `（メモ: ${note}）` : ""}を、着手のハードルが極限まで低い順に3ステップに分解して。
各ステップは5〜15分で終わる具体的な行動。最初の1つは「開く」「書き出す」レベルまで小さく。
JSONだけ返す: {"steps": ["...", "...", "..."]}`,
    }],
    temperature: 0.3,
    response_format: { type: "json_object" },
  });

  let steps: string[] = [];
  try { steps = JSON.parse(res.choices[0]?.message?.content ?? "{}").steps ?? []; } catch { /* noop */ }
  if (!steps.length) return NextResponse.json({ error: "breakdown failed" }, { status: 500 });

  // 最初の一歩をタスクに保存
  if (todoId) {
    await supabase().from("todos").update({ first_step: steps[0] }).eq("id", todoId);
  }
  return NextResponse.json({ steps });
}
