import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { supabase } from "@/lib/db";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: records } = await supabase()
    .from("blockchain_research")
    .select("id, created_at, summary, key_topics, tweet_count, discord_sent, raw_tweets")
    .order("created_at", { ascending: false })
    .limit(20);

  return NextResponse.json({ records: records ?? [] });
}
