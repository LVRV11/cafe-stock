-- Starts today's stock check, or continues today's draft.
-- p_supplier_ids: suppliers to count; null = all active suppliers.
-- Creates one empty line (qty null) per active product of those suppliers.
-- Calling it again on the same day adds lines for newly chosen suppliers to
-- the existing draft instead of starting a second count.
create or replace function public.start_stock_check(p_cafe_id uuid, p_supplier_ids uuid[] default null)
returns public.stock_checks language plpgsql security definer set search_path = '' as $$
declare v public.stock_checks; v_today date;
begin
  if not public.is_member(p_cafe_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  v_today := public.cafe_today(p_cafe_id);

  -- Serialise concurrent "Start" taps in the same cafe.
  perform 1 from public.cafes where id = p_cafe_id for update;

  select * into v from public.stock_checks
   where cafe_id = p_cafe_id and status = 'draft' and check_date = v_today
   order by created_at desc limit 1;

  if not found then
    insert into public.stock_checks (cafe_id, check_date, supplier_ids, started_by)
    values (p_cafe_id, v_today, p_supplier_ids, auth.uid())
    returning * into v;
  elsif v.supplier_ids is not null then
    update public.stock_checks
       set supplier_ids = case when p_supplier_ids is null then null
                               else (select array_agg(distinct x) from unnest(v.supplier_ids || p_supplier_ids) x) end
     where id = v.id
    returning * into v;
  end if;

  insert into public.stock_check_items (cafe_id, stock_check_id, product_id)
  select p_cafe_id, v.id, p.id
    from public.products p
    join public.suppliers s on s.id = p.supplier_id and s.is_active
   where p.cafe_id = p_cafe_id and p.is_active
     and (p_supplier_ids is null or p.supplier_id = any (p_supplier_ids))
  on conflict (stock_check_id, product_id) do nothing;

  return v;
end $$;

revoke execute on function public.start_stock_check(uuid, uuid[]) from public, anon;
grant execute on function public.start_stock_check(uuid, uuid[]) to authenticated;
