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
  const { data } = await supabase()
    .from("project_context")
    .select("*")
    .eq("project_id", id)
    .maybeSingle();

  return NextResponse.json(data ?? { summary: null });
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const { summary, autoGenerate } = await req.json();
  const db = supabase();

  let finalSummary = summary;

  if (autoGenerate) {
    // チャット履歴とタスクからコンテキストを自動生成
    const { data: project } = await db.from("projects").select("*").eq("id", id).single();
    const { data: messages } = await db
      .from("project_messages")
      .select("role, content")
      .eq("project_id", id)
      .order("created_at", { ascending: false })
      .limit(30);
    const { data: tasks } = await db
      .from("project_tasks")
      .select("title, status, priority")
      .eq("project_id", id);

    const client = new OpenAI({
      baseURL: "https://openrouter.ai/api/v1",
      apiKey: process.env.OPENROUTER_API_KEY!,
    });

    const taskList = (tasks ?? [])
      .map((t: { title: string; status: string; priority: string }) => `- [${t.status === "completed" ? "✓" : " "}] ${t.title} (${t.priority})`)
      .join("\n");

    const chatSnippet = (messages ?? [])
      .reverse()
      .map((m: { role: string; content: string }) => `${m.role === "user" ? "User" : "AI"}: ${m.content}`)
      .join("\n");

    const completion = await client.chat.completions.create({
      model: FAST_MODEL,
      messages: [
        {
          role: "system",
          content: "あなたはプロジェクト管理AIです。以下の情報をもとに、プロジェクトの現状・課題・次のアクションを300字以内で要約してください。",
        },
        {
          role: "user",
          content: `プロジェクト: ${project?.name} (${project?.type})\n\nタスク一覧:\n${taskList || "なし"}\n\n会話履歴:\n${chatSnippet || "なし"}`,
        },
      ],
    });

    finalSummary = completion.choices[0].message.content ?? "";
  }

  const { data, error } = await db
    .from("project_context")
    .upsert({ project_id: id, summary: finalSummary, updated_at: new Date().toISOString() }, { onConflict: "project_id" })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}
