export type ProjectType = "client" | "product" | "other";
export type ClientStatus = "営業中" | "デリバリー中" | "クロスセル/アップセル営業中";
export type TaskStatus = "pending" | "completed";
export type TaskPriority = "high" | "medium" | "low";

export interface Project {
  id: string;
  name: string;
  type: ProjectType;
  status?: ClientStatus;
  description?: string;
  color: string;
  created_at: string;
}

export const CLIENT_STATUSES: ClientStatus[] = ["営業中", "デリバリー中", "クロスセル/アップセル営業中"];

export const CLIENT_STATUS_COLOR: Record<ClientStatus, { bg: string; text: string }> = {
  "営業中":                   { bg: "bg-blue-100",   text: "text-blue-600" },
  "デリバリー中":             { bg: "bg-emerald-100", text: "text-emerald-600" },
  "クロスセル/アップセル営業中": { bg: "bg-purple-100", text: "text-purple-600" },
};

export interface ProjectTask {
  id: string;
  project_id: string;
  parent_id?: string | null;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  deadline?: string | null;
  note?: string | null;
  order_index: number;
  in_today: boolean;
  created_at: string;
  children?: ProjectTask[];
}

export interface ProjectMessage {
  id: string;
  project_id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
}

export interface ProjectContext {
  id: string;
  project_id: string;
  summary?: string | null;
  updated_at: string;
}

export interface ProjectResource {
  id: string;
  project_id: string;
  url: string;
  title?: string | null;
  summary?: string | null;
  created_at: string;
}

export const PROJECT_TYPE_LABEL: Record<ProjectType, string> = {
  client: "クライアント",
  product: "商材",
  other: "その他",
};

export const TASK_PRIORITY_LABEL: Record<TaskPriority, string> = {
  high: "高",
  medium: "中",
  low: "低",
};

export const TASK_PRIORITY_COLOR: Record<TaskPriority, string> = {
  high: "text-red-500",
  medium: "text-amber-500",
  low: "text-gray-400",
};

export const PROJECT_COLORS = [
  "#6366f1", // indigo
  "#8b5cf6", // violet
  "#ec4899", // pink
  "#ef4444", // red
  "#f97316", // orange
  "#eab308", // yellow
  "#22c55e", // green
  "#14b8a6", // teal
  "#3b82f6", // blue
  "#64748b", // slate
];
