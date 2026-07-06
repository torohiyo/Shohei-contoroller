"use client";

// タイムブロッキング画面：予定を入れる感覚でタスクを時間に"置く"
// トレイのタスクをタップ → 空き時間をタップで配置。GCalにも同時登録。

import { useState, useEffect, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useTodos } from "@/lib/useTodos";
import { useCalendar } from "@/lib/useCalendar";
import { Todo, CATEGORY_COLOR } from "@/lib/types";

const DAY_START = 7;   // 7:00
const DAY_END = 23;    // 23:00
const PX_PER_MIN = 1;  // 1分=1px → 960px
const TOTAL_MIN = (DAY_END - DAY_START) * 60;
const SLOT_MIN = 30;
const SLOTS = TOTAL_MIN / SLOT_MIN;

function toIsoDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function minToY(min: number) { return (min - DAY_START * 60) * PX_PER_MIN; }
function isoToMin(iso: string) {
  const d = new Date(iso);
  return d.getHours() * 60 + d.getMinutes();
}
function slotToIso(isoDate: string, slot: number): string {
  const min = DAY_START * 60 + slot * SLOT_MIN;
  const h = Math.floor(min / 60); const m = min % 60;
  return `${isoDate}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+09:00`;
}
function fmtHM(iso: string) {
  return new Date(iso).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
}

export default function CalendarPage() {
  const router = useRouter();
  const { data: session, status } = useSession();
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const isoDate = toIsoDate(selectedDate);
  const isToday = isoDate === toIsoDate(new Date());

  const { todos, refresh, toggleTodo, updateTodo } = useTodos(isoDate);
  const { events, loading: calLoading, refresh: refreshCalendar } = useCalendar(isoDate);

  const [selecting, setSelecting] = useState<Todo | null>(null);   // 配置モード中のタスク
  const [sheet, setSheet] = useState<Todo | null>(null);           // ブロック操作シート
  const [quickSlot, setQuickSlot] = useState<number | null>(null); // 空きスロット新規作成（-1=期限タスク追加）
  const [quickTitle, setQuickTitle] = useState("");
  const [quickDur, setQuickDur] = useState(30);
  const [quickDeadlineSlot, setQuickDeadlineSlot] = useState(22); // 18:00 相当 (7:00+22*30min)
  const [nowMin, setNowMin] = useState(() => new Date().getHours() * 60 + new Date().getMinutes());

  useEffect(() => {
    const id = setInterval(() => setNowMin(new Date().getHours() * 60 + new Date().getMinutes()), 60000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (status === "unauthenticated") router.push("/");
  }, [status, router]);

  const pending = todos.filter((t) => t.status === "pending");
  const tray = pending.filter((t) => !t.scheduledAt);
  const scheduled = todos.filter((t) => t.scheduledAt);
  // 締切のあるタスク（期限予定）
  const deadlineTasks = useMemo(
    () => pending.filter((t) => t.deadline).sort((a, b) => a.deadline!.localeCompare(b.deadline!)),
    [pending]
  );
  const deadlineMarkers = deadlineTasks;
  const unplacedDeadlines = deadlineTasks.filter((t) => !t.scheduledAt);
  const timedEvents = useMemo(() => events.filter((e) => !e.isAllDay), [events]);
  const allDayEvents = useMemo(() => events.filter((e) => e.isAllDay), [events]);

  // GCalイベント作成/更新/削除を伴うタスク配置
  const placeTodo = useCallback(async (todo: Todo, slot: number) => {
    const startIso = slotToIso(isoDate, slot);
    const dur = todo.durationMin ?? 30;
    const endIso = new Date(new Date(startIso).getTime() + dur * 60000).toISOString();
    updateTodo(todo.id, { scheduledAt: startIso } as Partial<Todo>);
    setSelecting(null);
    if (todo.gcalEventId) {
      fetch(`/api/calendar/events/${todo.gcalEventId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: todo.title, category: todo.category, start: startIso, end: endIso }),
      }).then(() => refreshCalendar()).catch(() => {});
    } else {
      fetch("/api/calendar/create-event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: todo.title, category: todo.category, note: todo.note, start: startIso, end: endIso }),
      }).then((r) => r.json()).then((d) => {
        if (d.id) {
          fetch(`/api/todos/${todo.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ gcalEventId: d.id }),
          }).then(() => refresh()).catch(() => {});
          refreshCalendar();
        }
      }).catch(() => {});
    }
  }, [isoDate, updateTodo, refresh, refreshCalendar]);

  const unschedule = useCallback((todo: Todo) => {
    updateTodo(todo.id, { scheduledAt: null } as unknown as Partial<Todo>);
    setSheet(null);
    if (todo.gcalEventId) {
      fetch(`/api/calendar/events/${todo.gcalEventId}`, { method: "DELETE" })
        .then(() => {
          fetch(`/api/todos/${todo.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ gcalEventId: null }),
          }).then(() => refresh());
          refreshCalendar();
        }).catch(() => {});
    }
  }, [updateTodo, refresh, refreshCalendar]);

  const cycleDuration = useCallback((todo: Todo) => {
    const next = todo.durationMin === 30 ? 60 : todo.durationMin === 60 ? 90 : 30;
    updateTodo(todo.id, { durationMin: next } as Partial<Todo>);
    setSheet((s) => (s && s.id === todo.id ? { ...s, durationMin: next } : s));
    if (todo.gcalEventId && todo.scheduledAt) {
      const endIso = new Date(new Date(todo.scheduledAt).getTime() + next * 60000).toISOString();
      fetch(`/api/calendar/events/${todo.gcalEventId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: todo.title, category: todo.category, start: todo.scheduledAt, end: endIso }),
      }).then(() => refreshCalendar()).catch(() => {});
    }
  }, [updateTodo, refreshCalendar]);

  // 期限タスク追加（timeline に置かず、締切だけ設定 → 期限予定欄＋赤旗に出る）
  const addDeadlineTask = useCallback(async () => {
    if (!quickTitle.trim()) return;
    const min = DAY_START * 60 + quickDeadlineSlot * SLOT_MIN;
    const h = Math.floor(min / 60); const m = min % 60;
    const deadlineIso = `${isoDate}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+09:00`;
    setQuickSlot(null); setQuickTitle("");
    await fetch("/api/todos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: quickTitle.trim(), category: "work", priority: "high", date: isoDate, deadline: deadlineIso }),
    });
    refresh();
  }, [quickTitle, quickDeadlineSlot, isoDate, refresh]);

  const quickCreate = useCallback(async () => {
    if (quickSlot === null || quickSlot < 0 || !quickTitle.trim()) return;
    const startIso = slotToIso(isoDate, quickSlot);
    const endIso = new Date(new Date(startIso).getTime() + quickDur * 60000).toISOString();
    const res = await fetch("/api/todos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: quickTitle.trim(), category: "work", priority: "medium", date: isoDate, scheduledAt: startIso, durationMin: quickDur }),
    });
    setQuickSlot(null); setQuickTitle("");
    if (res.ok) {
      const todo: Todo = await res.json();
      fetch("/api/calendar/create-event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: todo.title, category: "work", start: startIso, end: endIso }),
      }).then((r) => r.json()).then((d) => {
        if (d.id) fetch(`/api/todos/${todo.id}`, {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ gcalEventId: d.id }),
        }).then(() => refresh());
        refreshCalendar();
      }).catch(() => {});
      refresh();
    }
  }, [quickSlot, quickTitle, quickDur, isoDate, refresh, refreshCalendar]);

  if (status === "loading" || !session) {
    return <div className="min-h-screen flex items-center justify-center text-gray-400">読み込み中...</div>;
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-32">
      <header className="bg-white border-b border-gray-100 sticky top-0 z-20">
        <div className="max-w-3xl mx-auto px-4 py-2.5 flex items-center gap-3">
          <button onClick={() => router.push("/")} className="text-gray-400 hover:text-gray-600">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <h1 className="text-sm font-bold text-gray-800">タイムブロック</h1>
          <div className="flex items-center gap-1 ml-auto">
            <button onClick={() => setSelectedDate((d) => new Date(d.getTime() - 86400000))} className="w-7 h-7 rounded-lg text-gray-400 hover:bg-gray-50 flex items-center justify-center">‹</button>
            <button onClick={() => setSelectedDate(new Date())} className={`text-xs px-2.5 py-1 rounded-lg border ${isToday ? "border-indigo-300 bg-indigo-50 text-indigo-600 font-bold" : "border-gray-200 text-gray-500"}`}>
              {selectedDate.toLocaleDateString("ja-JP", { month: "numeric", day: "numeric", weekday: "short" })}
            </button>
            <button onClick={() => setSelectedDate((d) => new Date(d.getTime() + 86400000))} className="w-7 h-7 rounded-lg text-gray-400 hover:bg-gray-50 flex items-center justify-center">›</button>
          </div>
        </div>

        {/* 未配置トレイ */}
        <div className="max-w-3xl mx-auto px-4 pb-2.5">
          {selecting ? (
            <div className="flex items-center gap-2 bg-indigo-50 border border-indigo-200 rounded-xl px-3 py-2">
              <span className="text-xs text-indigo-700 font-bold flex-1 truncate">📍「{selecting.title}」— 置きたい時間をタップ</span>
              <button onClick={() => setSelecting(null)} className="text-xs text-indigo-400 shrink-0">キャンセル</button>
            </div>
          ) : tray.length > 0 ? (
            <div className="flex gap-1.5 overflow-x-auto pb-0.5">
              <span className="text-[10px] text-gray-400 shrink-0 self-center font-bold">未配置 {tray.length}</span>
              {tray.map((t) => {
                const c = CATEGORY_COLOR[t.category];
                return (
                  <button key={t.id} onClick={() => setSelecting(t)}
                    className={`shrink-0 text-xs px-2.5 py-1.5 rounded-lg text-white font-bold shadow-sm max-w-[190px] truncate ${c.solid}`}>
                    {t.title}{t.deadline ? ` 🚩${fmtHM(t.deadline)}` : ""}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-[10px] text-gray-300">未配置タスクなし — 空き時間をタップすると新規作成</p>
          )}
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-4">
        {/* ⏰ タスク期限予定：締切があるタスクを一望し、UIが「いつやる？」と迫る */}
        {deadlineTasks.length > 0 && (
          <div className="mb-4 rounded-xl overflow-hidden shadow-md">
            <div className="bg-red-600 px-3 py-2 flex items-center gap-2">
              <span className="text-sm font-black text-white">⏰ タスク期限予定</span>
              <span className="text-[11px] font-bold text-red-100">締切 {deadlineTasks.length}件</span>
              {unplacedDeadlines.length > 0 && (
                <span className="ml-auto text-[11px] font-black text-white bg-red-800/60 rounded-full px-2 py-0.5">
                  未確保 {unplacedDeadlines.length}件 — いつやる？
                </span>
              )}
            </div>
            <div className="bg-white divide-y divide-gray-100">
              {deadlineTasks.map((t) => {
                const c = CATEGORY_COLOR[t.category];
                const placed = !!t.scheduledAt;
                const overdue = new Date(t.deadline!) < new Date();
                return (
                  <div key={t.id} className="flex items-center gap-2 px-3 py-2">
                    <span className={`text-xs font-black tabular-nums shrink-0 ${overdue ? "text-red-600" : "text-gray-700"}`}>
                      {overdue ? "超過" : fmtHM(t.deadline!)}
                    </span>
                    <span className={`w-2 h-2 rounded-full shrink-0 ${c.dot}`} />
                    <span className="text-sm font-bold text-gray-800 flex-1 truncate">{t.title}</span>
                    {placed ? (
                      <span className="text-[11px] font-bold text-emerald-600 shrink-0">✓ {fmtHM(t.scheduledAt!)}に確保</span>
                    ) : (
                      <button onClick={() => setSelecting(t)}
                        className="text-[11px] font-black text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg px-2.5 py-1 shrink-0">
                        ⏱ いつやる？
                      </button>
                    )}
                  </div>
                );
              })}
              <button onClick={() => { setQuickTitle(""); setQuickSlot(-1); }}
                className="w-full text-left px-3 py-2 text-[11px] font-bold text-indigo-600 hover:bg-indigo-50">
                ＋ この日までにやるタスクを追加
              </button>
            </div>
          </div>
        )}

        {allDayEvents.length > 0 && (
          <div className="flex gap-1.5 mb-2 flex-wrap">
            {allDayEvents.map((e) => (
              <span key={e.id} className="text-[10px] bg-gray-100 text-gray-500 rounded px-2 py-0.5">終日: {e.title}</span>
            ))}
          </div>
        )}

        <div className="bg-white rounded-xl shadow-sm overflow-hidden flex">
          {/* 時刻ガター */}
          <div className="w-12 shrink-0 relative border-r border-gray-100" style={{ height: TOTAL_MIN * PX_PER_MIN }}>
            {Array.from({ length: DAY_END - DAY_START + 1 }, (_, i) => (
              <span key={i} className="absolute right-1.5 text-[10px] text-gray-300 -translate-y-1/2" style={{ top: i * 60 * PX_PER_MIN }}>
                {DAY_START + i}:00
              </span>
            ))}
          </div>

          {/* キャンバス */}
          <div className="flex-1 relative" style={{ height: TOTAL_MIN * PX_PER_MIN }}>
            {/* 30分グリッド線＋タップ領域 */}
            {Array.from({ length: SLOTS }, (_, i) => (
              <button
                key={i}
                onClick={() => (selecting ? placeTodo(selecting, i) : setQuickSlot(i))}
                className={`absolute left-0 right-0 border-t ${i % 2 === 0 ? "border-gray-100" : "border-gray-50"} ${selecting ? "hover:bg-indigo-50/70 active:bg-indigo-100" : "hover:bg-gray-50/60"} transition-colors`}
                style={{ top: i * SLOT_MIN * PX_PER_MIN, height: SLOT_MIN * PX_PER_MIN }}
              />
            ))}

            {/* GCal予定（左レーン・読み取り専用） */}
            {!calLoading && timedEvents.map((e) => {
              const top = Math.max(0, minToY(isoToMin(e.start)));
              const h = Math.max(18, (isoToMin(e.end) - isoToMin(e.start)) * PX_PER_MIN);
              return (
                <div key={e.id} className="absolute left-1 w-[46%] bg-gray-100/90 border-l-4 border-gray-300 rounded-r-md px-2 py-0.5 pointer-events-none overflow-hidden" style={{ top, height: h }}>
                  <p className="text-[10px] font-bold text-gray-500 truncate">{e.title}</p>
                  <p className="text-[9px] text-gray-400">{fmtHM(e.start)}–{fmtHM(e.end)}</p>
                </div>
              );
            })}

            {/* タスクブロック（右レーン・ベタ塗りで主張） */}
            {scheduled.map((t) => {
              const top = Math.max(0, minToY(isoToMin(t.scheduledAt!)));
              const h = Math.max(26, (t.durationMin ?? 30) * PX_PER_MIN);
              const c = CATEGORY_COLOR[t.category];
              const done = t.status === "completed";
              return (
                <button key={t.id} onClick={() => setSheet(t)}
                  className={`absolute right-1 w-[48%] text-left rounded-lg px-2 py-1 shadow-md overflow-hidden ring-1 ring-black/5 ${done ? "bg-emerald-500 opacity-50" : c.solid}`}
                  style={{ top, height: h }}>
                  <p className={`text-[11px] font-extrabold truncate text-white ${done ? "line-through" : ""}`}>{done ? "✓ " : ""}{t.title}</p>
                  {h >= 42 && <p className="text-[9px] text-white/80 font-semibold">{fmtHM(t.scheduledAt!)} · {t.durationMin ?? 30}分</p>}
                </button>
              );
            })}

            {/* タスク期限マーカー（未配置の締切タスクを期限時刻に赤旗表示） */}
            {deadlineMarkers.map((t) => {
              const min = isoToMin(t.deadline!);
              if (min < DAY_START * 60 || min > DAY_END * 60) return null;
              return (
                <button key={`dl-${t.id}`} onClick={() => setSelecting(t)}
                  className="absolute right-1 z-[5] flex items-center gap-1 -translate-y-1/2 group"
                  style={{ top: minToY(min) }}>
                  <span className="text-[10px] font-black text-red-600 bg-red-50 border border-red-300 rounded px-1.5 py-0.5 shadow-sm whitespace-nowrap">
                    🚩 {fmtHM(t.deadline!)} 〆 {t.title}
                  </span>
                </button>
              );
            })}

            {/* 現在時刻ライン */}
            {isToday && nowMin >= DAY_START * 60 && nowMin <= DAY_END * 60 && (
              <div className="absolute left-0 right-0 pointer-events-none z-10" style={{ top: minToY(nowMin) }}>
                <div className="h-px bg-red-400" />
                <div className="w-1.5 h-1.5 rounded-full bg-red-400 -mt-1" />
              </div>
            )}
          </div>
        </div>
        <p className="text-[10px] text-gray-300 mt-2">左＝Googleカレンダーの予定／右＝タスクブロック。配置するとGCalにも登録されます</p>
      </main>

      {/* ブロック操作シート */}
      {sheet && (
        <div className="fixed inset-0 bg-black/30 z-30 flex items-end" onClick={() => setSheet(null)}>
          <div className="bg-white w-full max-w-3xl mx-auto rounded-t-2xl p-4 pb-8" onClick={(e) => e.stopPropagation()}>
            <p className="text-sm font-bold text-gray-800 mb-0.5">{sheet.title}</p>
            <p className="text-xs text-gray-400 mb-3">{fmtHM(sheet.scheduledAt!)}〜 · {sheet.durationMin ?? 30}分{sheet.deadline ? ` · 〆切 ${fmtHM(sheet.deadline)}` : ""}</p>
            <div className="grid grid-cols-4 gap-2">
              <button onClick={() => { toggleTodo(sheet.id); setSheet(null); }} className="bg-emerald-500 text-white rounded-xl py-2.5 text-xs font-bold">
                {sheet.status === "completed" ? "戻す" : "✓ 完了"}
              </button>
              <button onClick={() => cycleDuration(sheet)} className="bg-gray-100 text-gray-600 rounded-xl py-2.5 text-xs font-bold">
                {sheet.durationMin ?? 30}分 → {(sheet.durationMin ?? 30) === 30 ? 60 : (sheet.durationMin ?? 30) === 60 ? 90 : 30}分
              </button>
              <button onClick={() => { setSelecting(sheet); setSheet(null); }} className="bg-gray-100 text-gray-600 rounded-xl py-2.5 text-xs font-bold">
                時間変更
              </button>
              <button onClick={() => unschedule(sheet)} className="bg-gray-100 text-gray-600 rounded-xl py-2.5 text-xs font-bold">
                外す
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 空きスロット新規作成 / 期限タスク追加シート */}
      {quickSlot !== null && (
        <div className="fixed inset-0 bg-black/30 z-30 flex items-end" onClick={() => setQuickSlot(null)}>
          <div className="bg-white w-full max-w-3xl mx-auto rounded-t-2xl p-4 pb-8" onClick={(e) => e.stopPropagation()}>
            {quickSlot === -1 ? (
              <>
                <p className="text-xs text-gray-500 font-bold mb-2">⏰ この日までにやるタスク（締切を設定）</p>
                <div className="flex gap-2">
                  <input
                    autoFocus
                    value={quickTitle}
                    onChange={(e) => setQuickTitle(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) addDeadlineTask(); }}
                    placeholder="やること（例：提案書を仕上げる）"
                    className="flex-1 text-sm border border-gray-200 rounded-xl px-3 py-2.5 outline-none focus:border-red-400"
                  />
                  <select value={quickDeadlineSlot} onChange={(e) => setQuickDeadlineSlot(Number(e.target.value))} className="text-sm border border-gray-200 rounded-xl px-2">
                    {Array.from({ length: SLOTS + 1 }, (_, i) => {
                      const min = DAY_START * 60 + i * SLOT_MIN;
                      return <option key={i} value={i}>{String(Math.floor(min / 60)).padStart(2, "0")}:{min % 60 === 0 ? "00" : "30"} 〆</option>;
                    })}
                  </select>
                  <button onClick={addDeadlineTask} disabled={!quickTitle.trim()} className="bg-red-600 text-white text-sm font-bold rounded-xl px-4 disabled:opacity-30">締切追加</button>
                </div>
                <p className="text-[10px] text-gray-400 mt-2">締切だけ設定します。あとで「いつやる？」でタイムラインに時間を確保できます。</p>
              </>
            ) : (
              <>
                <p className="text-xs text-gray-400 mb-2">{fmtHM(slotToIso(isoDate, quickSlot))} に新しいタスクを置く</p>
                <div className="flex gap-2">
                  <input
                    autoFocus
                    value={quickTitle}
                    onChange={(e) => setQuickTitle(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) quickCreate(); }}
                    placeholder="タスク名"
                    className="flex-1 text-sm border border-gray-200 rounded-xl px-3 py-2.5 outline-none focus:border-indigo-400"
                  />
                  <select value={quickDur} onChange={(e) => setQuickDur(Number(e.target.value))} className="text-sm border border-gray-200 rounded-xl px-2">
                    <option value={30}>30分</option>
                    <option value={60}>60分</option>
                    <option value={90}>90分</option>
                  </select>
                  <button onClick={quickCreate} disabled={!quickTitle.trim()} className="bg-indigo-500 text-white text-sm font-bold rounded-xl px-4 disabled:opacity-30">追加</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
