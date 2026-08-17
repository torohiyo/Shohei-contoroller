import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { NextResponse } from "next/server";
import { supabase } from "@/lib/db";
import OpenAI from "openai";
import { FAST_MODEL } from "@/lib/ai";

export const maxDuration = 60;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const { data, error } = await supabase()
    .from("project_messages")
    .select("*")
    .eq("project_id", id)
    .order("created_at", { ascending: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const { message } = await req.json();
  if (!message) return NextResponse.json({ error: "message is required" }, { status: 400 });

  const db = supabase();

  // プロジェクト情報を取得
  const { data: project } = await db.from("projects").select("*").eq("id", id).single();
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  // コンテキスト取得
  const { data: ctx } = await db.from("project_context").select("summary").eq("project_id", id).maybeSingle();

  // 直近20件の会話履歴
  const { data: history } = await db
    .from("project_messages")
    .select("role, content")
    .eq("project_id", id)
    .order("created_at", { ascending: false })
    .limit(20);

  const messages = (history ?? []).reverse();

  // ユーザーメッセージを保存
  await db.from("project_messages").insert({ project_id: id, role: "user", content: message });

  const client = new OpenAI({
    baseURL: "https://openrouter.ai/api/v1",
    apiKey: process.env.OPENROUTER_API_KEY!,
  });

  const today = new Date().toISOString().slice(0, 10);
  const systemPrompt = `あなたはプロジェクト管理AIアシスタントです。
プロジェクト名: ${project.name}
種別: ${project.type === "client" ? "クライアント" : "商材"}
${project.description ? `概要: ${project.description}` : ""}
${ctx?.summary ? `\n現在のコンテキスト:\n${ctx.summary}` : ""}
今日の日付: ${today}

会話を通じてプロジェクトの進捗管理・タスク整理・課題解決を支援します。
回答は日本語で簡潔に。

会話中に最終期限・納期・スケジュールが出てきた場合は、タスクの期限をその最終期限から逆算して設定してください。

アクションが必要なタスクが明確になったら、回答の末尾に必ず以下フォーマットで含めてください（なければ不要）：
<tasks>
[{"title":"タスク名","priority":"high|medium|low","deadline":"YYYY-MM-DD または null","note":"補足（省略可）"}]
</tasks>

deadlineは会話から読み取れる場合はISO形式(YYYY-MM-DD)で設定し、不明な場合はnullにしてください。`;

  const completion = await client.chat.completions.create({
    model: FAST_MODEL,
    messages: [
      { role: "system", content: systemPrompt },
      ...messages.map((m: { role: string; content: string }) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      })),
      { role: "user", content: message },
    ],
  });

  const raw = completion.choices[0].message.content ?? "";

  // <tasks> ブロックを抽出
  const taskMatch = raw.match(/<tasks>([\s\S]*?)<\/tasks>/);
  let extractedTasks: Array<{ title: string; priority: string; note?: string }> = [];
  if (taskMatch) {
    try {
      extractedTasks = JSON.parse(taskMatch[1].trim());
    } catch { /* ignore */ }
  }
  const reply = raw.replace(/<tasks>[\s\S]*?<\/tasks>/g, "").trim();

  // AIの返答を保存
  await db.from("project_messages").insert({ project_id: id, role: "assistant", content: reply });

  return NextResponse.json({ reply, extractedTasks });
}
