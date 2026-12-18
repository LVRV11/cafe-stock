-- Run this once in the Supabase SQL Editor if import-lima-santiago.sql was already run.
-- Safe to run again.

begin;
-- Our order days (decided 2026-12-18): Sun + Thu for VHC, EFE, Kuyl, Komomeat,
-- La Venta (delivered Mon and Fri: Mon covers Mon-Thu, Fri covers Fri-Sun);
-- V&S once a week on Wednesday (delivered Fri, covers Fri-Thu).
-- The calculator plans until the next order day in the schedule, so the
-- schedule must hold only the days we really order. Tjin's and Printerette
-- stay as they are (only when needed).
do $$
declare
  r record;
begin
  for r in
    select s.id, s.cafe_id, s.name, s.notes from public.suppliers s join public.cafes c on c.id = s.cafe_id
    where c.name in ('Lima', 'Santiago') and s.name in ('VHC', 'EFE', 'Kuyl disposables', 'Komomeat', 'La Venta', 'V&S')
  loop
    delete from public.supplier_order_schedules where supplier_id = r.id;
    if r.name = 'V&S' then
      insert into public.supplier_order_schedules (cafe_id, supplier_id, order_weekday, lead_days, cutoff_time)
      values (r.cafe_id, r.id, 3, 2, '23:00');
    else
      insert into public.supplier_order_schedules (cafe_id, supplier_id, order_weekday, lead_days)
      values (r.cafe_id, r.id, 7, 1), (r.cafe_id, r.id, 4, 1);
    end if;
    if coalesce(r.notes, '') not like '%Supplier accepts orders:%' then
      update public.suppliers set notes = concat_ws(' ', notes, case r.name
        when 'VHC' then 'Supplier accepts orders: Sun-Fri before 22:00, delivery next day. We order Sun and Thu.'
        when 'EFE' then 'Supplier accepts orders: Sun-Fri before 18:00, delivery next day. We order Sun and Thu.'
        when 'Kuyl disposables' then 'Supplier accepts orders: Sun-Thu, delivery next day. We order Sun and Thu.'
        when 'Komomeat' then 'Supplier accepts orders: Sun and Thu, delivery next day. We order Sun and Thu.'
        when 'La Venta' then 'Supplier accepts orders: Sun-Thu before 17:00, delivery next day. We order Sun and Thu.'
        when 'V&S' then 'Supplier accepts orders: Sat before 14:00, Mon and Wed before 23:00, delivery 2 days later. We order once a week on Wed (delivery Fri).'
      end) where id = r.id;
    end if;
  end loop;
end $$;
commit;
