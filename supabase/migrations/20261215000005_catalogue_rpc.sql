-- Phase 2: catalogue operations that must be atomic, and demo data.

-- Replaces a supplier's whole schedule in one transaction.
-- p_slots: [{"order_weekday": 1, "lead_days": 1, "cutoff_time": "14:00" | null}]
create function public.save_supplier_schedule(p_supplier_id uuid, p_slots jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_cafe uuid; v_slot jsonb;
begin
  select cafe_id into v_cafe from public.suppliers where id = p_supplier_id for update;
  if v_cafe is null or not public.is_admin(v_cafe) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.supplier_order_schedules where supplier_id = p_supplier_id;
  for v_slot in select * from jsonb_array_elements(coalesce(p_slots, '[]'::jsonb)) loop
    insert into public.supplier_order_schedules (cafe_id, supplier_id, order_weekday, lead_days, cutoff_time)
    values (v_cafe, p_supplier_id, (v_slot ->> 'order_weekday')::smallint, (v_slot ->> 'lead_days')::smallint,
            nullif(v_slot ->> 'cutoff_time', '')::time);
  end loop;
end $$;

-- Saves weekly plan cells without overwriting someone else's change.
-- p_items: [{"product_id": uuid, "weekday": 1..7, "qty": n, "loaded_qty": n | null}]
-- A cell is skipped and reported if its stored value is no longer the one
-- the user loaded (another person changed it in the meantime).
create function public.save_weekly_plan(p_cafe_id uuid, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_item jsonb; v_current numeric; v_conflicts jsonb := '[]'::jsonb; v_saved int := 0;
begin
  if not public.is_admin(p_cafe_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    if not exists (select 1 from public.products where id = (v_item ->> 'product_id')::uuid and cafe_id = p_cafe_id) then
      raise exception 'product_not_found' using errcode = 'P0002';
    end if;
    select qty into v_current from public.weekly_consumption_plans
     where product_id = (v_item ->> 'product_id')::uuid and weekday = (v_item ->> 'weekday')::smallint
     for update;
    if coalesce(v_current, 0) is distinct from coalesce((v_item ->> 'loaded_qty')::numeric, 0) then
      v_conflicts := v_conflicts || jsonb_build_object(
        'product_id', v_item ->> 'product_id', 'weekday', (v_item ->> 'weekday')::int, 'current_qty', v_current);
      continue;
    end if;
    insert into public.weekly_consumption_plans (cafe_id, product_id, weekday, qty)
    values (p_cafe_id, (v_item ->> 'product_id')::uuid, (v_item ->> 'weekday')::smallint, (v_item ->> 'qty')::numeric)
    on conflict (product_id, weekday) do update set qty = excluded.qty;
    v_saved := v_saved + 1;
  end loop;
  return jsonb_build_object('saved', v_saved, 'conflicts', v_conflicts);
end $$;

-- Copies date-specific plan changes from one week to another (Mon..Sun).
-- Existing changes in the target week are replaced for the same product and day.
create function public.copy_plan_overrides(p_cafe_id uuid, p_from_monday date, p_to_monday date)
returns int language plpgsql security definer set search_path = '' as $$
declare v_count int;
begin
  if not public.is_admin(p_cafe_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if extract(isodow from p_from_monday) <> 1 or extract(isodow from p_to_monday) <> 1 then
    raise exception 'week_must_start_monday' using errcode = 'P0001';
  end if;
  insert into public.plan_overrides (cafe_id, product_id, date, qty, note)
  select cafe_id, product_id, date + (p_to_monday - p_from_monday), qty, note
    from public.plan_overrides
   where cafe_id = p_cafe_id and date between p_from_monday and p_from_monday + 6
  on conflict (product_id, date) do update set qty = excluded.qty, note = excluded.note;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- Loads demo data (marked is_demo, removable with delete_demo_data).
create function public.load_demo_data(p_cafe_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a uuid; b uuid; c uuid;
  c_meat uuid; c_dairy uuid; c_veg uuid; c_drinks uuid; c_dry uuid;
  p record;
begin
  if not public.is_admin(p_cafe_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if exists (select 1 from public.suppliers where cafe_id = p_cafe_id and is_demo and name like '[DEMO]%') then
    raise exception 'demo_already_loaded' using errcode = 'P0001';
  end if;

  insert into public.suppliers (cafe_id, name, contact_name, phone, email, notes, default_cutoff_time, min_order_amount, is_demo)
  values (p_cafe_id, '[DEMO] Fresh Market', 'Anna de Vries', '+31 20 000 0001', 'orders@fresh.example', 'Vegetables, drinks', '14:00', 100, true)
  returning id into a;
  insert into public.suppliers (cafe_id, name, contact_name, phone, email, notes, default_cutoff_time, is_demo)
  values (p_cafe_id, '[DEMO] Butcher & Dairy', 'Pieter Jansen', '+31 20 000 0002', 'sales@butcher.example', 'Meat and dairy', '12:00', true)
  returning id into b;
  insert into public.suppliers (cafe_id, name, contact_name, phone, email, notes, default_cutoff_time, is_demo)
  values (p_cafe_id, '[DEMO] Dry Goods Wholesale', 'Sam Bakker', '+31 20 000 0003', 'info@drygoods.example', 'Weekly delivery', '16:00', true)
  returning id into c;

  -- A: order Mon/Wed/Fri -> next day. B: Tue/Fri -> next day. C: Mon -> Thu.
  insert into public.supplier_order_schedules (cafe_id, supplier_id, order_weekday, lead_days, is_demo) values
    (p_cafe_id, a, 1, 1, true), (p_cafe_id, a, 3, 1, true), (p_cafe_id, a, 5, 1, true),
    (p_cafe_id, b, 2, 1, true), (p_cafe_id, b, 5, 1, true),
    (p_cafe_id, c, 1, 3, true);

  insert into public.product_categories (cafe_id, name, sort_order, is_demo) values (p_cafe_id, '[DEMO] Meat', 1, true) returning id into c_meat;
  insert into public.product_categories (cafe_id, name, sort_order, is_demo) values (p_cafe_id, '[DEMO] Dairy', 2, true) returning id into c_dairy;
  insert into public.product_categories (cafe_id, name, sort_order, is_demo) values (p_cafe_id, '[DEMO] Vegetables', 3, true) returning id into c_veg;
  insert into public.product_categories (cafe_id, name, sort_order, is_demo) values (p_cafe_id, '[DEMO] Drinks', 4, true) returning id into c_drinks;
  insert into public.product_categories (cafe_id, name, sort_order, is_demo) values (p_cafe_id, '[DEMO] Dry goods', 5, true) returning id into c_dry;

  for p in
    select * from (values
      -- name, category, supplier, unit, pack, min, price, Mon..Sun
      ('Chicken breast', c_meat, b, 'kg', 5, 0, 42.50, array[15,12,14,15,20,25,20]),
      ('Beef mince', c_meat, b, 'kg', 2, 0, 24.00, array[4,4,5,5,7,8,6]),
      ('Bacon', c_meat, b, 'kg', 1, 0, 11.80, array[2,2,2,2,3,4,4]),
      ('Milk', c_dairy, b, 'l', 6, 0, 7.20, array[18,16,16,18,22,28,26]),
      ('Cheddar', c_dairy, b, 'kg', 2.5, 0, 31.00, array[2,2,2,2,3,3,3]),
      ('Butter', c_dairy, b, 'kg', 1, 0, 9.50, array[1,1,1,1,1.5,2,2]),
      ('Eggs', c_dairy, b, 'pcs', 30, 60, 8.40, array[90,80,80,90,120,150,140]),
      ('Tomatoes', c_veg, a, 'kg', 5, 0, 12.00, array[6,5,5,6,8,10,9]),
      ('Lettuce', c_veg, a, 'pcs', 12, 0, 10.80, array[10,8,8,10,14,18,16]),
      ('Onions', c_veg, a, 'kg', 10, 0, 9.00, array[3,3,3,3,4,5,4]),
      ('Potatoes', c_veg, a, 'kg', 25, 0, 17.50, array[12,10,10,12,16,20,18]),
      ('Avocado', c_veg, a, 'pcs', 20, 0, 22.00, array[15,12,12,15,20,28,25]),
      ('Coca-Cola 0.33', c_drinks, a, 'bottle', 24, 24, 19.20, array[20,18,18,20,30,40,35]),
      ('Water 0.5', c_drinks, a, 'bottle', 24, 0, 9.60, array[20,20,20,20,25,30,28]),
      ('Orange juice', c_drinks, a, 'l', 6, 0, 15.00, array[5,4,4,5,7,9,8]),
      ('Coffee beans', c_dry, c, 'kg', 1, 0, 24.00, array[2,2,2,2,2.5,3,3]),
      ('Flour', c_dry, c, 'kg', 25, 0, 18.00, array[4,4,4,4,5,6,5]),
      ('Sugar', c_dry, c, 'kg', 10, 0, 11.00, array[1,1,1,1,1.5,2,2]),
      ('Pasta', c_dry, c, 'kg', 5, 0, 9.50, array[3,3,3,3,4,5,4]),
      ('Rice', c_dry, c, 'kg', 10, 0, 16.00, array[2,2,2,2,3,3,3])
    ) as t(name, category_id, supplier_id, unit, pack, moq, price, plan)
  loop
    with ins as (
      insert into public.products (cafe_id, name, category_id, supplier_id, unit, pack_size, min_order_qty, price_per_pack, is_demo)
      values (p_cafe_id, '[DEMO] ' || p.name, p.category_id, p.supplier_id, p.unit::public.product_unit, p.pack, p.moq, p.price, true)
      returning id
    )
    insert into public.weekly_consumption_plans (cafe_id, product_id, weekday, qty, is_demo)
    select p_cafe_id, ins.id, d, p.plan[d], true from ins, generate_series(1, 7) d;
  end loop;
end $$;

revoke execute on function public.save_supplier_schedule(uuid, jsonb) from public, anon;
revoke execute on function public.save_weekly_plan(uuid, jsonb) from public, anon;
revoke execute on function public.copy_plan_overrides(uuid, date, date) from public, anon;
revoke execute on function public.load_demo_data(uuid) from public, anon;
grant execute on function public.save_supplier_schedule(uuid, jsonb) to authenticated;
grant execute on function public.save_weekly_plan(uuid, jsonb) to authenticated;
grant execute on function public.copy_plan_overrides(uuid, date, date) to authenticated;
grant execute on function public.load_demo_data(uuid) to authenticated;

-- Demo removal also removes orders that use demo products (they are test
-- orders by definition), so the catalogue rows can be deleted.
create or replace function public.delete_demo_data(p_cafe_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin(p_cafe_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.orders o
   where o.cafe_id = p_cafe_id
     and (o.is_demo
          or exists (select 1 from public.suppliers s where s.id = o.supplier_id and s.is_demo)
          or exists (select 1 from public.order_items i join public.products p on p.id = i.product_id
                      where i.order_id = o.id and p.is_demo));
  delete from public.stock_checks where cafe_id = p_cafe_id and is_demo;
  delete from public.plan_overrides where cafe_id = p_cafe_id and is_demo;
  delete from public.weekly_consumption_plans where cafe_id = p_cafe_id and is_demo;
  delete from public.products where cafe_id = p_cafe_id and is_demo;
  delete from public.product_categories where cafe_id = p_cafe_id and is_demo;
  delete from public.supplier_order_schedules where cafe_id = p_cafe_id and is_demo;
  delete from public.suppliers where cafe_id = p_cafe_id and is_demo;
end $$;
revoke execute on function public.delete_demo_data(uuid) from public, anon;
grant execute on function public.delete_demo_data(uuid) to authenticated;
