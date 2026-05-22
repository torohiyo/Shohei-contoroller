import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { NextResponse } from "next/server";
import { google } from "googleapis";

export const maxDuration = 30;

const WORK_START = 9 * 60;   // 9:00 in minutes
const WORK_END = 19 * 60;    // 19:00 in minutes
const MIN_SLOT = 30;
const DAY_NAMES = ["日", "月", "火", "水", "木", "金", "土"];
const JST_OFFSET = 9 * 60 * 60 * 1000;

function jst(utc: Date) {
  const d = new Date(utc.getTime() + JST_OFFSET);
  return {
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    dow: d.getUTCDay(),
    minutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
    key: `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}`,
  };
}

function fmt(min: number) {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const auth = new google.auth.OAuth2();
  auth.setCredentials({ access_token: session.accessToken as string });
  const calendar = google.calendar({ version: "v3", auth });

  const now = new Date();
  const timeMin = now.toISOString();
  const timeMax = new Date(now.getTime() + 31 * 24 * 60 * 60 * 1000).toISOString();

  try {
    const res = await calendar.events.list({
      calendarId: "primary",
      timeMin,
      timeMax,
      singleEvents: true,
      orderBy: "startTime",
      maxResults: 250,
    });
    const events = res.data.items ?? [];

    // Build busy map by date key
    const busy: Record<string, { start: number; end: number }[]> = {};
    for (const ev of events) {
      if (ev.transparency === "transparent") continue;
      const startDt = ev.start?.dateTime;
      const endDt = ev.end?.dateTime;
      if (!startDt || !endDt) continue; // all-day events skipped

      const s = jst(new Date(startDt));
      const e = jst(new Date(endDt));
      if (!busy[s.key]) busy[s.key] = [];
      busy[s.key].push({
        start: Math.max(s.minutes, WORK_START),
        end: e.key === s.key ? Math.min(e.minutes, WORK_END) : WORK_END,
      });
    }

    // Generate free slots for next 10 weekdays
    const slots: string[] = [];
    for (let i = 0; i < 31 && slots.length < 30; i++) {
      const d = jst(new Date(now.getTime() + i * 24 * 60 * 60 * 1000));
      if (d.dow === 0 || d.dow === 6) continue;

      const todayBusy = (busy[d.key] ?? []).sort((a, b) => a.start - b.start);
      const freeRanges: string[] = [];
      let cursor = WORK_START;

      for (const b of todayBusy) {
        const freeEnd = Math.min(b.start, WORK_END);
        if (freeEnd - cursor >= MIN_SLOT) {
          freeRanges.push(`${fmt(cursor)}〜${fmt(freeEnd)}`);
        }
        cursor = Math.max(cursor, b.end);
      }
      if (WORK_END - cursor >= MIN_SLOT) {
        freeRanges.push(`${fmt(cursor)}〜${fmt(WORK_END)}`);
      }

      if (freeRanges.length > 0) {
        slots.push(`${d.month}月${d.day}日 (${DAY_NAMES[d.dow]}) ${freeRanges.join(", ")}`);
      }
    }

    return NextResponse.json({ slots });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
