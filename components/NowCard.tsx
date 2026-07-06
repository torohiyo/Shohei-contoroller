"use client";

import { useState, useEffect, useCallback } from "react";
import { Todo, CATEGORY_LABEL, CATEGORY_COLOR } from "@/lib/types";
import { NowPick } from "@/lib/nowPick";

// 「今これだけやれ」カード：選択肢を消して着手だけさせる
export default function NowCard({
  pick,
  projectName,
  onComplete,
  onSkip,
  onBrokenDown,
}: {
  pick: NowPick;
  projectName?: string;
  onComplete: (id: string) => void;
  onSkip: (id: string) => void;
  onBrokenDown: (id: string, firstStep: string) => void;
}) {
  const { todo, reason } = pick;
  const [timer, setTimer] = useState<number | null>(null); // 残り秒
  const [steps, setSteps] = useState<string[] | null>(null);
  const [breaking, setBreaking] = useState(false);
  const [celebrate, setCelebrate] = useState(false);

  useEffect(() => { setTimer(null); setSteps(null); }, [todo.id]);

  useEffect(() => {
    if (timer === null || timer <= 0) return;
    const id = setInterval(() => setTimer((t) => (t !== null ? t - 1 : null)), 1000);
    return () => clearInterval(id);
  }, [timer !== null && timer > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const complete = useCallback(() => {
    setCelebrate(true);
    setTimeout(() => { setCelebrate(false); onComplete(todo.id); }, 600);
  }, [todo.id, onComplete]);

  const breakdown = async () => {
    if (breaking) return;
    setBreaking(true);
    try {
      const res = await fetch("/api/breakdown", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ todoId: todo.id, title: todo.title, note: todo.note }),
      });
      if (res.ok) {
        const data = await res.json();
        setSteps(data.steps);
        if (data.steps?.[0]) onBrokenDown(todo.id, data.steps[0]);
      }
    } finally {
      setBreaking(false);
    }
  };

  const deadlineLabel = todo.deadline
    ? new Date(todo.deadline).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })
    : null;
  const overdue = todo.deadline ? new Date(todo.deadline) < new Date() : false;
  const cat = CATEGORY_COLOR[todo.category];

  return (
    <div className={`relative rounded-2xl p-5 mb-5 shadow-lg transition-all duration-300 ${celebrate ? "scale-95 opacity-50" : ""} bg-gradient-to-br from-indigo-500 to-indigo-600 text-white overflow-hidden`}>
      {celebrate && (
        <div className="absolute inset-0 flex items-center justify-center text-5xl z-10">🎉</div>
      )}
      <div className="flex items-center gap-2 mb-2">
        <span className="text-[10px] font-black tracking-widest bg-white/20 rounded-full px-2.5 py-0.5">NOW — 今これだけ</span>
        <span className={`text-[10px] rounded-full px-2 py-0.5 ${cat.bg} ${cat.text}`}>{CATEGORY_LABEL[todo.category]}</span>
        {projectName && (
          <span className="text-[10px] font-bold rounded-full px-2 py-0.5 bg-white/20">📁 {projectName}</span>
        )}
        {deadlineLabel && (
          <span className={`text-[10px] font-bold rounded-full px-2 py-0.5 ${overdue ? "bg-red-400 text-white" : "bg-white/20"}`}>
            {overdue ? "期限超過 " : "〆 "}{deadlineLabel}
          </span>
        )}
      </div>

      <h2 className="text-xl font-bold leading-snug mb-1">{todo.title}</h2>
      <p className="text-xs text-indigo-100 mb-3">{reason}</p>

      {todo.firstStep && !steps && (
        <p className="text-sm bg-white/15 rounded-lg px-3 py-2 mb-3">▶ まず: {todo.firstStep}</p>
      )}
      {steps && (
        <ol className="text-sm bg-white/15 rounded-lg px-3 py-2 mb-3 space-y-1">
          {steps.map((s, i) => (
            <li key={i} className={i === 0 ? "font-bold" : "opacity-80"}>{i + 1}. {s}</li>
          ))}
        </ol>
      )}

      {timer !== null && (
        <div className="mb-3 text-center">
          {timer > 0 ? (
            <p className="text-3xl font-black tabular-nums">{Math.floor(timer / 60)}:{String(timer % 60).padStart(2, "0")}</p>
          ) : (
            <p className="text-sm font-bold">⏰ 5分経過！ノッてきたならそのまま続けよう</p>
          )}
        </div>
      )}

      <div className="grid grid-cols-4 gap-2">
        <button onClick={complete} className="bg-white text-indigo-600 rounded-xl py-2.5 text-sm font-black hover:bg-indigo-50 transition-colors">
          ✓ 完了
        </button>
        <button
          onClick={() => setTimer(timer === null ? 300 : null)}
          className={`rounded-xl py-2.5 text-xs font-bold transition-colors ${timer !== null ? "bg-white/30" : "bg-white/15 hover:bg-white/25"}`}
        >
          {timer !== null ? "やめる" : "5分だけ"}
        </button>
        <button onClick={breakdown} disabled={breaking} className="bg-white/15 hover:bg-white/25 rounded-xl py-2.5 text-xs font-bold transition-colors disabled:opacity-50">
          {breaking ? "分解中…" : "分解して"}
        </button>
        <button onClick={() => onSkip(todo.id)} className="bg-white/15 hover:bg-white/25 rounded-xl py-2.5 text-xs font-bold transition-colors">
          あとで
        </button>
      </div>
    </div>
  );
}
