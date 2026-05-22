"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  Project, ProjectType, ClientStatus,
  PROJECT_TYPE_LABEL, PROJECT_COLORS, CLIENT_STATUSES, CLIENT_STATUS_COLOR,
} from "@/lib/projectTypes";

function EditModal({ project, onClose, onUpdated }: { project: Project; onClose: () => void; onUpdated: (p: Project) => void }) {
  const [form, setForm] = useState({
    name: project.name,
    type: project.type as ProjectType,
    status: (project.status ?? "営業中") as ClientStatus,
    description: project.description ?? "",
    color: project.color,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit() {
    if (!form.name.trim()) { setError("プロジェクト名を入力してください"); return; }
    setSaving(true);
    try {
      const res = await fetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (data.error) { setError(data.error); setSaving(false); return; }
      onUpdated(data);
    } catch {
      setError("更新に失敗しました");
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-base font-bold text-gray-900">プロジェクトを編集</h2>
        {error && <p className="text-xs text-red-500 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
        <div className="space-y-3">
          <div>
            <label className="text-xs font-medium text-gray-500">プロジェクト名</label>
            <input
              autoFocus
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              onKeyDown={(e) => { if (e.key === "Enter" && e.shiftKey) handleSubmit(); if (e.key === "Escape") onClose(); }}
              className="w-full mt-1 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-gray-500">種別</label>
            <div className="flex gap-2 mt-1">
              {(["client", "product", "other"] as ProjectType[]).map((t) => (
                <button key={t} type="button" onClick={() => setForm({ ...form, type: t })}
                  className={`flex-1 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                    form.type === t ? "bg-indigo-500 text-white border-indigo-500" : "bg-white text-gray-500 border-gray-200 hover:border-indigo-300"
                  }`}>
                  {PROJECT_TYPE_LABEL[t]}
                </button>
              ))}
            </div>
          </div>
          {form.type === "client" && (
            <div>
              <label className="text-xs font-medium text-gray-500">ステータス</label>
              <div className="flex flex-col gap-1.5 mt-1">
                {CLIENT_STATUSES.map((s) => (
                  <button key={s} type="button" onClick={() => setForm({ ...form, status: s })}
                    className={`py-2 px-3 rounded-lg text-xs font-semibold border text-left transition-colors ${
                      form.status === s
                        ? `${CLIENT_STATUS_COLOR[s].bg} ${CLIENT_STATUS_COLOR[s].text} border-current`
                        : "bg-white text-gray-500 border-gray-200 hover:border-gray-300"
                    }`}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div>
            <label className="text-xs font-medium text-gray-500">概要（任意）</label>
            <textarea
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="プロジェクトの概要・目的"
              rows={2}
              className="w-full mt-1 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 resize-none"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-gray-500">カラー</label>
            <div className="flex gap-2 mt-1 flex-wrap">
              {PROJECT_COLORS.map((c) => (
                <button key={c} type="button" onClick={() => setForm({ ...form, color: c })}
                  className={`w-6 h-6 rounded-full transition-transform ${form.color === c ? "scale-125 ring-2 ring-offset-1 ring-gray-400" : ""}`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="flex gap-2 pt-2">
          <button type="button" onClick={onClose}
            className="flex-1 py-2.5 rounded-lg border border-gray-200 text-sm text-gray-500 hover:bg-gray-50">
            キャンセル
          </button>
          <button type="button" onClick={handleSubmit} disabled={saving || !form.name.trim()}
            className="flex-1 py-2.5 rounded-lg bg-indigo-500 text-white text-sm font-semibold hover:bg-indigo-600 disabled:opacity-50">
            {saving ? "保存中..." : "保存"}
          </button>
        </div>
      </div>
    </div>
  );
}

function CreateModal({ onClose, onCreated }: { onClose: () => void; onCreated: (p: Project) => void }) {
  const [form, setForm] = useState({
    name: "",
    type: "client" as ProjectType,
    status: "営業中" as ClientStatus,
    description: "",
    color: PROJECT_COLORS[0],
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit() {
    if (!form.name.trim()) { setError("プロジェクト名を入力してください"); return; }
    setSaving(true);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (data.error) { setError(data.error); setSaving(false); return; }
      onCreated(data);
    } catch {
      setError("作成に失敗しました");
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-base font-bold text-gray-900">新規プロジェクト</h2>

        {error && <p className="text-xs text-red-500 bg-red-50 rounded-lg px-3 py-2">{error}</p>}

        <div className="space-y-3">
          <div>
            <label className="text-xs font-medium text-gray-500">プロジェクト名</label>
            <input
              autoFocus
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              onKeyDown={(e) => { if (e.key === "Enter" && e.shiftKey) handleSubmit(); if (e.key === "Escape") onClose(); }}
              placeholder="例: GMO, 株式トークン"
              className="w-full mt-1 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
            />
          </div>

          <div>
            <label className="text-xs font-medium text-gray-500">種別</label>
            <div className="flex gap-2 mt-1">
              {(["client", "product", "other"] as ProjectType[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setForm({ ...form, type: t })}
                  className={`flex-1 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                    form.type === t
                      ? "bg-indigo-500 text-white border-indigo-500"
                      : "bg-white text-gray-500 border-gray-200 hover:border-indigo-300"
                  }`}
                >
                  {PROJECT_TYPE_LABEL[t]}
                </button>
              ))}
            </div>
          </div>

          {form.type === "client" && (
            <div>
              <label className="text-xs font-medium text-gray-500">ステータス</label>
              <div className="flex flex-col gap-1.5 mt-1">
                {CLIENT_STATUSES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setForm({ ...form, status: s })}
                    className={`py-2 px-3 rounded-lg text-xs font-semibold border text-left transition-colors ${
                      form.status === s
                        ? `${CLIENT_STATUS_COLOR[s].bg} ${CLIENT_STATUS_COLOR[s].text} border-current`
                        : "bg-white text-gray-500 border-gray-200 hover:border-gray-300"
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className="text-xs font-medium text-gray-500">概要（任意）</label>
            <textarea
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="プロジェクトの概要・目的"
              rows={2}
              className="w-full mt-1 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 resize-none"
            />
          </div>

          <div>
            <label className="text-xs font-medium text-gray-500">カラー</label>
            <div className="flex gap-2 mt-1 flex-wrap">
              {PROJECT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setForm({ ...form, color: c })}
                  className={`w-6 h-6 rounded-full transition-transform ${form.color === c ? "scale-125 ring-2 ring-offset-1 ring-gray-400" : ""}`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="flex gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-lg border border-gray-200 text-sm text-gray-500 hover:bg-gray-50"
          >
            キャンセル
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={saving || !form.name.trim()}
            className="flex-1 py-2.5 rounded-lg bg-indigo-500 text-white text-sm font-semibold hover:bg-indigo-600 disabled:opacity-50"
          >
            {saving ? "作成中..." : "作成"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function ProjectsPage() {
  const router = useRouter();
  const { data: session, status } = useSession();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);

  useEffect(() => {
    if (status === "authenticated") {
      fetch("/api/projects")
        .then((r) => r.json())
        .then((d) => setProjects(Array.isArray(d) ? d : []))
        .catch(() => {})
        .finally(() => setLoading(false));
    } else if (status === "unauthenticated") {
      router.push("/");
    }
  }, [status, router]);

  async function deleteProject(id: string) {
    if (!confirm("このプロジェクトを削除しますか？")) return;
    await fetch(`/api/projects/${id}`, { method: "DELETE" });
    setProjects((prev) => prev.filter((p) => p.id !== id));
  }

  async function updateStatus(project: Project, newStatus: ClientStatus) {
    const res = await fetch(`/api/projects/${project.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: newStatus }),
    });
    const data = await res.json();
    if (!data.error) setProjects((prev) => prev.map((p) => p.id === project.id ? { ...p, status: newStatus } : p));
  }

  if (status === "loading" || loading) {
    return <div className="min-h-screen flex items-center justify-center text-gray-400">読み込み中...</div>;
  }

  const clients = projects.filter((p) => p.type === "client");
  const products = projects.filter((p) => p.type === "product");
  const others = projects.filter((p) => p.type === "other");

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-100 sticky top-0 z-10">
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={() => router.push("/")} className="block">
              <img src="/logo.png" alt="Shohei's Controller" className="h-7 w-auto" />
            </button>
          </div>
          <button
            onClick={() => setShowModal(true)}
            className="flex items-center gap-1.5 bg-indigo-500 text-white text-xs font-semibold rounded-lg px-3 py-1.5 hover:bg-indigo-600 transition-colors"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            新規作成
          </button>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-6 space-y-8">
        {[{ label: "クライアント", list: clients }, { label: "商材", list: products }, { label: "その他", list: others }].map(({ label, list }) => (
          <section key={label}>
            <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">{label}</h2>
            {list.length === 0 ? (
              <p className="text-sm text-gray-400 bg-white rounded-xl px-4 py-6 text-center shadow-sm">
                {label}プロジェクトはまだありません
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {list.map((p) => (
                  <div
                    key={p.id}
                    className="bg-white rounded-xl shadow-sm px-4 py-4 hover:shadow-md transition-shadow flex items-start gap-3 group"
                  >
                    <div className="w-3 h-3 rounded-full mt-1.5 shrink-0" style={{ backgroundColor: p.color }} />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-900 truncate">{p.name}</p>
                      {p.type === "client" && p.status && (
                        <div className="mt-1">
                          <select
                            value={p.status}
                            onChange={(e) => updateStatus(p, e.target.value as ClientStatus)}
                            className={`text-xs font-medium px-2 py-0.5 rounded-full border-0 cursor-pointer ${CLIENT_STATUS_COLOR[p.status as ClientStatus]?.bg} ${CLIENT_STATUS_COLOR[p.status as ClientStatus]?.text}`}
                          >
                            {CLIENT_STATUSES.map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </select>
                        </div>
                      )}
                      {p.description && <p className="text-xs text-gray-400 mt-1 line-clamp-2">{p.description}</p>}
                      <p className="text-xs text-gray-300 mt-1">
                        {new Date(p.created_at).toLocaleDateString("ja-JP")}
                      </p>
                      {/* 4 navigation buttons */}
                      <div className="grid grid-cols-2 gap-1.5 mt-2.5">
                        {([
                          { label: "チャット", tab: "chat" },
                          { label: "WBS", tab: "wbs" },
                          { label: "資料", tab: "resources" },
                          { label: "コンテキスト", tab: "context" },
                        ] as const).map(({ label, tab }) => (
                          <button
                            key={tab}
                            onClick={() => router.push(`/projects/${p.id}?tab=${tab}`)}
                            className="text-xs text-gray-600 hover:text-indigo-600 border border-gray-200 hover:border-indigo-300 hover:bg-indigo-50 rounded-lg px-2 py-1.5 transition-colors text-center font-medium"
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex flex-col items-center gap-1 opacity-0 group-hover:opacity-100 transition-all shrink-0 mt-0.5">
                      <button
                        onClick={(e) => { e.stopPropagation(); setEditingProject(p); }}
                        className="text-gray-300 hover:text-indigo-400 transition-colors"
                        title="編集"
                      >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                        </svg>
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); deleteProject(p.id); }}
                        className="text-gray-300 hover:text-red-400 transition-colors"
                        title="削除"
                      >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ))}
      </main>

      {showModal && (
        <CreateModal
          onClose={() => setShowModal(false)}
          onCreated={(p) => {
            setProjects((prev) => [p, ...prev]);
            setShowModal(false);
          }}
        />
      )}
      {editingProject && (
        <EditModal
          project={editingProject}
          onClose={() => setEditingProject(null)}
          onUpdated={(updated) => {
            setProjects((prev) => prev.map((p) => p.id === updated.id ? updated : p));
            setEditingProject(null);
          }}
        />
      )}
    </div>
  );
}
