"use client";

import { useState, useEffect } from "react";
import {
  Category, Priority, RecurringType,
  CATEGORY_COLOR, CATEGORY_LABEL, PRIORITY_LABEL,
  RECURRING_LABEL,
} from "@/lib/types";
import { Project } from "@/lib/projectTypes";
import { slotToTime, timeToSlot, parseDateInput, formatDateLabel, buildDeadlineISO } from "@/lib/deadline";
import { useCustomSuggestions } from "@/lib/useCustomSuggestions";

const CATEGORIES: Category[] = ["work", "home", "training", "english", "hobby", "other"];
const PRIORITIES: Priority[] = ["high", "medium", "low"];
const RECURRING_TYPES: RecurringType[] = ["daily", "weekly", "biweekly", "monthly"];
const WEEK_DAYS = ["日", "月", "火", "水", "木", "金", "土"];

interface AddParams {
  title: string;
  category: Category;
  priority: Priority;
  deadline?: string;
  note?: string;
  project_id?: string;
  recurring?: {
    type: RecurringType;
    weekDays?: number[];
    monthDay?: number;
    deadlineTimeSlot?: number;
  };
}

interface Props {
  onAdd: (params: AddParams) => void;
  onClose: () => void;
  projects?: Project[];
}

export default function AddTodoModal({ onAdd, onClose, projects }: Props) {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<Category>("work");
  const [priority, setPriority] = useState<Priority>("medium");
  const [note, setNote] = useState("");
  const [projectId, setProjectId] = useState<string | undefined>(undefined);

  const [deadlineDate, setDeadlineDate] = useState<Date>(new Date());
  const [timeSlot, setTimeSlot] = useState(42); // work default: 21:00
  const [dateInput, setDateInput] = useState("");
  const [manualTime, setManualTime] = useState("21:00");
  const [mtgWarning, setMtgWarning] = useState<string | null>(null);

  const [isRecurring, setIsRecurring] = useState(false);
  const [recurringType, setRecurringType] = useState<RecurringType>("daily");
  const [weekDays, setWeekDays] = useState<number[]>([1, 2, 3, 4, 5]); // 月〜金
  const [monthDay, setMonthDay] = useState(new Date().getDate());

  const { suggestions } = useCustomSuggestions();

  // MTG check: fetch calendar events for the deadline date
  useEffect(() => {
    if (isRecurring) { setMtgWarning(null); return; }
    const y = deadlineDate.getFullYear();
    const m = String(deadlineDate.getMonth() + 1).padStart(2, "0");
    const d = String(deadlineDate.getDate()).padStart(2, "0");
    fetch(`/api/calendar?date=${y}-${m}-${d}`)
      .then((r) => r.json())
      .then((data) => {
        const evts: Array<{ title: string; start: string; isAllDay: boolean }> = data.events ?? [];
        const mtgs = evts.filter((e) => !e.isAllDay && !e.title.startsWith("[task]"));
        if (mtgs.length === 0) { setMtgWarning(null); return; }
        const first = mtgs[0];
        const t = new Date(first.start);
        const hh = String(t.getHours()).padStart(2, "0");
        const mm = String(t.getMinutes()).padStart(2, "0");
        setMtgWarning(`当日 ${hh}:${mm}「${first.title}」があります。それまでに完了することをおすすめします`);
      })
      .catch(() => setMtgWarning(null));
  }, [deadlineDate, isRecurring]);

  function handleCategoryChange(c: Category) {
    setCategory(c);
    if (c === "work") {
      setTimeSlot(42);
      setManualTime(slotToTime(42));
    }
  }

  function commitDateInput() {
    if (!dateInput.trim()) return;
    const parsed = parseDateInput(dateInput);
    if (parsed) setDeadlineDate(parsed);
    setDateInput("");
  }

  function handleManualTime(val: string) {
    setManualTime(val);
    const match = val.match(/^(\d{1,2}):(\d{2})$/);
    if (match) {
      const slot = timeToSlot(val);
      if (slot >= 0 && slot <= 48) setTimeSlot(slot);
    }
  }

  function toggleWeekDay(d: number) {
    setWeekDays((prev) => prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;

    const deadline = isRecurring ? undefined : buildDeadlineISO(deadlineDate, timeSlot);
    onAdd({
      title: title.trim(),
      category,
      priority,
      deadline,
      note,
      project_id: projectId,
      recurring: isRecurring ? {
        type: recurringType,
        weekDays: (recurringType === "weekly" || recurringType === "biweekly") ? weekDays : undefined,
        monthDay: recurringType === "monthly" ? monthDay : undefined,
        deadlineTimeSlot: timeSlot,
      } : undefined,
    });
    onClose();
  }

  const priorityStyles: Record<Priority, string> = {
    high: "border-red-400 bg-red-50 text-red-500",
    medium: "border-amber-400 bg-amber-50 text-amber-500",
    low: "border-gray-300 bg-gray-50 text-gray-400",
  };

  const currentSuggestions = suggestions[category] ?? [];

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-2xl p-6 shadow-xl max-h-[92vh] overflow-y-auto">
        <h2 className="text-lg font-semibold mb-5">タスク追加</h2>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">

          {/* カテゴリ */}
          <div>
            <label className="text-xs font-semibold text-gray-400 uppercase tracking-wide block mb-1.5">カテゴリ</label>
            <div className="grid grid-cols-3 gap-1.5">
              {CATEGORIES.map((c) => {
                const col = CATEGORY_COLOR[c];
                const active = category === c;
                return (
                  <button key={c} type="button" onClick={() => handleCategoryChange(c)}
                    className={`py-2 rounded-xl border-2 text-xs font-semibold transition-colors ${active ? `${col.bg} ${col.text} ${col.border}` : "border-gray-200 text-gray-400"}`}>
                    {CATEGORY_LABEL[c]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* タイトル + サジェスト */}
          <div>
            <label className="text-xs font-semibold text-gray-400 uppercase tracking-wide block mb-1.5">タイトル</label>
            <input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="タスクを入力"
              className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm bg-gray-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {currentSuggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setTitle(s)}
                  className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
                    title === s
                      ? `${CATEGORY_COLOR[category].bg} ${CATEGORY_COLOR[category].text} ${CATEGORY_COLOR[category].border}`
                      : "border-gray-200 text-gray-400 hover:border-gray-300"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          {/* 優先度 */}
          <div>
            <label className="text-xs font-semibold text-gray-400 uppercase tracking-wide block mb-1.5">優先度</label>
            <div className="flex gap-2">
              {PRIORITIES.map((p) => (
                <button key={p} type="button" onClick={() => setPriority(p)}
                  className={`flex-1 py-2 rounded-xl border-2 text-sm font-semibold transition-colors ${priority === p ? priorityStyles[p] : "border-gray-200 text-gray-400"}`}>
                  {PRIORITY_LABEL[p]}
                </button>
              ))}
            </div>
          </div>

          {/* プロジェクト */}
          {projects && projects.length > 0 && (
            <div>
              <label className="text-xs font-semibold text-gray-400 uppercase tracking-wide block mb-1.5">プロジェクト（任意）</label>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setProjectId(undefined)}
                  className={`px-3 py-1.5 rounded-xl border-2 text-xs font-semibold transition-colors ${!projectId ? "border-indigo-400 bg-indigo-50 text-indigo-600" : "border-gray-200 text-gray-400 hover:border-gray-300"}`}
                >
                  なし
                </button>
                {projects.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setProjectId(p.id)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border-2 text-xs font-semibold transition-colors"
                    style={
                      projectId === p.id
                        ? { borderColor: p.color, backgroundColor: p.color + "18", color: p.color }
                        : { borderColor: "#e5e7eb", color: "#6b7280" }
                    }
                  >
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                    {p.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 定期タスク */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold text-gray-400 uppercase tracking-wide">繰り返し</label>
              <button
                type="button"
                onClick={() => setIsRecurring(!isRecurring)}
                className={`w-10 h-5 rounded-full transition-colors relative ${isRecurring ? "bg-indigo-500" : "bg-gray-200"}`}
              >
                <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${isRecurring ? "translate-x-5" : "translate-x-0.5"}`} />
              </button>
            </div>

            {isRecurring && (
              <div className="border border-gray-200 rounded-xl p-3 bg-gray-50 space-y-3">
                <div className="flex gap-1.5">
                  {RECURRING_TYPES.map((r) => (
                    <button key={r} type="button" onClick={() => setRecurringType(r)}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-semibold border-2 transition-colors ${recurringType === r ? "border-indigo-400 bg-indigo-50 text-indigo-600" : "border-gray-200 text-gray-400"}`}>
                      {RECURRING_LABEL[r]}
                    </button>
                  ))}
                </div>

                {(recurringType === "weekly" || recurringType === "biweekly") && (
                  <div className="flex gap-1">
                    {WEEK_DAYS.map((d, i) => (
                      <button key={i} type="button" onClick={() => toggleWeekDay(i)}
                        className={`flex-1 py-1 rounded-lg text-xs font-semibold border transition-colors ${weekDays.includes(i) ? "border-indigo-400 bg-indigo-50 text-indigo-600" : "border-gray-200 text-gray-400"}`}>
                        {d}
                      </button>
                    ))}
                  </div>
                )}

                {recurringType === "monthly" && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-gray-400">毎月</span>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={monthDay}
                      onChange={(e) => setMonthDay(parseInt(e.target.value))}
                      className="w-16 text-sm border border-gray-200 rounded-lg px-2 py-1 text-center focus:outline-none focus:ring-2 focus:ring-indigo-400"
                    />
                    <span className="text-xs text-gray-400">日</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* デッドライン（繰り返し時は時刻のみ） */}
          <div>
            <label className="text-xs font-semibold text-gray-400 uppercase tracking-wide block mb-2">
              {isRecurring ? "デッドライン（時刻）" : "デッドライン"}
            </label>
            {mtgWarning && (
              <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mb-2 text-xs text-amber-700">
                <span className="mt-0.5">⚠️</span>
                <span>{mtgWarning}</span>
              </div>
            )}
            <div className="border border-gray-200 rounded-xl p-4 bg-gray-50 space-y-3">
              {!isRecurring && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-gray-400 w-8">日付</span>
                  <span className="text-sm font-semibold text-indigo-600 bg-indigo-50 border border-indigo-200 rounded-lg px-3 py-1.5 shrink-0">
                    {formatDateLabel(deadlineDate)}
                  </span>
                  <input
                    value={dateInput}
                    onChange={(e) => setDateInput(e.target.value)}
                    onBlur={commitDateInput}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commitDateInput(); } }}
                    placeholder="0504 / 2dl / 1wl"
                    className="flex-1 text-sm border border-gray-200 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-white"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-gray-400">時間</span>
                  <span className="text-base font-bold text-indigo-600 tabular-nums">{slotToTime(timeSlot)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-gray-300">0:00</span>
                  <input type="range" min={0} max={48} value={timeSlot}
                    onChange={(e) => { const s = parseInt(e.target.value); setTimeSlot(s); setManualTime(slotToTime(s)); }}
                    className="flex-1 accent-indigo-500" />
                  <span className="text-xs text-gray-300">24:00</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-gray-400">手入力</span>
                  <input type="text" value={manualTime} onChange={(e) => handleManualTime(e.target.value)}
                    placeholder="14:30"
                    className="w-20 text-sm border border-gray-200 rounded-lg px-2 py-1 text-center focus:outline-none focus:ring-2 focus:ring-indigo-400" />
                </div>
              </div>
            </div>
          </div>

          {/* メモ */}
          <div>
            <label className="text-xs font-semibold text-gray-400 uppercase tracking-wide block mb-1.5">メモ（任意）</label>
            <textarea value={note} onChange={(e) => setNote(e.target.value)}
              placeholder="詳細やメモを入力" rows={2}
              className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm bg-gray-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none" />
          </div>

          <button type="submit" disabled={!title.trim()}
            className="w-full bg-indigo-500 text-white rounded-xl py-3.5 font-semibold text-sm disabled:opacity-40 transition-opacity">
            {isRecurring ? "定期タスクとして追加" : "追加する"}
          </button>
        </form>
      </div>
    </div>
  );
}
