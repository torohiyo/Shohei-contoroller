// タスクを空き時間に自動配置するためのサーバーユーティリティ
// 発生したタスクを、その日の予定の隙間に [task] 予定として入れる

type Busy = { start: number; end: number }; // JST 分（0-1440）

function jstMinOf(iso: string): number {
  const j = new Date(new Date(iso).getTime() + 9 * 3600_000);
  return j.getUTCHours() * 60 + j.getUTCMinutes();
}

// その日のGCal予定（時刻ありのみ）を busy 区間で返す
export async function fetchBusy(token: string, dayIso: string): Promise<Busy[]> {
  const timeMin = `${dayIso}T00:00:00+09:00`;
  const timeMax = `${dayIso}T23:59:59+09:00`;
  const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}&maxResults=100`;
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json();
    const busy: Busy[] = [];
    for (const e of data.items ?? []) {
      if (!e.start?.dateTime || !e.end?.dateTime) continue; // 終日は無視
      busy.push({ start: jstMinOf(e.start.dateTime), end: jstMinOf(e.end.dateTime) });
    }
    return busy.sort((a, b) => a.start - b.start);
  } catch {
    return [];
  }
}

// 空きスロットの開始分を返す（見つからなければ null）
export function findFreeSlot(
  busy: Busy[],
  durationMin: number,
  notBeforeMin: number,
  workStart = 9 * 60,
  workEnd = 21 * 60,
): number | null {
  const step = 15;
  let s = Math.max(workStart, Math.ceil(notBeforeMin / step) * step);
  while (s + durationMin <= workEnd) {
    const e = s + durationMin;
    const clash = busy.find((b) => s < b.end && e > b.start);
    if (!clash) return s;
    s = Math.max(s + step, Math.ceil(clash.end / step) * step); // 衝突予定の直後へジャンプ
  }
  return null;
}

export function minToIso(dayIso: string, min: number): string {
  const h = Math.floor(min / 60), m = min % 60;
  return `${dayIso}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+09:00`;
}

// [task] 予定をGCalに作成し、イベントIDを返す
export async function createTaskEvent(token: string, title: string, startIso: string, endIso: string): Promise<string | null> {
  try {
    const res = await fetch("https://www.googleapis.com/calendar/v3/calendars/primary/events", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        summary: `[task] ${title}`,
        start: { dateTime: new Date(startIso).toISOString(), timeZone: "Asia/Tokyo" },
        end: { dateTime: new Date(endIso).toISOString(), timeZone: "Asia/Tokyo" },
      }),
    });
    const data = await res.json();
    return data.id ?? null;
  } catch {
    return null;
  }
}
