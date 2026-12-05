-- Lock the single vault to the first Cursor identity that opens it.
create table if not exists vault_owner (
  vault_id text primary key,
  owner_sub text not null,
  updated_at timestamptz not null default now()
);
