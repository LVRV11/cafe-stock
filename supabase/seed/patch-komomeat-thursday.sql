-- Komomeat (Lima): order once a week on Thursday (delivered Friday).
-- Sunday stays in the schedule as a possible day, but we don't order on it.
update public.supplier_order_schedules o
   set we_order = (o.order_weekday = 4)
  from public.suppliers s join public.cafes c on c.id = s.cafe_id
 where o.supplier_id = s.id and s.name = 'Komomeat' and c.name = 'Lima';
