-- Global rate-limit counters (shared across serverless instances).
create table if not exists api_rate_limits (
  id text primary key,
  hit_count integer not null default 0,
  window_start timestamptz not null default now()
);

-- Bind Telegram chat id to the single deployment vault.
create table if not exists telegram_chat_bind (
  vault_id text primary key,
  chat_id text not null,
  updated_at timestamptz not null default now()
);
