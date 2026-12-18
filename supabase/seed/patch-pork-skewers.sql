-- Pork skewers (Komomeat, Lima) come in two packs: 5 kg for weekdays (Mon-Thu)
-- and 10 kg for Fri-Sun, one pack per day. Replaces the single "Pork skewers"
-- product (counted in kg) with two products counted in packs.
-- For a database where import-lima-santiago.sql was already run. Safe to run again.
begin;
do $$
declare
  v_cafe uuid; v_sup uuid; v_cat uuid; v_5 uuid; v_10 uuid;
begin
  select id into v_cafe from public.cafes where name = 'Lima';
  select id into v_sup from public.suppliers where cafe_id = v_cafe and name = 'Komomeat';
  if v_sup is null then raise exception 'Komomeat in Lima not found'; end if;
  select category_id into v_cat from public.products
   where cafe_id = v_cafe and supplier_id = v_sup and name in ('Pork skewers', 'Pork skewers 5 kg') limit 1;

  -- Keep the existing product (and its history) as the 5 kg pack.
  update public.products
     set name = 'Pork skewers 5 kg', unit = 'pack', pack_size = 1,
         comment = 'Pack of 5 kg. One pack per weekday (Mon-Thu).'
   where cafe_id = v_cafe and supplier_id = v_sup and name = 'Pork skewers';
  select id into v_5 from public.products where cafe_id = v_cafe and name = 'Pork skewers 5 kg';
  if v_5 is null then
    insert into public.products (cafe_id, supplier_id, category_id, name, unit, comment)
    values (v_cafe, v_sup, v_cat, 'Pork skewers 5 kg', 'pack', 'Pack of 5 kg. One pack per weekday (Mon-Thu).')
    returning id into v_5;
  end if;

  select id into v_10 from public.products where cafe_id = v_cafe and name = 'Pork skewers 10 kg';
  if v_10 is null then
    insert into public.products (cafe_id, supplier_id, category_id, name, unit, comment)
    values (v_cafe, v_sup, v_cat, 'Pork skewers 10 kg', 'pack', 'Pack of 10 kg. One pack per day Fri-Sun.')
    returning id into v_10;
  end if;

  insert into public.weekly_consumption_plans (cafe_id, product_id, weekday, qty)
  select v_cafe, v_5, d, case when d <= 4 then 1 else 0 end from generate_series(1, 7) d
  union all
  select v_cafe, v_10, d, case when d >= 5 then 1 else 0 end from generate_series(1, 7) d
  on conflict (product_id, weekday) do update set qty = excluded.qty;
end $$;
commit;
