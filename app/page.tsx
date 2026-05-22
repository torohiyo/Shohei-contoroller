"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { useSession, signIn, signOut } from "next-auth/react";
import { useTodos } from "@/lib/useTodos";
import { useCalendar } from "@/lib/useCalendar";
import { useRecurringTasks } from "@/lib/useRecurringTasks";
import { Category, Priority } from "@/lib/types";
import { Project } from "@/lib/projectTypes";
import TodoItem from "@/components/TodoItem";
import AddTodoModal from "@/components/AddTodoModal";
import ShoppingList from "@/components/ShoppingList";
import { buildDeadlineISO } from "@/lib/deadline";


const DAY_SHORT = ["日", "月", "火", "水", "木", "金", "土"];

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
}

function toDateKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function toIsoDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function getWeekStart(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day));
  d.setHours(0, 0, 0, 0);
  return d;
}

function dateLabel(date: Date) {
  return date.toLocaleDateString("ja-JP", { month: "long", day: "numeric", weekday: "short" });
}

export default function Home() {
  const router = useRouter();
  const { data: session, status } = useSession();

  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [weekStart, setWeekStart] = useState(() => getWeekStart(new Date()));

  const dateKey = toDateKey(selectedDate);
  const isoDate = toIsoDate(selectedDate);
  const todayKey = toDateKey(new Date());
  const isViewingToday = dateKey === todayKey;

  const { todos, addTodo, toggleTodo, deleteTodo, syncFromCalendar, relinkTodoToCalEvent, relinkTodoByIdToCalEvent, updateTodo, completionRate, overdueCount } = useTodos(dateKey);
  const { events, taskEvents, loading: calLoading, refresh: refreshCalendar } = useCalendar(isoDate);
  const { addRecurring, getTodayPending, markGenerated } = useRecurringTasks();
  const [showModal, setShowModal] = useState(false);
  const [, setTick] = useState(0);
  const [notifState, setNotifState] = useState<"enabled" | "disabled">("disabled");
  const [projects, setProjects] = useState<Project[]>([]);
  const [wbsProjectMap, setWbsProjectMap] = useState<Record<string, string>>({});
  const gcSyncedRef = useRef(new Set<string>());

  const checkNotifState = useCallback(async () => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      setNotifState(sub ? "enabled" : "disabled");
    } catch { /* サポート外ブラウザは無視 */ }
  }, []);

  const toggleNotification = useCallback(async () => {
    if (!("serviceWorker" in navigator)) return;
    const reg = await navigator.serviceWorker.ready;
    if (notifState === "enabled") {
      const sub = await reg.pushManager.getSubscription();
      await sub?.unsubscribe();
      await fetch("/api/push/subscribe", { method: "DELETE" });
      setNotifState("disabled");
    } else {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!),
      });
      await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sub),
      });
      setNotifState("enabled");
    }
  }, [notifState]);

  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 60000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").then(() => checkNotifState());
  }, [checkNotifState]);

  useEffect(() => {
    fetch("/api/projects")
      .then((r) => r.json())
      .then((data) => { if (Array.isArray(data)) setProjects(data); })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch("/api/projects/today-tasks")
      .then((r) => r.json())
      .then((data: Array<{ id: string; project_id: string }>) => {
        if (!Array.isArray(data)) return;
        const map: Record<string, string> = {};
        data.forEach((t) => { map[`proj-${t.id}`] = t.project_id; });
        setWbsProjectMap(map);
      })
      .catch(() => {});
  }, []);


  // 定期タスクの自動追加（今日表示時のみ）
  useEffect(() => {
    if (!isViewingToday) return;
    const pending = getTodayPending();
    if (pending.length === 0) return;
    pending.forEach((rt) => {
      const deadline = rt.deadlineTimeSlot !== undefined
        ? buildDeadlineISO(new Date(), rt.deadlineTimeSlot)
        : undefined;
      addTodo({ title: rt.title, category: rt.category, priority: rt.priority, deadline, note: rt.note });
    });
    markGenerated(pending.map((t) => t.id));
  }, [isViewingToday, getTodayPending, markGenerated, addTodo]);

  useEffect(() => {
    if (!isViewingToday || calLoading || taskEvents.length === 0) return;
    syncFromCalendar(
      taskEvents.map((e) => ({ id: e.id, title: e.cleanTitle, deadline: e.end }))
    );
  }, [isViewingToday, calLoading, taskEvents, syncFromCalendar]);

  // GCに未登録のタスクを自動同期（カレンダー初回ロード完了後に実行してレースコンディション回避）
  useEffect(() => {
    if (!isViewingToday || todos.length === 0 || calLoading) return;
    const unlinked = todos.filter(
      (t) => t.status === "pending" && !t.id.startsWith("cal-") && !gcSyncedRef.current.has(t.id)
    );
    if (unlinked.length === 0) return;
    unlinked.forEach((todo) => {
      gcSyncedRef.current.add(todo.id);
      fetch("/api/calendar/create-event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: todo.title, deadline: todo.deadline, note: todo.note, category: todo.category }),
      })
        .then((r) => r.json())
        .then((d) => {
          if (d.id) {
            relinkTodoByIdToCalEvent(todo.id, d.id);
            gcSyncedRef.current.delete(todo.id);
            gcSyncedRef.current.add(`cal-${d.id}`);
          }
        })
        .catch(() => gcSyncedRef.current.delete(todo.id));
    });
  }, [isViewingToday, todos, calLoading, relinkTodoByIdToCalEvent]);

  // タスク編集時にGCも同期更新
  const handleUpdateTodo = useCallback(
    (id: string, updates: Partial<{ title: string; deadline: string }>) => {
      updateTodo(id, updates);
      if (!id.startsWith("cal-")) return;
      const gcEventId = id.slice(4); // "cal-" を除いたGCイベントID
      const todo = todos.find((t) => t.id === id);
      if (!todo) return;
      fetch(`/api/calendar/events/${gcEventId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: updates.title ?? todo.title,
          deadline: updates.deadline ?? todo.deadline,
          note: todo.note,
          category: todo.category,
        }),
      }).then(() => refreshCalendar()).catch(() => {});
    },
    [todos, updateTodo, refreshCalendar]
  );

  useEffect(() => {
    if (overdueCount === 0) return;
    if (!("Notification" in window)) return;
    if (Notification.permission === "granted") {
      new Notification("期限切れのタスクがあります", {
        body: `${overdueCount}件のタスクが期限を過ぎています`,
      });
    } else if (Notification.permission !== "denied") {
      Notification.requestPermission();
    }
  }, [overdueCount]);


  const enriched = todos.map((t) =>
    !t.project_id && wbsProjectMap[t.id] ? { ...t, project_id: wbsProjectMap[t.id] } : t
  );
  const pending = enriched.filter((t) => t.status === "pending");
  const completed = enriched.filter((t) => t.status === "completed");
  const healthPct = Math.round(completionRate * 100);
  const healthColor = healthPct >= 70 ? "bg-emerald-400" : healthPct >= 40 ? "bg-amber-400" : "bg-red-400";

  if (status === "loading") {
    return <div className="min-h-screen flex items-center justify-center text-gray-400">読み込み中...</div>;
  }

  if (!session) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-6 bg-gray-50">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-gray-900 mb-2">Shohei Controller</h1>
          <p className="text-gray-400 text-sm">Googleでログインして今日のタスクを管理する</p>
        </div>
        <button
          onClick={() => signIn("google")}
          className="flex items-center gap-3 bg-white border border-gray-200 rounded-xl px-6 py-3.5 text-sm font-semibold text-gray-700 shadow-sm hover:bg-gray-50 transition-colors"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24">
            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
          </svg>
          Googleでログイン
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-100 sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-4">
          {/* ロゴ行 */}
          <div className="flex items-center justify-between py-3 border-b border-gray-50">
            <button onClick={() => router.push("/")} className="block">
              <img src="/logo.png" alt="Shohei's Controller" className="h-12 w-auto" />
            </button>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <p className="text-xs text-gray-400">体力</p>
                <div className="flex items-center gap-1.5">
                  <div className="w-20 h-2 bg-gray-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-700 ${healthColor}`}
                      style={{ width: `${healthPct}%` }}
                    />
                  </div>
                  <span className="text-xs font-bold text-gray-500">{healthPct}%</span>
                </div>
              </div>
              <button onClick={() => signOut()} className="text-xs text-gray-400 hover:text-gray-600 transition-colors">
                ログアウト
              </button>
            </div>
          </div>
          {/* ナビ行 */}
          <div className="flex items-center gap-2 py-1.5 overflow-x-auto">
            <span className="text-xs text-gray-400 shrink-0 mr-1">{dateLabel(selectedDate)}</span>
            <div className="w-px h-3 bg-gray-200 shrink-0" />
            <button onClick={() => router.push("/projects")} className="text-xs text-gray-500 hover:text-indigo-600 border border-gray-200 hover:border-indigo-300 rounded-lg px-2.5 py-1 transition-colors shrink-0">
              PJ
            </button>
            <button onClick={() => router.push("/mail")} className="text-xs text-gray-500 hover:text-indigo-600 border border-gray-200 hover:border-indigo-300 rounded-lg px-2.5 py-1 transition-colors shrink-0">
              メール
            </button>
            <button onClick={toggleNotification}
              title={notifState === "enabled" ? "通知オン（クリックでオフ）" : "通知をオンにする"}
              className={`w-7 h-7 flex items-center justify-center rounded-lg border transition-colors shrink-0 ${notifState === "enabled" ? "border-indigo-300 bg-indigo-50 text-indigo-500" : "border-gray-200 text-gray-400 hover:text-indigo-500 hover:border-indigo-300"}`}>
              <svg className="w-3.5 h-3.5" fill={notifState === "enabled" ? "currentColor" : "none"} viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
              </svg>
            </button>
            <button onClick={() => router.push("/schedule")} className="text-xs text-gray-500 hover:text-indigo-600 border border-gray-200 hover:border-indigo-300 rounded-lg px-2.5 py-1 transition-colors shrink-0">
              空き時間
            </button>
            <button onClick={() => router.push("/manage")} className="text-xs text-gray-500 hover:text-indigo-600 border border-gray-200 hover:border-indigo-300 rounded-lg px-2.5 py-1 transition-colors shrink-0">
              サジェスト管理
            </button>
            <button onClick={() => router.push("/research")} className="text-xs text-gray-500 hover:text-indigo-600 border border-gray-200 hover:border-indigo-300 rounded-lg px-2.5 py-1 transition-colors shrink-0">
              リサーチ
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-5">
        {/* 週ストリップ */}
        <div className="bg-white rounded-xl shadow-sm p-2 mb-5 flex items-center gap-1">
          <button
            onClick={() => setWeekStart((d) => addDays(d, -7))}
            className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-50 transition-colors shrink-0"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1 grid grid-cols-7 gap-0.5">
            {Array.from({ length: 7 }, (_, i) => {
              const day = addDays(weekStart, i);
              const dKey = toDateKey(day);
              const isSelected = dKey === dateKey;
              const isTodayDay = dKey === todayKey;
              return (
                <button
                  key={i}
                  onClick={() => setSelectedDate(new Date(day))}
                  className={`flex flex-col items-center py-1.5 rounded-lg transition-colors ${
                    isSelected
                      ? "bg-indigo-500 text-white"
                      : isTodayDay
                      ? "bg-indigo-50 text-indigo-600"
                      : "hover:bg-gray-50 text-gray-600"
                  }`}
                >
                  <span className="text-xs leading-none mb-1 opacity-70">{DAY_SHORT[day.getDay()]}</span>
                  <span className="text-sm font-bold leading-none">{day.getDate()}</span>
                </button>
              );
            })}
          </div>
          <button
            onClick={() => setWeekStart((d) => addDays(d, 7))}
            className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-50 transition-colors shrink-0"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>

        <div className="flex gap-5 items-start">

          {/* 左: カレンダー + タスク */}
          <div className="flex-1 min-w-0 space-y-5">
            <section>
              <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">
                {isViewingToday ? "今日の予定" : `${dateLabel(selectedDate)}の予定`}
              </h2>
              <div className="bg-white rounded-xl shadow-sm overflow-hidden">
                {calLoading ? (
                  <p className="text-sm text-gray-400 px-4 py-3">読み込み中...</p>
                ) : events.length === 0 ? (
                  <p className="text-sm text-gray-400 px-4 py-3">予定はありません</p>
                ) : (
                  events.map((ev, i) => (
                    <div key={ev.id} className={`flex items-center gap-3 px-4 py-3 ${i > 0 ? "border-t border-gray-50" : ""}`}>
                      <div className="w-1 h-8 bg-indigo-400 rounded-full shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-gray-800 truncate">{ev.title}</p>
                        <p className="text-xs text-gray-400">
                          {ev.isAllDay ? "終日" : `${formatTime(ev.start)} – ${formatTime(ev.end)}`}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section>
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-wide">
                  {isViewingToday ? "今日のタスク" : `${dateLabel(selectedDate)}のタスク`}
                  {overdueCount > 0 && <span className="ml-1.5 text-red-500">{overdueCount}件期限切れ</span>}
                </h2>
                <button
                  onClick={() => setShowModal(true)}
                  className="w-7 h-7 bg-indigo-500 rounded-full flex items-center justify-center shadow-md shadow-indigo-200"
                >
                  <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                  </svg>
                </button>
              </div>

              <div className="space-y-2">
                {pending.map((todo) => (
                  <TodoItem key={todo.id} todo={todo} onToggle={toggleTodo} onDelete={deleteTodo} onUpdate={handleUpdateTodo} projects={projects} />
                ))}
                {completed.length > 0 && (
                  <div className="space-y-2 pt-2">
                    <p className="text-xs text-gray-400 px-1">完了 {completed.length}件</p>
                    {completed.map((todo) => (
                      <TodoItem key={todo.id} todo={todo} onToggle={toggleTodo} onDelete={deleteTodo} onUpdate={handleUpdateTodo} projects={projects} />
                    ))}
                  </div>
                )}
                {todos.length === 0 && (
                  <div className="flex items-center justify-center py-12 text-gray-400">
                    <p className="text-sm">タスクを追加してください</p>
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* 右: 買い物リスト */}
          <div className="w-56 shrink-0">
            <ShoppingList />
          </div>
        </div>
      </main>

      {showModal && (
        <AddTodoModal
          projects={projects}
          onAdd={(p) => {
            if (p.recurring) {
              addRecurring({
                title: p.title,
                category: p.category as Category,
                priority: p.priority as Priority,
                recurring: p.recurring.type,
                weekDays: p.recurring.weekDays,
                monthDay: p.recurring.monthDay,
                deadlineTimeSlot: p.recurring.deadlineTimeSlot,
                note: p.note,
              });
            }
            const deadline = p.deadline ?? (p.recurring?.deadlineTimeSlot !== undefined ? buildDeadlineISO(new Date(), p.recurring.deadlineTimeSlot) : undefined);
            // 定期タスクでも今日分はすぐ追加
            const newId = addTodo({
              title: p.title,
              category: p.category as Category,
              priority: p.priority as Priority,
              deadline,
              note: p.note,
              project_id: p.project_id,
            });
            // GC同期effectが二重登録しないようIDを事前にマーク
            gcSyncedRef.current.add(newId);
            fetch("/api/calendar/create-event", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ title: p.title, deadline, note: p.note, category: p.category }),
            }).then((r) => r.json()).then((d) => {
              if (d.id) {
                relinkTodoToCalEvent(p.title, d.id);
                refreshCalendar();
              }
            });
          }}
          onClose={() => setShowModal(false)}
        />
      )}
    </div>
  );
}

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}
