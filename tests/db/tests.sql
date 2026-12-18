-- RLS and RPC tests on plain PostgreSQL (see supabase_stub.sql).
-- Each block acts as a user by setting the JWT "sub" claim and switching to
-- the authenticated role, as Supabase does for API requests.
\set ON_ERROR_STOP 1
\set cafe '''00000000-0000-0000-0000-0000000000c1'''
\set admin '''00000000-0000-0000-0000-00000000000a'''
\set manager '''00000000-0000-0000-0000-00000000000b'''
\set employee '''00000000-0000-0000-0000-00000000000c'''
\set outsider '''00000000-0000-0000-0000-00000000000d'''
\set supplier '''00000000-0000-0000-0000-0000000000e1'''
\set product '''00000000-0000-0000-0000-0000000000f1'''

-- Fixtures (as superuser) -----------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  (:admin, 'admin@test', '{"full_name":"Admin"}'),
  (:manager, 'manager@test', '{"full_name":"Manager"}'),
  (:employee, 'employee@test', '{"full_name":"Employee"}'),
  (:outsider, 'outsider@test', '{}');
insert into public.cafes (id, name) values (:cafe, 'Test cafe'), ('00000000-0000-0000-0000-0000000000c2', 'Other cafe');
insert into public.cafe_members (cafe_id, user_id, role) values
  (:cafe, :admin, 'admin'), (:cafe, :manager, 'manager'), (:cafe, :employee, 'employee'),
  ('00000000-0000-0000-0000-0000000000c2', :outsider, 'admin');
insert into public.suppliers (id, cafe_id, name, is_demo) values (:supplier, :cafe, 'Supplier A', true);
insert into public.supplier_order_schedules (cafe_id, supplier_id, order_weekday, lead_days, is_demo)
  values (:cafe, :supplier, 1, 1, true), (:cafe, :supplier, 3, 1, true), (:cafe, :supplier, 5, 1, true);
insert into public.products (id, cafe_id, name, supplier_id, unit, pack_size, is_demo)
  values (:product, :cafe, 'Chicken', :supplier, 'kg', 5, true);

do $$ begin
  assert (select full_name from public.profiles where email = 'admin@test') = 'Admin', 'profile created by trigger';
  assert (select array_agg(delivery_weekday order by delivery_weekday) from public.supplier_delivery_schedules)
         = array[2,4,6]::smallint[], 'delivery weekdays derived from slots';
end $$;

set role authenticated;

-- Reading -----------------------------------------------------------------------
select set_config('request.jwt.claim.sub', :employee, false);
do $$ begin
  assert (select count(*) from public.products) = 1, 'employee sees products';
  assert (select count(*) from public.cafes) = 1, 'employee sees only own cafe';
end $$;

select set_config('request.jwt.claim.sub', :outsider, false);
do $$ begin
  assert (select count(*) from public.products) = 0, 'outsider sees no products of other cafe';
  assert (select count(*) from public.suppliers) = 0, 'outsider sees no suppliers';
end $$;

select set_config('request.jwt.claim.sub', '', false);
do $$ begin
  assert (select count(*) from public.products) = 0, 'no user, no data';
end $$;

-- Writing reference data ----------------------------------------------------------
select set_config('request.jwt.claim.sub', :employee, false);
do $$ begin
  begin
    insert into public.products (cafe_id, name, supplier_id, unit)
    values ('00000000-0000-0000-0000-0000000000c1', 'Hack', '00000000-0000-0000-0000-0000000000e1', 'kg');
    raise exception 'employee must not insert products';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub', :manager, false);
do $$ declare n int; begin
  update public.products set name = 'Renamed' where id = '00000000-0000-0000-0000-0000000000f1';
  get diagnostics n = row_count;
  assert n = 0, 'manager cannot edit products';
end $$;

select set_config('request.jwt.claim.sub', :admin, false);
do $$ declare v int; n int; begin
  select version into v from public.products where id = '00000000-0000-0000-0000-0000000000f1';
  update public.products set comment = 'fresh' where id = '00000000-0000-0000-0000-0000000000f1' and version = v;
  get diagnostics n = row_count; assert n = 1, 'admin edits product';
  -- stale version: optimistic lock matches nothing
  update public.products set comment = 'stale' where id = '00000000-0000-0000-0000-0000000000f1' and version = v;
  get diagnostics n = row_count; assert n = 0, 'stale version rejected';
end $$;

-- Profiles: users cannot reactivate themselves
select set_config('request.jwt.claim.sub', :employee, false);
do $$ begin
  begin
    update public.profiles set is_active = true where id = '00000000-0000-0000-0000-00000000000c';
    raise exception 'is_active must not be user-editable';
  exception when insufficient_privilege then null;
  end;
  update public.profiles set full_name = 'Emp' where id = '00000000-0000-0000-0000-00000000000c';
end $$;

-- Stock check -------------------------------------------------------------------
select set_config('request.jwt.claim.sub', :employee, false);
insert into public.stock_checks (id, cafe_id, check_date, started_by)
  values ('00000000-0000-0000-0000-0000000000d1', :cafe, '2026-12-14', :employee);
insert into public.stock_check_items (cafe_id, stock_check_id, product_id, qty, updated_by)
  values (:cafe, '00000000-0000-0000-0000-0000000000d1', :product, null, :employee);
do $$ begin
  begin
    perform public.complete_stock_check('00000000-0000-0000-0000-0000000000d1', 1);
    raise exception 'cannot complete with empty quantities';
  exception when raise_exception then
    if sqlerrm not like 'missing_quantities%' then raise; end if;
  end;
  update public.stock_check_items set qty = 18 where stock_check_id = '00000000-0000-0000-0000-0000000000d1';
  perform public.complete_stock_check('00000000-0000-0000-0000-0000000000d1', 1);
  assert (select status from public.stock_checks where id = '00000000-0000-0000-0000-0000000000d1') = 'completed';
end $$;
do $$ declare n int; begin
  update public.stock_check_items set qty = 99 where stock_check_id = '00000000-0000-0000-0000-0000000000d1';
  get diagnostics n = row_count; assert n = 0, 'employee cannot edit a completed check';
end $$;

-- Orders ----------------------------------------------------------------------------
select set_config('request.jwt.claim.sub', :employee, false);
do $$ begin
  begin
    perform public.upsert_draft_order('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000e1',
      '2026-12-14', '2026-12-15', null, '[]');
    raise exception 'employee must not create orders';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub', :manager, false);
do $$
declare o public.orders; o2 public.orders; items jsonb;
begin
  items := '[{"product_id":"00000000-0000-0000-0000-0000000000f1","recommended_qty":25,"final_qty":25,
              "calc_explanation":{"windowNeed":26}}]';
  o := public.upsert_draft_order('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000e1',
         '2026-12-14', '2026-12-15', '00000000-0000-0000-0000-0000000000d1', items);
  assert o.number = 'ORD-2026-0001', 'order number ' || o.number;
  -- second calculation reuses the draft instead of creating a duplicate
  o2 := public.upsert_draft_order('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000e1',
         '2026-12-14', '2026-12-15', '00000000-0000-0000-0000-0000000000d1', items);
  assert o2.id = o.id, 'same draft reused';
  assert (select count(*) from public.order_items where order_id = o.id) = 1, 'lines replaced, not duplicated';

  -- manual adjustment is logged
  update public.order_items set final_qty = 30, adjust_reason = 'party on Wed' where order_id = o.id;

  begin
    perform public.confirm_order(o.id, o2.version - 1);
    raise exception 'stale version must fail';
  exception when serialization_failure then null;
  end;

  select * into o from public.orders where id = o.id;
  o := public.confirm_order(o.id, o.version);
  assert o.status = 'confirmed' and o.confirmed_by = '00000000-0000-0000-0000-00000000000b', 'confirmed';
  assert (o.supplier_snapshot ->> 'name') = 'Supplier A', 'supplier snapshot';

  begin
    perform public.confirm_order(o.id, o.version);
    raise exception 'double confirmation must fail';
  exception when raise_exception then
    if sqlerrm not like 'invalid_status%' then raise; end if;
  end;

  -- manager cannot edit a confirmed order's lines
  update public.order_items set final_qty = 1 where order_id = o.id;
  assert (select final_qty from public.order_items where order_id = o.id) = 30, 'confirmed lines locked for manager';

  o := public.set_order_status(o.id, 'sent', o.version);
  assert o.status = 'sent';
end $$;

-- Snapshot survives catalogue edits
select set_config('request.jwt.claim.sub', :admin, false);
update public.products set name = 'Chicken breast' where id = :product;
do $$ begin
  assert (select product_name from public.order_items limit 1) = 'Chicken', 'snapshot unchanged';
end $$;

-- Receipts --------------------------------------------------------------------------
select set_config('request.jwt.claim.sub', :manager, false);
do $$
declare o public.orders; item uuid; t0 timestamptz := now();
begin
  select * into o from public.orders limit 1;
  select id into item from public.order_items where order_id = o.id;
  assert (select outstanding_qty from public.outstanding_deliveries('00000000-0000-0000-0000-0000000000c1')) = 30;

  o := public.record_receipt(o.id, o.version, jsonb_build_array(jsonb_build_object('order_item_id', item, 'received_qty', 20)), '2026-12-16');
  assert o.status = 'partially_received' and o.awaiting_remainder and o.expected_delivery_date = '2026-12-16', 'partial, rest expected';
  assert (select outstanding_qty from public.outstanding_deliveries('00000000-0000-0000-0000-0000000000c1', now() + interval '1 second')) = 10,
    'only the remainder is outstanding';

  o := public.record_receipt(o.id, o.version, jsonb_build_array(jsonb_build_object('order_item_id', item, 'received_qty', 10)));
  assert o.status = 'received', 'fully received';
  assert (select count(*) from public.outstanding_deliveries('00000000-0000-0000-0000-0000000000c1', now() + interval '1 second')) = 0,
    'nothing outstanding after full receipt';

  begin
    perform public.record_receipt(o.id, o.version, '[]');
    raise exception 'cannot receive a received order';
  exception when raise_exception then
    if sqlerrm not like 'invalid_status%' then raise; end if;
  end;
end $$;

-- Partial receipt where the rest will not come
select set_config('request.jwt.claim.sub', :manager, false);
do $$
declare o public.orders; item uuid;
begin
  o := public.upsert_draft_order('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000e1',
         '2026-12-16', '2026-12-17', null,
         '[{"product_id":"00000000-0000-0000-0000-0000000000f1","recommended_qty":10,"final_qty":10}]');
  assert o.number = 'ORD-2026-0002';
  o := public.confirm_order(o.id, o.version);
  select id into item from public.order_items where order_id = o.id;
  o := public.record_receipt(o.id, o.version, jsonb_build_array(jsonb_build_object('order_item_id', item, 'received_qty', 4)));
  assert o.status = 'partially_received' and not o.awaiting_remainder;
  assert (select count(*) from public.outstanding_deliveries('00000000-0000-0000-0000-0000000000c1', now() + interval '1 second')) = 0,
    'closed partial order is not outstanding';
  -- relative to a stock check taken before the receipt, the 4 received later are still outstanding
  assert (select outstanding_qty from public.outstanding_deliveries('00000000-0000-0000-0000-0000000000c1', now() - interval '1 hour')
          where order_id = o.id) = 4, 'received after the check counts once';

  -- cancelling a draft needs a reason
  o := public.upsert_draft_order('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000e1',
         '2026-12-18', '2026-12-19', null, '[]');
  begin
    perform public.set_order_status(o.id, 'cancelled', o.version, '');
    raise exception 'reason required';
  exception when raise_exception then
    if sqlerrm <> 'reason_required' then raise; end if;
  end;
  o := public.set_order_status(o.id, 'cancelled', o.version, 'not needed');
  assert o.status = 'cancelled';
end $$;

-- Activity log ----------------------------------------------------------------------
select set_config('request.jwt.claim.sub', :employee, false);
do $$ begin
  assert (select count(*) from public.activity_logs) = 0, 'employee cannot read the log';
end $$;
select set_config('request.jwt.claim.sub', :manager, false);
do $$ begin
  assert (select count(*) from public.activity_logs where entity_type = 'order_items' and action = 'update'
          and (before ->> 'final_qty')::numeric = 25 and (after ->> 'final_qty')::numeric = 30
          and after ->> 'adjust_reason' = 'party on Wed') = 1, 'manual adjustment logged';
  assert (select count(*) from public.activity_logs where entity_type = 'orders' and after ->> 'status' = 'confirmed') >= 1;
  begin
    insert into public.activity_logs (cafe_id, entity_type, action) values ('00000000-0000-0000-0000-0000000000c1', 'x', 'y');
    raise exception 'log must be append-only via triggers';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Deactivated user loses access immediately
reset role;
update public.profiles set is_active = false where id = :employee;
set role authenticated;
select set_config('request.jwt.claim.sub', :employee, false);
do $$ begin
  assert (select count(*) from public.products) = 0, 'deactivated user sees nothing';
end $$;

-- Demo data removal -----------------------------------------------------------------
select set_config('request.jwt.claim.sub', :manager, false);
do $$ begin
  begin
    perform public.delete_demo_data('00000000-0000-0000-0000-0000000000c1');
    raise exception 'manager must not delete demo data';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Phase 2 ------------------------------------------------------------------------
reset role;
update public.profiles set is_active = true where id = :employee;
set role authenticated;

select set_config('request.jwt.claim.sub', :manager, false);
do $$ begin
  begin
    perform public.load_demo_data('00000000-0000-0000-0000-0000000000c1');
    raise exception 'manager must not load demo data';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub', :admin, false);
do $$ declare r jsonb; pid uuid; begin
  perform public.load_demo_data('00000000-0000-0000-0000-0000000000c1');
  assert (select count(*) from public.suppliers where is_demo) = 4, 'demo suppliers (3 + fixture)';
  assert (select count(*) from public.products where is_demo and name like '[DEMO]%') = 20, '20 demo products';
  assert (select count(*) from public.weekly_consumption_plans wp join public.products p on p.id = wp.product_id where p.name like '[DEMO]%') = 140;
  begin
    perform public.load_demo_data('00000000-0000-0000-0000-0000000000c1');
    raise exception 'second load must fail';
  exception when raise_exception then
    if sqlerrm <> 'demo_already_loaded' then raise; end if;
  end;

  -- schedule replace is atomic and complete
  perform public.save_supplier_schedule('00000000-0000-0000-0000-0000000000e1',
    '[{"order_weekday":2,"lead_days":2,"cutoff_time":"10:00"},{"order_weekday":4,"lead_days":1,"cutoff_time":null}]');
  assert (select count(*) from public.supplier_order_schedules where supplier_id = '00000000-0000-0000-0000-0000000000e1') = 2;
  -- we_order defaults to true and is stored when given
  assert (select bool_and(we_order) from public.supplier_order_schedules where supplier_id = '00000000-0000-0000-0000-0000000000e1'), 'we_order default';
  perform public.save_supplier_schedule('00000000-0000-0000-0000-0000000000e1',
    '[{"order_weekday":2,"lead_days":2,"we_order":false},{"order_weekday":4,"lead_days":1,"we_order":true}]');
  assert (select array_agg(we_order order by order_weekday) from public.supplier_order_schedules
          where supplier_id = '00000000-0000-0000-0000-0000000000e1') = array[false, true], 'we_order saved';

  -- weekly plan: stale value is reported, not overwritten
  select id into pid from public.products where name = '[DEMO] Chicken breast';
  r := public.save_weekly_plan('00000000-0000-0000-0000-0000000000c1',
    jsonb_build_array(jsonb_build_object('product_id', pid, 'weekday', 1, 'qty', 16, 'loaded_qty', 15)));
  assert (r ->> 'saved')::int = 1, 'saved';
  r := public.save_weekly_plan('00000000-0000-0000-0000-0000000000c1',
    jsonb_build_array(jsonb_build_object('product_id', pid, 'weekday', 1, 'qty', 99, 'loaded_qty', 15)));
  assert (r ->> 'saved')::int = 0 and jsonb_array_length(r -> 'conflicts') = 1, 'conflict reported';
  assert (select qty from public.weekly_consumption_plans where product_id = pid and weekday = 1) = 16, 'not overwritten';

  -- copy plan overrides between weeks
  insert into public.plan_overrides (cafe_id, product_id, date, qty) values ('00000000-0000-0000-0000-0000000000c1', pid, '2026-12-24', 40);
  assert public.copy_plan_overrides('00000000-0000-0000-0000-0000000000c1', '2026-12-21', '2026-12-28') = 1;
  assert (select qty from public.plan_overrides where product_id = pid and date = '2026-12-31') = 40;

  perform public.delete_demo_data('00000000-0000-0000-0000-0000000000c1');
  assert (select count(*) from public.products where is_demo) = 0, 'demo products removed';
  assert (select count(*) from public.suppliers where is_demo) = 0, 'demo suppliers removed';
end $$;

-- Phase 3: stock check start / continue -----------------------------------------
reset role;
insert into public.suppliers (id, cafe_id, name) values
  ('00000000-0000-0000-0000-0000000000e7', :cafe, 'S7'), ('00000000-0000-0000-0000-0000000000e8', :cafe, 'S8');
insert into public.products (cafe_id, name, supplier_id, unit, pack_size) values
  (:cafe, 'P7a', '00000000-0000-0000-0000-0000000000e7', 'kg', 1),
  (:cafe, 'P7b', '00000000-0000-0000-0000-0000000000e7', 'kg', 1),
  (:cafe, 'P8', '00000000-0000-0000-0000-0000000000e8', 'kg', 1);
insert into public.products (cafe_id, name, supplier_id, unit, pack_size, is_active) values
  (:cafe, 'P7 inactive', '00000000-0000-0000-0000-0000000000e7', 'kg', 1, false);
set role authenticated;

select set_config('request.jwt.claim.sub', :outsider, false);
do $$ begin
  begin
    perform public.start_stock_check('00000000-0000-0000-0000-0000000000c1', null);
    assert false, 'outsider cannot start a check';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub', :employee, false);
do $$
declare c1 public.stock_checks; c2 public.stock_checks; v int; n int;
begin
  c1 := public.start_stock_check('00000000-0000-0000-0000-0000000000c1', array['00000000-0000-0000-0000-0000000000e7']::uuid[]);
  assert c1.status = 'draft' and c1.check_date = public.cafe_today('00000000-0000-0000-0000-0000000000c1');
  assert (select count(*) from public.stock_check_items where stock_check_id = c1.id) = 2, 'active products of S7 only';
  -- second start the same day continues the draft and adds the new supplier
  c2 := public.start_stock_check('00000000-0000-0000-0000-0000000000c1', array['00000000-0000-0000-0000-0000000000e8']::uuid[]);
  assert c2.id = c1.id, 'same draft continued';
  assert (select count(*) from public.stock_check_items where stock_check_id = c1.id) = 3, 'S8 lines added';
  assert array_length(c2.supplier_ids, 1) = 2;
  -- employee fills in quantities (optimistic lock per line)
  update public.stock_check_items set qty = 4 where stock_check_id = c1.id;
  get diagnostics n = row_count;
  assert n = 3, 'employee can count';
  select version into v from public.stock_checks where id = c1.id;
  c1 := public.complete_stock_check(c1.id, v);
  assert c1.status = 'completed';
  -- completed check is read-only for employees
  update public.stock_check_items set qty = 9 where stock_check_id = c1.id;
  get diagnostics n = row_count;
  assert n = 0, 'completed check locked';
  -- a new start after completion begins a fresh draft
  c2 := public.start_stock_check('00000000-0000-0000-0000-0000000000c1', null);
  assert c2.id <> c1.id and c2.status = 'draft', 'new draft after completion';
end $$;
