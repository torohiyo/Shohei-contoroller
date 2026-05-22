import { createClient } from "@supabase/supabase-js";

export function supabase() {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "")
    .replace(/\/rest\/v1\/?$/, "")
    .replace(/\/$/, "");
  return createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!);
}
