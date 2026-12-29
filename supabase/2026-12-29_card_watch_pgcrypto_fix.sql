-- Card Watch pgcrypto fix (Dec 29, 2026).
-- Live project bcozwalfszzuecjjqgam. Safe to re-run.
-- Not in RUN-NEXT-in-Supabase.sql. Do not run until Scott asks.
--
-- card_watch_member_code() and card_watch_touch_profile() set
-- search_path = public. pgcrypto lives in the extensions schema, so
-- gen_random_bytes() and gen_random_uuid() are not found. The member
-- insert trigger calls card_watch_member_code(), so registration fails.
-- These replacements keep the same signature, security, search_path,
-- and grants. No other Card Watch function calls pgcrypto.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
-- Profile inserts run card_watch_touch_profile() as the signed-in user.
grant usage on schema extensions to anon, authenticated;
grant execute on function extensions.gen_random_uuid() to anon, authenticated;

-- confirmed by Scott Dec 17, 2026. CW-XXXXXX, unambiguous uppercase, unique, not the referral code.
create or replace function public.card_watch_member_code()
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  code text;
  i int;
  n int;
begin
  for n in 1..12 loop
    code := 'CW-';
    for i in 1..6 loop
      code := code || substr(alphabet, 1 + (get_byte(extensions.gen_random_bytes(1), 0) % length(alphabet)), 1);
    end loop;
    if not exists (
      select 1 from public.card_watch_members m where m.member_discount_code = code
    ) then
      return code;
    end if;
  end loop;
  raise exception 'could not generate a member discount code';
end $$;

create or replace function public.card_watch_touch_profile()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if (select auth.uid()) is not null then
    new.user_id := (select auth.uid());
  end if;
  if tg_op = 'INSERT' and (
    (select auth.uid()) is not null
    or new.referral_code is null
    or btrim(new.referral_code) = ''
  ) then
    new.referral_code := 'CW-' || upper(substr(replace(extensions.gen_random_uuid()::text, '-', ''), 1, 8));
  elsif tg_op = 'UPDATE' and (select auth.uid()) is not null then
    new.referral_code := old.referral_code;
    new.user_id := old.user_id;
  end if;
  if new.logo_path is null or btrim(new.logo_path) = '' then
    new.logo_path := null;
  elsif new.logo_path !~ ('^' || new.user_id::text || '/logo\.(jpg|jpeg|png|webp)$') then
    raise exception 'logo path is limited to your own folder';
  end if;
  if char_length(new.bio) > 500 then
    raise exception 'bio is too long';
  end if;
  new.updated_at := now();
  return new;
end $$;

revoke all on function public.card_watch_member_code() from public, anon, authenticated;
revoke all on function public.card_watch_touch_profile() from public, anon, authenticated;
