-- Notificações (Web Push no iPhone/PWA)
create table if not exists public.app_config (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
-- só o servidor (service role) lê/escreve: RLS ligado e sem políticas
alter table public.app_config enable row level security;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
create policy push_subscriptions_own on public.push_subscriptions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- uma notificação de cada tipo por dia
create table if not exists public.push_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  date date not null,
  sent_at timestamptz not null default now(),
  unique (user_id, kind, date)
);
alter table public.push_log enable row level security;
create policy push_log_own on public.push_log for select using (auth.uid() = user_id);

-- sugestões "toca para registar" enviadas nas notificações de refeição
create table if not exists public.push_suggestions (
  token text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null,
  label text not null,
  recipe_id uuid not null references public.recipes(id) on delete cascade,
  created_at timestamptz not null default now(),
  used_at timestamptz,
  item_ids uuid[]
);
alter table public.push_suggestions enable row level security;
create policy push_suggestions_own on public.push_suggestions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- diagnóstico da ativação no telemóvel
create table if not exists public.push_debug (id bigserial primary key, user_id uuid not null default auth.uid(), step text not null, message text, user_agent text, created_at timestamptz not null default now());
alter table public.push_debug enable row level security;
create policy push_debug_insert on public.push_debug for insert with check (auth.uid() = user_id);
