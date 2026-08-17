import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { supabase } from "@/lib/db";
import OpenAI from "openai";

export const maxDuration = 60;

const RSS_FEEDS = [
  { name: "CoinDesk",      url: "https://www.coindesk.com/arc/outboundfeeds/rss/" },
  { name: "CoinTelegraph", url: "https://cointelegraph.com/rss" },
  { name: "The Block",     url: "https://www.theblock.co/rss.xml" },
  { name: "Decrypt",       url: "https://decrypt.co/feed" },
  { name: "Bitcoin Mag",   url: "https://bitcoinmagazine.com/feed" },
];

interface FeedItem {
  title: string;
  description: string;
  link: string;
  pubDate: string;
  source: string;
}

function parseRss(xml: string, sourceName: string): FeedItem[] {
  const items: FeedItem[] = [];
  const itemRegex = /<item[\s>]([\s\S]*?)<\/item>/g;
  let m: RegExpExecArray | null;

  const extract = (block: string, tag: string): string => {
    const r = new RegExp(`<${tag}[^>]*>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?<\\/${tag}>`, "i");
    const match = block.match(r);
    if (match) return match[1].trim();
    // <link /> self-closing or bare text node
    const bare = block.match(new RegExp(`<${tag}[^/]*/?>([^<]*)`, "i"));
    return bare ? bare[1].trim() : "";
  };

  while ((m = itemRegex.exec(xml)) !== null) {
    const block = m[1];
    items.push({
      title:       extract(block, "title"),
      description: extract(block, "description").replace(/<[^>]+>/g, "").slice(0, 300),
      link:        extract(block, "link"),
      pubDate:     extract(block, "pubDate"),
      source:      sourceName,
    });
    if (items.length >= 10) break;
  }

  return items;
}

async function fetchFeed(feed: { name: string; url: string }): Promise<FeedItem[]> {
  try {
    const res = await fetch(feed.url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; BlockchainResearchBot/1.0)" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const xml = await res.text();
    return parseRss(xml, feed.name);
  } catch {
    return [];
  }
}

async function runResearch() {
  // Env check first — fail fast with a clear message instead of cryptic SDK errors
  if (!process.env.OPENROUTER_API_KEY) return { error: "OPENROUTER_API_KEY is not set" };
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) return { error: "NEXT_PUBLIC_SUPABASE_URL is not set" };
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return { error: "SUPABASE_SERVICE_ROLE_KEY is not set" };

  // Fetch all feeds concurrently
  const results = await Promise.all(RSS_FEEDS.map(fetchFeed));
  const allItems = results.flat();

  if (allItems.length === 0) {
    return { error: "All RSS feeds failed to respond" };
  }

  const articleBlock = allItems
    .map((item, i) => `[${i + 1}] (${item.source}) ${item.title}\n${item.description}`)
    .join("\n\n---\n\n");

  let raw = "";
  try {
    const openai = new OpenAI({
      apiKey: process.env.OPENROUTER_API_KEY,
      baseURL: "https://openrouter.ai/api/v1",
    });
    const completion = await openai.chat.completions.create({
      model: "anthropic/claude-sonnet-4.5",
      max_tokens: 2000,
      messages: [{
        role: "user",
        content: `以下はCoinDesk・CoinTelegraph・The Block・Decrypt・Bitcoin Magazineの最新ブロックチェーンニュースです。各記事には [番号] が振ってあります。

日本語で以下を行い、必ずJSONのみで回答してください：

1. 主要なトレンドと注目ニュースの要約（3〜5段落）
   **重要**: 各文の根拠となる記事の番号を必ず角括弧で文末に挿入してください。例：「ビットコインは10万ドルを突破した [3][7]。」「Ethereum L2の取引量が急増している [12]。」複数記事が根拠なら [3,7] や [3][7] 両方OK。
2. 最重要キーワード・トピック5個

ニュース:
${articleBlock}

JSON形式:
{
  "summary": "...（引用番号入りの要約）",
  "key_topics": ["topic1", "topic2", "topic3", "topic4", "topic5"]
}`,
      }],
    });
    raw = completion.choices[0]?.message?.content ?? "";
  } catch (e) {
    return { error: `OpenRouter API failed: ${e instanceof Error ? e.message : String(e)}` };
  }

  let summary = "";
  let keyTopics: string[] = [];
  try {
    const match = raw.match(/\{[\s\S]*\}/);
    if (match) {
      const parsed = JSON.parse(match[0]);
      summary = parsed.summary ?? raw;
      keyTopics = Array.isArray(parsed.key_topics) ? parsed.key_topics : [];
    } else {
      summary = raw;
    }
  } catch {
    summary = raw;
  }

  const { data: record, error: insertError } = await supabase()
    .from("blockchain_research")
    .insert({ summary, key_topics: keyTopics, tweet_count: allItems.length, raw_tweets: allItems })
    .select()
    .single();

  if (insertError || !record) {
    return { error: `Supabase insert failed: ${insertError?.message ?? "no record returned"}` };
  }

  const webhookUrl = process.env.DISCORD_WEBHOOK_URL;
  if (webhookUrl && record) {
    const discordRes = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        embeds: [{
          title: "Blockchain Research Digest",
          description: summary.slice(0, 2048),
          color: 0x7c3aed,
          fields: keyTopics.slice(0, 5).map((t) => ({ name: "Topic", value: t, inline: true })),
          footer: { text: `${allItems.length} articles from ${RSS_FEEDS.length} sources` },
          timestamp: new Date().toISOString(),
        }],
      }),
    });
    if (discordRes.ok) {
      await supabase().from("blockchain_research").update({ discord_sent: true }).eq("id", record.id);
    }
  }

  return { success: true, article_count: allItems.length, key_topics: keyTopics };
}

// Vercel Cron calls GET with Authorization: Bearer <CRON_SECRET>
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await runResearch();
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: `Unhandled: ${e instanceof Error ? e.message : String(e)}` }, { status: 500 });
  }
}

// Manual trigger from the UI
export async function POST() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const result = await runResearch();
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: `Unhandled: ${e instanceof Error ? e.message : String(e)}` }, { status: 500 });
  }
}
