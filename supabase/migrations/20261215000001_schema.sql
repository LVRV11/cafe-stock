-- CAFE STOCK: core schema.
-- All tables carry cafe_id so that more cafes can be added later.
-- Business dates are `date` in the cafe's time zone; timestamps are timestamptz.

create type public.member_role as enum ('admin', 'manager', 'employee');
create type public.product_unit as enum ('pcs', 'kg', 'g', 'l', 'ml', 'box', 'pack', 'bottle');
create type public.stock_check_status as enum ('draft', 'completed', 'cancelled');
-- No "pending_approval": the owner decided orders are confirmed directly from draft.
create type public.order_status as enum ('draft', 'confirmed', 'sent', 'partially_received', 'received', 'cancelled');
create type public.stock_check_timing as enum ('before_service', 'after_service');

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create function public.tg_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  -- Optimistic locking: every update bumps the version. Clients send the
  -- version they loaded (where version = X); a stale write matches 0 rows.
  if tg_op = 'UPDATE' and to_jsonb(new) ? 'version' then
    new.version := old.version + 1;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Cafes, people, membership
-- ---------------------------------------------------------------------------

create table public.cafes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  timezone text not null default 'Europe/Amsterdam',
  stock_check_timing public.stock_check_timing not null default 'before_service',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  email text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.cafe_members (
  id uuid primary key default gen_random_uuid(),
  cafe_id uuid not null references public.cafes (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.member_role not null default 'employee',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cafe_id, user_id)
);
create index cafe_members_user_idx on public.cafe_members (user_id);

-- A profile is created for every new auth user.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''), new.email)
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Suppliers and schedules
-- ---------------------------------------------------------------------------

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  cafe_id uuid not null references public.cafes (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  contact_name text,
  phone text,
  email text,
  notes text,
  default_cutoff_time time not null default '14:00',
  min_order_amount numeric(12, 2) check (min_order_amount is null or min_order_amount >= 0),
  is_active boolean not null default true,
  is_demo boolean not null default false,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index suppliers_name_uq on public.suppliers (cafe_id, lower(name));

-- One row = one order slot: "order on weekday X before cut-off, delivered N days later".
-- Order day and delivery day are stored together so every delivery belongs to a known order.
create table public.supplier_order_schedules (
  id uuid primary key default gen_random_uuid(),
  cafe_id uuid not null references public.cafes (id) on delete cascade,
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  order_weekday smallint not null check (order_weekday between 1 and 7), -- ISO: 1 = Monday
  cutoff_time time, -- null = supplier default
  lead_days smallint not null check (lead_days between 0 and 13),
  delivery_weekday smallint generated always as (((order_weekday - 1 + lead_days) % 7) + 1) stored,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (supplier_id, order_weekday, lead_days)
);
create index supplier_order_schedules_supplier_idx on public.supplier_order_schedules (supplier_id);

-- Delivery days are derived from the order slots (see the architecture doc),
-- so this is a view rather than a second table that could drift out of sync.
create view public.supplier_delivery_schedules with (security_invoker = true) as
  select distinct cafe_id, supplier_id, delivery_weekday
  from public.supplier_order_schedules;

-- ---------------------------------------------------------------------------
-- Catalogue and plan
-- ---------------------------------------------------------------------------

create table public.product_categories (
  id uuid primary key default gen_random_uuid(),
  cafe_id uuid not null references public.cafes (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  sort_order integer not null default 0,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index product_categories_name_uq on public.product_categories (cafe_id, lower(name));

create table public.products (
  id uuid primary key default gen_random_uuid(),
  cafe_id uuid not null references public.cafes (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  category_id uuid references public.product_categories (id) on delete set null,
  supplier_id uuid not null references public.suppliers (id) on delete restrict,
  unit public.product_unit not null,
  pack_size numeric(12, 3) not null default 1 check (pack_size > 0),
  min_order_qty numeric(12, 3) not null default 0 check (min_order_qty >= 0),
  price_per_pack numeric(12, 2) check (price_per_pack is null or price_per_pack >= 0),
  safety_stock numeric(12, 3) not null default 0 check (safety_stock >= 0),
  is_active boolean not null default true,
  comment text,
  is_demo boolean not null default false,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index products_name_uq on public.products (cafe_id, lower(name));
create index products_supplier_idx on public.products (supplier_id);
create index products_category_idx on public.products (category_id);

create table public.weekly_consumption_plans (
  id uuid primary key default gen_random_uuid(),
  cafe_id uuid not null references public.cafes (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  qty numeric(12, 3) not null default 0 check (qty >= 0),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, weekday)
);

-- Temporary plan changes for specific dates (holidays, events). Win over the weekly plan.
create table public.plan_overrides (
  id uuid primary key default gen_random_uuid(),
  cafe_id uuid not null references public.cafes (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  date date not null,
  qty numeric(12, 3) not null check (qty >= 0),
  note text,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, date)
);
create index plan_overrides_date_idx on public.plan_overrides (cafe_id, date);

-- ---------------------------------------------------------------------------
-- Stock checks
-- ---------------------------------------------------------------------------

create table public.stock_checks (
  id uuid primary key default gen_random_uuid(),
  cafe_id uuid not null references public.cafes (id) on delete cascade,
  status public.stock_check_status not null default 'draft',
  check_date date not null,
  supplier_ids uuid[], -- null = all suppliers
  started_by uuid references public.profiles (id),
  completed_by uuid references public.profiles (id),
  completed_at timestamptz,
  note text,
  is_demo boolean not null default false,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'completed' or completed_at is not null)
);
create index stock_checks_cafe_idx on public.stock_checks (cafe_id, created_at desc);

create table public.stock_check_items (
  id uuid primary key default gen_random_uuid(),
  cafe_id uuid not null references public.cafes (id) on delete cascade,
  stock_check_id uuid not null references public.stock_checks (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  qty numeric(12, 3) check (qty is null or qty >= 0), -- null = not entered yet
  updated_by uuid references public.profiles (id),
  is_demo boolean not null default false,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (stock_check_id, product_id)
);

-- ---------------------------------------------------------------------------
-- Orders and receipts
-- ---------------------------------------------------------------------------

create table public.order_number_counters (
  cafe_id uuid not null references public.cafes (id) on delete cascade,
  year integer not null,
  last_value integer not null default 0,
  primary key (cafe_id, year)
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  cafe_id uuid not null references public.cafes (id) on delete cascade,
  number text not null,
  supplier_id uuid not null references public.suppliers (id) on delete restrict,
  stock_check_id uuid references public.stock_checks (id) on delete set null,
  order_date date not null,
  expected_delivery_date date not null,
  status public.order_status not null default 'draft',
  -- After a partial receipt: true = the rest is still expected on expected_delivery_date.
  awaiting_remainder boolean not null default false,
  comment text,
  supplier_snapshot jsonb,
  created_by uuid references public.profiles (id),
  confirmed_by uuid references public.profiles (id),
  confirmed_at timestamptz,
  sent_by uuid references public.profiles (id),
  sent_at timestamptz,
  cancelled_by uuid references public.profiles (id),
  cancelled_at timestamptz,
  cancel_reason text,
  is_demo boolean not null default false,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cafe_id, number),
  check (expected_delivery_date >= order_date),
  check (status = 'draft' or status = 'cancelled' or confirmed_at is not null)
);
create index orders_supplier_delivery_idx on public.orders (supplier_id, expected_delivery_date, status);
create index orders_cafe_created_idx on public.orders (cafe_id, created_at desc);
-- At most one draft per supplier and delivery date: a second "Calculate"
-- opens the existing draft instead of creating a duplicate.
create unique index orders_one_draft_uq on public.orders (supplier_id, expected_delivery_date) where status = 'draft';

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  cafe_id uuid not null references public.cafes (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete restrict,
  recommended_qty numeric(12, 3) not null default 0 check (recommended_qty >= 0),
  final_qty numeric(12, 3) not null check (final_qty >= 0),
  adjust_reason text,
  calc_explanation jsonb,
  -- Snapshot, filled when the order is confirmed.
  product_name text,
  unit public.product_unit,
  pack_size numeric(12, 3),
  price_per_pack numeric(12, 2),
  is_demo boolean not null default false,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_id, product_id)
);
create index order_items_product_idx on public.order_items (product_id);

create table public.goods_receipts (
  id uuid primary key default gen_random_uuid(),
  cafe_id uuid not null references public.cafes (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  received_at timestamptz not null default now(),
  received_by uuid references public.profiles (id),
  comment text,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index goods_receipts_order_idx on public.goods_receipts (order_id);

create table public.goods_receipt_items (
  id uuid primary key default gen_random_uuid(),
  cafe_id uuid not null references public.cafes (id) on delete cascade,
  receipt_id uuid not null references public.goods_receipts (id) on delete cascade,
  order_item_id uuid not null references public.order_items (id) on delete cascade,
  received_qty numeric(12, 3) not null check (received_qty >= 0),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (receipt_id, order_item_id)
);
create index goods_receipt_items_item_idx on public.goods_receipt_items (order_item_id);

-- ---------------------------------------------------------------------------
-- Activity log (append-only, written by triggers and RPCs)
-- ---------------------------------------------------------------------------

create table public.activity_logs (
  id bigint generated always as identity primary key,
  cafe_id uuid not null references public.cafes (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  entity_type text not null,
  entity_id uuid,
  action text not null,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index activity_logs_cafe_idx on public.activity_logs (cafe_id, created_at desc);
create index activity_logs_entity_idx on public.activity_logs (entity_type, entity_id);

-- touch triggers
do $$
declare t text;
begin
  foreach t in array array[
    'cafes','profiles','cafe_members','suppliers','supplier_order_schedules','product_categories',
    'products','weekly_consumption_plans','plan_overrides','stock_checks','stock_check_items',
    'orders','order_items','goods_receipts','goods_receipt_items'
  ] loop
    execute format('create trigger touch before update on public.%I for each row execute function public.tg_touch()', t);
  end loop;
end $$;

-- Generic audit trigger. Skips touch-only noise by comparing row content.
create function public.tg_log_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
begin
  if tg_op = 'UPDATE' and (v_old - 'updated_at' - 'version') = (v_new - 'updated_at' - 'version') then
    return null;
  end if;
  insert into public.activity_logs (cafe_id, actor_id, entity_type, entity_id, action, before, after)
  values (
    (v_row ->> 'cafe_id')::uuid,
    auth.uid(),
    tg_table_name,
    (v_row ->> 'id')::uuid,
    lower(tg_op),
    v_old,
    v_new
  );
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'cafe_members','suppliers','supplier_order_schedules','product_categories','products',
    'weekly_consumption_plans','plan_overrides','stock_checks','orders','order_items','goods_receipts'
  ] loop
    execute format('create trigger log_activity after insert or update or delete on public.%I for each row execute function public.tg_log_activity()', t);
  end loop;
end $$;
