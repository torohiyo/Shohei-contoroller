"use client";

import { Todo, Category, Priority } from "./types";

const STORAGE_KEY = "shohei-todos-v2";

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function addProjectTaskToToday(params: {
  id: string;
  title: string;
  priority: string;
  deadline?: string | null;
  note?: string | null;
  projectName?: string;
  projectId?: string;
}) {
  if (typeof window === "undefined") return;
  const key = `${STORAGE_KEY}-${todayKey()}`;
  let existing: Todo[] = [];
  try { existing = JSON.parse(localStorage.getItem(key) ?? "[]"); } catch { /* ignore */ }

  const todoId = `proj-${params.id}`;
  if (existing.some((t) => t.id === todoId)) return;

  const todo: Todo = {
    id: todoId,
    title: params.title,
    category: "work" as Category,
    priority: (params.priority ?? "medium") as Priority,
    status: "pending",
    deadline: params.deadline ?? undefined,
    note: params.note ?? undefined,
    project_id: params.projectId,
    createdAt: new Date().toISOString(),
  };

  localStorage.setItem(key, JSON.stringify([todo, ...existing]));
}

export function removeProjectTaskFromToday(taskId: string) {
  if (typeof window === "undefined") return;
  const key = `${STORAGE_KEY}-${todayKey()}`;
  let existing: Todo[] = [];
  try { existing = JSON.parse(localStorage.getItem(key) ?? "[]"); } catch { /* ignore */ }
  const todoId = `proj-${taskId}`;
  localStorage.setItem(key, JSON.stringify(existing.filter((t) => t.id !== todoId)));
}
