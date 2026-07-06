import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import OpenAI from "openai";
import { supabase } from "@/lib/db";
import { insertTodo } from "@/lib/todosServer";
import { jstToday } from "@/lib/googleToken";

export const maxDuration = 30;

// 1行の自然文 → AIが構造化して即登録（ADHD対応：入力摩擦ゼロ）
// 認証: セッション or x-capture-token（iOSショートカット/Siri用）
export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  const captureToken = req.headers.get("x-capture-token");
  const tokenOk = process.env.CAPTURE_SECRET && captureToken === process.env.CAPTURE_SECRET;
  if (!session && !tokenOk) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { text } = await req.json();
  if (!text?.trim()) return NextResponse.json({ error: "text required" }, { status: 400 });

  // プロジェクト一覧（名前マッチ用）
  const { data: projects } = await supabase().from("projects").select("id, name");
  const projectList = (projects ?? []).map((p) => `- ${p.id}: ${p.name}`).join("\n");

  const now = new Date(Date.now() + 9 * 3600_000); // JST
  const nowStr = now.toISOString().slice(0, 16).replace("T", " ");

  const client = new OpenAI({
    apiKey: process.env.OPENROUTER_API_KEY,
    baseURL: "https://openrouter.ai/api/v1",
    defaultHeaders: {
      "HTTP-Referer": "https://shohei-contoroller.vercel.app",
      "X-Title": "Shohei Controller",
    },
  });

  const prompt = `あなたはタスク登録アシスタント。ユーザーの1行メモを構造化する。

現在日時(JST): ${nowStr}
既存プロジェクト:
${projectList || "(なし)"}

入力: "${text.trim()}"

次のJSONだけを返す:
{
  "title": "タスク名（簡潔に。期限や文脈語は除いた動詞句）",
  "deadline": "期限があればISO8601(JST, 例 2026-07-08T15:00:00+09:00)。時刻不明なら18:00。無ければnull",
  "priority": "high|medium|low（期限が近い/クライアント関連はhigh、通常medium）",
  "category": "work|home|training|english|hobby|other",
  "project_id": "既存プロジェクトに明確に該当すればそのid、無ければnull",
  "first_step": "最初の5分でやる一歩（20字以内、具体的に）"
}`;

  let parsed: {
    title: string; deadline: string | null; priority: string;
    category: string; project_id: string | null; first_step: string;
  };
  try {
    const res = await client.chat.completions.create({
      model: "google/gemini-2.0-flash-001",
      messages: [{ role: "user", content: prompt }],
      temperature: 0.1,
      response_format: { type: "json_object" },
    });
    parsed = JSON.parse(res.choices[0]?.message?.content ?? "{}");
    if (!parsed.title) throw new Error("no title");
  } catch {
    // AI失敗時もタスクは絶対に落とさない（そのまま登録）
    parsed = { title: text.trim(), deadline: null, priority: "medium", category: "work", project_id: null, first_step: "" };
  }

  const validProject = (projects ?? []).some((p) => p.id === parsed.project_id) ? parsed.project_id : null;

  // PJにマッチしたらWBS（project_tasks）にも登録し、todoと紐付ける
  // → PJ詳細ページに出る＆完了時はWBS側も完了（既存の逆同期）
  let projectTaskId: string | null = null;
  if (validProject) {
    const { data: wbsTask } = await supabase()
      .from("project_tasks")
      .insert({
        project_id: validProject,
        parent_id: null,
        title: parsed.title,
        status: "pending",
        priority: ["high","medium","low"].includes(parsed.priority) ? parsed.priority : "medium",
        deadline: parsed.deadline,
        order_index: 0,
        in_today: true,
      })
      .select("id")
      .single();
    projectTaskId = wbsTask?.id ?? null;
  }

  const todo = await insertTodo({
    title: parsed.title,
    category: ["work","home","training","english","hobby","other"].includes(parsed.category) ? parsed.category : "work",
    priority: ["high","medium","low"].includes(parsed.priority) ? parsed.priority : "medium",
    deadline: parsed.deadline,
    firstStep: parsed.first_step || null,
    projectId: validProject,
    projectTaskId,
    date: jstToday(),
    source: "capture",
  });
  if (!todo) return NextResponse.json({ error: "insert failed" }, { status: 500 });
  return NextResponse.json(todo);
}
