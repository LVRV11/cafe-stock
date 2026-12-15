-- Row Level Security. Every table is protected; nothing is left open "for convenience".
--
-- Roles:
--   admin    - everything, incl. catalogue, plan, schedules, users;
--   manager  - stock checks, orders, receipts, history;
--   employee - stock checks, read access.

-- Helpers are SECURITY DEFINER so policies can read cafe_members without
-- recursive RLS checks. They only ever look at the calling user.
create function public.has_role(p_cafe_id uuid, p_roles public.member_role[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.cafe_members m
    join public.profiles p on p.id = m.user_id
    where m.cafe_id = p_cafe_id
      and m.user_id = auth.uid()
      and m.is_active
      and p.is_active
      and m.role = any (p_roles)
  );
$$;

create function public.is_member(p_cafe_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_role(p_cafe_id, array['admin','manager','employee']::public.member_role[]);
$$;

create function public.is_admin(p_cafe_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_role(p_cafe_id, array['admin']::public.member_role[]);
$$;

create function public.is_manager(p_cafe_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_role(p_cafe_id, array['admin','manager']::public.member_role[]);
$$;

alter table public.cafes enable row level security;
alter table public.profiles enable row level security;
alter table public.cafe_members enable row level security;
alter table public.suppliers enable row level security;
alter table public.supplier_order_schedules enable row level security;
alter table public.product_categories enable row level security;
alter table public.products enable row level security;
alter table public.weekly_consumption_plans enable row level security;
alter table public.plan_overrides enable row level security;
alter table public.stock_checks enable row level security;
alter table public.stock_check_items enable row level security;
alter table public.order_number_counters enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.goods_receipts enable row level security;
alter table public.goods_receipt_items enable row level security;
alter table public.activity_logs enable row level security;

-- cafes
create policy cafes_select on public.cafes for select to authenticated using (public.is_member(id));
create policy cafes_update on public.cafes for update to authenticated using (public.is_admin(id)) with check (public.is_admin(id));

-- profiles: you see yourself and colleagues in your cafes; you may edit your own name.
create policy profiles_select on public.profiles for select to authenticated using (
  id = (select auth.uid())
  or exists (
    select 1 from public.cafe_members m
    where m.user_id = profiles.id and public.is_member(m.cafe_id)
  )
);
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));
-- Users cannot (re)activate themselves: only full_name is user-editable.
revoke update on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;

-- cafe_members: readable by colleagues; changed only via the admin-users Edge Function / admin.
create policy cafe_members_select on public.cafe_members for select to authenticated using (public.is_member(cafe_id));
create policy cafe_members_admin on public.cafe_members for all to authenticated
  using (public.is_admin(cafe_id)) with check (public.is_admin(cafe_id));

-- Reference data: read for all members, write for admins.
do $$
declare t text;
begin
  foreach t in array array[
    'suppliers','supplier_order_schedules','product_categories','products',
    'weekly_consumption_plans','plan_overrides'
  ] loop
    execute format('create policy %1$s_select on public.%1$I for select to authenticated using (public.is_member(cafe_id))', t);
    execute format('create policy %1$s_insert on public.%1$I for insert to authenticated with check (public.is_admin(cafe_id))', t);
    execute format('create policy %1$s_update on public.%1$I for update to authenticated using (public.is_admin(cafe_id)) with check (public.is_admin(cafe_id))', t);
    execute format('create policy %1$s_delete on public.%1$I for delete to authenticated using (public.is_admin(cafe_id))', t);
  end loop;
end $$;

-- Stock checks: every role may create and fill drafts. Completing goes through
-- the complete_stock_check RPC; completed checks can only be changed by admins.
create policy stock_checks_select on public.stock_checks for select to authenticated using (public.is_member(cafe_id));
create policy stock_checks_insert on public.stock_checks for insert to authenticated
  with check (public.is_member(cafe_id) and status = 'draft' and started_by = (select auth.uid()));
create policy stock_checks_update on public.stock_checks for update to authenticated
  using (public.is_admin(cafe_id) or (public.is_member(cafe_id) and status = 'draft'))
  with check (public.is_admin(cafe_id) or (public.is_member(cafe_id) and status in ('draft', 'cancelled')));
create policy stock_checks_delete on public.stock_checks for delete to authenticated using (public.is_admin(cafe_id));

create policy stock_check_items_select on public.stock_check_items for select to authenticated using (public.is_member(cafe_id));
create policy stock_check_items_write on public.stock_check_items for all to authenticated
  using (
    public.is_member(cafe_id) and exists (
      select 1 from public.stock_checks c
      where c.id = stock_check_id and (c.status = 'draft' or public.is_admin(c.cafe_id))
    )
  )
  with check (
    public.is_member(cafe_id) and exists (
      select 1 from public.stock_checks c
      where c.id = stock_check_id and c.cafe_id = stock_check_items.cafe_id
        and (c.status = 'draft' or public.is_admin(c.cafe_id))
    )
  );

-- Orders: read for all members. Status changes only through RPCs (no direct
-- update of status columns). Managers edit drafts; admins can edit any order.
create policy orders_select on public.orders for select to authenticated using (public.is_member(cafe_id));
create policy orders_update on public.orders for update to authenticated
  using (public.is_admin(cafe_id) or (public.is_manager(cafe_id) and status = 'draft'))
  with check (public.is_admin(cafe_id) or (public.is_manager(cafe_id) and status = 'draft'));
revoke update on public.orders from authenticated;
grant update (comment, expected_delivery_date) on public.orders to authenticated;

create policy order_items_select on public.order_items for select to authenticated using (public.is_member(cafe_id));
create policy order_items_write on public.order_items for all to authenticated
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_id
        and (public.is_admin(o.cafe_id) or (public.is_manager(o.cafe_id) and o.status = 'draft'))
    )
  )
  with check (
    exists (
      select 1 from public.orders o
      where o.id = order_id and o.cafe_id = order_items.cafe_id
        and (public.is_admin(o.cafe_id) or (public.is_manager(o.cafe_id) and o.status = 'draft'))
    )
  );
revoke update on public.order_items from authenticated;
grant update (final_qty, adjust_reason) on public.order_items to authenticated;

-- Receipts are written only by the record_receipt RPC (security definer).
create policy goods_receipts_select on public.goods_receipts for select to authenticated using (public.is_member(cafe_id));
create policy goods_receipt_items_select on public.goods_receipt_items for select to authenticated using (public.is_member(cafe_id));

-- Activity log: read for managers and admins, never written directly.
create policy activity_logs_select on public.activity_logs for select to authenticated using (public.is_manager(cafe_id));

-- Order counters are internal.
revoke all on public.order_number_counters from anon, authenticated;

-- anon gets nothing.
revoke all on all tables in schema public from anon;
