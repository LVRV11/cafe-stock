-- Explicit privileges for the API roles.
-- New Supabase projects no longer grant table access to `authenticated`
-- automatically, so we grant it here. Row Level Security still decides
-- WHICH rows each user can see or change; these grants only open the door.

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- Column-level limits (re-applied after the broad grant above).
revoke update on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;

revoke update on public.orders from authenticated;
grant update (comment, expected_delivery_date) on public.orders to authenticated;

revoke update on public.order_items from authenticated;
grant update (final_qty, adjust_reason) on public.order_items to authenticated;

-- Written only by RPCs / triggers.
revoke insert, update, delete on public.orders from authenticated;
revoke insert, update, delete on public.goods_receipts, public.goods_receipt_items from authenticated;
revoke insert, update, delete on public.activity_logs from authenticated;
revoke all on public.order_number_counters from authenticated;
revoke execute on function public.next_order_number(uuid, date) from authenticated;
grant update (comment, expected_delivery_date) on public.orders to authenticated;

-- Anonymous visitors get nothing.
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon, public;
-- Policies call these helpers, so the signed-in role must be able to run them.
grant execute on all functions in schema public to authenticated;
revoke execute on function public.next_order_number(uuid, date) from authenticated;
