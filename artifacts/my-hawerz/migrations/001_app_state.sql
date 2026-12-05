create table if not exists app_state (
  id text primary key,
  payload jsonb not null,
  version bigint not null default 1,
  updated_at timestamptz not null default now()
);
