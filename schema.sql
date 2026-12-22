-- Kenya Presidential Opinion Vote - database schema
-- Run this in the SQL editor of a NEW Supabase project.

create extension if not exists "uuid-ossp";

create table if not exists admins (
  id uuid primary key default uuid_generate_v4(),
  username text unique not null,
  password_hash text not null,
  created_at timestamptz default now()
);

create table if not exists categories (
  id uuid primary key default uuid_generate_v4(),
  name text unique not null,
  description text,
  sort_order int default 0,
  created_at timestamptz default now()
);

create table if not exists nominees (
  id uuid primary key default uuid_generate_v4(),
  category_id uuid references categories(id) on delete cascade,
  full_name text not null,
  bio text,
  photo_url text,
  sort_order int default 100,
  vote_count int not null default 0,
  created_at timestamptz default now(),
  unique (category_id, full_name)
);

create table if not exists votes (
  id uuid primary key default uuid_generate_v4(),
  nominee_id uuid references nominees(id) on delete cascade,
  category_id uuid references categories(id) on delete cascade,
  phone_number text not null,
  vote_count int not null check (vote_count > 0),
  amount numeric not null,
  paystack_reference text unique,
  status text default 'pending', -- pending | success | failed
  created_at timestamptz default now()
);

create table if not exists settings (
  key text primary key,
  value text
);

-- Only the backend (service role key) may read or write these tables.
alter table admins enable row level security;
alter table categories enable row level security;
alter table nominees enable row level security;
alter table votes enable row level security;
alter table settings enable row level security;

-- Marks a payment successful and adds its votes, once, in a single transaction.
create or replace function credit_vote(p_reference text, p_amount numeric)
returns boolean language plpgsql as $$
declare v record;
begin
  update votes set status = 'success'
   where paystack_reference = p_reference and status <> 'success' and amount <= p_amount
  returning nominee_id, vote_count into v;
  if not found then return false; end if;
  update nominees set vote_count = vote_count + v.vote_count where id = v.nominee_id;
  return true;
end $$;

revoke execute on function credit_vote(text, numeric) from public, anon, authenticated;
grant execute on function credit_vote(text, numeric) to service_role;

insert into settings (key, value) values
  ('vote_cost', '10'),
  ('voting_open', 'true')
on conflict (key) do nothing;

insert into categories (name, description, sort_order) values
  ('Presidential Aspirants', 'Who has your vote for President?', 1),
  ('Most Popular Party', 'Which party or movement do you back?', 2)
on conflict (name) do nothing;

insert into nominees (category_id, full_name, photo_url, sort_order)
select c.id, n.full_name, n.photo_url, n.sort_order
from (values
  ('Presidential Aspirants', 'H.E. William Samoei Ruto', 'images/ruto.jpg', 1),
  ('Presidential Aspirants', 'Edwin Sifuna', 'images/sifuna.jpg', 2),
  ('Presidential Aspirants', 'Rigathi Gachagua', 'images/gachagua.jpg', 3),
  ('Presidential Aspirants', 'Kalonzo Musyoka', 'images/kalonzo.jpg', 4),
  ('Presidential Aspirants', 'Fred Matiang''i', 'images/matiangi.jpg', 5),
  ('Presidential Aspirants', 'Ndindi Nyoro', 'images/nyoro.jpg', 6),
  ('Most Popular Party', 'UDA', 'images/uda.jpg', 1),
  ('Most Popular Party', 'LMM', 'images/lmm.jpg', 2),
  ('Most Popular Party', 'TMP', 'images/tmp.jpg', 3),
  ('Most Popular Party', 'DCP', 'images/dcp.svg', 4),
  ('Most Popular Party', 'ODM', 'images/odm.jpg', 5)
) as n(category_name, full_name, photo_url, sort_order)
join categories c on c.name = n.category_name
on conflict (category_id, full_name) do nothing;

create index if not exists idx_nominees_category on nominees(category_id);
create index if not exists idx_votes_nominee on votes(nominee_id);
