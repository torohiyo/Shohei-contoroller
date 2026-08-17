"use client";

import { useState, useEffect, useCallback } from "react";
import { useSession, signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";

interface RawArticle {
  title: string;
  description: string;
  link: string;
  pubDate: string;
  source: string;
}

interface ResearchRecord {
  id: string;
  created_at: string;
  summary: string;
  key_topics: string[];
  tweet_count: number;
  discord_sent: boolean;
  raw_tweets?: RawArticle[];
}

const SOURCES = ["CoinDesk", "CoinTelegraph", "The Block", "Decrypt", "Bitcoin Mag"];

// Parse "[1]", "[1,2]", "[1, 2, 3]" — returns array of 1-indexed citation numbers found
function extractCitations(token: string): number[] | null {
  const m = token.match(/^\[(\d+(?:\s*,\s*\d+)*)\]$/);
  if (!m) return null;
  return m[1].split(",").map((s) => parseInt(s.trim(), 10)).filter((n) => !isNaN(n));
}

// Split summary into a flat list of {kind: 'text'|'cite', value} for inline rendering
function tokenizeSummary(text: string): Array<{ kind: "text"; value: string } | { kind: "cite"; nums: number[] }> {
  const parts: Array<{ kind: "text"; value: string } | { kind: "cite"; nums: number[] }> = [];
  const regex = /\[\d+(?:\s*,\s*\d+)*\]/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    if (m.index > last) parts.push({ kind: "text", value: text.slice(last, m.index) });
    const nums = extractCitations(m[0]);
    if (nums) parts.push({ kind: "cite", nums });
    else parts.push({ kind: "text", value: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ kind: "text", value: text.slice(last) });
  return parts;
}

function ResearchContent() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [records, setRecords] = useState<ResearchRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [activeCite, setActiveCite] = useState<number[]>([]);
  const [flash, setFlash] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch("/api/research/blockchain/records");
      const data = await res.json();
      setRecords(data.records ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (status === "unauthenticated") { signIn("google"); return; }
    if (status !== "authenticated") return;
    fetchData();
  }, [status, fetchData]);

  useEffect(() => {
    const err = searchParams.get("error");
    if (err) setFlash(`エラー: ${err}`);
  }, [searchParams]);

  const handleRunNow = async () => {
    setRunning(true);
    setFlash(null);
    try {
      const res = await fetch("/api/research/blockchain", { method: "POST" });
      const raw = await res.text();
      let data: { error?: string; article_count?: number } = {};
      try {
        data = JSON.parse(raw);
      } catch {
        setFlash(`エラー: サーバーが非JSONレスポンスを返しました (HTTP ${res.status}): ${raw.slice(0, 200)}`);
        return;
      }
      if (!res.ok || data.error) {
        setFlash(`エラー: ${data.error ?? `HTTP ${res.status}`}`);
        return;
      }
      setFlash(`完了: ${data.article_count}件の記事を分析しました`);
      await fetchData();
    } catch (e) {
      setFlash(`エラー: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setRunning(false);
    }
  };

  if (status === "loading" || loading) {
    return <div className="min-h-screen flex items-center justify-center text-gray-400">読み込み中...</div>;
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-100 sticky top-0 z-10">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center gap-3">
          <button onClick={() => router.push("/")} className="text-gray-400 hover:text-gray-600">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <h1 className="font-bold text-gray-900">Blockchain Research</h1>
          <div className="ml-auto flex items-center gap-2">
            {session && (
              <button
                onClick={handleRunNow}
                disabled={running}
                className="text-xs bg-indigo-500 hover:bg-indigo-600 disabled:bg-gray-200 disabled:text-gray-400 text-white rounded-lg px-3 py-1.5 transition-colors font-medium"
              >
                {running ? "実行中..." : "今すぐ実行"}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-5 space-y-4">
        {flash && (
          <div className="bg-indigo-50 border border-indigo-200 rounded-xl px-4 py-3 text-sm text-indigo-700 flex items-center justify-between">
            <span>{flash}</span>
            <button onClick={() => setFlash(null)} className="text-indigo-400 hover:text-indigo-600 ml-3">×</button>
          </div>
        )}

        {/* Sources + schedule info */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 px-4 py-3 space-y-2">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 bg-emerald-400 rounded-full" />
            <p className="text-xs text-gray-500">4時間ごとに自動実行</p>
            <span className="ml-auto text-xs text-gray-400">{records.length}件の記録</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SOURCES.map((s) => (
              <span key={s} className="text-xs bg-gray-100 text-gray-500 rounded-full px-2 py-0.5">{s}</span>
            ))}
          </div>
        </div>

        {records.length === 0 && (
          <div className="bg-white rounded-xl shadow-sm p-8 text-center text-gray-400 text-sm">
            まだリサーチ結果がありません。「今すぐ実行」で最初のリサーチを開始してください。
          </div>
        )}

        {records.map((record) => {
          const isOpen = expanded === record.id;
          const date = new Date(record.created_at);
          const dateStr = date.toLocaleDateString("ja-JP", { month: "long", day: "numeric", weekday: "short" });
          const timeStr = date.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });

          return (
            <div key={record.id} className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
              <button
                onClick={() => setExpanded(isOpen ? null : record.id)}
                className="w-full px-4 py-3.5 flex items-start gap-3 text-left hover:bg-gray-50 transition-colors"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1.5">
                    <span className="text-xs text-gray-400">{dateStr} {timeStr}</span>
                    <span className="text-xs text-indigo-500 bg-indigo-50 rounded-full px-2 py-0.5">{record.tweet_count}件</span>
                    {record.discord_sent && (
                      <span className="text-xs text-violet-500 bg-violet-50 rounded-full px-2 py-0.5">Discord送信済</span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(record.key_topics ?? []).slice(0, 5).map((t) => (
                      <span key={t} className="text-xs bg-gray-100 text-gray-600 rounded-full px-2 py-0.5">{t}</span>
                    ))}
                  </div>
                </div>
                <svg
                  className={`w-4 h-4 text-gray-300 shrink-0 mt-1 transition-transform ${isOpen ? "rotate-180" : ""}`}
                  fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
              </button>

              {isOpen && (
                <div className="px-4 pb-4 border-t border-gray-50">
                  <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-wrap pt-3">{record.summary}</p>
                </div>
              )}
            </div>
          );
        })}
      </main>
    </div>
  );
}

export default function ResearchPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-gray-400">読み込み中...</div>}>
      <ResearchContent />
    </Suspense>
  );
}
