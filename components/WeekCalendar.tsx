"use client";

// ホーム埋め込み用の週表示タイムブロックカレンダー
// GCal予定＝薄い文脈ブロック（レーン配置で重なり解消）／タスク＝濃いベタ塗りで前面
// 空きタップ→その日時にタスク作成。タスク生成がそのままカレンダーに入る。

import { useState, useEffect, useCallback, useMemo } from "react";
import { Todo, CATEGORY_COLOR } from "@/lib/types";

const DAY_START = 6;    // 6:00
const DAY_END = 23;     // 23:00
const HOURS = DAY_END - DAY_START;
const PX_PER_HOUR = 40; // 1時間=40px（コンパクト）
const PX_PER_MIN = PX_PER_HOUR / 60;
const GRID_H = HOURS * PX_PER_HOUR;
const DOW = ["日", "月", "火", "水", "木", "金", "土"];

type Ev = { id: string; title: string; start: string; end: string; isAllDay: boolean; isTask: boolean };

function iso(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function minOf(s: string) { const d = new Date(s); return d.getHours() * 60 + d.getMinutes(); }
function yOf(min: number) { return (min - DAY_START * 60) * PX_PER_MIN; }
function fmt(s: string) { return new Date(s).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" }); }

// 重なり解消：各日イベントをレーン（列）に割り当て
function layout(evs: Ev[]) {
  const sorted = [...evs].sort((a, b) => minOf(a.start) - minOf(b.start) || minOf(b.end) - minOf(a.end));
  const laneEnd: number[] = [];
  const placed: { ev: Ev; lane: number; lanes: number }[] = [];
  // クラスタ単位でlane数を確定
  let cluster: { ev: Ev; lane: number }[] = [];
  let clusterMaxEnd = -1;
  const flush = () => {
    const lanes = cluster.reduce((m, c) => Math.max(m, c.lane + 1), 1);
    cluster.forEach((c) => placed.push({ ...c, lanes }));
    cluster = []; laneEnd.length = 0; clusterMaxEnd = -1;
  };
  for (const ev of sorted) {
    const s = minOf(ev.start), e = Math.max(minOf(ev.end), s + 15);
    if (cluster.length && s >= clusterMaxEnd) flush();
    let lane = laneEnd.findIndex((end) => end <= s);
    if (lane === -1) { lane = laneEnd.length; laneEnd.push(e); } else { laneEnd[lane] = e; }
    cluster.push({ ev, lane });
    clusterMaxEnd = Math.max(clusterMaxEnd, e);
  }
  flush();
  return placed;
}

export default function WeekCalendar({
  weekStart,
  onCreate,
  onTaskTap,
  refreshKey,
}: {
  weekStart: Date;                                 // 週の日曜
  onCreate: (dayIso: string, slotMin: number) => void;
  onTaskTap: (todo: Todo) => void;
  refreshKey?: number;
}) {
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart); d.setDate(d.getDate() + i); return d;
  }), [weekStart]);

  const [eventsByDay, setEventsByDay] = useState<Record<string, Ev[]>>({});
  const [tasksByDay, setTasksByDay] = useState<Record<string, Todo[]>>({});
  const [nowMin, setNowMin] = useState(() => new Date().getHours() * 60 + new Date().getMinutes());
  const todayIso = iso(new Date());

  useEffect(() => {
    const id = setInterval(() => setNowMin(new Date().getHours() * 60 + new Date().getMinutes()), 60000);
    return () => clearInterval(id);
  }, []);

  const load = useCallback(async () => {
    const fromIso = iso(days[0]); const toIso = iso(days[6]);
    // タスク（範囲一括）
    try {
      const res = await fetch(`/api/todos?from=${fromIso}&to=${toIso}`);
      if (res.ok) {
        const all: Todo[] = await res.json();
        const map: Record<string, Todo[]> = {};
        all.forEach((t) => { if (t.date) (map[t.date] ??= []).push(t); });
        setTasksByDay(map);
      }
    } catch { /* noop */ }
    // GCal（日ごと・並列）
    const results = await Promise.all(days.map((d) =>
      fetch(`/api/calendar?date=${iso(d)}`).then((r) => r.ok ? r.json() : { events: [] }).catch(() => ({ events: [] }))
    ));
    const emap: Record<string, Ev[]> = {};
    results.forEach((data, i) => {
      const evs: Ev[] = (data.events ?? []).map((e: { id: string; title: string; start: string; end: string; isAllDay: boolean }) => ({
        ...e, isTask: /\[task\]/i.test(e.title), title: e.title.replace(/\[task\]/gi, "").trim(),
      }));
      emap[iso(days[i])] = evs;
    });
    setEventsByDay(emap);
  }, [days]);

  useEffect(() => { load(); }, [load, refreshKey]);

  return (
    <div className="bg-white rounded-xl shadow-sm overflow-hidden">
      {/* 曜日ヘッダー */}
      <div className="flex border-b border-gray-100 sticky top-0 bg-white z-10">
        <div className="w-9 shrink-0" />
        {days.map((d) => {
          const isToday = iso(d) === todayIso;
          const isSun = d.getDay() === 0, isSat = d.getDay() === 6;
          return (
            <div key={iso(d)} className={`flex-1 text-center py-1.5 border-l border-gray-50 ${isToday ? "bg-indigo-50" : ""}`}>
              <div className={`text-[10px] font-bold ${isSun ? "text-red-400" : isSat ? "text-blue-400" : "text-gray-400"}`}>{DOW[d.getDay()]}</div>
              <div className={`text-sm font-black leading-tight ${isToday ? "text-indigo-600" : "text-gray-700"}`}>{d.getDate()}</div>
            </div>
          );
        })}
      </div>

      {/* グリッド本体 */}
      <div className="flex overflow-y-auto" style={{ maxHeight: "60vh" }}>
        {/* 時刻ガター */}
        <div className="w-9 shrink-0 relative" style={{ height: GRID_H }}>
          {Array.from({ length: HOURS + 1 }, (_, i) => (
            <span key={i} className="absolute right-1 text-[9px] text-gray-300 -translate-y-1/2" style={{ top: i * PX_PER_HOUR }}>
              {DAY_START + i}
            </span>
          ))}
        </div>

        {/* 日カラム */}
        {days.map((d) => {
          const dIso = iso(d);
          const evs = (eventsByDay[dIso] ?? []).filter((e) => !e.isAllDay);
          const laid = layout(evs);
          const tasks = tasksByDay[dIso] ?? [];
          const scheduled = tasks.filter((t) => t.scheduledAt);
          const isToday = dIso === todayIso;
          return (
            <div key={dIso} className="flex-1 relative border-l border-gray-100" style={{ height: GRID_H }}>
              {/* 時間グリッド＋タップ領域（1時間=2スロット） */}
              {Array.from({ length: HOURS * 2 }, (_, i) => (
                <button key={i} onClick={() => onCreate(dIso, DAY_START * 60 + i * 30)}
                  className={`absolute left-0 right-0 ${i % 2 === 0 ? "border-t border-gray-100" : "border-t border-gray-50"} hover:bg-indigo-50/50 active:bg-indigo-100`}
                  style={{ top: i * (PX_PER_HOUR / 2), height: PX_PER_HOUR / 2 }} />
              ))}

              {/* GCal予定（薄い文脈・レーン配置） */}
              {laid.map(({ ev, lane, lanes }) => {
                const top = Math.max(0, yOf(minOf(ev.start)));
                const h = Math.max(11, (minOf(ev.end) - minOf(ev.start)) * PX_PER_MIN);
                const w = 100 / lanes;
                return (
                  <div key={ev.id} title={ev.title}
                    className="absolute bg-gray-100 border-l-2 border-gray-300 rounded-sm px-0.5 overflow-hidden pointer-events-none"
                    style={{ top, height: h, left: `${lane * w}%`, width: `calc(${w}% - 1px)` }}>
                    <p className="text-[8px] leading-[9px] text-gray-500 font-medium truncate">{ev.title}</p>
                  </div>
                );
              })}

              {/* タスクブロック（前面・ベタ塗り） */}
              {scheduled.map((t) => {
                const top = Math.max(0, yOf(minOf(t.scheduledAt!)));
                const h = Math.max(13, (t.durationMin ?? 30) * PX_PER_MIN);
                const c = CATEGORY_COLOR[t.category];
                const done = t.status === "completed";
                return (
                  <button key={t.id} onClick={() => onTaskTap(t)}
                    className={`absolute right-0 w-[62%] text-left rounded-sm px-1 shadow-sm ring-1 ring-black/10 overflow-hidden z-[5] ${done ? "bg-emerald-500 opacity-60" : c.solid}`}
                    style={{ top, height: h }}>
                    <p className="text-[8px] leading-[10px] font-bold text-white truncate">{done ? "✓" : ""}{t.title}</p>
                  </button>
                );
              })}

              {/* 未配置の締切タスク＝赤旗マーカー */}
              {tasks.filter((t) => t.status === "pending" && t.deadline && !t.scheduledAt).map((t) => {
                const m = minOf(t.deadline!);
                if (m < DAY_START * 60 || m > DAY_END * 60) return null;
                return (
                  <button key={`dl-${t.id}`} onClick={() => onTaskTap(t)}
                    className="absolute left-0 right-0 z-[6] -translate-y-1/2 flex items-center" style={{ top: yOf(m) }}>
                    <span className="text-[8px] leading-none font-black text-white bg-red-500 rounded-sm px-0.5 truncate w-full">🚩{t.title}</span>
                  </button>
                );
              })}

              {/* 現在時刻ライン */}
              {isToday && nowMin >= DAY_START * 60 && nowMin <= DAY_END * 60 && (
                <div className="absolute left-0 right-0 z-10 pointer-events-none" style={{ top: yOf(nowMin) }}>
                  <div className="h-px bg-red-500" /><div className="w-1 h-1 rounded-full bg-red-500 -mt-0.5" />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
