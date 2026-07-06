"use client";

// WBSタスク ⇄ 今日のタスク のブリッジ（Supabase API版）
// 旧localStorage書き込みを廃止：どの端末からでも同じ「今日」が見える

export function addProjectTaskToToday(params: {
  id: string;
  title: string;
  priority: string;
  deadline?: string | null;
  note?: string | null;
  projectName?: string;
  projectId?: string;
}) {
  fetch("/api/todos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: params.title,
      category: "work",
      priority: params.priority ?? "medium",
      deadline: params.deadline ?? null,
      note: params.note ?? null,
      project_id: params.projectId ?? null,
      projectTaskId: params.id,
      source: "wbs",
    }),
  }).catch(() => {});
}

export function removeProjectTaskFromToday(taskId: string) {
  fetch(`/api/todos?projectTaskId=${encodeURIComponent(taskId)}`, { method: "DELETE" }).catch(() => {});
}
