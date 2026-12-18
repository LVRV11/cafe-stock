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
