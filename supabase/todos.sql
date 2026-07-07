-- ADHD-first task system: 単一の真実の源（localStorage廃止）
-- Supabase SQL Editor で1回実行する

create table if not exists public.todos (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null default 'work',
  status text not null default 'pending',        -- pending | completed
  priority text not null default 'medium',       -- high | medium | low
  deadline timestamptz,
  note text,
  first_step text,                               -- AIが分解した「最初の一歩」
  project_id uuid,
  project_task_id uuid,                          -- WBSタスクとの紐付け（完了同期用）
  gcal_event_id text,                            -- Googleカレンダーイベント紐付け
  date text not null,                            -- 所属日 YYYY-MM-DD (JST)
  scheduled_at timestamptz,                      -- タイムブロック開始（カレンダーに"置いた"時刻）
  duration_min int not null default 30,          -- ブロックの長さ（分）
  defer_count int not null default 0,            -- 繰越回数（滞留検知）
  source text not null default 'manual',         -- manual | capture | recurring | wbs | calendar
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

-- 既にtodosを作成済みの場合向け（冪等）
alter table public.todos add column if not exists scheduled_at timestamptz;
alter table public.todos add column if not exists duration_min int not null default 30;
alter table public.todos add column if not exists linked_event_id text;   -- GCal予定への付随タスク紐付け
create index if not exists todos_linked_event_idx on public.todos (linked_event_id);
create index if not exists todos_date_status_idx on public.todos (date, status);
create index if not exists todos_project_task_idx on public.todos (project_task_id);

create table if not exists public.recurring_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null default 'work',
  priority text not null default 'medium',
  recurring text not null,                       -- daily | weekly | biweekly | monthly
  week_days jsonb,                               -- [0..6] 0=日
  month_day int,
  deadline_time_slot int,                        -- 0-48 (30分刻み)
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.recurring_generated (
  date text not null,
  recurring_id uuid not null,
  primary key (date, recurring_id)
);

-- サーバー(service role)のみアクセス。クライアント直アクセスはさせない
alter table public.todos enable row level security;
alter table public.recurring_tasks enable row level security;
alter table public.recurring_generated enable row level security;
