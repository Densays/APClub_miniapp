-- Таблица профилей резидентов APClub.
-- Выполнить один раз в Supabase → SQL Editor.
--
-- Профиль целиком хранится в jsonb-колонке data (гибко, без миграций под каждое поле).
-- Доступ к таблице — только через сервер с SERVICE ROLE key, поэтому RLS можно
-- держать включённым без публичных политик (service key её обходит).

create table if not exists public.profiles (
  user_id    text primary key,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Включаем RLS: клиентский (anon) доступ запрещён, сервер ходит по service key.
alter table public.profiles enable row level security;

-- Индекс на updated_at для сортировок в списке участников / админке.
create index if not exists profiles_updated_at_idx on public.profiles (updated_at desc);

-- Разборы сделок («Подготовка к разбору» в мини-аппе). Вложения (скриншоты и файлы)
-- лежат внутри jsonb как data-URL, поэтому отдельная таблица — чтобы не утяжелять profiles.
create table if not exists public.reviews (
  id         text primary key,
  user_id    text not null,
  data       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.reviews enable row level security;
create index if not exists reviews_user_idx on public.reviews (user_id, updated_at desc);

-- Рейтинг месяца (Витрина клуба): журнал начисленных баллов и индекс сообщений чата
-- (автор сообщения нужен, чтобы засчитать ему реакцию). id события уникален — защита от двойного начисления.
create table if not exists public.rating_events (
  id         text primary key,
  month      text not null,
  user_id    text not null,
  data       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.rating_events enable row level security;
create index if not exists rating_events_month_idx on public.rating_events (month, user_id);

create table if not exists public.chat_messages (
  message_id bigint primary key,
  data       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.chat_messages enable row level security;
