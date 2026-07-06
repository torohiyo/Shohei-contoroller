"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useSession, signIn, signOut } from "next-auth/react";
import { useTodos } from "@/lib/useTodos";
import { useCalendar } from "@/lib/useCalendar";
import { Todo } from "@/lib/types";
import { Project } from "@/lib/projectTypes";
import { pickNow } from "@/lib/nowPick";
import TodoItem from "@/components/TodoItem";
import ShoppingList from "@/components/ShoppingList";
import CaptureBox from "@/components/CaptureBox";
import NowCard from "@/components/NowCard";
import WeekCalendar from "@/components/WeekCalendar";

function toIsoDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function addDays(date: Date, days: number): Date { const d = new Date(date); d.setDate(d.getDate() + days); return d; }
function getWeekStart(date: Date): Date { const d = new Date(date); d.setDate(d.getDate() - d.getDay()); d.setHours(0, 0, 0, 0); return d; }  // 日曜始まり
function slotToIso(dayIso: string, slotMin: number): string {
  const h = Math.floor(slotMin / 60), m = slotMin % 60;
  return `${dayIso}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+09:00`;
}
function fmtHM(iso: string) { return new Date(iso).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" }); }

export default function Home() {
  const router = useRouter();
  const { data: session, status } = useSession();

  const todayIso = toIsoDate(new Date());
  const [weekStart, setWeekStart] = useState(() => getWeekStart(new Date()));
  const [calKey, setCalKey] = useState(0);          // 週カレンダー再取得トリガ
  const [view, setView] = useState<"week" | "list">("week");

  const { todos, loading: todosLoading, refresh, toggleTodo, deleteTodo, updateTodo, deferToTomorrow, syncFromCalendar, completionRate } = useTodos(todayIso);
  const { events, taskEvents, loading: calLoading } = useCalendar(todayIso);
  const [skipIds, setSkipIds] = useState<Set<string>>(new Set());
  const [, setTick] = useState(0);
  const [notifState, setNotifState] = useState<"enabled" | "disabled">("disabled");
  const [projects, setProjects] = useState<Project[]>([]);
  const [create, setCreate] = useState<{ dayIso: string; slotMin: number } | null>(null);
  const [createTitle, setCreateTitle] = useState("");
  const [createDur, setCreateDur] = useState(30);
  const [tapped, setTapped] = useState<Todo | null>(null);

  const bump = useCallback(() => { setCalKey((k) => k + 1); refresh(); }, [refresh]);

  const checkNotifState = useCallback(async () => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      setNotifState(sub ? "enabled" : "disabled");
    } catch { /* 無視 */ }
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
      await fetch("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sub) });
      setNotifState("enabled");
    }
  }, [notifState]);

  useEffect(() => { const id = setInterval(() => setTick((t) => t + 1), 60000); return () => clearInterval(id); }, []);
  useEffect(() => { if (!("serviceWorker" in navigator)) return; navigator.serviceWorker.register("/sw.js").then(() => checkNotifState()); }, [checkNotifState]);
  useEffect(() => { fetch("/api/projects").then((r) => r.json()).then((d) => { if (Array.isArray(d)) setProjects(d); }).catch(() => {}); }, []);

  // カレンダーの[task]取り込み（今日）
  useEffect(() => {
    if (calLoading || todosLoading || taskEvents.length === 0) return;
    syncFromCalendar(taskEvents.map((e) => ({ id: e.id, title: e.cleanTitle, deadline: e.end })));
  }, [calLoading, todosLoading, taskEvents, syncFromCalendar]);

  const pending = todos.filter((t) => t.status === "pending");
  const completed = todos.filter((t) => t.status === "completed");
  const healthPct = Math.round(completionRate * 100);
  const healthColor = healthPct >= 70 ? "bg-emerald-400" : healthPct >= 40 ? "bg-amber-400" : "bg-red-400";

  const nowPick = useMemo(() => {
    if (pending.length === 0) return null;
    const now = new Date();
    const nextMeeting = events.filter((e) => !e.isAllDay && new Date(e.start) > now).sort((a, b) => a.start.localeCompare(b.start))[0] ?? null;
    const effectiveSkips = skipIds.size >= pending.length ? new Set<string>() : skipIds;
    return pickNow(pending, now, nextMeeting, effectiveSkips);
  }, [pending, events, skipIds]);

  // 週カレンダーの空きタップ → その日時に確保して作成（GCalにも登録）
  const createScheduled = useCallback(async () => {
    if (!create || !createTitle.trim()) return;
    const startIso = slotToIso(create.dayIso, create.slotMin);
    const endIso = new Date(new Date(startIso).getTime() + createDur * 60000).toISOString();
    const title = createTitle.trim();
    setCreate(null); setCreateTitle("");
    const res = await fetch("/api/todos", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, category: "work", priority: "medium", date: create.dayIso, scheduledAt: startIso, durationMin: createDur }),
    });
    if (res.ok) {
      const todo: Todo = await res.json();
      fetch("/api/calendar/create-event", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, category: "work", start: startIso, end: endIso }),
      }).then((r) => r.json()).then((d) => {
        if (d.id) fetch(`/api/todos/${todo.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ gcalEventId: d.id }) });
      }).catch(() => {});
    }
    bump();
  }, [create, createTitle, createDur, bump]);

  const completeTapped = useCallback((t: Todo) => {
    fetch(`/api/todos/${t.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: t.status === "completed" ? "pending" : "completed" }) })
      .then(() => bump());
    setTapped(null);
  }, [bump]);

  if (status === "loading") return <div className="min-h-screen flex items-center justify-center text-gray-400">読み込み中...</div>;

  if (!session) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-6 bg-gray-50">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-gray-900 mb-2">Shohei Controller</h1>
          <p className="text-gray-400 text-sm">Googleでログインして今日のタスクを管理する</p>
        </div>
        <button onClick={() => signIn("google")} className="flex items-center gap-3 bg-white border border-gray-200 rounded-xl px-6 py-3.5 text-sm font-semibold text-gray-700 shadow-sm hover:bg-gray-50">
          <svg className="w-5 h-5" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" /><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" /><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" /><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" /></svg>
          Googleでログイン
        </button>
      </div>
    );
  }

  const weekLabel = `${weekStart.getMonth() + 1}/${weekStart.getDate()}–${addDays(weekStart, 6).getMonth() + 1}/${addDays(weekStart, 6).getDate()}`;

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-100 sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4">
          <div className="flex items-center justify-between py-3 border-b border-gray-50">
            <button onClick={() => router.push("/")} className="block"><img src="/logo.png" alt="Shohei's Controller" className="h-12 w-auto" /></button>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <p className="text-xs text-gray-400">体力</p>
                <div className="flex items-center gap-1.5">
                  <div className="w-20 h-2 bg-gray-100 rounded-full overflow-hidden"><div className={`h-full rounded-full transition-all duration-700 ${healthColor}`} style={{ width: `${healthPct}%` }} /></div>
                  <span className="text-xs font-bold text-gray-500">{healthPct}%</span>
                </div>
              </div>
              <button onClick={() => signOut()} className="text-xs text-gray-400 hover:text-gray-600">ログアウト</button>
            </div>
          </div>
          <div className="flex items-center gap-2 py-1.5 overflow-x-auto">
            <button onClick={() => router.push("/calendar")} className="text-xs font-bold text-indigo-600 border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 rounded-lg px-2.5 py-1 shrink-0">🗓 1日ブロック</button>
            <button onClick={() => router.push("/projects")} className="text-xs text-gray-500 hover:text-indigo-600 border border-gray-200 hover:border-indigo-300 rounded-lg px-2.5 py-1 shrink-0">PJ</button>
            <button onClick={() => router.push("/mail")} className="text-xs text-gray-500 hover:text-indigo-600 border border-gray-200 hover:border-indigo-300 rounded-lg px-2.5 py-1 shrink-0">メール</button>
            <button onClick={toggleNotification} title={notifState === "enabled" ? "通知オン" : "通知オフ"}
              className={`w-7 h-7 flex items-center justify-center rounded-lg border shrink-0 ${notifState === "enabled" ? "border-indigo-300 bg-indigo-50 text-indigo-500" : "border-gray-200 text-gray-400 hover:text-indigo-500 hover:border-indigo-300"}`}>
              <svg className="w-3.5 h-3.5" fill={notifState === "enabled" ? "currentColor" : "none"} viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" /></svg>
            </button>
            <button onClick={() => router.push("/schedule")} className="text-xs text-gray-500 hover:text-indigo-600 border border-gray-200 hover:border-indigo-300 rounded-lg px-2.5 py-1 shrink-0">空き時間</button>
            <button onClick={() => router.push("/manage")} className="text-xs text-gray-500 hover:text-indigo-600 border border-gray-200 hover:border-indigo-300 rounded-lg px-2.5 py-1 shrink-0">サジェスト管理</button>
            <button onClick={() => router.push("/research")} className="text-xs text-gray-500 hover:text-indigo-600 border border-gray-200 hover:border-indigo-300 rounded-lg px-2.5 py-1 shrink-0">リサーチ</button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-4">
        <CaptureBox onCaptured={() => bump()} projects={projects} />

        {nowPick && (
          <NowCard
            pick={nowPick}
            projectName={projects.find((p) => p.id === nowPick.todo.project_id)?.name}
            onComplete={(id) => { toggleTodo(id); setSkipIds(new Set()); bump(); }}
            onSkip={(id) => setSkipIds((prev) => new Set([...prev, id]))}
            onBrokenDown={(id, firstStep) => updateTodo(id, { firstStep })}
          />
        )}
        {!todosLoading && pending.length === 0 && (
          <div className="rounded-2xl p-4 mb-4 bg-gradient-to-br from-emerald-500 to-emerald-600 text-white text-center shadow-lg">
            <p className="text-base font-bold">🎉 今やるべきタスクは無し</p>
            <p className="text-xs opacity-80 mt-0.5">思いついたら上の1行へ／下のカレンダーで先の予定にタスクを置ける</p>
          </div>
        )}

        {/* 週カレンダー（デフォルト） */}
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1">
            <button onClick={() => setWeekStart((d) => addDays(d, -7))} className="w-7 h-7 rounded-lg text-gray-400 hover:bg-gray-100 flex items-center justify-center">‹</button>
            <button onClick={() => setWeekStart(getWeekStart(new Date()))} className="text-xs font-bold text-gray-600 px-2 py-1 rounded-lg hover:bg-gray-100">{weekLabel}</button>
            <button onClick={() => setWeekStart((d) => addDays(d, 7))} className="w-7 h-7 rounded-lg text-gray-400 hover:bg-gray-100 flex items-center justify-center">›</button>
          </div>
          <div className="flex items-center gap-1 bg-gray-100 rounded-lg p-0.5">
            <button onClick={() => setView("week")} className={`text-xs font-bold px-2.5 py-1 rounded-md ${view === "week" ? "bg-white shadow-sm text-indigo-600" : "text-gray-400"}`}>週</button>
            <button onClick={() => setView("list")} className={`text-xs font-bold px-2.5 py-1 rounded-md ${view === "list" ? "bg-white shadow-sm text-indigo-600" : "text-gray-400"}`}>リスト</button>
          </div>
        </div>

        {view === "week" ? (
          <>
            <WeekCalendar
              weekStart={weekStart}
              refreshKey={calKey}
              onCreate={(dayIso, slotMin) => { setCreate({ dayIso, slotMin }); setCreateTitle(""); }}
              onTaskTap={(t) => setTapped(t)}
            />
            <p className="text-[10px] text-gray-300 mt-1.5">薄い＝Googleカレンダーの予定／濃い＝タスク。空きをタップでその時間にタスク作成。🚩＝締切</p>
          </>
        ) : (
          <div className="space-y-2">
            {pending.map((todo) => (
              <div key={todo.id} className="relative group">
                <TodoItem todo={todo} onToggle={(id) => { toggleTodo(id); bump(); }} onDelete={(id) => { deleteTodo(id); bump(); }} onUpdate={(id, u) => updateTodo(id, u)} projects={projects} />
                <button onClick={() => { deferToTomorrow(todo.id); bump(); }} title="明日へ" className="absolute -right-1 -top-1 hidden group-hover:flex w-6 h-6 bg-gray-500 text-white rounded-full items-center justify-center text-[10px] font-bold shadow">→明</button>
              </div>
            ))}
            {completed.length > 0 && (
              <div className="space-y-2 pt-2">
                <p className="text-xs text-gray-400 px-1">完了 {completed.length}件</p>
                {completed.map((todo) => <TodoItem key={todo.id} todo={todo} onToggle={(id) => { toggleTodo(id); bump(); }} onDelete={(id) => { deleteTodo(id); bump(); }} onUpdate={(id, u) => updateTodo(id, u)} projects={projects} />)}
              </div>
            )}
            {todos.length === 0 && !todosLoading && <div className="flex items-center justify-center py-12 text-gray-400"><p className="text-sm">タスクなし。上の1行から追加</p></div>}
          </div>
        )}

        {/* 買い物リスト（下部） */}
        <div className="mt-5 max-w-xs"><ShoppingList /></div>
      </main>

      {/* 空きタップ→作成シート */}
      {create && (
        <div className="fixed inset-0 bg-black/30 z-30 flex items-end" onClick={() => setCreate(null)}>
          <div className="bg-white w-full max-w-5xl mx-auto rounded-t-2xl p-4 pb-8" onClick={(e) => e.stopPropagation()}>
            <p className="text-xs text-gray-400 mb-2">{create.dayIso.slice(5).replace("-", "/")} {fmtHM(slotToIso(create.dayIso, create.slotMin))} にタスクを置く</p>
            <div className="flex gap-2">
              <input autoFocus value={createTitle} onChange={(e) => setCreateTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) createScheduled(); }} placeholder="タスク名" className="flex-1 text-sm border border-gray-200 rounded-xl px-3 py-2.5 outline-none focus:border-indigo-400" />
              <select value={createDur} onChange={(e) => setCreateDur(Number(e.target.value))} className="text-sm border border-gray-200 rounded-xl px-2"><option value={30}>30分</option><option value={60}>60分</option><option value={90}>90分</option></select>
              <button onClick={createScheduled} disabled={!createTitle.trim()} className="bg-indigo-500 text-white text-sm font-bold rounded-xl px-4 disabled:opacity-30">追加</button>
            </div>
          </div>
        </div>
      )}

      {/* タスクタップ操作シート */}
      {tapped && (
        <div className="fixed inset-0 bg-black/30 z-30 flex items-end" onClick={() => setTapped(null)}>
          <div className="bg-white w-full max-w-5xl mx-auto rounded-t-2xl p-4 pb-8" onClick={(e) => e.stopPropagation()}>
            <p className="text-sm font-bold text-gray-800 mb-0.5">{tapped.title}</p>
            <p className="text-xs text-gray-400 mb-3">{tapped.scheduledAt ? `${fmtHM(tapped.scheduledAt)}〜 · ${tapped.durationMin ?? 30}分` : tapped.deadline ? `🚩 ${fmtHM(tapped.deadline)} 締切（時間未確保）` : "未配置"}</p>
            <div className="grid grid-cols-3 gap-2">
              <button onClick={() => completeTapped(tapped)} className="bg-emerald-500 text-white rounded-xl py-2.5 text-xs font-bold">{tapped.status === "completed" ? "戻す" : "✓ 完了"}</button>
              <button onClick={() => router.push("/calendar")} className="bg-gray-100 text-gray-600 rounded-xl py-2.5 text-xs font-bold">カレンダーで編集</button>
              <button onClick={() => { deleteTodo(tapped.id); bump(); setTapped(null); }} className="bg-gray-100 text-gray-600 rounded-xl py-2.5 text-xs font-bold">削除</button>
            </div>
          </div>
        </div>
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
