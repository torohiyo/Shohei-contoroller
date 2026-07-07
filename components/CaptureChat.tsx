"use client";

// キャプチャ後の対話ポップアップ：何を・いつ・どのPJ・どこ(カレンダー)に作ったかを伝え、訂正も受ける
import { useState, useRef, useEffect } from "react";
import { Todo, CATEGORY_LABEL, PRIORITY_LABEL } from "@/lib/types";

type TodoRich = Todo & { projectName?: string | null; autoPlaced?: boolean };
type Msg = { role: "bot" | "user"; text: string };

function summarize(t: TodoRich): string {
  const lines = [`「${t.title}」で登録したよ。`];
  lines.push(`・期限：${t.deadline ? new Date(t.deadline).toLocaleString("ja-JP", { month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit" }) : "なし"}`);
  lines.push(`・優先度：${PRIORITY_LABEL[t.priority]} ／ 種別：${CATEGORY_LABEL[t.category]}`);
  lines.push(`・プロジェクト：${t.projectName ? `${t.projectName}（WBSにも登録）` : "なし"}`);
  lines.push(`・カレンダー：${t.scheduledAt ? `${new Date(t.scheduledAt).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })}〜 に配置 🗓` : "未配置"}`);
  if (t.firstStep) lines.push(`・まず：${t.firstStep}`);
  return lines.join("\n");
}

export default function CaptureChat({ todo, onClose, onChanged }: { todo: TodoRich; onClose: () => void; onChanged: () => void }) {
  const [cur, setCur] = useState<TodoRich>(todo);
  const [msgs, setMsgs] = useState<Msg[]>([{ role: "bot", text: summarize(todo) }]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs]);

  const send = async () => {
    const t = input.trim();
    if (!t || busy) return;
    setInput("");
    setMsgs((m) => [...m, { role: "user", text: t }]);
    setBusy(true);
    try {
      const res = await fetch("/api/capture/refine", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ todoId: cur.id, text: t }),
      });
      if (res.ok) {
        const data = await res.json();
        setCur(data.todo);
        setMsgs((m) => [...m, { role: "bot", text: data.reply }, { role: "bot", text: summarize(data.todo) }]);
        onChanged();
      } else {
        setMsgs((m) => [...m, { role: "bot", text: "うまく直せなかった…別の言い方で教えて。" }]);
      }
    } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="bg-white w-full max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[80vh]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-100">
          <span className="w-7 h-7 rounded-full bg-indigo-500 text-white flex items-center justify-center text-sm">🤖</span>
          <p className="text-sm font-bold text-gray-800">コントローラー</p>
          <button onClick={onClose} className="ml-auto text-gray-300 hover:text-gray-500 text-xl leading-none">×</button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
          {msgs.map((m, i) => (
            <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className={`text-sm whitespace-pre-line rounded-2xl px-3 py-2 max-w-[85%] ${m.role === "user" ? "bg-indigo-500 text-white rounded-br-sm" : "bg-gray-100 text-gray-800 rounded-bl-sm"}`}>
                {m.text}
              </div>
            </div>
          ))}
          {busy && <div className="flex justify-start"><div className="bg-gray-100 text-gray-400 text-sm rounded-2xl px-3 py-2">…</div></div>}
          <div ref={endRef} />
        </div>

        <div className="px-3 py-2.5 border-t border-gray-100">
          <div className="flex gap-2">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) send(); }}
              placeholder="違ったら直して（例：期限は木曜、KDDI案件に）"
              className="flex-1 text-sm border border-gray-200 rounded-xl px-3 py-2.5 outline-none focus:border-indigo-400"
            />
            <button onClick={send} disabled={busy || !input.trim()} className="bg-indigo-500 text-white text-sm font-bold rounded-xl px-4 disabled:opacity-30">送る</button>
          </div>
          <button onClick={onClose} className="w-full mt-2 text-xs text-gray-400 hover:text-gray-600 py-1">これでOK</button>
        </div>
      </div>
    </div>
  );
}
