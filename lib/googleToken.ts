import { kv } from "@/lib/kv";

// cron等セッション無しの文脈で、保存済みrefresh_tokenからGoogleアクセストークンを得る
export async function getServerGoogleToken(): Promise<string | null> {
  const refreshToken = await kv.get<string>("push:refresh_token");
  if (!refreshToken) return null;
  try {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID!,
        client_secret: process.env.GOOGLE_CLIENT_SECRET!,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
    });
    const data = await res.json();
    return data.access_token ?? null;
  } catch {
    return null;
  }
}

// JSTの今日 YYYY-MM-DD
export function jstToday(offsetDays = 0): string {
  const d = new Date(Date.now() + 9 * 3600_000 + offsetDays * 86400_000);
  return d.toISOString().slice(0, 10);
}
