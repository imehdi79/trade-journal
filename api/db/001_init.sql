create table users (
  id bigint generated always as identity primary key,
  name text not null,
  is_admin boolean not null default false,
  plan text not null default 'free' check (plan in ('free', 'pro', 'vip')),
  plan_until timestamptz
);

-- Tokens are kept as hashes only, so a copy of this table opens nothing
create table sessions (
  token_hash text primary key,
  user_id bigint not null references users,
  expires_at timestamptz not null
);

create table accounts (
  id bigint generated always as identity primary key,
  user_id bigint not null references users,
  -- A login is a number one broker gave out. Another broker can give out the same one.
  server text not null,
  login bigint not null,
  clock jsonb not null,
  token_hash text not null unique,
  unique (user_id, server, login)
);

create table deals (
  account_id bigint not null references accounts,
  ticket bigint not null,
  position bigint not null,
  entry text not null check (entry in ('in', 'out')),
  symbol text not null,
  side text not null check (side in ('buy', 'sell')),
  volume integer not null check (volume > 0),
  profit integer not null,
  commission integer not null,
  swap integer not null,
  server_time timestamp not null,
  at timestamptz not null,
  received_at timestamptz not null default now(),
  primary key (account_id, ticket)
);
create index deals_by_position on deals (account_id, position);

create table invoices (
  id uuid primary key default gen_random_uuid(),
  user_id bigint not null references users,
  plan text not null check (plan in ('pro', 'vip')),
  network text not null check (network in ('TRC20')),
  address text not null,
  amount bigint not null check (amount > 0),
  status text not null default 'open' check (status in ('open', 'review', 'paid', 'cancelled')),
  created_at timestamptz not null,
  paid_at timestamptz
);
-- The amount is what tells two payments to one address apart
create unique index one_amount_per_open_invoice on invoices (network, address, amount)
  where status in ('open', 'review');

create table payments (
  network text not null,
  hash text not null,
  invoice_id uuid not null references invoices,
  amount bigint not null,
  accepted_by bigint references users,
  created_at timestamptz not null default now(),
  primary key (network, hash)
);

-- What was tried and what was answered, for the admin and for the user who asks why
create table claims (
  id bigint generated always as identity primary key,
  invoice_id uuid not null references invoices,
  hash text not null,
  state text not null,
  reason text not null,
  amount bigint,
  at timestamptz not null default now()
);
