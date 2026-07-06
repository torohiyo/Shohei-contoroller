"use client";

import { useState, useRef } from "react";
import { Todo, PRIORITY_LABEL } from "@/lib/types";
import { Project } from "@/lib/projectTypes";

// ゼロ摩擦キャプチャ：1行書く or 喋るだけ。構造化・PJ分類はAIの仕事
export default function CaptureBox({ onCaptured, projects = [] }: { onCaptured: (todo: Todo) => void; projects?: Project[] }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recRef = useRef<any>(null);

  const submit = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/capture", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: t }),
      });
      if (res.ok) {
        const todo: Todo = await res.json();
        onCaptured(todo);
        setText("");
        const dl = todo.deadline
          ? new Date(todo.deadline).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })
          : "期限なし";
        const pj = projects.find((p) => p.id === todo.project_id);
        setConfirm(`✓ ${todo.title}（${dl}・${PRIORITY_LABEL[todo.priority]}${pj ? `・📁${pj.name}のWBSにも登録` : ""}）`);
        setTimeout(() => setConfirm(null), 4000);
      }
    } finally {
      setBusy(false);
    }
  };

  const toggleVoice = () => {
    if (recording) { recRef.current?.stop(); return; }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return;
    const rec = new SR();
    rec.lang = "ja-JP";
    rec.interimResults = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rec.onresult = (e: any) => {
      let final = "";
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        if (e.results[i].isFinal) final += e.results[i][0].transcript;
      }
      if (final) setText((prev) => (prev ? prev + " " : "") + final);
    };
    rec.onend = () => setRecording(false);
    rec.onerror = () => setRecording(false);
    recRef.current = rec;
    rec.start();
    setRecording(true);
  };

  return (
    <div className="mb-4">
      <div className="flex items-center gap-2 bg-white rounded-xl shadow-sm px-3 py-2 border-2 border-indigo-100 focus-within:border-indigo-400 transition-colors">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) submit(); }}
          placeholder="やることを1行で（例：金曜までに三菱の提案資料）→ AIが期限・優先度を解釈"
          className="flex-1 text-sm outline-none bg-transparent placeholder:text-gray-300 py-1.5"
          disabled={busy}
        />
        <button
          onClick={toggleVoice}
          className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors shrink-0 ${recording ? "bg-red-100 text-red-500 animate-pulse" : "text-gray-400 hover:text-indigo-500 hover:bg-indigo-50"}`}
          title="音声で入力"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 18.75a6 6 0 006-6v-1.5m-6 7.5a6 6 0 01-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 01-3-3V4.5a3 3 0 116 0v8.25a3 3 0 01-3 3z" />
          </svg>
        </button>
        <button
          onClick={submit}
          disabled={busy || !text.trim()}
          className="px-3 py-1.5 bg-indigo-500 text-white text-xs font-bold rounded-lg disabled:opacity-30 shrink-0"
        >
          {busy ? "解釈中…" : "追加"}
        </button>
      </div>
      {confirm && <p className="text-xs text-emerald-600 mt-1.5 px-1 font-medium">{confirm}</p>}
    </div>
  );
}
