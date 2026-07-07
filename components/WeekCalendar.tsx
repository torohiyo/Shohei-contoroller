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
  const [attach, setAttach] = useState<{ ev: Ev; dayIso: string } | null>(null);
  const [attachTitle, setAttachTitle] = useState("");
  const [hover, setHover] = useState<{ ev: Ev; tasks: Todo[]; x: number; y: number } | null>(null);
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

  // 付随タスクを追加（予定に紐付け・締切=予定開始）
  const addLinked = useCallback(async () => {
    if (!attach || !attachTitle.trim()) return;
    const title = attachTitle.trim();
    setAttachTitle("");
    await fetch("/api/todos", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, category: "work", priority: "high", date: attach.dayIso, deadline: attach.ev.start, linkedEventId: attach.ev.id }),
    });
    load();
  }, [attach, attachTitle, load]);

  const toggleLinked = useCallback((t: Todo) => {
    fetch(`/api/todos/${t.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: t.status === "completed" ? "pending" : "completed" }) }).then(() => load());
  }, [load]);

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

              {/* GCal予定（ダブルクリックで青＋付随タスク、ホバーで一覧） */}
              {laid.map(({ ev, lane, lanes }) => {
                const top = Math.max(0, yOf(minOf(ev.start)));
                const h = Math.max(11, (minOf(ev.end) - minOf(ev.start)) * PX_PER_MIN);
                const w = 100 / lanes;
                const linked = tasks.filter((t) => t.linkedEventId === ev.id);
                const active = linked.length > 0;
                return (
                  <div key={ev.id} title={ev.title}
                    onDoubleClick={() => setAttach({ ev, dayIso: dIso })}
                    onMouseEnter={(e) => active && setHover({ ev, tasks: linked, x: e.clientX, y: e.clientY })}
                    onMouseLeave={() => setHover(null)}
                    className={`absolute rounded-sm px-0.5 overflow-hidden cursor-pointer border-l-2 ${active ? "bg-blue-500 border-blue-700" : "bg-gray-100 border-gray-300 hover:bg-gray-200"}`}
                    style={{ top, height: h, left: `${lane * w}%`, width: `calc(${w}% - 1px)` }}>
                    <p className={`text-[8px] leading-[9px] font-medium truncate ${active ? "text-white" : "text-gray-500"}`}>
                      {active ? `●${linked.length} ` : ""}{ev.title}
                    </p>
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

      {/* ホバー：予定の付随タスク一覧 */}
      {hover && (
        <div className="fixed z-40 pointer-events-none bg-white rounded-lg shadow-xl border border-gray-200 p-2 w-56"
          style={{ left: Math.min(hover.x + 8, (typeof window !== "undefined" ? window.innerWidth : 800) - 240), top: hover.y + 8 }}>
          <p className="text-[11px] font-bold text-blue-600 truncate mb-1">📌 {hover.ev.title}</p>
          <ul className="space-y-0.5">
            {hover.tasks.map((t) => (
              <li key={t.id} className={`text-[11px] flex items-center gap-1 ${t.status === "completed" ? "text-gray-300 line-through" : "text-gray-700"}`}>
                <span>{t.status === "completed" ? "✓" : "・"}</span>{t.title}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* ダブルクリック：付随タスク編集シート */}
      {attach && (
        <div className="fixed inset-0 bg-black/30 z-40 flex items-end" onClick={() => setAttach(null)}>
          <div className="bg-white w-full max-w-5xl mx-auto rounded-t-2xl p-4 pb-8" onClick={(e) => e.stopPropagation()}>
            <p className="text-sm font-bold text-blue-600 mb-0.5">📌 {attach.ev.title}</p>
            <p className="text-[11px] text-gray-400 mb-3">{fmt(attach.ev.start)}–{fmt(attach.ev.end)} の付随タスク</p>
            <div className="space-y-1 mb-3 max-h-40 overflow-y-auto">
              {(tasksByDay[attach.dayIso] ?? []).filter((t) => t.linkedEventId === attach.ev.id).map((t) => (
                <button key={t.id} onClick={() => toggleLinked(t)} className="w-full flex items-center gap-2 text-left px-2 py-1.5 rounded-lg hover:bg-gray-50">
                  <span className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${t.status === "completed" ? "bg-emerald-500 border-emerald-500" : "border-gray-300"}`}>
                    {t.status === "completed" && <span className="text-white text-[9px]">✓</span>}
                  </span>
                  <span className={`text-sm ${t.status === "completed" ? "text-gray-400 line-through" : "text-gray-800"}`}>{t.title}</span>
                </button>
              ))}
              {(tasksByDay[attach.dayIso] ?? []).filter((t) => t.linkedEventId === attach.ev.id).length === 0 && (
                <p className="text-xs text-gray-300 px-2 py-1">まだ付随タスクはありません</p>
              )}
            </div>
            <div className="flex gap-2">
              <input autoFocus value={attachTitle} onChange={(e) => setAttachTitle(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) addLinked(); }}
                placeholder="この予定までにやること（例：資料を印刷）"
                className="flex-1 text-sm border border-gray-200 rounded-xl px-3 py-2.5 outline-none focus:border-blue-400" />
              <button onClick={addLinked} disabled={!attachTitle.trim()} className="bg-blue-600 text-white text-sm font-bold rounded-xl px-4 disabled:opacity-30">追加</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
