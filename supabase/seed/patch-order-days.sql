-- Order days: keeps every day each supplier accepts orders and marks the days
-- we order on (shown red and bold in the app). Run once in the Supabase SQL Editor.
-- Works whether or not the earlier patch-order-days.sql was run. Safe to run again.

begin;

-- A supplier's schedule lists every day the supplier accepts orders.
-- we_order marks the days the cafe actually orders on: the order calculator
-- and the dashboard only use those, so an order covers the time until the
-- next day we really order, not the next day we could.
alter table public.supplier_order_schedules
  add column if not exists we_order boolean not null default true;

-- p_slots: [{"order_weekday": 1, "lead_days": 1, "cutoff_time": "14:00" | null, "we_order": true}]
create or replace function public.save_supplier_schedule(p_supplier_id uuid, p_slots jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_cafe uuid; v_slot jsonb;
begin
  select cafe_id into v_cafe from public.suppliers where id = p_supplier_id for update;
  if v_cafe is null or not public.is_admin(v_cafe) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.supplier_order_schedules where supplier_id = p_supplier_id;
  for v_slot in select * from jsonb_array_elements(coalesce(p_slots, '[]'::jsonb)) loop
    insert into public.supplier_order_schedules (cafe_id, supplier_id, order_weekday, lead_days, cutoff_time, we_order)
    values (v_cafe, p_supplier_id, (v_slot ->> 'order_weekday')::smallint, (v_slot ->> 'lead_days')::smallint,
            nullif(v_slot ->> 'cutoff_time', '')::time, coalesce((v_slot ->> 'we_order')::boolean, true));
  end loop;
end $$;

-- Order days (decided 2026-12-18). Every day the supplier accepts orders is
-- kept; we_order marks the days we actually order on:
--   VHC, EFE, Kuyl, La Venta: Sun + Thu (delivered Mon and Fri)
--   Komomeat: once a week on Thu (delivered Fri)
--   V&S: once a week on Wed (delivered Fri)
-- Tjin's and Printerette are left as they are (only when needed).
-- Safe to run more than once.
do $$
declare
  r record;
  -- [order weekday (1 = Mon ... 7 = Sun), lead days, we order (1/0)]
  v_slots int[][];
  v_cut time;
begin
  for r in
    select s.id, s.cafe_id, s.name from public.suppliers s join public.cafes c on c.id = s.cafe_id
    where c.name in ('Lima', 'Santiago') and s.name in ('VHC', 'EFE', 'Kuyl disposables', 'Komomeat', 'La Venta', 'V&S')
  loop
    v_slots := case r.name
      when 'VHC'              then array[[7,1,1],[1,1,0],[2,1,0],[3,1,0],[4,1,1],[5,1,0]]
      when 'EFE'              then array[[7,1,1],[1,1,0],[2,1,0],[3,1,0],[4,1,1],[5,1,0]]
      when 'Kuyl disposables' then array[[7,1,1],[1,1,0],[2,1,0],[3,1,0],[4,1,1]]
      when 'Komomeat'         then array[[7,1,0],[4,1,1]]
      when 'La Venta'         then array[[7,1,1],[1,1,0],[2,1,0],[3,1,0],[4,1,1]]
      when 'V&S'              then array[[6,2,0],[1,2,0],[3,2,1]]
    end;
    delete from public.supplier_order_schedules where supplier_id = r.id;
    for i in 1 .. array_length(v_slots, 1) loop
      -- V&S: Saturday orders close at 14:00 (the supplier default is 23:00).
      v_cut := case when r.name = 'V&S' and v_slots[i][1] = 6 then '14:00'::time end;
      insert into public.supplier_order_schedules (cafe_id, supplier_id, order_weekday, lead_days, cutoff_time, we_order)
      values (r.cafe_id, r.id, v_slots[i][1], v_slots[i][2], v_cut, v_slots[i][3] = 1);
    end loop;
    -- Drop the note an earlier version of this file added; the schedule shows it now.
    update public.suppliers set notes = nullif(trim(regexp_replace(notes, '\s*Supplier accepts orders:.*$', '')), '')
     where id = r.id and notes like '%Supplier accepts orders:%';
  end loop;
end $$;

commit;
