import { Todo } from "./types";

// 「今これだけやれ」選定ロジック（クライアント/サーバー共用）
// 優先順位で固まるADHD対策：システムが1件だけ決め、理由も返す

const PRIORITY_SCORE: Record<string, number> = { high: 30, medium: 20, low: 10 };

export function scoreTodo(t: Todo, now: Date): number {
  let s = PRIORITY_SCORE[t.priority] ?? 20;
  if (t.deadline) {
    const diffH = (new Date(t.deadline).getTime() - now.getTime()) / 3600_000;
    if (diffH < 0) s += 1000 + Math.min(200, -diffH * 5);      // 期限切れは最優先
    else if (diffH < 24) s += 500 - diffH * 10;                 // 今日期限は近いほど上
    else s += Math.max(0, 100 - diffH);                         // 先の期限も少し
  }
  s += (t.deferCount ?? 0) * 8;                                 // 転がってるタスクは浮上させる
  if (t.firstStep) s += 5;                                      // 一歩が明確＝着手しやすい
  return s;
}

export type NowPick = { todo: Todo; reason: string };

export function pickNow(
  pending: Todo[],
  now: Date,
  nextMeeting?: { title: string; start: string } | null,
  skipIds?: Set<string>,
): NowPick | null {
  const candidates = pending.filter((t) => !skipIds?.has(t.id));
  if (!candidates.length) return null;
  const sorted = [...candidates].sort((a, b) => scoreTodo(b, now) - scoreTodo(a, now));
  const top = sorted[0];

  let reason = "";
  if (top.deadline) {
    const diffH = (new Date(top.deadline).getTime() - now.getTime()) / 3600_000;
    if (diffH < 0) reason = "期限を過ぎてる。これを最初に片付けよう";
    else if (diffH < 2) reason = `期限まであと${Math.max(1, Math.round(diffH * 60))}分`;
    else if (diffH < 24) reason = "今日期限の中で一番近い";
    else reason = "期限が一番近いタスク";
  } else if ((top.deferCount ?? 0) >= 3) {
    reason = `${top.deferCount}回転がってる。今日で終わらせよう`;
  } else if (top.priority === "high") {
    reason = "優先度が一番高い";
  } else {
    reason = "今のベストはこれ";
  }
  if (nextMeeting) {
    const mins = Math.round((new Date(nextMeeting.start).getTime() - now.getTime()) / 60000);
    if (mins > 0 && mins < 120) reason += `（次の予定まで${mins}分）`;
  }
  return { todo: top, reason };
}
