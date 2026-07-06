"use client";

import { useEffect, useState } from "react";
import { Todo, CATEGORY_COLOR, CATEGORY_LABEL, PRIORITY_COLOR, PRIORITY_LABEL } from "@/lib/types";
import { Project } from "@/lib/projectTypes";

interface Props {
  todo: Todo;
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
  onUpdate?: (id: string, updates: Partial<Pick<Todo, "title" | "deadline">>) => void;
  projects?: Project[];
}

function formatDeadline(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const diff = d.getTime() - now.getTime();
  const mins = Math.floor(diff / 60000);

  const month = d.getMonth() + 1;
  const day = d.getDate();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const dateStr = `${month}/${day} ${hh}:${mm}`;

  if (diff < 0) {
    const a = Math.abs(mins);
    const rel = a < 60 ? `${a}分超過` : `${Math.floor(a / 60)}時間${a % 60 > 0 ? a % 60 + "分" : ""}超過`;
    return { dateStr, rel, overdue: true };
  }
  if (mins < 60) return { dateStr, rel: `あと${mins}分`, overdue: false };
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return { dateStr, rel: `あと${hrs}時間${rem > 0 ? rem + "分" : ""}`, overdue: false };
}

function deadlineToInputs(iso: string) {
  const d = new Date(iso);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return { date: `${year}-${month}-${day}`, time: `${hh}:${mm}` };
}

export default function TodoItem({ todo, onToggle, onDelete, onUpdate, projects }: Props) {
  const done = todo.status === "completed";
  const col = CATEGORY_COLOR[todo.category];
  const noteMatch = !todo.project_id && todo.note ? todo.note.match(/^\[(.+?)\]\s*(.*)/) : null;
  const projectFromNote = noteMatch ? projects?.find((p) => p.name === noteMatch[1]) : undefined;
  const project = (todo.project_id ? projects?.find((p) => p.id === todo.project_id) : undefined) ?? projectFromNote;
  const displayNote = projectFromNote && noteMatch ? (noteMatch[2] || undefined) : todo.note;
  const [, setTick] = useState(0);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(todo.title);
  const [editDate, setEditDate] = useState(todo.deadline ? deadlineToInputs(todo.deadline).date : "");
  const [editTime, setEditTime] = useState(todo.deadline ? deadlineToInputs(todo.deadline).time : "");

  useEffect(() => {
    if (!todo.deadline || done) return;
    const id = setInterval(() => setTick((t) => t + 1), 30000);
    return () => clearInterval(id);
  }, [todo.deadline, done]);

  const deadlineInfo = todo.deadline && !done ? formatDeadline(todo.deadline) : null;

  function saveEdit() {
    if (!onUpdate) return;
    let deadline: string | undefined = undefined;
    if (editDate) {
      const timeStr = editTime || "23:59";
      deadline = new Date(`${editDate}T${timeStr}:00`).toISOString();
    }
    onUpdate(todo.id, { title: editTitle.trim() || todo.title, deadline });
    setEditing(false);
  }

  if (editing) {
    return (
      <div className="bg-white rounded-xl px-4 py-3.5 shadow-sm border border-indigo-200">
        <input
          autoFocus
          value={editTitle}
          onChange={(e) => setEditTitle(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") saveEdit(); if (e.key === "Escape") setEditing(false); }}
          className="w-full text-sm font-medium border border-gray-200 rounded-lg px-3 py-2 mb-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <div className="flex items-center gap-2 mb-3">
          <input
            type="date"
            value={editDate}
            onChange={(e) => setEditDate(e.target.value)}
            className="flex-1 text-sm border border-gray-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-400"
          />
          <input
            type="time"
            value={editTime}
            onChange={(e) => setEditTime(e.target.value)}
            className="w-28 text-sm border border-gray-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-400"
          />
        </div>
        <div className="flex gap-2">
          <button onClick={saveEdit} className="flex-1 bg-indigo-500 text-white rounded-lg py-1.5 text-xs font-semibold">保存</button>
          <button onClick={() => setEditing(false)} className="flex-1 bg-gray-100 text-gray-500 rounded-lg py-1.5 text-xs font-semibold">キャンセル</button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`flex items-center gap-3 bg-white rounded-xl px-4 py-3.5 shadow-sm border border-l-[5px] transition-colors ${
        deadlineInfo?.overdue ? "border-red-300 bg-red-50 border-l-red-500" : `border-gray-100 ${col.border}`
      }`}
    >
      <button
        onClick={() => onToggle(todo.id)}
        className="shrink-0 w-6 h-6 rounded-full border-2 flex items-center justify-center transition-colors"
        style={{
          borderColor: done ? "#10B981" : "#D1D5DB",
          backgroundColor: done ? "#10B981" : "transparent",
        }}
      >
        {done && (
          <svg className="w-3.5 h-3.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        )}
      </button>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className={`text-xs font-bold ${PRIORITY_COLOR[todo.priority]}`}>
            {PRIORITY_LABEL[todo.priority]}
          </span>
          <p className={`text-sm font-medium truncate ${done ? "line-through text-gray-400" : "text-gray-900"}`}>
            {todo.title}
          </p>
        </div>
        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
          {deadlineInfo && (
            <span className={`text-xs font-semibold ${deadlineInfo.overdue ? "text-red-500" : "text-gray-400"}`}>
              {deadlineInfo.dateStr} ({deadlineInfo.rel})
            </span>
          )}
          {displayNote && !deadlineInfo && (
            <p className="text-xs text-gray-400 truncate">{displayNote}</p>
          )}
          {project && (
            <span className="flex items-center gap-1 text-xs font-semibold shrink-0" style={{ color: project.color }}>
              <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: project.color }} />
              {project.name}
            </span>
          )}
        </div>
      </div>

      <span className={`shrink-0 text-xs font-bold px-2 py-1 rounded-md text-white ${done ? "bg-gray-300" : col.solid}`}>
        {CATEGORY_LABEL[todo.category]}
      </span>

      {onUpdate && (
        <button onClick={() => setEditing(true)} className="shrink-0 text-gray-300 hover:text-indigo-400 transition-colors">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
          </svg>
        </button>
      )}

      <button onClick={() => onDelete(todo.id)} className="shrink-0 text-gray-300 hover:text-red-400 transition-colors">
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
        </svg>
      </button>
    </div>
  );
}
