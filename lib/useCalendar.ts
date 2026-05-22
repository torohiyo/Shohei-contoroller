"use client";

import { useState, useEffect, useCallback } from "react";

export interface CalendarEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  isAllDay: boolean;
}

export interface CalendarTaskEvent extends CalendarEvent {
  cleanTitle: string;
}

function isTaskEvent(title: string) {
  return /\[task\]/i.test(title);
}

function cleanTitle(title: string) {
  return title.replace(/\[task\]/gi, "").trim();
}

export function useCalendar(isoDate?: string) {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [taskEvents, setTaskEvents] = useState<CalendarTaskEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchEvents = useCallback(() => {
    // クライアントのローカル日付を渡してタイムゾーンずれを防止
    const date = isoDate ?? new Date().toLocaleDateString("en-CA");
    fetch(`/api/calendar?date=${date}`)
      .then((r) => {
        if (!r.ok) throw new Error("Failed to fetch");
        return r.json();
      })
      .then((data) => {
        const all: CalendarEvent[] = data.events ?? [];
        setEvents(all.filter((e) => !isTaskEvent(e.title)));
        setTaskEvents(
          all
            .filter((e) => isTaskEvent(e.title))
            .map((e) => ({ ...e, cleanTitle: cleanTitle(e.title) }))
        );
        setError(null);
      })
      .catch(() => setError("カレンダーの取得に失敗しました"))
      .finally(() => setLoading(false));
  }, [isoDate]);

  useEffect(() => {
    setLoading(true);
    fetchEvents();
    // 5分ごとに自動リフレッシュ
    const id = setInterval(fetchEvents, 5 * 60 * 1000);
    return () => clearInterval(id);
  }, [fetchEvents]);

  return { events, taskEvents, loading, error, refresh: fetchEvents };
}
