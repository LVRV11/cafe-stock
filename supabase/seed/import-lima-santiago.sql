-- Real suppliers, products and weekly plan for Lima and Santiago
-- Needs migration 20261218000006_we_order.sql first.
-- (from order.pages, 2026-12-18). Run once in the Supabase SQL Editor.
--
-- What it does:
--   1. Renames the existing cafe to "Lima" and creates the cafe "Santiago"
--      with the same members and roles.
--   2. Removes the demo data (only rows marked is_demo) from both cafes.
--   3. Adds suppliers, order slots, categories, products, safety stock and
--      the weekly plan.
-- Everything runs in one transaction: if anything fails, nothing changes.
-- It refuses to run twice (stops if Lima already has the supplier "VHC").

begin;

-- ---------------------------------------------------------------------------
-- Helpers (temporary, dropped at the end of the session)
-- ---------------------------------------------------------------------------

create function pg_temp.sup(p_cafe uuid, p_name text, p_email text, p_notes text, p_cutoff time)
returns uuid language sql as $$
  insert into public.suppliers (cafe_id, name, email, notes, default_cutoff_time)
  values (p_cafe, p_name, p_email, p_notes, p_cutoff) returning id
$$;

-- p_slots: array of [order_weekday (1 = Mon … 7 = Sun), lead_days]
create function pg_temp.slots(p_cafe uuid, p_sup uuid, p_slots int[][], p_cutoff time default null)
returns void language sql as $$
  insert into public.supplier_order_schedules (cafe_id, supplier_id, order_weekday, lead_days, cutoff_time)
  select p_cafe, p_sup, p_slots[i][1], p_slots[i][2], p_cutoff
  from generate_subscripts(p_slots, 1) as i
$$;

create function pg_temp.cat(p_cafe uuid, p_name text, p_sort int)
returns uuid language sql as $$
  insert into public.product_categories (cafe_id, name, sort_order) values (p_cafe, p_name, p_sort) returning id
$$;

create function pg_temp.prod(p_cafe uuid, p_sup uuid, p_cat uuid, p_name text, p_unit public.product_unit,
                             p_safety numeric, p_comment text)
returns uuid language sql as $$
  insert into public.products (cafe_id, supplier_id, category_id, name, unit, pack_size, safety_stock, comment)
  values (p_cafe, p_sup, p_cat, p_name, p_unit, 1, p_safety, p_comment) returning id
$$;

-- p_qty: Mon … Sun
create function pg_temp.plan(p_cafe uuid, p_prod uuid, p_qty numeric[])
returns void language sql as $$
  insert into public.weekly_consumption_plans (cafe_id, product_id, weekday, qty)
  select p_cafe, p_prod, d, p_qty[d] from generate_series(1, 7) as d
$$;

create function pg_temp.del_demo(p_cafe uuid) returns void language plpgsql as $$
begin
  delete from public.orders o
   where o.cafe_id = p_cafe
     and (o.is_demo
          or exists (select 1 from public.suppliers s where s.id = o.supplier_id and s.is_demo)
          or exists (select 1 from public.order_items i join public.products p on p.id = i.product_id
                      where i.order_id = o.id and p.is_demo));
  delete from public.stock_checks where cafe_id = p_cafe and is_demo;
  delete from public.plan_overrides where cafe_id = p_cafe and is_demo;
  delete from public.weekly_consumption_plans where cafe_id = p_cafe and is_demo;
  delete from public.products where cafe_id = p_cafe and is_demo;
  delete from public.product_categories where cafe_id = p_cafe and is_demo;
  delete from public.supplier_order_schedules where cafe_id = p_cafe and is_demo;
  delete from public.suppliers where cafe_id = p_cafe and is_demo;
end $$;

-- ---------------------------------------------------------------------------
-- Import
-- ---------------------------------------------------------------------------

do $$
declare
  lima uuid;
  sant uuid;
  -- suppliers
  s_vhc uuid; s_komo uuid; s_efe uuid; s_kuyl uuid; s_vs uuid; s_tjin uuid; s_print uuid;
  s2_vhc uuid; s2_kuyl uuid; s2_vs uuid; s2_print uuid; s2_venta uuid;
  -- categories
  c_meat uuid; c_veg uuid; c_sauce uuid; c_spice uuid; c_dry uuid; c_dairy uuid;
  c_disp uuid; c_clean uuid; c_other uuid;
  c2_sauce uuid; c2_disp uuid; c2_other uuid;
  -- products that get a plan
  p uuid;
  -- pico recipes per day, Mon … Sun
  pico numeric[] := array[1, 1, 1, 1, 2, 2, 2];
  rv text := 'Per pico recipe: 5 packs tomatoes, 7 coriander, 2 packs onions, 0.5 bottle lime juice, 250 g olive oil.';
  vs text := '1 pack = 2 kg.';
  defrost text := 'Order also for the delivery day: the meat arrives not fully defrosted.';
begin
  select id into lima from public.cafes order by created_at limit 1;
  if lima is null then raise exception 'No cafe found. Run bootstrap.sql first.'; end if;
  if exists (select 1 from public.suppliers where cafe_id = lima and lower(name) = 'vhc') then
    raise exception 'Already imported: Lima already has the supplier VHC. Nothing was changed.';
  end if;

  update public.cafes set name = 'Lima' where id = lima;

  select id into sant from public.cafes where lower(name) = 'santiago';
  if sant is null then
    insert into public.cafes (name, timezone, stock_check_timing)
    select 'Santiago', timezone, stock_check_timing from public.cafes where id = lima
    returning id into sant;
  end if;
  insert into public.cafe_members (cafe_id, user_id, role, is_active)
  select sant, user_id, role, is_active from public.cafe_members where cafe_id = lima
  on conflict (cafe_id, user_id) do nothing;

  perform pg_temp.del_demo(lima);
  perform pg_temp.del_demo(sant);

  -- ===================== LIMA =====================

  s_vhc := pg_temp.sup(lima, 'VHC', null, 'Order on the website: https://vhcjongensbv.nl', '22:00');
  perform pg_temp.slots(lima, s_vhc, array[[7,1],[1,1],[2,1],[3,1],[4,1],[5,1]]);

  s_komo := pg_temp.sup(lima, 'Komomeat', 'info@komomeat.com',
    'Order by e-mail. ' || defrost || ' Cut-off time not known yet (14:00 assumed).', '14:00');
  perform pg_temp.slots(lima, s_komo, array[[7,1],[4,1]]);

  s_efe := pg_temp.sup(lima, 'EFE', null, 'Order via the InOne app.', '18:00');
  perform pg_temp.slots(lima, s_efe, array[[7,1],[1,1],[2,1],[3,1],[4,1],[5,1]]);

  s_kuyl := pg_temp.sup(lima, 'Kuyl disposables', 'info@kuylbv.nl',
    'Order by e-mail. Cut-off time not known yet (14:00 assumed).', '14:00');
  perform pg_temp.slots(lima, s_kuyl, array[[7,1],[1,1],[2,1],[3,1],[4,1]]);

  s_vs := pg_temp.sup(lima, 'V&S', null,
    'Order app on the tablet / https://www.cuisin.io. ' || defrost, '23:00');
  perform pg_temp.slots(lima, s_vs, array[[1,2],[3,2]]);           -- Mon, Wed before 23:00
  perform pg_temp.slots(lima, s_vs, array[[6,2]], '14:00');        -- Sat before 14:00

  s_tjin := pg_temp.sup(lima, 'Tjin''s', null,
    'Order on the website, pay with iDEAL. Delivery 2 working days after ordering. Only order if needed.', '15:00');
  perform pg_temp.slots(lima, s_tjin, array[[1,2],[2,2],[3,2],[4,4],[5,4],[6,3],[7,2]]);

  s_print := pg_temp.sup(lima, 'Printerette', 'alkmaar@printerette.nl',
    'Order by e-mail. Delivery 3-5 working days after ordering (5 assumed). Only order if needed.', '14:00');
  perform pg_temp.slots(lima, s_print, array[[1,7],[2,7],[3,7],[4,7],[5,7]]);

  c_meat  := pg_temp.cat(lima, 'Meat & fish', 1);
  c_veg   := pg_temp.cat(lima, 'Vegetables & herbs', 2);
  c_sauce := pg_temp.cat(lima, 'Sauces & condiments', 3);
  c_spice := pg_temp.cat(lima, 'Spices', 4);
  c_dry   := pg_temp.cat(lima, 'Dry & canned goods', 5);
  c_dairy := pg_temp.cat(lima, 'Dairy & frozen', 6);
  c_disp  := pg_temp.cat(lima, 'Disposables & packaging', 7);
  c_clean := pg_temp.cat(lima, 'Cleaning & hygiene', 8);
  c_other := pg_temp.cat(lima, 'Other', 9);

  -- VHC: keep-in-stock level = safety stock, no daily plan.
  perform pg_temp.prod(lima, s_vhc, c_dairy, 'Sour cream', 'pack', 1, 'VHC: Campina Zure room 24%');
  perform pg_temp.prod(lima, s_vhc, c_dry,   'Jalapenos', 'pack', 6, 'VHC: Nestor jalapenopepers groen sch. Keep 6 packs or 2 cans.');
  perform pg_temp.prod(lima, s_vhc, c_sauce, 'Chipotles in adobo (MEP)', 'pack', 1, 'VHC: Corny Bakers costena chipotles en adobo. Counted in cans.');
  perform pg_temp.prod(lima, s_vhc, c_dry,   'Sweet corn', 'pack', 8, 'VHC: Nestor maiskorrels zoet. Counted in cans.');
  perform pg_temp.prod(lima, s_vhc, c_dry,   'Pineapple tidbits', 'pack', 2, 'VHC: Key ananas tidbits op siroop. Counted in cans.');
  perform pg_temp.prod(lima, s_vhc, c_spice, 'Paprika powder (MEP)', 'pack', 2, 'VHC: Campure Paprika poeder. Counted in cans.');
  perform pg_temp.prod(lima, s_vhc, c_spice, 'Clove powder (MEP)', 'pack', 1, 'VHC: Campure Kruidnagel gemalen. Counted in cans.');
  perform pg_temp.prod(lima, s_vhc, c_spice, 'Coriander powder (MEP)', 'pack', 2, 'VHC: Campure korianderzaad gemalen. Counted in cans.');
  perform pg_temp.prod(lima, s_vhc, c_spice, 'Black pepper powder (MEP)', 'pack', 2, 'VHC: Campure Peper zwart gemalen. Counted in bags.');
  perform pg_temp.prod(lima, s_vhc, c_spice, 'Cumin powder (MEP)', 'pack', 2, 'VHC: Campure Komijn gemalen. Counted in bags.');
  perform pg_temp.prod(lima, s_vhc, c_spice, 'Black peppercorns (MEP)', 'pack', 1, 'VHC: Verst.peper zwart lampong heel. Counted in cans.');
  perform pg_temp.prod(lima, s_vhc, c_spice, 'Oregano powder (MEP)', 'pack', 3, 'VHC: Verst.oregano gemalen pure. Counted in cans.');
  perform pg_temp.prod(lima, s_vhc, c_sauce, 'Chili sauce', 'pack', 2, 'VHC: Yindee Premium chillisaus. Counted in cans.');
  perform pg_temp.prod(lima, s_vhc, c_sauce, 'Soy sauce', 'box', 1, 'VHC: Taiko premium japanse sojasaus');
  perform pg_temp.prod(lima, s_vhc, c_dry,   'Jackfruit plain', 'pack', 0, 'VHC: Jackfruit original NL-BIO-01. Only order when needed.');
  perform pg_temp.prod(lima, s_vhc, c_sauce, 'Ketchup (10 kg)', 'pack', 0.5, 'VHC: Prima tomatenketchup 10kg. Counted in cans.');
  perform pg_temp.prod(lima, s_vhc, c_dry,   'Panko', 'pack', 2, 'VHC: Okaya panko japans broodkruim. Counted in bags.');
  perform pg_temp.prod(lima, s_vhc, c_dry,   'Rice', 'pack', 1, 'VHC: Sawi pandan rijst perfumed. Counted in bags.');
  perform pg_temp.prod(lima, s_vhc, c_sauce, 'White vinegar (MEP)', 'pack', 0.5, 'VHC: Kuhne natuurazijn blank. Counted in cans.');
  perform pg_temp.prod(lima, s_vhc, c_sauce, 'Sushi vinegar (for pickles)', 'pack', 0.5, 'VHC: Yama sushi su ready vinegar. Counted in cans.');
  perform pg_temp.prod(lima, s_vhc, c_dry,   'Frying oil (soy, 20 L)', 'pack', 1.5, 'VHC: Prima soja olie can in box 20lt. Counted in cans.');
  perform pg_temp.prod(lima, s_vhc, c_dry,   'Sunflower oil (MEP)', 'pack', 1, 'VHC: Oilio zonnebloemolie. Counted in cans.');
  perform pg_temp.prod(lima, s_vhc, c_clean, 'Dishwasher detergent', 'pack', 0.5, 'VHC: Dipp no.13 vaatwasmiddel vloeibaar. Counted in cans.');
  perform pg_temp.prod(lima, s_vhc, c_clean, 'Dishwasher rinse aid', 'pack', 0.5, 'VHC: Dipp no.40 spoelglansmiddel vaatwasmiddel. Counted in cans.');
  perform pg_temp.prod(lima, s_vhc, c_clean, 'Hand soap', 'pack', 1, 'VHC: Proteq handzeep extr.hygiene pomp. Counted in cans.');
  perform pg_temp.prod(lima, s_vhc, c_meat,  'Shrimp', 'box', 8, 'VHC: Torpedo Shrimp');
  perform pg_temp.prod(lima, s_vhc, c_dairy, 'Egg white', 'pack', 1.5, 'VHC: Eifix vloeibaar eiwit');
  perform pg_temp.prod(lima, s_vhc, c_sauce, 'Garlic puree', 'pcs', 1, 'VHC: Bresc knoflookpuree vers. For marinades and jackfruit. Counted in containers.');
  perform pg_temp.prod(lima, s_vhc, c_veg,   'Lime leaves (100 g)', 'pack', 0.5, 'VHC: Lime leaves 100gr. For jackfruit.');
  perform pg_temp.prod(lima, s_vhc, c_dairy, 'Cheesecake', 'box', 1, 'VHC: Cheesecake. Keep 1 full box in the freezer.');
  perform pg_temp.prod(lima, s_vhc, c_dairy, 'Ice cream (Solero)', 'pcs', 15, 'VHC: Ola solero exotic explosion 90ml');
  perform pg_temp.prod(lima, s_vhc, c_clean, 'Paper rolls', 'pack', 2, 'VHC: Poetspapier 2lg 130m midi recycl. Counted in rolls.');
  perform pg_temp.prod(lima, s_vhc, c_disp,  'Napkins', 'pack', 5, 'VHC: Vhc servet wit 1lg 33x33cm');
  perform pg_temp.prod(lima, s_vhc, c_disp,  'Sauce cups large (60 ml)', 'pack', 1, 'VHC: Sauscup papier wit 2oz 60ml');
  perform pg_temp.prod(lima, s_vhc, c_disp,  'Sauce cups small (35 ml)', 'pack', 1, 'VHC: Sauscup papier bruin 1,25oz 35ml');
  perform pg_temp.prod(lima, s_vhc, c_disp,  'Poke bowls (500 ml)', 'pcs', 50, 'VHC: Kraft sal poke bowl D148 500ml');
  perform pg_temp.prod(lima, s_vhc, c_disp,  'Vacuum bags 15x25', 'pack', 1, 'VHC: Bema vacuumzak 15x25cm (called "Vacubag Large" in the order list)');
  perform pg_temp.prod(lima, s_vhc, c_disp,  'Vacuum bags 20x30', 'pack', 1, 'VHC: Bema vacuumzak 20x30cm (called "Vacubag Small" in the order list)');
  perform pg_temp.prod(lima, s_vhc, c_disp,  'Small wooden forks', 'pack', 1, 'VHC: Fritesvorkje hout 8,5cm');
  perform pg_temp.prod(lima, s_vhc, c_disp,  'Cheesecake plates', 'pcs', 100, 'VHC: Schaal kart. gevoerd 10x16cm wit');
  perform pg_temp.prod(lima, s_vhc, c_disp,  'Cling film', 'pack', 0.5, 'VHC: Cutterbox plastic folie 30cmx300. Counted in rolls.');
  perform pg_temp.prod(lima, s_vhc, c_disp,  'Foil roll for fried chicken', 'pack', 1, 'VHC: Polyrol LDPE 30x24cm slagersrol. Counted in rolls.');
  perform pg_temp.prod(lima, s_vhc, c_dry,   'Flour tortillas 30 cm', 'pack', 4, 'VHC: Corny Bakers flour tortilla 30cm 12i 92g. For wraps.');
  perform pg_temp.prod(lima, s_vhc, c_spice, 'Salt', 'bottle', 1, 'VHC: Jozo zout');
  p := pg_temp.prod(lima, s_vhc, c_dry,   'Olive oil', 'bottle', 1, 'VHC: Sabroso olijfolie pomace, 1 L bottle. Plan = 250 g (about 0.275 L) per pico recipe.');
  perform pg_temp.plan(lima, p, array(select x * 0.275 from unnest(pico) x));
  perform pg_temp.prod(lima, s_vhc, c_dairy, 'Grated cheese', 'pack', 0.5, 'VHC: Tebben pizzatopping 5mm geraspt');
  p := pg_temp.prod(lima, s_vhc, c_sauce, 'Lime juice', 'bottle', 4, 'VHC: Polenghi limoensap (realime). Plan = 0.5 bottle per pico recipe.');
  perform pg_temp.plan(lima, p, array(select x * 0.5 from unnest(pico) x));
  perform pg_temp.prod(lima, s_vhc, c_disp,  'Aluminium foil', 'pack', 2, 'VHC: Paclan alufolie 30cmx30m. Counted in rolls.');
  perform pg_temp.prod(lima, s_vhc, c_other, 'Printer rolls', 'pack', 3, 'VHC: Kangaro thermorol 80x80x12mm6017. Counted in rolls.');
  perform pg_temp.prod(lima, s_vhc, c_other, 'Day stickers', 'pack', 0.5, 'VHC: Etiket mini 7-dgn wegop dispense');
  perform pg_temp.prod(lima, s_vhc, c_clean, 'Glassex spray', 'bottle', 1, 'VHC: Glassex multirein. 750ml pistool');
  perform pg_temp.prod(lima, s_vhc, c_clean, 'Garbage bags 60x80', 'pack', 1, 'VHC: Komo vuilniszakken 60x80. Counted in rolls.');
  perform pg_temp.prod(lima, s_vhc, c_clean, 'Degreaser spray', 'bottle', 1, 'VHC: JPC ontvetter spray');
  perform pg_temp.prod(lima, s_vhc, c_clean, 'Scouring sponges', 'pcs', 5, 'VHC: Multy schuurspons gemengd 9x6x3');
  perform pg_temp.prod(lima, s_vhc, c_clean, 'Steel wool soap pads', 'pack', 0.5, 'VHC: Multy panspons staalwol met zeep');
  perform pg_temp.prod(lima, s_vhc, c_clean, 'Stainless steel scrubbers', 'pack', 1, 'VHC: Multy panspons rvs 40gr');
  perform pg_temp.prod(lima, s_vhc, c_other, 'Candles', 'pcs', 3, 'VHC: Bolsius twilight wit 104/99');

  -- Komomeat
  p := pg_temp.prod(lima, s_komo, c_meat, 'Pork skewers 5 kg', 'pack', 0, 'Pack of 5 kg. One pack per weekday (Mon-Thu).');
  perform pg_temp.plan(lima, p, array[1, 1, 1, 1, 0, 0, 0]);
  p := pg_temp.prod(lima, s_komo, c_meat, 'Pork skewers 10 kg', 'pack', 0, 'Pack of 10 kg. One pack per day Fri-Sun.');
  perform pg_temp.plan(lima, p, array[0, 0, 0, 0, 1, 1, 1]);

  -- EFE
  p := pg_temp.prod(lima, s_efe, c_meat, 'Chicken (EFE)', 'kg', 2, '2 kg on weekdays, 4 kg Fri-Sun, always 2 kg extra in stock.');
  perform pg_temp.plan(lima, p, array[2, 2, 2, 2, 4, 4, 4]);
  p := pg_temp.prod(lima, s_efe, c_veg, 'Tomatoes', 'pack', 0, rv);
  perform pg_temp.plan(lima, p, array(select x * 5 from unnest(pico) x));
  p := pg_temp.prod(lima, s_efe, c_veg, 'Coriander (fresh)', 'pcs', 0, rv);
  perform pg_temp.plan(lima, p, array(select x * 7 from unnest(pico) x));
  p := pg_temp.prod(lima, s_efe, c_veg, 'Onions', 'pack', 0, rv);
  perform pg_temp.plan(lima, p, array(select x * 2 from unnest(pico) x));
  perform pg_temp.prod(lima, s_efe, c_veg, 'Cabbage', 'pcs', 0, 'Daily amount not known yet.');
  perform pg_temp.prod(lima, s_efe, c_veg, 'Red onions', 'pack', 0, 'Daily amount not known yet.');

  -- Kuyl: weekly usage spread evenly over 7 days.
  p := pg_temp.prod(lima, s_kuyl, c_disp, 'Platters small', 'pcs', 3, 'About 5 per week. Always keep 3 in stock.');
  perform pg_temp.plan(lima, p, array_fill(round(5 / 7.0, 3), array[7]));
  p := pg_temp.prod(lima, s_kuyl, c_disp, 'Platters big', 'pcs', 3, 'About 4 per week. Always keep 3 in stock.');
  perform pg_temp.plan(lima, p, array_fill(round(4 / 7.0, 3), array[7]));
  perform pg_temp.prod(lima, s_kuyl, c_disp, 'Spoons', 'pack', 0, 'Usage not known yet.');

  -- V&S (packs of 2 kg)
  p := pg_temp.prod(lima, s_vs, c_meat, 'Beef', 'pack', 0, vs);
  perform pg_temp.plan(lima, p, array[2, 2, 2, 2, 3, 4, 3]);
  p := pg_temp.prod(lima, s_vs, c_meat, 'Chicken (V&S)', 'pack', 0, vs);
  perform pg_temp.plan(lima, p, array[2, 2, 2, 2, 3, 4, 3]);
  p := pg_temp.prod(lima, s_vs, c_meat, 'Pulled pork', 'pack', 0, vs);
  perform pg_temp.plan(lima, p, array[1, 1, 1, 1, 1.5, 2, 1.5]);
  p := pg_temp.prod(lima, s_vs, c_sauce, 'Chipotle mayo', 'pack', 0, vs);
  perform pg_temp.plan(lima, p, array[2, 2, 2, 2, 4, 4, 4]);
  p := pg_temp.prod(lima, s_vs, c_sauce, 'Habanero mayo', 'pack', 0, vs);
  perform pg_temp.plan(lima, p, array[2, 2, 2, 2, 4, 4, 4]);
  p := pg_temp.prod(lima, s_vs, c_sauce, 'Guacamole', 'pack', 0, vs);
  perform pg_temp.plan(lima, p, array[2, 2, 2, 2, 4, 4, 4]);

  -- Tjin's and Printerette: only when needed (no plan, no safety stock).
  perform pg_temp.prod(lima, s_tjin, c_sauce, 'Hot sauce', 'bottle', 0, 'Only order if needed.');
  perform pg_temp.prod(lima, s_tjin, c_spice, 'Dried chipotle', 'pack', 0, 'Only order if needed.');
  perform pg_temp.prod(lima, s_tjin, c_spice, 'Achiote', 'pack', 0, 'Only order if needed.');
  perform pg_temp.prod(lima, s_print, c_other, 'Stickers', 'pcs', 0, 'Ordered per m2. Only order if needed.');

  -- ===================== SANTIAGO =====================

  s2_vhc := pg_temp.sup(sant, 'VHC', null, 'Order on the website: https://vhcjongensbv.nl', '22:00');
  perform pg_temp.slots(sant, s2_vhc, array[[7,1],[1,1],[2,1],[3,1],[4,1],[5,1]]);

  s2_kuyl := pg_temp.sup(sant, 'Kuyl disposables', 'info@kuylbv.nl',
    'Order by e-mail. Only the small sauce cups. Cut-off time not known yet (14:00 assumed).', '14:00');
  perform pg_temp.slots(sant, s2_kuyl, array[[7,1],[1,1],[2,1],[3,1],[4,1]]);

  s2_vs := pg_temp.sup(sant, 'V&S', null, 'Order app on the tablet / https://www.cuisin.io', '23:00');
  perform pg_temp.slots(sant, s2_vs, array[[1,2],[3,2]]);
  perform pg_temp.slots(sant, s2_vs, array[[6,2]], '14:00');

  s2_print := pg_temp.sup(sant, 'Printerette', 'alkmaar@printerette.nl',
    'Order by e-mail. Delivery 3-5 working days after ordering (5 assumed). Only order if needed.', '14:00');
  perform pg_temp.slots(sant, s2_print, array[[1,7],[2,7],[3,7],[4,7],[5,7]]);

  s2_venta := pg_temp.sup(sant, 'La Venta', null, 'Order on the website: https://www.laventa.nl. Delivery the next day.', '17:00');
  perform pg_temp.slots(sant, s2_venta, array[[7,1],[1,1],[2,1],[3,1],[4,1]]);

  c2_sauce := pg_temp.cat(sant, 'Sauces & condiments', 1);
  c2_disp  := pg_temp.cat(sant, 'Disposables & packaging', 2);
  c2_other := pg_temp.cat(sant, 'Other', 3);

  p := pg_temp.prod(sant, s2_vs, c2_sauce, 'Aioli', 'pack', 0, 'About 1 per weekday, 2 per weekend day (Fri-Sun).');
  perform pg_temp.plan(sant, p, array[1, 1, 1, 1, 2, 2, 2]);
  perform pg_temp.prod(sant, s2_kuyl, c2_disp, 'Sauce cups small', 'pack', 0, 'Usage not known yet.');
  perform pg_temp.prod(sant, s2_print, c2_other, 'Stickers', 'pcs', 0, 'Ordered per m2. Only order if needed.');

  raise notice 'Imported: Lima % products, Santiago % products',
    (select count(*) from public.products where cafe_id = lima),
    (select count(*) from public.products where cafe_id = sant);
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
