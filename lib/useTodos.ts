"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Todo, Category, Priority } from "./types";

// Supabase API 版：Mac/iPhone どこからでも同じタスクが見える（唯一の真実の源）
// 旧localStorage(shohei-todos-v2-*)からは初回に自動移行する

const MIGRATED_FLAG = "shohei-migrated-supabase-v1";

function legacyKey(isoDate: string) {
  // 旧形式は 2026-7-6（ゼロ埋め無し）
  const [y, m, d] = isoDate.split("-").map(Number);
  return `shohei-todos-v2-${y}-${m}-${d}`;
}

export function useTodos(isoDate: string) {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [loading, setLoading] = useState(true);
  const migratingRef = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/todos?date=${isoDate}`);
      if (res.ok) setTodos(await res.json());
    } catch { /* offline等は現状維持 */ }
    setLoading(false);
  }, [isoDate]);

  // 初回：旧localStorageデータをSupabaseへ移行（今日分のみ・1回だけ）
  const migrateLegacy = useCallback(async () => {
    if (typeof window === "undefined" || migratingRef.current) return;
    if (localStorage.getItem(MIGRATED_FLAG)) return;
    migratingRef.current = true;
    try {
      const raw = localStorage.getItem(legacyKey(isoDate));
      if (raw) {
        const legacy: Todo[] = JSON.parse(raw);
        // 未完了のみ移行（完了履歴は捨てる）
        for (const t of legacy.filter((x) => x.status === "pending")) {
          await fetch("/api/todos", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              title: t.title, category: t.category, priority: t.priority,
              deadline: t.deadline ?? null, note: t.note ?? null,
              project_id: t.project_id ?? null, date: isoDate, source: "manual",
            }),
          });
        }
      }
      localStorage.setItem(MIGRATED_FLAG, "1");
    } catch { /* 移行失敗しても続行 */ }
  }, [isoDate]);

  useEffect(() => {
    setLoading(true);
    migrateLegacy().then(refresh);
  }, [isoDate, migrateLegacy, refresh]);

  const addTodo = useCallback(
    async (params: { title: string; category: Category; priority: Priority; deadline?: string; note?: string; project_id?: string }): Promise<Todo | null> => {
      try {
        const res = await fetch("/api/todos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...params, date: isoDate }),
        });
        if (!res.ok) return null;
        const todo: Todo = await res.json();
        setTodos((prev) => [todo, ...prev]);
        return todo;
      } catch { return null; }
    },
    [isoDate]
  );

  const toggleTodo = useCallback((id: string) => {
    setTodos((prev) => {
      const target = prev.find((t) => t.id === id);
      if (!target) return prev;
      const nextStatus = target.status === "completed" ? "pending" : "completed";
      fetch(`/api/todos/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      }).catch(() => {});
      return prev.map((t) => (t.id === id ? { ...t, status: nextStatus } : t));
    });
  }, []);

  const deleteTodo = useCallback((id: string) => {
    setTodos((prev) => prev.filter((t) => t.id !== id));
    fetch(`/api/todos/${id}`, { method: "DELETE" }).catch(() => {});
  }, []);

  const updateTodo = useCallback(
    (id: string, updates: Partial<Pick<Todo, "title" | "deadline" | "priority" | "category" | "note" | "firstStep" | "scheduledAt" | "durationMin">>) => {
      setTodos((prev) => prev.map((t) => (t.id === id ? { ...t, ...updates } : t)));
      fetch(`/api/todos/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      }).catch(() => {});
    },
    []
  );

  // 明日へ送る（deferCount+1）
  const deferToTomorrow = useCallback((id: string) => {
    const d = new Date(`${isoDate}T00:00:00+09:00`);
    d.setDate(d.getDate() + 1);
    const tomorrow = d.toISOString().slice(0, 10);
    setTodos((prev) => prev.filter((t) => t.id !== id));
    fetch(`/api/todos/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: tomorrow, deferCountDelta: 1 }),
    }).catch(() => {});
  }, [isoDate]);

  // カレンダーの [task] イベント取り込み（gcalEventId/タイトルで重複回避）
  const syncFromCalendar = useCallback(
    (calendarTasks: { id: string; title: string; deadline?: string }[]) => {
      setTodos((prev) => {
        const existingGcal = new Set(prev.map((t) => t.gcalEventId).filter(Boolean));
        const existingTitles = new Set(prev.map((t) => t.title));
        const fresh = calendarTasks.filter(
          (ct) => !existingGcal.has(ct.id) && !existingTitles.has(ct.title)
        );
        fresh.forEach((ct) => {
          fetch("/api/todos", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              title: ct.title, category: "work", priority: "medium",
              deadline: ct.deadline ?? null, gcalEventId: ct.id,
              date: isoDate, source: "calendar",
            }),
          }).then((r) => r.ok ? r.json() : null)
            .then((todo) => { if (todo?.id) setTodos((p) => p.some((x) => x.id === todo.id) ? p : [todo, ...p]); })
            .catch(() => {});
        });
        return prev;
      });
    },
    [isoDate]
  );

  const completionRate = todos.length === 0 ? 1 : todos.filter((t) => t.status === "completed").length / todos.length;
  const overdueCount = todos.filter(
    (t) => t.status === "pending" && t.deadline && new Date(t.deadline) < new Date()
  ).length;

  return { todos, loading, refresh, addTodo, toggleTodo, deleteTodo, updateTodo, deferToTomorrow, syncFromCalendar, completionRate, overdueCount };
}
