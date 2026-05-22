import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { NextResponse } from "next/server";

const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "").replace(/\/rest\/v1\/?$/, "");
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!;

function pgHeaders() {
  return {
    "Content-Type": "application/json",
    "Authorization": `Bearer ${SUPABASE_KEY}`,
    "apikey": SUPABASE_KEY,
    "Prefer": "return=representation",
  };
}

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // 診断: kv_storeとprojectsの両方を試す
  const [kvRes, projRes] = await Promise.all([
    fetch(`${SUPABASE_URL}/rest/v1/kv_store?limit=1`, { headers: { ...pgHeaders(), Prefer: "" } }),
    fetch(`${SUPABASE_URL}/rest/v1/projects?order=created_at.desc`, { headers: { ...pgHeaders(), Prefer: "" } }),
  ]);
  const [kvData, projData] = await Promise.all([kvRes.json(), projRes.json()]);

  if (!projRes.ok) {
    return NextResponse.json({
      error: JSON.stringify(projData),
      debug: {
        urlPrefix: SUPABASE_URL.slice(0, 40),
        kvStatus: kvRes.status,
        kvOk: kvRes.ok,
        projStatus: projRes.status,
      }
    }, { status: 500 });
  }
  return NextResponse.json(projData);
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { name, type, status, description, color } = await req.json();
  if (!name || !type) return NextResponse.json({ error: "name and type are required" }, { status: 400 });

  const res = await fetch(`${SUPABASE_URL}/rest/v1/projects`, {
    method: "POST",
    headers: pgHeaders(),
    body: JSON.stringify({
      name,
      type,
      status: status ?? "営業中",
      description: description || null,
      color: color ?? "#6366f1",
    }),
  });
  const data = await res.json();
  if (!res.ok) return NextResponse.json({ error: JSON.stringify(data) }, { status: 500 });
  return NextResponse.json(Array.isArray(data) ? data[0] : data);
}
