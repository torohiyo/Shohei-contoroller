"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter, useParams, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  Project, ProjectTask, ProjectMessage, ProjectContext, ProjectResource,
  PROJECT_TYPE_LABEL, TASK_PRIORITY_LABEL, TASK_PRIORITY_COLOR,
} from "@/lib/projectTypes";
import { addProjectTaskToToday, removeProjectTaskFromToday } from "@/lib/todoStorage";

type Tab = "chat" | "wbs" | "resources" | "context";

function buildTree(tasks: ProjectTask[]): ProjectTask[] {
  const map = new Map<string, ProjectTask>();
  tasks.forEach((t) => map.set(t.id, { ...t, children: [] }));
  const roots: ProjectTask[] = [];
  map.forEach((task) => {
    if (task.parent_id && map.has(task.parent_id)) {
      map.get(task.parent_id)!.children!.push(task);
    } else {
      roots.push(task);
    }
  });
  return roots;
}

// WBS タスク行
function TaskRow({
  task, depth, onToggle, onDelete, onToggleToday, onAddChild, onEdit,
}: {
  task: ProjectTask;
  depth: number;
  onToggle: (id: string, status: string) => void;
  onDelete: (id: string) => void;
  onToggleToday: (id: string, val: boolean) => void;
  onAddChild: (parentId: string) => void;
  onEdit: (id: string, updates: Partial<Pick<ProjectTask, "title" | "priority" | "deadline" | "note">>) => void;
}) {
  const done = task.status === "completed";
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(task.title);
  const [editPriority, setEditPriority] = useState(task.priority);
  const [editDeadline, setEditDeadline] = useState(task.deadline ? task.deadline.slice(0, 10) : "");
  const [editNote, setEditNote] = useState(task.note ?? "");

  function saveEdit() {
    onEdit(task.id, {
      title: editTitle.trim() || task.title,
      priority: editPriority,
      deadline: editDeadline || null,
      note: editNote || null,
    });
    setEditing(false);
  }

  if (editing) {
    return (
      <div className={`px-3 py-3 space-y-2 bg-indigo-50 rounded-lg ${depth > 0 ? "ml-6" : ""}`}>
        <input
          autoFocus
          value={editTitle}
          onChange={(e) => setEditTitle(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") saveEdit(); if (e.key === "Escape") setEditing(false); }}
          className="w-full text-sm border border-indigo-300 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-300 bg-white"
        />
        <div className="flex gap-2 flex-wrap">
          <select
            value={editPriority}
            onChange={(e) => setEditPriority(e.target.value as ProjectTask["priority"])}
            className="border border-gray-200 rounded-lg px-2 py-1 text-xs text-gray-600 bg-white"
          >
            <option value="high">高</option>
            <option value="medium">中</option>
            <option value="low">低</option>
          </select>
          <input
            type="date"
            value={editDeadline}
            onChange={(e) => setEditDeadline(e.target.value)}
            className="border border-gray-200 rounded-lg px-2 py-1 text-xs text-gray-600 bg-white"
          />
          <input
            value={editNote}
            onChange={(e) => setEditNote(e.target.value)}
            placeholder="メモ（任意）"
            className="flex-1 border border-gray-200 rounded-lg px-2 py-1 text-xs bg-white"
          />
        </div>
        <div className="flex gap-2">
          <button onClick={saveEdit} className="text-xs bg-indigo-500 text-white px-3 py-1 rounded-lg hover:bg-indigo-600">保存</button>
          <button onClick={() => setEditing(false)} className="text-xs text-gray-500 hover:text-gray-700">キャンセル</button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div
        className={`flex items-start gap-2 py-2 px-3 rounded-lg hover:bg-gray-50 group ${depth > 0 ? "ml-6" : ""}`}
      >
        <button
          onClick={() => onToggle(task.id, task.status)}
          className={`mt-0.5 w-4 h-4 rounded border-2 shrink-0 flex items-center justify-center transition-colors ${
            done ? "bg-indigo-500 border-indigo-500" : "border-gray-300 hover:border-indigo-400"
          }`}
        >
          {done && (
            <svg className="w-2.5 h-2.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          )}
        </button>

        <div className="flex-1 min-w-0">
          <p className={`text-sm ${done ? "line-through text-gray-400" : "text-gray-800"}`}>{task.title}</p>
          <div className="flex items-center gap-2 mt-0.5">
            <span className={`text-xs font-medium ${TASK_PRIORITY_COLOR[task.priority]}`}>
              {TASK_PRIORITY_LABEL[task.priority]}
            </span>
            {task.deadline && (
              <span className="text-xs text-gray-400">
                {new Date(task.deadline).toLocaleDateString("ja-JP", { month: "numeric", day: "numeric" })}
              </span>
            )}
            {task.note && <span className="text-xs text-gray-400 truncate">{task.note}</span>}
          </div>
        </div>

        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
          <button
            onClick={() => onToggleToday(task.id, !task.in_today)}
            title={task.in_today ? "今日のタスクから外す" : "今日のタスクに追加"}
            className={`text-xs px-1.5 py-0.5 rounded border transition-colors ${
              task.in_today
                ? "bg-indigo-50 text-indigo-500 border-indigo-300"
                : "text-gray-400 border-gray-200 hover:border-indigo-300 hover:text-indigo-500"
            }`}
          >
            {task.in_today ? "今日◎" : "今日+"}
          </button>
          {depth === 0 && (
            <button
              onClick={() => onAddChild(task.id)}
              className="text-xs text-gray-400 border border-gray-200 hover:border-indigo-300 hover:text-indigo-500 px-1.5 py-0.5 rounded transition-colors"
            >
              +sub
            </button>
          )}
          <button
            onClick={() => setEditing(true)}
            className="text-gray-300 hover:text-indigo-400 transition-colors"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
            </svg>
          </button>
          <button
            onClick={() => onDelete(task.id)}
            className="text-gray-300 hover:text-red-400 transition-colors"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>
      {(task.children ?? []).map((child) => (
        <TaskRow
          key={child.id}
          task={child}
          depth={depth + 1}
          onToggle={onToggle}
          onDelete={onDelete}
          onToggleToday={onToggleToday}
          onAddChild={onAddChild}
          onEdit={onEdit}
        />
      ))}
    </div>
  );
}

export default function ProjectDetailPage() {
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const { data: session, status } = useSession();

  const [project, setProject] = useState<Project | null>(null);
  const [tasks, setTasks] = useState<ProjectTask[]>([]);
  const [messages, setMessages] = useState<ProjectMessage[]>([]);
  const [context, setContext] = useState<ProjectContext | null>(null);
  const [resources, setResources] = useState<ProjectResource[]>([]);
  const [activeTab, setActiveTab] = useState<Tab>(() => {
    const t = searchParams.get("tab");
    return (t === "wbs" || t === "resources" || t === "context") ? t : "chat";
  });
  const [loading, setLoading] = useState(true);

  // Chat state
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [addedTasksNotice, setAddedTasksNotice] = useState<string[]>([]);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // WBS state
  const [addingTask, setAddingTask] = useState<{ parentId?: string } | null>(null);
  const [newTask, setNewTask] = useState({ title: "", priority: "medium", deadline: "", note: "" });

  // Context state
  const [editingSummary, setEditingSummary] = useState("");
  const [savingCtx, setSavingCtx] = useState(false);
  const [generatingCtx, setGeneratingCtx] = useState(false);

  // Resources state
  const [resourceUrl, setResourceUrl] = useState("");
  const [addingResource, setAddingResource] = useState(false);
  const [summarizingId, setSummarizingId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const loadData = useCallback(async () => {
    if (!id) return;
    const [pRes, tRes, mRes, cRes, rRes] = await Promise.all([
      fetch(`/api/projects/${id}`),
      fetch(`/api/projects/${id}/tasks`),
      fetch(`/api/projects/${id}/messages`),
      fetch(`/api/projects/${id}/context`),
      fetch(`/api/projects/${id}/resources`),
    ]);
    const [p, t, m, c, r] = await Promise.all([pRes.json(), tRes.json(), mRes.json(), cRes.json(), rRes.json()]);
    if (!p.error) setProject(p);
    if (Array.isArray(t)) setTasks(t);
    if (Array.isArray(m)) setMessages(m);
    if (!c?.error) { setContext(c); setEditingSummary(c?.summary ?? ""); }
    if (Array.isArray(r)) setResources(r);
    setLoading(false);
  }, [id]);

  useEffect(() => {
    if (status === "authenticated") loadData();
  }, [status, loadData]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function sendMessage() {
    if (!input.trim() || sending) return;
    const userMsg = input.trim();
    setInput("");
    setSending(true);
    setMessages((prev) => [...prev, { id: Date.now().toString(), project_id: id, role: "user", content: userMsg, created_at: new Date().toISOString() }]);

    const res = await fetch(`/api/projects/${id}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: userMsg }),
    });
    const data = await res.json();
    if (data.reply) {
      setMessages((prev) => [...prev, { id: (Date.now() + 1).toString(), project_id: id, role: "assistant", content: data.reply, created_at: new Date().toISOString() }]);
    }
    // 抽出されたタスクを自動でWBSに追加
    if (data.extractedTasks?.length > 0) {
      const added: string[] = [];
      for (const t of data.extractedTasks) {
        const r = await fetch(`/api/projects/${id}/tasks`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: t.title, priority: t.priority, note: t.note, deadline: t.deadline ?? null }),
        });
        const task = await r.json();
        if (!task.error) {
          setTasks((prev) => [...prev, task]);
          added.push(t.title);
          // メインtodosに直接追加
          addProjectTaskToToday({ id: task.id, title: task.title, priority: task.priority, deadline: task.deadline, note: task.note, projectName: project?.name, projectId: project?.id });
        }
      }
      if (added.length > 0) {
        setAddedTasksNotice(added);
        setTimeout(() => setAddedTasksNotice([]), 4000);
      }
    }
    setSending(false);
  }

  async function createTask() {
    if (!newTask.title.trim()) return;
    const res = await fetch(`/api/projects/${id}/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: newTask.title,
        priority: newTask.priority,
        deadline: newTask.deadline || null,
        note: newTask.note || null,
        parent_id: addingTask?.parentId ?? null,
      }),
    });
    const task = await res.json();
    if (!task.error) {
      setTasks((prev) => [...prev, task]);
      setNewTask({ title: "", priority: "medium", deadline: "", note: "" });
      setAddingTask(null);
    }
  }

  async function toggleTask(taskId: string, currentStatus: string) {
    const newStatus = currentStatus === "completed" ? "pending" : "completed";
    await fetch(`/api/projects/${id}/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: newStatus }),
    });
    setTasks((prev) => prev.map((t) => t.id === taskId ? { ...t, status: newStatus as "pending" | "completed" } : t));
  }

  async function deleteTask(taskId: string) {
    await fetch(`/api/projects/${id}/tasks/${taskId}`, { method: "DELETE" });
    setTasks((prev) => prev.filter((t) => t.id !== taskId && t.parent_id !== taskId));
  }

  async function editTask(taskId: string, updates: Partial<Pick<ProjectTask, "title" | "priority" | "deadline" | "note">>) {
    await fetch(`/api/projects/${id}/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updates),
    });
    setTasks((prev) => prev.map((t) => t.id === taskId ? { ...t, ...updates } : t));
  }

  async function toggleToday(taskId: string, val: boolean) {
    const task = tasks.find((t) => t.id === taskId);
    if (val) {
      addProjectTaskToToday({ id: taskId, title: task?.title ?? "", priority: task?.priority ?? "medium", deadline: task?.deadline, note: task?.note, projectName: project?.name, projectId: project?.id });
    } else {
      removeProjectTaskFromToday(taskId);
    }
    await fetch(`/api/projects/${id}/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ in_today: val }),
    });
    setTasks((prev) => prev.map((t) => t.id === taskId ? { ...t, in_today: val } : t));
  }

  async function saveContext() {
    setSavingCtx(true);
    const res = await fetch(`/api/projects/${id}/context`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ summary: editingSummary }),
    });
    const data = await res.json();
    if (!data.error) setContext(data);
    setSavingCtx(false);
  }

  async function generateContext() {
    setGeneratingCtx(true);
    const res = await fetch(`/api/projects/${id}/context`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ autoGenerate: true }),
    });
    const data = await res.json();
    if (!data.error) { setContext(data); setEditingSummary(data.summary ?? ""); }
    setGeneratingCtx(false);
  }

  if (status === "loading" || loading) {
    return <div className="min-h-screen flex items-center justify-center text-gray-400">読み込み中...</div>;
  }
  if (!session || !project) {
    router.push("/projects");
    return null;
  }

  const tree = buildTree(tasks);
  const doneCount = tasks.filter((t) => t.status === "completed").length;
  const pct = tasks.length === 0 ? 0 : Math.round((doneCount / tasks.length) * 100);

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <header className="bg-white border-b border-gray-100 sticky top-0 z-10">
        <div className="max-w-4xl mx-auto px-4 py-3">
          <div className="flex items-center gap-3 mb-2">
            <button onClick={() => router.push("/")} className="block shrink-0">
              <img src="/logo.png" alt="Shohei's Controller" className="h-7 w-auto" />
            </button>
            <button onClick={() => router.push("/projects")} className="text-gray-400 hover:text-gray-600 shrink-0">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-full" style={{ backgroundColor: project.color }} />
              <h1 className="text-base font-bold text-gray-900">{project.name}</h1>
              <span className="text-xs bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full">
                {PROJECT_TYPE_LABEL[project.type]}
              </span>
            </div>
          </div>
          <div className="flex gap-1">
            {(["chat", "wbs", "resources", "context"] as Tab[]).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                  activeTab === tab ? "bg-indigo-500 text-white" : "text-gray-500 hover:bg-gray-100"
                }`}
              >
                {tab === "chat" ? "チャット"
                  : tab === "wbs" ? `WBS (${doneCount}/${tasks.length})`
                  : tab === "resources" ? `資料 (${resources.length})`
                  : "コンテキスト"}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* チャット */}
      {activeTab === "chat" && (
        <div className="flex-1 flex flex-col max-w-4xl mx-auto w-full px-4 py-4">
          {addedTasksNotice.length > 0 && (
            <div className="mb-3 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 flex items-center gap-2">
              <svg className="w-4 h-4 text-emerald-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
              <p className="text-xs text-emerald-700">
                <span className="font-semibold">{addedTasksNotice.length}件</span>をWBSに追加しました：{addedTasksNotice.join("、")}
              </p>
            </div>
          )}

          <div className="flex-1 space-y-3 overflow-y-auto mb-4">
            {messages.length === 0 && (
              <div className="flex items-center justify-center py-16 text-gray-400">
                <p className="text-sm">プロジェクトについて話しかけてください</p>
              </div>
            )}
            {messages.map((m) => (
              <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[80%] px-4 py-2.5 rounded-2xl text-sm whitespace-pre-wrap ${
                    m.role === "user"
                      ? "bg-indigo-500 text-white rounded-br-sm"
                      : "bg-white text-gray-800 shadow-sm rounded-bl-sm"
                  }`}
                >
                  {m.content}
                </div>
              </div>
            ))}
            {sending && (
              <div className="flex justify-start">
                <div className="bg-white px-4 py-2.5 rounded-2xl rounded-bl-sm shadow-sm">
                  <div className="flex gap-1">
                    <div className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: "0ms" }} />
                    <div className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: "150ms" }} />
                    <div className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: "300ms" }} />
                  </div>
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          <div className="flex gap-2">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && e.shiftKey) { e.preventDefault(); sendMessage(); } }}
              placeholder="メッセージを入力... (Shift+Enterで送信)"
              rows={2}
              className="flex-1 border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 resize-none"
            />
            <button
              onClick={sendMessage}
              disabled={sending || !input.trim()}
              className="bg-indigo-500 text-white px-4 rounded-xl hover:bg-indigo-600 disabled:opacity-40 transition-colors shrink-0"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
              </svg>
            </button>
          </div>
        </div>
      )}

      {/* WBS */}
      {activeTab === "wbs" && (
        <div className="max-w-4xl mx-auto w-full px-4 py-4">
          {tasks.length > 0 && (
            <div className="mb-4 bg-white rounded-xl shadow-sm px-4 py-3 flex items-center gap-3">
              <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-indigo-400 rounded-full transition-all duration-700"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <span className="text-xs font-bold text-gray-500 shrink-0">{pct}% 完了</span>
            </div>
          )}

          <div className="bg-white rounded-xl shadow-sm divide-y divide-gray-50">
            {tree.length === 0 && !addingTask && (
              <p className="text-sm text-gray-400 text-center py-8">タスクがありません</p>
            )}
            {tree.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                depth={0}
                onToggle={toggleTask}
                onDelete={deleteTask}
                onToggleToday={toggleToday}
                onEdit={editTask}
                onAddChild={(parentId) => { setAddingTask({ parentId }); setNewTask({ title: "", priority: "medium", deadline: "", note: "" }); }}
              />
            ))}

            {addingTask && (
              <div className={`px-3 py-3 space-y-2 ${addingTask.parentId ? "ml-6" : ""}`}>
                <input
                  autoFocus
                  value={newTask.title}
                  onChange={(e) => setNewTask({ ...newTask, title: e.target.value })}
                  onKeyDown={(e) => { if (e.key === "Enter") createTask(); if (e.key === "Escape") setAddingTask(null); }}
                  placeholder="タスク名"
                  className="w-full border border-indigo-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
                />
                <div className="flex gap-2">
                  <select
                    value={newTask.priority}
                    onChange={(e) => setNewTask({ ...newTask, priority: e.target.value })}
                    className="border border-gray-200 rounded-lg px-2 py-1 text-xs text-gray-600"
                  >
                    <option value="high">高</option>
                    <option value="medium">中</option>
                    <option value="low">低</option>
                  </select>
                  <input
                    type="date"
                    value={newTask.deadline}
                    onChange={(e) => setNewTask({ ...newTask, deadline: e.target.value })}
                    className="border border-gray-200 rounded-lg px-2 py-1 text-xs text-gray-600"
                  />
                  <input
                    value={newTask.note}
                    onChange={(e) => setNewTask({ ...newTask, note: e.target.value })}
                    placeholder="メモ（任意）"
                    className="flex-1 border border-gray-200 rounded-lg px-2 py-1 text-xs"
                  />
                </div>
                <div className="flex gap-2">
                  <button onClick={() => setAddingTask(null)} className="text-xs text-gray-500 hover:text-gray-700">キャンセル</button>
                  <button onClick={createTask} className="text-xs bg-indigo-500 text-white px-3 py-1 rounded-lg hover:bg-indigo-600">追加</button>
                </div>
              </div>
            )}
          </div>

          {!addingTask && (
            <button
              onClick={() => { setAddingTask({}); setNewTask({ title: "", priority: "medium", deadline: "", note: "" }); }}
              className="mt-3 flex items-center gap-1.5 text-sm text-indigo-500 hover:text-indigo-700 font-medium"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
              </svg>
              タスクを追加
            </button>
          )}
        </div>
      )}

      {/* 資料 */}
      {activeTab === "resources" && (
        <div className="max-w-4xl mx-auto w-full px-4 py-4 space-y-4">
          {/* URL追加フォーム */}
          <div className="bg-white rounded-xl shadow-sm p-4">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">資料を追加</p>
            <div className="flex gap-2">
              <input
                value={resourceUrl}
                onChange={(e) => setResourceUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && resourceUrl.trim()) {
                    e.preventDefault();
                    (async () => {
                      setAddingResource(true);
                      const res = await fetch(`/api/projects/${id}/resources`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ url: resourceUrl.trim() }),
                      });
                      const data = await res.json();
                      if (!data.error) {
                        setResources((prev) => [data, ...prev]);
                        setResourceUrl("");
                      }
                      setAddingResource(false);
                    })();
                  }
                }}
                placeholder="https://... （Enterで追加）"
                className="flex-1 border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
              />
              <button
                disabled={!resourceUrl.trim() || addingResource}
                onClick={async () => {
                  if (!resourceUrl.trim()) return;
                  setAddingResource(true);
                  const res = await fetch(`/api/projects/${id}/resources`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ url: resourceUrl.trim() }),
                  });
                  const data = await res.json();
                  if (!data.error) {
                    setResources((prev) => [data, ...prev]);
                    setResourceUrl("");
                  }
                  setAddingResource(false);
                }}
                className="bg-indigo-500 text-white px-4 py-2.5 rounded-xl text-sm font-semibold hover:bg-indigo-600 disabled:opacity-40 transition-colors shrink-0"
              >
                {addingResource ? "追加中..." : "追加"}
              </button>
            </div>
          </div>

          {/* 資料リスト */}
          {resources.length === 0 ? (
            <div className="text-center py-12 text-gray-400 text-sm">
              資料URLを追加してください
            </div>
          ) : (
            <div className="space-y-3">
              {resources.map((r) => {
                const expanded = expandedIds.has(r.id);
                return (
                  <div key={r.id} className="bg-white rounded-xl shadow-sm p-4 space-y-3">
                    {/* ヘッダー行 */}
                    <div className="flex items-start gap-2">
                      <div className="flex-1 min-w-0">
                        {r.title ? (
                          <>
                            <p className="text-sm font-semibold text-gray-800 leading-snug">{r.title}</p>
                            <a
                              href={r.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs text-indigo-400 hover:text-indigo-600 truncate block mt-0.5"
                            >
                              {r.url}
                            </a>
                          </>
                        ) : (
                          <a
                            href={r.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-sm text-indigo-500 hover:text-indigo-700 break-all leading-snug"
                          >
                            {r.url}
                          </a>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={async () => {
                            setSummarizingId(r.id);
                            const res = await fetch(`/api/projects/${id}/resources/${r.id}/summarize`, { method: "POST" });
                            const data = await res.json();
                            if (!data.error) {
                              setResources((prev) => prev.map((x) => x.id === r.id ? data : x));
                              setExpandedIds((prev) => new Set([...prev, r.id]));
                            }
                            setSummarizingId(null);
                          }}
                          disabled={summarizingId === r.id}
                          className="text-xs border border-gray-200 text-gray-500 hover:border-indigo-300 hover:text-indigo-600 px-2 py-1 rounded-lg transition-colors disabled:opacity-50"
                        >
                          {summarizingId === r.id ? "生成中..." : r.summary ? "再要約" : "要約を生成"}
                        </button>
                        <button
                          onClick={async () => {
                            await fetch(`/api/projects/${id}/resources/${r.id}`, { method: "DELETE" });
                            setResources((prev) => prev.filter((x) => x.id !== r.id));
                          }}
                          className="text-gray-300 hover:text-red-400 transition-colors p-1"
                        >
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                      </div>
                    </div>

                    {/* 要約 */}
                    {r.summary && (
                      <div className="border-t border-gray-50 pt-3">
                        <button
                          onClick={() => setExpandedIds((prev) => {
                            const next = new Set(prev);
                            next.has(r.id) ? next.delete(r.id) : next.add(r.id);
                            return next;
                          })}
                          className="flex items-center gap-1 text-xs font-semibold text-gray-400 hover:text-gray-600 mb-2 transition-colors"
                        >
                          <svg
                            className={`w-3 h-3 transition-transform ${expanded ? "rotate-90" : ""}`}
                            fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}
                          >
                            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                          </svg>
                          要約
                        </button>
                        {expanded && (
                          <p className="text-sm text-gray-600 whitespace-pre-wrap leading-relaxed">
                            {r.summary}
                          </p>
                        )}
                      </div>
                    )}

                    {/* 要約なし & 生成中でない場合のヒント */}
                    {!r.summary && summarizingId !== r.id && (
                      <p className="text-xs text-gray-300">「要約を生成」を押すとAIが内容をまとめます</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* コンテキスト */}
      {activeTab === "context" && (
        <div className="max-w-4xl mx-auto w-full px-4 py-4 space-y-4">
          <div className="bg-white rounded-xl shadow-sm p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-gray-700">プロジェクト要約</h3>
              <button
                onClick={generateContext}
                disabled={generatingCtx}
                className="text-xs bg-indigo-50 text-indigo-600 border border-indigo-200 px-3 py-1 rounded-lg hover:bg-indigo-100 disabled:opacity-50"
              >
                {generatingCtx ? "生成中..." : "AIで自動生成"}
              </button>
            </div>
            <textarea
              value={editingSummary}
              onChange={(e) => setEditingSummary(e.target.value)}
              placeholder="プロジェクトの現状・課題・次のアクションなどを記載..."
              rows={8}
              className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 resize-none"
            />
            {context?.updated_at && (
              <p className="text-xs text-gray-400">
                最終更新: {new Date(context.updated_at).toLocaleString("ja-JP")}
              </p>
            )}
            <button
              onClick={saveContext}
              disabled={savingCtx}
              className="w-full py-2 bg-indigo-500 text-white text-sm font-semibold rounded-lg hover:bg-indigo-600 disabled:opacity-50"
            >
              {savingCtx ? "保存中..." : "保存"}
            </button>
          </div>

          {project.description && (
            <div className="bg-white rounded-xl shadow-sm p-4">
              <h3 className="text-sm font-semibold text-gray-700 mb-2">プロジェクト概要</h3>
              <p className="text-sm text-gray-600 whitespace-pre-wrap">{project.description}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
