-- Business operations that must be atomic. All are SECURITY DEFINER with an
-- explicit role check at the top, and lock the rows they change, so two
-- people clicking at the same time cannot confirm or receive twice.

create function public.next_order_number(p_cafe_id uuid, p_date date)
returns text language plpgsql security definer set search_path = '' as $$
declare v_year int := extract(year from p_date); v_next int;
begin
  insert into public.order_number_counters (cafe_id, year, last_value)
  values (p_cafe_id, v_year, 1)
  on conflict (cafe_id, year) do update set last_value = public.order_number_counters.last_value + 1
  returning last_value into v_next;
  return format('ORD-%s-%s', v_year, lpad(v_next::text, 4, '0'));
end $$;
revoke all on function public.next_order_number(uuid, date) from public, anon, authenticated;

-- Today's date in the cafe's time zone.
create function public.cafe_today(p_cafe_id uuid)
returns date language sql stable security definer set search_path = '' as $$
  select (now() at time zone c.timezone)::date from public.cafes c where c.id = p_cafe_id;
$$;

-- Marks a draft stock check as completed. All items must have a quantity.
create function public.complete_stock_check(p_check_id uuid, p_expected_version int)
returns public.stock_checks language plpgsql security definer set search_path = '' as $$
declare v public.stock_checks; v_missing int;
begin
  select * into v from public.stock_checks where id = p_check_id for update;
  if not found or not public.is_member(v.cafe_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v.version <> p_expected_version then raise exception 'version_conflict' using errcode = '40001'; end if;
  if v.status <> 'draft' then raise exception 'invalid_status: %', v.status using errcode = 'P0001'; end if;
  select count(*) into v_missing from public.stock_check_items where stock_check_id = p_check_id and qty is null;
  if v_missing > 0 then raise exception 'missing_quantities: %', v_missing using errcode = 'P0001'; end if;
  update public.stock_checks
     set status = 'completed', completed_by = auth.uid(), completed_at = now()
   where id = p_check_id
  returning * into v;
  return v;
end $$;

-- Creates (or replaces the lines of) the draft order for a supplier and delivery date.
-- p_items: [{"product_id": uuid, "recommended_qty": n, "final_qty": n, "adjust_reason": text, "calc_explanation": {...}}]
create function public.upsert_draft_order(
  p_cafe_id uuid,
  p_supplier_id uuid,
  p_order_date date,
  p_expected_delivery_date date,
  p_stock_check_id uuid,
  p_items jsonb,
  p_comment text default null
) returns public.orders language plpgsql security definer set search_path = '' as $$
declare v public.orders; v_item jsonb;
begin
  if not public.is_manager(p_cafe_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.suppliers where id = p_supplier_id and cafe_id = p_cafe_id) then
    raise exception 'supplier_not_found' using errcode = 'P0002';
  end if;

  select * into v from public.orders
   where supplier_id = p_supplier_id and expected_delivery_date = p_expected_delivery_date and status = 'draft'
   for update;

  if not found then
    insert into public.orders (cafe_id, number, supplier_id, stock_check_id, order_date, expected_delivery_date, comment, created_by)
    values (p_cafe_id, public.next_order_number(p_cafe_id, p_order_date), p_supplier_id, p_stock_check_id,
            p_order_date, p_expected_delivery_date, p_comment, auth.uid())
    returning * into v;
  else
    update public.orders set stock_check_id = p_stock_check_id, comment = coalesce(p_comment, comment)
     where id = v.id returning * into v;
    delete from public.order_items where order_id = v.id;
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    if not exists (
      select 1 from public.products
       where id = (v_item ->> 'product_id')::uuid and cafe_id = p_cafe_id and supplier_id = p_supplier_id
    ) then
      raise exception 'product_not_of_supplier: %', v_item ->> 'product_id' using errcode = 'P0001';
    end if;
    insert into public.order_items (cafe_id, order_id, product_id, recommended_qty, final_qty, adjust_reason, calc_explanation)
    values (
      p_cafe_id, v.id, (v_item ->> 'product_id')::uuid,
      coalesce((v_item ->> 'recommended_qty')::numeric, 0),
      coalesce((v_item ->> 'final_qty')::numeric, (v_item ->> 'recommended_qty')::numeric, 0),
      v_item ->> 'adjust_reason',
      v_item -> 'calc_explanation'
    );
  end loop;
  return v;
end $$;

-- Confirms a draft. Freezes product and supplier data into the order so that
-- later catalogue edits do not change history. A second call fails because
-- the status is no longer draft (and the version moved on).
create function public.confirm_order(p_order_id uuid, p_expected_version int)
returns public.orders language plpgsql security definer set search_path = '' as $$
declare v public.orders;
begin
  select * into v from public.orders where id = p_order_id for update;
  if not found or not public.is_member(v.cafe_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not public.is_manager(v.cafe_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v.status <> 'draft' then raise exception 'invalid_status: %', v.status using errcode = 'P0001'; end if;
  if v.version <> p_expected_version then raise exception 'version_conflict' using errcode = '40001'; end if;
  if not exists (select 1 from public.order_items where order_id = p_order_id and final_qty > 0) then
    raise exception 'empty_order' using errcode = 'P0001';
  end if;

  -- Lines with 0 are dropped on confirmation; they mean "not ordering".
  delete from public.order_items where order_id = p_order_id and final_qty = 0;

  update public.order_items i
     set product_name = p.name, unit = p.unit, pack_size = p.pack_size, price_per_pack = p.price_per_pack
    from public.products p
   where i.order_id = p_order_id and p.id = i.product_id;

  update public.orders o
     set status = 'confirmed', confirmed_by = auth.uid(), confirmed_at = now(),
         supplier_snapshot = jsonb_build_object(
           'name', s.name, 'contact_name', s.contact_name, 'phone', s.phone, 'email', s.email
         )
    from public.suppliers s
   where o.id = p_order_id and s.id = o.supplier_id
  returning o.* into v;
  return v;
end $$;

-- Allowed manual transitions: confirmed → sent; draft/confirmed → cancelled.
-- Managers may cancel drafts only; admins may cancel confirmed orders too.
create function public.set_order_status(
  p_order_id uuid, p_status public.order_status, p_expected_version int, p_reason text default null
) returns public.orders language plpgsql security definer set search_path = '' as $$
declare v public.orders;
begin
  select * into v from public.orders where id = p_order_id for update;
  if not found or not public.is_member(v.cafe_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not public.is_manager(v.cafe_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v.version <> p_expected_version then raise exception 'version_conflict' using errcode = '40001'; end if;

  if p_status = 'sent' and v.status = 'confirmed' then
    update public.orders set status = 'sent', sent_by = auth.uid(), sent_at = now() where id = p_order_id returning * into v;
  elsif p_status = 'cancelled' and (v.status = 'draft' or (v.status = 'confirmed' and public.is_admin(v.cafe_id))) then
    if coalesce(trim(p_reason), '') = '' then raise exception 'reason_required' using errcode = 'P0001'; end if;
    update public.orders
       set status = 'cancelled', cancelled_by = auth.uid(), cancelled_at = now(), cancel_reason = p_reason
     where id = p_order_id returning * into v;
  else
    raise exception 'invalid_transition: % -> %', v.status, p_status using errcode = 'P0001';
  end if;
  return v;
end $$;

-- Records a goods receipt.
-- p_items: [{"order_item_id": uuid, "received_qty": n}]
-- p_remainder_date: if something is still missing, null = "the rest will not come",
--                   a date = "the rest is expected on that date".
create function public.record_receipt(
  p_order_id uuid,
  p_expected_version int,
  p_items jsonb,
  p_remainder_date date default null,
  p_comment text default null
) returns public.orders language plpgsql security definer set search_path = '' as $$
declare v public.orders; v_receipt uuid; v_item jsonb; v_missing numeric;
begin
  select * into v from public.orders where id = p_order_id for update;
  if not found or not public.is_member(v.cafe_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not public.is_manager(v.cafe_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v.version <> p_expected_version then raise exception 'version_conflict' using errcode = '40001'; end if;
  if not (v.status in ('confirmed', 'sent') or (v.status = 'partially_received' and v.awaiting_remainder)) then
    raise exception 'invalid_status: %', v.status using errcode = 'P0001';
  end if;

  insert into public.goods_receipts (cafe_id, order_id, received_by, comment)
  values (v.cafe_id, p_order_id, auth.uid(), p_comment) returning id into v_receipt;

  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    if not exists (select 1 from public.order_items where id = (v_item ->> 'order_item_id')::uuid and order_id = p_order_id) then
      raise exception 'item_not_in_order' using errcode = 'P0001';
    end if;
    insert into public.goods_receipt_items (cafe_id, receipt_id, order_item_id, received_qty)
    values (v.cafe_id, v_receipt, (v_item ->> 'order_item_id')::uuid, (v_item ->> 'received_qty')::numeric);
  end loop;

  select coalesce(sum(greatest(i.final_qty - coalesce(r.qty, 0), 0)), 0) into v_missing
    from public.order_items i
    left join (
      select gri.order_item_id, sum(gri.received_qty) qty
        from public.goods_receipt_items gri
        join public.goods_receipts gr on gr.id = gri.receipt_id
       where gr.order_id = p_order_id
       group by gri.order_item_id
    ) r on r.order_item_id = i.id
   where i.order_id = p_order_id;

  if v_missing = 0 then
    update public.orders set status = 'received', awaiting_remainder = false where id = p_order_id returning * into v;
  else
    if p_remainder_date is not null and p_remainder_date < v.order_date then
      raise exception 'invalid_remainder_date' using errcode = 'P0001';
    end if;
    update public.orders
       set status = 'partially_received',
           awaiting_remainder = p_remainder_date is not null,
           expected_delivery_date = coalesce(p_remainder_date, expected_delivery_date)
     where id = p_order_id returning * into v;
  end if;
  return v;
end $$;

-- Quantities still expected from suppliers, as of a moment (normally the
-- completion time of the stock check). Used by the order calculator.
-- Goods received after p_as_of are still "outstanding" because the counted
-- stock does not contain them yet.
create function public.outstanding_deliveries(p_cafe_id uuid, p_as_of timestamptz default now())
returns table (
  order_id uuid, order_number text, supplier_id uuid, product_id uuid,
  expected_delivery_date date, outstanding_qty numeric
) language sql stable security definer set search_path = '' as $$
  select o.id, o.number, o.supplier_id, i.product_id, o.expected_delivery_date,
         case
           when o.status in ('confirmed', 'sent') or o.awaiting_remainder
             -- still coming: everything not received before the check
             then greatest(i.final_qty - coalesce(sum(gri.received_qty) filter (where gr.received_at <= p_as_of), 0), 0)
           -- closed order: only what arrived after the check is missing from the counted stock
           else coalesce(sum(gri.received_qty) filter (where gr.received_at > p_as_of), 0)
         end
    from public.orders o
    join public.order_items i on i.order_id = o.id
    left join public.goods_receipt_items gri on gri.order_item_id = i.id
    left join public.goods_receipts gr on gr.id = gri.receipt_id
   where o.cafe_id = p_cafe_id
     and public.is_member(p_cafe_id)
     and (
       o.status in ('confirmed', 'sent')
       or (o.status = 'partially_received' and o.awaiting_remainder)
       -- received after the stock check: still outstanding relative to that check
       or (o.status in ('received', 'partially_received') and exists (
             select 1 from public.goods_receipts g2 where g2.order_id = o.id and g2.received_at > p_as_of))
     )
   group by o.id, o.number, o.supplier_id, o.status, o.awaiting_remainder, i.product_id, o.expected_delivery_date, i.final_qty;
$$;

-- Removes all demo rows of a cafe (admin only), children first.
create function public.delete_demo_data(p_cafe_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin(p_cafe_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.goods_receipt_items where cafe_id = p_cafe_id and is_demo;
  delete from public.goods_receipts where cafe_id = p_cafe_id and is_demo;
  delete from public.order_items where cafe_id = p_cafe_id and is_demo;
  delete from public.orders where cafe_id = p_cafe_id and is_demo;
  delete from public.stock_check_items where cafe_id = p_cafe_id and is_demo;
  delete from public.stock_checks where cafe_id = p_cafe_id and is_demo;
  delete from public.plan_overrides where cafe_id = p_cafe_id and is_demo;
  delete from public.weekly_consumption_plans where cafe_id = p_cafe_id and is_demo;
  delete from public.products where cafe_id = p_cafe_id and is_demo;
  delete from public.product_categories where cafe_id = p_cafe_id and is_demo;
  delete from public.supplier_order_schedules where cafe_id = p_cafe_id and is_demo;
  delete from public.suppliers where cafe_id = p_cafe_id and is_demo;
end $$;

revoke execute on all functions in schema public from anon;
