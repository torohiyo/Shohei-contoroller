"use client";

import { useState, useEffect, useCallback } from "react";
import { Todo, Category, Priority, CATEGORY_LABEL } from "./types";

// 非仕事カテゴリのGCプライバシーラベル（これがタイトルのイベントは再インポートしない）
const PRIVACY_LABELS = new Set(
  Object.entries(CATEGORY_LABEL).filter(([k]) => k !== "work").map(([, v]) => v)
);

const STORAGE_KEY = "shohei-todos-v2";

function loadForKey(key: string): Todo[] {
  if (typeof window === "undefined") return [];
  try {
    const json = localStorage.getItem(`${STORAGE_KEY}-${key}`);
    return json ? JSON.parse(json) : [];
  } catch {
    return [];
  }
}

function saveForKey(key: string, todos: Todo[]) {
  localStorage.setItem(`${STORAGE_KEY}-${key}`, JSON.stringify(todos));
}

export function useTodos(dateKey: string) {
  const [todos, setTodos] = useState<Todo[]>([]);

  useEffect(() => {
    setTodos(loadForKey(dateKey));
  }, [dateKey]);

  const persist = useCallback((updated: Todo[]) => {
    setTodos(updated);
    saveForKey(dateKey, updated);
  }, [dateKey]);

  const addTodo = useCallback(
    (params: { title: string; category: Category; priority: Priority; deadline?: string; note?: string; project_id?: string }): string => {
      const todo: Todo = {
        id: Date.now().toString(),
        title: params.title,
        category: params.category,
        priority: params.priority,
        status: "pending",
        deadline: params.deadline,
        note: params.note?.trim() || undefined,
        project_id: params.project_id || undefined,
        createdAt: new Date().toISOString(),
      };
      // stale closureを避けるためstateではなくstorageから最新を読む
      // （forEach等で連続呼び出しされても正しく積み上がる）
      const current = loadForKey(dateKey);
      persist([todo, ...current]);
      return todo.id;
    },
    [persist, dateKey]
  );

  const toggleTodo = useCallback(
    (id: string) => {
      const current = loadForKey(dateKey);
      persist(
        current.map((t) =>
          t.id === id ? { ...t, status: t.status === "completed" ? "pending" : "completed" } : t
        )
      );
    },
    [persist, dateKey]
  );

  const deleteTodo = useCallback(
    (id: string) => {
      const current = loadForKey(dateKey);
      persist(current.filter((t) => t.id !== id));
    },
    [persist, dateKey]
  );

  const syncFromCalendar = useCallback(
    (calendarTasks: { id: string; title: string; deadline?: string }[]) => {
      const current = loadForKey(dateKey);
      const existingIds = new Set(current.map((t) => t.id));
      const existingTitles = new Set(current.map((t) => t.title));
      const newTodos: Todo[] = calendarTasks
        .filter((ct) =>
          !existingIds.has(`cal-${ct.id}`) &&    // IDで重複チェック
          !PRIVACY_LABELS.has(ct.title) &&        // アプリが作ったプライバシーラベルは除外
          !existingTitles.has(ct.title)           // タイトルでも重複チェック
        )
        .map((ct) => ({
          id: `cal-${ct.id}`,
          title: ct.title,
          category: "work" as Category,
          priority: "medium" as Priority,
          status: "pending" as const,
          deadline: ct.deadline,
          createdAt: new Date().toISOString(),
        }));
      if (newTodos.length > 0) {
        persist([...newTodos, ...current]);
      }
    },
    [persist, dateKey]
  );

  // IDで特定のtodoをカレンダーイベントと紐付ける
  const relinkTodoByIdToCalEvent = useCallback(
    (todoId: string, calEventId: string) => {
      const current = loadForKey(dateKey);
      const patched = current.map((t) =>
        t.id === todoId ? { ...t, id: `cal-${calEventId}` } : t
      );
      setTodos(patched);
      saveForKey(dateKey, patched);
    },
    [dateKey]
  );

  // GUIで作ったtodoとカレンダーイベントを紐付ける（重複防止）
  const relinkTodoToCalEvent = useCallback(
    (title: string, calEventId: string) => {
      const current = loadForKey(dateKey);
      let found = false;
      const patched = current.map((t) => {
        if (!found && t.title === title && !t.id.startsWith("cal-")) {
          found = true;
          return { ...t, id: `cal-${calEventId}` };
        }
        return t;
      });
      if (found) {
        setTodos(patched);
        saveForKey(dateKey, patched);
      }
    },
    [dateKey]
  );

  const updateTodo = useCallback(
    (id: string, updates: Partial<Pick<Todo, "title" | "deadline" | "priority" | "category" | "note">>) => {
      persist(todos.map((t) => (t.id === id ? { ...t, ...updates } : t)));
    },
    [todos, persist]
  );

  const completionRate = todos.length === 0 ? 1 : todos.filter((t) => t.status === "completed").length / todos.length;
  const overdueCount = todos.filter(
    (t) => t.status === "pending" && t.deadline && new Date(t.deadline) < new Date()
  ).length;

  return { todos, addTodo, toggleTodo, deleteTodo, syncFromCalendar, relinkTodoToCalEvent, relinkTodoByIdToCalEvent, updateTodo, completionRate, overdueCount };
}
