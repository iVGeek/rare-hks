-- Run this SQL in your Supabase SQL Editor (Dashboard > SQL Editor)
-- Creates all tables needed for RAREHOOKS store

-- Products
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  price INTEGER NOT NULL,
  currency TEXT DEFAULT 'KES',
  tag TEXT DEFAULT 'New',
  stock INTEGER DEFAULT 0,
  image TEXT DEFAULT '',
  description TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Orders
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  product_id TEXT DEFAULT 'cart',
  product_name TEXT DEFAULT 'Multi-item order',
  items JSONB DEFAULT '[]',
  amount INTEGER,
  currency TEXT DEFAULT 'KES',
  payment_reference TEXT DEFAULT '',
  shipping JSONB DEFAULT '{}',
  status TEXT DEFAULT 'pending',
  shipping_status TEXT DEFAULT 'Pending',
  admin_notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Admin accounts
CREATE TABLE IF NOT EXISTS admin_accounts (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  email TEXT,
  role TEXT DEFAULT 'admin',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Safe to re-run on an existing database
ALTER TABLE admin_accounts ADD COLUMN IF NOT EXISTS email TEXT;

-- Contact messages
CREATE TABLE IF NOT EXISTS contact_messages (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  message TEXT NOT NULL,
  read BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Seed default products (skip if already exist)
INSERT INTO products (id, name, price, currency, tag, stock, image, description)
VALUES
  ('jungle-green', 'Jungle Green', 2500, 'KES', 'Ready-Made', 10, '', ''),
  ('blue-dream', 'Blue Dream', 2500, 'KES', 'Made to Order', 5, '', ''),
  ('cream-la', 'Cream LA', 2500, 'KES', 'Made to Order', 5, '', ''),
  ('pink-haze', 'Pink Haze', 2500, 'KES', 'Made to Order', 5, '', ''),
  ('bronx', 'Bronx', 2500, 'KES', 'Ready-Made', 8, '', ''),
  ('blood-blue', 'Blood & Blue', 4500, 'KES', 'Bundle', 3, '', '')
ON CONFLICT (id) DO NOTHING;

-- Atomic stock reservation (for multi-instance deployments)
create or replace function reserve_stock(items jsonb)
returns void language plpgsql as 
declare item jsonb; p record;
begin
  for item in select * from jsonb_array_elements(items)
  loop
    select id, stock, name into p from products where id = item->>'id' for update;
    if not found then raise exception 'Unknown product in cart'; end if;
    if coalesce(p.stock,0) < greatest(1, least(10, coalesce((item->>'quantity')::int,1))) then
      raise exception '% is out of stock', p.name;
    end if;
    update products set stock = coalesce(stock,0) - greatest(1, least(10, coalesce((item->>'quantity')::int,1)))
      where id = p.id;
  end loop;
end; ;

create or replace function release_stock(items jsonb)
returns void language plpgsql as 
declare item jsonb;
begin
  for item in select * from jsonb_array_elements(items)
  loop
    update products set stock = coalesce(stock,0) + greatest(1, least(10, coalesce((item->>'quantity')::int,1)))
      where id = item->>'id';
  end loop;
end; ;

-- Shared rate limits (optional, used when SUPABASE is configured)
create table if not exists rate_limits (
  id bigserial primary key,
  key text not null,
  created_at timestamptz not null default now()
);
create index if not exists rate_limits_key_created_at_idx on rate_limits(key, created_at);

-- Atomic confirm: marks a pending/reserved order paid (idempotent).
create or replace function confirm_order(p_order_id text, p_reference text)
returns table(id text, status text) as $$
begin
  return query
  update orders
     set status = 'paid', updated_at = now()
   where (orders.id = p_order_id or orders.payment_reference = p_reference)
     and status in ('pending','expired')
  returning orders.id::text, orders.status::text;
end;
$$ language plpgsql;
