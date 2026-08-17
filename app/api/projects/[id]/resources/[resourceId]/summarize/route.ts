import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { NextResponse } from "next/server";
import { supabase } from "@/lib/db";
import OpenAI from "openai";
import { FAST_MODEL } from "@/lib/ai";

export const maxDuration = 60;

function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTitle(html: string): string | null {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return match ? match[1].trim().replace(/\s+/g, " ") : null;
}

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string; resourceId: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { resourceId } = await params;
  const db = supabase();

  const { data: resource } = await db
    .from("project_resources")
    .select("*")
    .eq("id", resourceId)
    .single();

  if (!resource) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // ページコンテンツの取得を試みる
  let pageText = "";
  let autoTitle: string | null = null;
  try {
    const res = await fetch(resource.url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok) {
      const html = await res.text();
      autoTitle = extractTitle(html);
      pageText = htmlToText(html).slice(0, 15000);
    }
  } catch {
    // フェッチ失敗 — URLのみで要約
  }

  const client = new OpenAI({
    baseURL: "https://openrouter.ai/api/v1",
    apiKey: process.env.OPENROUTER_API_KEY!,
    defaultHeaders: {
      "HTTP-Referer": "https://shohei-contoroller.vercel.app",
      "X-Title": "Shohei Controller",
    },
  });

  const contentSection = pageText
    ? `以下はページの本文です:\n\n${pageText}`
    : "ページのコンテンツ取得に失敗しました。URLのみを参考に要約してください。";

  const completion = await client.chat.completions.create({
    model: FAST_MODEL,
    messages: [
      {
        role: "user",
        content: `以下の資料・ページをデリバリー業務の参考資料として要約してください。重要なポイント・主要な概念・実務で使える知見を中心に、箇条書きを交えて300〜500字程度でまとめてください。日本語で回答すること。

URL: ${resource.url}

${contentSection}`,
      },
    ],
  });

  const summary = completion.choices[0].message.content ?? "";

  const updates: Record<string, string | null> = { summary };
  if (autoTitle && !resource.title) updates.title = autoTitle;

  const { data, error } = await db
    .from("project_resources")
    .update(updates)
    .eq("id", resourceId)
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}
