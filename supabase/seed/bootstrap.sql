-- One-time setup after the migrations: creates the cafe and makes the first
-- user its admin. Create the user first (Supabase Dashboard → Authentication →
-- Users → Add user), then replace the e-mail below and run this file in the
-- SQL Editor.
do $$
declare
  v_email text := 'owner@example.com';   -- <- the admin's e-mail
  v_cafe_name text := 'My Cafe';          -- <- the cafe's name
  v_user uuid;
  v_cafe uuid;
begin
  select id into v_user from auth.users where lower(email) = lower(v_email);
  if v_user is null then
    raise exception 'User % not found. Create it in Authentication → Users first.', v_email;
  end if;
  insert into public.profiles (id, email) values (v_user, v_email) on conflict (id) do nothing;

  select id into v_cafe from public.cafes order by created_at limit 1;
  if v_cafe is null then
    insert into public.cafes (name) values (v_cafe_name) returning id into v_cafe;
  end if;

  insert into public.cafe_members (cafe_id, user_id, role)
  values (v_cafe, v_user, 'admin')
  on conflict (cafe_id, user_id) do update set role = 'admin', is_active = true;

  raise notice 'Done: % is admin of cafe %', v_email, v_cafe;
end $$;
