-- Card Watch (Dec 17, 2026).
-- Draft migration for project bcozwalfszzuecjjqgam. Do not run this until
-- Scott confirms the open questions. It is not in RUN-NEXT-in-Supabase.sql.
-- Safe to re-run. No service key is used by the website.
--
-- Public readers see a card, its city and ZIP, and the date. Emails, phone
-- numbers, street addresses, cert numbers, and account names stay off that
-- read path. A shop or individual can insert and edit only their own rows.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
grant usage on schema extensions to anon, authenticated;
grant execute on function extensions.gen_random_uuid() to anon, authenticated;

-- --------------------------------------------------------------------- tables

create table if not exists public.card_watch_members (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null unique references auth.users (id) on delete cascade,
  kind            text not null check (kind in ('shop', 'individual')),
  display_name    text not null check (char_length(btrim(display_name)) between 1 and 80),
  city            text not null check (char_length(btrim(city)) between 1 and 80),
  zip             text not null check (zip ~ '^[0-9]{5}$'),
  -- confirmed by Scott Dec 17, 2026. The member discount works only while
  -- payment_status is active. Pending, canceled, and lapsed do not.
  payment_status  text not null default 'pending' check (payment_status in ('pending', 'active', 'canceled', 'lapsed')),
  -- Set by the Stripe webhook only. A signed-in user cannot change these.
  stripe_customer_id text,
  stripe_subscription_id text,
  -- confirmed by Scott Dec 17, 2026. Separate from card_watch_profiles.referral_code.
  -- CW- plus 6 unambiguous letters (no 0, O, 1, I, or L). Set on insert.
  member_discount_code text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.card_watch_profiles (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null unique references auth.users (id) on delete cascade,
  logo_path       text,
  referral_code   text not null unique,
  bio             text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (logo_path is null or logo_path ~ '^[0-9a-f-]{36}/logo\.(jpg|jpeg|png|webp)$'),
  check (char_length(bio) <= 500),
  check (referral_code ~ '^CW-[A-Z0-9]{8}$')
);

create table if not exists public.card_watch_postings (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  card_name     text not null check (char_length(btrim(card_name)) between 1 and 120),
  set_name      text not null default '',
  card_number   text not null default '',
  form          text not null check (form in ('raw', 'slab')),
  cert_no       text not null default '',
  city          text not null check (char_length(btrim(city)) between 1 and 80),
  zip           text not null check (zip ~ '^[0-9]{5}$'),
  priority      boolean not null default false,
  nationwide    boolean not null default false,
  priority_until   timestamptz,
  nationwide_until timestamptz,
  flagged          boolean not null default false,
  report_hold      boolean not null default false,
  -- confirmed by Scott Dec 17, 2026. Hidden until an admin approves the post.
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reject_reason text not null default '',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (char_length(set_name) <= 80),
  check (char_length(card_number) <= 32),
  check (char_length(cert_no) <= 40)
);

alter table public.card_watch_postings add column if not exists status text not null default 'pending';
alter table public.card_watch_postings add column if not exists reject_reason text not null default '';
alter table public.card_watch_postings add column if not exists priority_until timestamptz;
alter table public.card_watch_postings add column if not exists nationwide_until timestamptz;
alter table public.card_watch_postings add column if not exists flagged boolean not null default false;
alter table public.card_watch_postings add column if not exists report_hold boolean not null default false;
alter table public.card_watch_members add column if not exists stripe_customer_id text;
alter table public.card_watch_members add column if not exists stripe_subscription_id text;
alter table public.card_watch_postings drop constraint if exists card_watch_postings_status_check;
alter table public.card_watch_postings add constraint card_watch_postings_status_check
  check (status in ('pending', 'approved', 'rejected'));

create table if not exists public.card_watch_alerts (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  card_name     text not null check (char_length(btrim(card_name)) between 2 and 120),
  set_name      text not null default '',
  card_number   text not null default '',
  form          text not null default 'any' check (form in ('any', 'raw', 'slab')),
  zip           text not null default '' check (zip = '' or zip ~ '^[0-9]{5}$'),
  scope         text not null check (scope in ('zip', 'zip3', 'nationwide')),
  created_at    timestamptz not null default now(),
  check (char_length(set_name) <= 80),
  check (char_length(card_number) <= 32),
  check (scope = 'nationwide' or zip ~ '^[0-9]{5}$')
);

comment on table public.card_watch_members is
  'Card Watch account. payment_status starts at pending. City and ZIP here are the account region, not a public listing.';
comment on table public.card_watch_profiles is
  'Logo path and referral code for the signed-in account. The logo bucket is private.';
comment on table public.card_watch_postings is
  'A card report. cert_no, priority, and nationwide are not on the public read path. There is no email, phone, or street column.';
comment on column public.card_watch_postings.cert_no is
  'Private. A Card Hedge cert check is not wired. [to confirm]';
comment on table public.card_watch_alerts is
  'A notice watch included in the $4.99 monthly membership. There is no separate alerts fee. confirmed by Scott Dec 17, 2026. How a notice is sent is [to confirm].';

create index if not exists card_watch_members_user_idx on public.card_watch_members (user_id);
create index if not exists card_watch_profiles_user_idx on public.card_watch_profiles (user_id);
create index if not exists card_watch_postings_user_idx on public.card_watch_postings (user_id);
create index if not exists card_watch_postings_zip_idx on public.card_watch_postings (zip);
create index if not exists card_watch_postings_created_idx on public.card_watch_postings (created_at desc);
create index if not exists card_watch_alerts_user_idx on public.card_watch_alerts (user_id);

-- --------------------------------------------------------------------- guards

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

create or replace function public.card_watch_touch_member()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.payment_status := 'pending';
    new.stripe_customer_id := null;
    new.stripe_subscription_id := null;
    -- Always generate. A signed-in user cannot choose the discount code.
    new.member_discount_code := public.card_watch_member_code();
  elsif (select auth.uid()) is not null then
    -- confirmed by Scott Dec 17, 2026. Membership status comes from the Stripe webhook, not the browser.
    new.payment_status := old.payment_status;
    new.stripe_customer_id := old.stripe_customer_id;
    new.stripe_subscription_id := old.stripe_subscription_id;
    new.user_id := old.user_id;
    new.member_discount_code := old.member_discount_code;
  end if;
  if (select auth.uid()) is not null then
    new.user_id := (select auth.uid());
  end if;
  new.updated_at := now();
  return new;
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

-- Obvious accusations stay in review. This is a keyword check, not a judgment.
create or replace function public.card_watch_accusation(p text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select coalesce(p, '') ~* '(stolen|theft|thief|thieves|suspect|accused|accusation|scammer|fraud|robber)';
$$;
revoke all on function public.card_watch_accusation(text) from public, anon, authenticated;

create or replace function public.card_watch_touch_posting()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select auth.uid()) is not null then
    new.user_id := (select auth.uid());
  end if;
  if not exists (
    select 1 from public.card_watch_members m where m.user_id = new.user_id
  ) then
    raise exception 'Register a Card Watch profile before posting';
  end if;
  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.reject_reason := '';
    if (select auth.uid()) is not null then
      new.priority := false;
      new.nationwide := false;
      new.priority_until := null;
      new.nationwide_until := null;
    end if;
  elsif tg_op = 'UPDATE' then
    new.created_at := old.created_at;
    if (select auth.uid()) is not null and not public.is_admin() then
      new.status := old.status;
      new.reject_reason := old.reject_reason;
      new.priority := old.priority;
      new.nationwide := old.nationwide;
      new.priority_until := old.priority_until;
      new.nationwide_until := old.nationwide_until;
    end if;
  end if;
  if current_setting('card_watch.report', true) = 'hide' then
    new.report_hold := true;
  elsif tg_op = 'UPDATE' and (select auth.uid()) is not null and not public.is_admin() then
    new.report_hold := old.report_hold;
  end if;
  new.flagged := public.card_watch_accusation(concat_ws(' ', new.card_name, new.set_name, new.card_number, new.city, new.cert_no));
  if new.flagged and (select auth.uid()) is not null and not public.is_admin() then
    new.status := 'pending';
  end if;
  -- confirmed by Scott Dec 17, 2026. A post cannot be public while membership payment is pending.
  if new.status = 'approved' and not exists (
    select 1 from public.card_watch_members m
    where m.user_id = new.user_id and m.payment_status = 'active'
  ) then
    new.status := 'pending';
  end if;
  if new.status not in ('pending', 'approved', 'rejected') then
    new.status := 'pending';
  end if;
  new.updated_at := now();
  return new;
end $$;

create or replace function public.card_watch_touch_alert()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if (select auth.uid()) is not null then
    new.user_id := (select auth.uid());
  end if;
  if not exists (
    select 1 from public.card_watch_members m where m.user_id = new.user_id
  ) then
    raise exception 'Register a Card Watch profile before saving an alert';
  end if;
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
  end if;
  return new;
end $$;

drop trigger if exists card_watch_touch_member on public.card_watch_members;
create trigger card_watch_touch_member
  before insert or update on public.card_watch_members
  for each row execute function public.card_watch_touch_member();

drop trigger if exists card_watch_touch_profile on public.card_watch_profiles;
create trigger card_watch_touch_profile
  before insert or update on public.card_watch_profiles
  for each row execute function public.card_watch_touch_profile();

drop trigger if exists card_watch_touch_posting on public.card_watch_postings;
create trigger card_watch_touch_posting
  before insert or update on public.card_watch_postings
  for each row execute function public.card_watch_touch_posting();

drop trigger if exists card_watch_touch_alert on public.card_watch_alerts;
create trigger card_watch_touch_alert
  before insert or update on public.card_watch_alerts
  for each row execute function public.card_watch_touch_alert();

revoke all on function public.card_watch_member_code() from public, anon, authenticated;
revoke all on function public.card_watch_touch_member() from public, anon, authenticated;
revoke all on function public.card_watch_touch_profile() from public, anon, authenticated;
revoke all on function public.card_watch_touch_posting() from public, anon, authenticated;
revoke all on function public.card_watch_touch_alert() from public, anon, authenticated;

-- --------------------------------------------------------------------- public read

create or replace function public.card_watch_like(p text)
returns text
language sql
immutable
set search_path = public
as $$
  select '%' || replace(replace(replace(coalesce(p, ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';
$$;

revoke all on function public.card_watch_like(text) from public, anon, authenticated;

-- Column list is the public listing: the card, city, ZIP, and date.
-- form is raw or slab so a slab search can run. Priority is used only to sort.
create or replace function public.card_watch_browse(
  p_scope text default 'nationwide',
  p_zip text default null,
  p_form text default 'all',
  p_query text default null,
  p_id uuid default null
)
returns table (
  id uuid,
  card_name text,
  set_name text,
  card_number text,
  form text,
  city text,
  zip text,
  posted_on date,
  promoted boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id,
    p.card_name,
    p.set_name,
    p.card_number,
    p.form,
    p.city,
    p.zip,
    (p.created_at at time zone 'America/Chicago')::date as posted_on,
    (
      coalesce(p.priority_until, case when p.priority then 'infinity'::timestamptz end) > now()
      or coalesce(p.nationwide_until, case when p.nationwide then 'infinity'::timestamptz end) > now()
    ) as promoted
  from public.card_watch_postings p
  where coalesce(p_scope, 'nationwide') in ('nationwide', 'zip', 'zip3')
    and coalesce(p_form, 'all') in ('all', 'raw', 'slab')
    and (p_id is null or p.id = p_id)
    and (
      p_scope = 'nationwide'
      or (p_scope = 'zip' and p_zip ~ '^[0-9]{5}$' and p.zip = p_zip)
      or (p_scope = 'zip3' and p_zip ~ '^[0-9]{5}$' and left(p.zip, 3) = left(p_zip, 3))
    )
    and p.status = 'approved'
    and not p.report_hold
    and exists (
      select 1 from public.card_watch_members m
      where m.user_id = p.user_id and m.payment_status = 'active'
    )
    and (coalesce(p_form, 'all') = 'all' or p.form = p_form)
    and (
      coalesce(btrim(p_query), '') = ''
      or p.card_name ilike public.card_watch_like(btrim(p_query)) escape '\'
      or p.set_name ilike public.card_watch_like(btrim(p_query)) escape '\'
      or p.card_number ilike public.card_watch_like(btrim(p_query)) escape '\'
    )
  order by (coalesce(p.priority_until, case when p.priority then 'infinity'::timestamptz end) > now()) desc,
    p.created_at desc
  limit 200;
$$;

revoke all on function public.card_watch_browse(text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.card_watch_browse(text, text, text, text, uuid) to anon, authenticated;

create or replace function public.card_watch_my_notices()
returns table (
  alert_id uuid,
  id uuid,
  card_name text,
  set_name text,
  card_number text,
  form text,
  city text,
  zip text,
  posted_on date,
  promoted boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    a.id as alert_id,
    p.id,
    p.card_name,
    p.set_name,
    p.card_number,
    p.form,
    p.city,
    p.zip,
    (p.created_at at time zone 'America/Chicago')::date as posted_on,
    (
      coalesce(p.priority_until, case when p.priority then 'infinity'::timestamptz end) > now()
      or coalesce(p.nationwide_until, case when p.nationwide then 'infinity'::timestamptz end) > now()
    ) as promoted
  from public.card_watch_alerts a
  join public.card_watch_postings p on p.user_id <> a.user_id
  where p.status = 'approved'
    and not p.report_hold
    and exists (
      select 1 from public.card_watch_members m
      where m.user_id = p.user_id and m.payment_status = 'active'
    )
    and (select auth.uid()) is not null
    and a.user_id = (select auth.uid())
    and (
      p.card_name ilike public.card_watch_like(btrim(a.card_name)) escape '\'
    )
    and (a.set_name = '' or p.set_name ilike public.card_watch_like(btrim(a.set_name)) escape '\')
    and (a.card_number = '' or p.card_number = a.card_number)
    and (a.form = 'any' or p.form = a.form)
    and (
      a.scope = 'nationwide'
      or (a.scope = 'zip' and p.zip = a.zip)
      or (a.scope = 'zip3' and left(p.zip, 3) = left(a.zip, 3))
    )
  order by p.created_at desc
  limit 100;
$$;

revoke all on function public.card_watch_my_notices() from public, anon, authenticated;
grant execute on function public.card_watch_my_notices() to authenticated;

drop view if exists public.card_watch_public_postings;
create view public.card_watch_public_postings
with (security_invoker = false, security_barrier = true) as
select
  id,
  card_name,
  set_name,
  card_number,
  form,
  city,
  zip,
  (created_at at time zone 'America/Chicago')::date as posted_on,
  (
    coalesce(priority_until, case when priority then 'infinity'::timestamptz end) > now()
    or coalesce(nationwide_until, case when nationwide then 'infinity'::timestamptz end) > now()
  ) as promoted
from public.card_watch_postings p
where status = 'approved'
  and not report_hold
  and exists (
    select 1 from public.card_watch_members m
    where m.user_id = p.user_id and m.payment_status = 'active'
  );

revoke all on table public.card_watch_public_postings from public, anon, authenticated;
grant select on table public.card_watch_public_postings to anon, authenticated;

-- --------------------------------------------------------------------- RLS

alter table public.card_watch_members enable row level security;
alter table public.card_watch_profiles enable row level security;
alter table public.card_watch_postings enable row level security;
alter table public.card_watch_alerts enable row level security;

drop policy if exists card_watch_members_select on public.card_watch_members;
drop policy if exists card_watch_members_insert on public.card_watch_members;
drop policy if exists card_watch_members_update on public.card_watch_members;
drop policy if exists card_watch_members_delete on public.card_watch_members;
create policy card_watch_members_select on public.card_watch_members
  for select to authenticated
  using ((select auth.uid()) = user_id);
create policy card_watch_members_insert on public.card_watch_members
  for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy card_watch_members_update on public.card_watch_members
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy card_watch_members_delete on public.card_watch_members
  for delete to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists card_watch_profiles_select on public.card_watch_profiles;
drop policy if exists card_watch_profiles_insert on public.card_watch_profiles;
drop policy if exists card_watch_profiles_update on public.card_watch_profiles;
drop policy if exists card_watch_profiles_delete on public.card_watch_profiles;
create policy card_watch_profiles_select on public.card_watch_profiles
  for select to authenticated
  using ((select auth.uid()) = user_id);
create policy card_watch_profiles_insert on public.card_watch_profiles
  for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy card_watch_profiles_update on public.card_watch_profiles
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy card_watch_profiles_delete on public.card_watch_profiles
  for delete to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists card_watch_postings_select on public.card_watch_postings;
drop policy if exists card_watch_postings_insert on public.card_watch_postings;
drop policy if exists card_watch_postings_update on public.card_watch_postings;
drop policy if exists card_watch_postings_delete on public.card_watch_postings;
create policy card_watch_postings_select on public.card_watch_postings
  for select to authenticated
  using ((select auth.uid()) = user_id);
create policy card_watch_postings_insert on public.card_watch_postings
  for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy card_watch_postings_update on public.card_watch_postings
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy card_watch_postings_delete on public.card_watch_postings
  for delete to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists card_watch_postings_admin_select on public.card_watch_postings;
create policy card_watch_postings_admin_select on public.card_watch_postings
  for select to authenticated
  using (public.is_admin());
drop policy if exists card_watch_postings_admin_update on public.card_watch_postings;
create policy card_watch_postings_admin_update on public.card_watch_postings
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists card_watch_alerts_select on public.card_watch_alerts;
drop policy if exists card_watch_alerts_insert on public.card_watch_alerts;
drop policy if exists card_watch_alerts_update on public.card_watch_alerts;
drop policy if exists card_watch_alerts_delete on public.card_watch_alerts;
create policy card_watch_alerts_select on public.card_watch_alerts
  for select to authenticated
  using ((select auth.uid()) = user_id);
create policy card_watch_alerts_insert on public.card_watch_alerts
  for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy card_watch_alerts_update on public.card_watch_alerts
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy card_watch_alerts_delete on public.card_watch_alerts
  for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on table public.card_watch_members from public, anon, authenticated;
revoke all on table public.card_watch_profiles from public, anon, authenticated;
revoke all on table public.card_watch_postings from public, anon, authenticated;
revoke all on table public.card_watch_alerts from public, anon, authenticated;
grant select, insert, update, delete on table public.card_watch_members to authenticated;
grant select, insert, update, delete on table public.card_watch_profiles to authenticated;
grant select, insert, update, delete on table public.card_watch_postings to authenticated;
grant select, insert, update, delete on table public.card_watch_alerts to authenticated;

-- --------------------------------------------------------------------- logos

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'card-watch-logos',
  'card-watch-logos',
  false,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists card_watch_logo_select on storage.objects;
drop policy if exists card_watch_logo_insert on storage.objects;
drop policy if exists card_watch_logo_update on storage.objects;
drop policy if exists card_watch_logo_delete on storage.objects;

create policy card_watch_logo_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'card-watch-logos'
    and name ~ ('^' || (select auth.uid())::text || '/logo\.(jpg|jpeg|png|webp)$')
  );

create policy card_watch_logo_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'card-watch-logos'
    and name ~ ('^' || (select auth.uid())::text || '/logo\.(jpg|jpeg|png|webp)$')
  );

create policy card_watch_logo_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'card-watch-logos'
    and name ~ ('^' || (select auth.uid())::text || '/logo\.(jpg|jpeg|png|webp)$')
  )
  with check (
    bucket_id = 'card-watch-logos'
    and name ~ ('^' || (select auth.uid())::text || '/logo\.(jpg|jpeg|png|webp)$')
  );

create policy card_watch_logo_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'card-watch-logos'
    and name ~ ('^' || (select auth.uid())::text || '/logo\.(jpg|jpeg|png|webp)$')
  );

-- --------------------------------------------------------------------- member discount
-- confirmed by Scott Dec 17, 2026. A second code, not the profile referral code.
-- Generated when the member row is created. Not readable by the public.
-- 10% while the membership is active. It does not stack with a referral-code discount.
-- Referral credits add on top of the 10% member discount. confirmed by Scott Dec 17, 2026. No cap.

alter table public.card_watch_members drop constraint if exists card_watch_members_payment_status_check;
alter table public.card_watch_members add constraint card_watch_members_payment_status_check
  check (payment_status in ('pending', 'active', 'canceled', 'lapsed'));

alter table public.card_watch_members add column if not exists member_discount_code text;

update public.card_watch_members
   set member_discount_code = public.card_watch_member_code()
 where member_discount_code is null;

alter table public.card_watch_members alter column member_discount_code set not null;

alter table public.card_watch_members drop constraint if exists card_watch_members_member_discount_code_check;
alter table public.card_watch_members add constraint card_watch_members_member_discount_code_check
  check (member_discount_code ~ '^CW-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$');

create unique index if not exists card_watch_members_member_discount_code_key
  on public.card_watch_members (member_discount_code);

comment on column public.card_watch_members.member_discount_code is
  'Card Watch member discount for Restored Rarity services. Not the referral code. confirmed by Scott Dec 17, 2026';

-- One code in, a yes/no and a discount string out. Does not return a name,
-- email, or the rest of the member row. [to confirm]
create or replace function public.card_watch_member_offer(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_status text;
begin
  if v_code = '' then
    return jsonb_build_object('apply', false);
  end if;
  if v_code !~ '^CW-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$' then
    return jsonb_build_object(
      'apply', false,
      'error', 'That Card Watch member code isn''t recognized. Check the code, or leave the field blank.'
    );
  end if;
  select payment_status into v_status
    from public.card_watch_members
   where member_discount_code = v_code;
  if not found then
    return jsonb_build_object(
      'apply', false,
      'error', 'That Card Watch member code isn''t recognized. Check the code, or leave the field blank.'
    );
  end if;
  -- confirmed by Scott Dec 17, 2026. Only an active, paid membership applies.
  if v_status is distinct from 'active' then
    return jsonb_build_object(
      'apply', false,
      'error', 'That Card Watch membership isn''t active, so the member discount can''t be applied. You can submit without the code.'
    );
  end if;
  -- confirmed by Scott Dec 17, 2026. This is the 10% member portion.
  -- Referral credits are added in intake_submit. The cap is [to confirm].
  return jsonb_build_object('apply', true, 'discount', '10%', 'code', v_code);
end $$;

revoke all on function public.card_watch_member_offer(text) from public;
grant execute on function public.card_watch_member_offer(text) to anon, authenticated;

-- Recorded on the submission by intake_submit. Empty when no member code was used.
do $$
begin
  if to_regclass('public.submissions') is null then
    return;
  end if;
  execute 'alter table public.submissions add column if not exists card_watch_code text not null default ''''';
  execute 'alter table public.submissions add column if not exists card_watch_discount text not null default ''''';
  execute 'alter table public.submissions add column if not exists card_watch_credit_pct numeric(6,2) not null default 0';
end $$;

do $$
begin
  if to_regclass('public.submissions') is null then
    return;
  end if;
  execute $c$comment on column public.submissions.card_watch_code is
    'Card Watch member code accepted for this submission. Empty when none was used. confirmed by Scott Dec 17, 2026'$c$;
  execute $c$comment on column public.submissions.card_watch_discount is
    'Total percent from the member code. The 10% member discount does not stack with a sheet referral code. Banked referral credits are added on top. confirmed by Scott Dec 17, 2026. No cap, so one 5% credit makes 15%.'$c$;
end $$;

-- Replaces the intake function above once Card Watch codes exist. The client
-- sends the code only. This function decides the discount.
create or replace function public.intake_submit(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_email text := nullif(lower(trim(p ->> 'email')), '');
  c public.customers; s public.submissions; card jsonb; n int := 0;
  v_card uuid; v_ids jsonb := '[]'::jsonb;
  v_offer jsonb := public.card_watch_member_offer(p ->> 'card_watch_code');
  v_code text := '';
  v_discount text := '';
  v_referral text := upper(trim(coalesce(p ->> 'referral_code', '')));
  v_notes text;
  v_member uuid;
  v_credit numeric(6,2) := 0;
  v_remaining numeric(6,2) := 0;
  v_cap numeric;
  v_total numeric(6,2) := 0;
begin
  if coalesce(trim(p ->> 'name'), '') = '' then raise exception 'name required'; end if;
  if jsonb_typeof(p -> 'cards') <> 'array' or jsonb_array_length(p -> 'cards') = 0 then
    raise exception 'at least one card required';
  end if;
  if jsonb_array_length(p -> 'cards') > 100 then raise exception 'too many cards'; end if;
  -- confirmed by Scott Dec 17, 2026. intake_submit validates the code. Ignore any discount amount in the payload.
  if coalesce(v_offer ->> 'error', '') <> '' then
    raise exception '%', v_offer ->> 'error';
  end if;
  if coalesce((v_offer ->> 'apply')::boolean, false) then
    v_code := v_offer ->> 'code';
    select user_id into v_member from public.card_watch_members where member_discount_code = v_code for update;
    v_remaining := public.card_watch_credit_balance(v_member);
    v_cap := public.card_watch_discount_cap();
    -- confirmed by Scott Dec 17, 2026. No cap. Credits add on top of the 10%.
    -- discount_cap_pct is null. A number would still limit the total if one is saved later.
    if v_cap is null then
      v_total := 10 + v_remaining;
      v_credit := v_remaining;
    else
      v_total := least(10 + v_remaining, v_cap);
      v_credit := least(v_remaining, greatest(0, v_total - 10));
    end if;
    v_discount := case
      when v_total = trunc(v_total) then trunc(v_total)::int::text || '%'
      else trim(to_char(v_total, 'FM999990.00')) || '%'
    end;
  end if;

  if v_email is not null then
    select * into c from public.customers where lower(email) = v_email;
  end if;
  if c.id is null then
    insert into public.customers (name, email, phone)
      values (left(trim(p ->> 'name'), 120), v_email, left(nullif(trim(p ->> 'phone'), ''), 40))
      returning * into c;
  else
    update public.customers set
      phone = coalesce(phone, left(nullif(trim(p ->> 'phone'), ''), 40))
      where id = c.id returning * into c;
  end if;

  v_notes := left(coalesce(p ->> 'intake_info', ''), 3200);
  if v_discount <> '' then
    v_notes := left(v_notes || E'\nCard Watch member discount: ' || v_code || ' ' || v_discount ||
      E'\nThe 10% member discount does not stack with a referral-code discount.' ||
      case when v_credit > 0
        then E'\nReferral credits applied: ' || trim(to_char(v_credit, 'FM999990.##')) || '%.'
        else '' end ||
      case when v_referral <> ''
        then E'\nA referral-code discount was not added because the member code takes precedence.'
        else '' end, 4000);
  end if;

  insert into public.submissions (
    customer_id, status, service, customer_notes, internal_notes,
    card_watch_code, card_watch_discount, card_watch_credit_pct
  ) values (
    c.id, 'submitted', left(coalesce(p ->> 'service', ''), 200),
    left(coalesce(p ->> 'notes', ''), 4000), v_notes, v_code, v_discount, v_credit
  ) returning * into s;

  if v_credit > 0 and v_member is not null then
    insert into public.card_watch_credit_ledger (user_id, entry_type, amount_pct, submission_id, note)
    values (v_member, 'applied', v_credit, s.id, 'Applied on ' || s.code);
  end if;
  perform public.card_watch_earn_referral(v_referral, v_member, s.id);

  for card in select * from jsonb_array_elements(p -> 'cards') loop
    n := n + 1;
    insert into public.cards (submission_id, card_number, name, details, status, customer_notes, service, grading, grade_level)
      values (s.id, n, left(coalesce(card ->> 'name', ''), 200), left(coalesce(card ->> 'details', ''), 300),
              'submitted', left(coalesce(card ->> 'notes', ''), 2000), left(coalesce(card ->> 'service', ''), 300),
              case when card ->> 'grading' in ('PSA', 'CGC', 'BGS', 'TAG', 'Not sure yet') then card ->> 'grading' else '' end,
              left(coalesce(card ->> 'grade_level', ''), 60))
      returning id into v_card;
    v_ids := v_ids || to_jsonb(v_card);
  end loop;

  return jsonb_build_object(
    'code', s.code, 'token', c.share_token, 'storage_key', c.storage_key,
    'cards', n, 'card_ids', v_ids,
    'card_watch_code', v_code, 'card_watch_discount', v_discount,
    'card_watch_credit_pct', v_credit
  );
end $$;

-- --------------------------------------------------------------------- referral credits and add-on prices

create table if not exists public.card_watch_settings (
  key   text primary key,
  value jsonb
);

-- confirmed by Scott Dec 17, 2026. No cap. Null means 10% plus the banked credits.
insert into public.card_watch_settings (key, value)
values ('discount_cap_pct', 'null'::jsonb)
on conflict (key) do update set value = excluded.value
  where public.card_watch_settings.value = '10'::jsonb;

comment on table public.card_watch_settings is
  'discount_cap_pct is null. confirmed by Scott Dec 17, 2026. Referral credits add on top of the 10% member discount.';

alter table public.card_watch_settings enable row level security;
revoke all on table public.card_watch_settings from public, anon, authenticated;

create table if not exists public.card_watch_credit_ledger (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  entry_type       text not null check (entry_type in ('earned', 'applied')),
  amount_pct       numeric(6,2) not null check (amount_pct > 0),
  referred_user_id uuid,
  submission_id    uuid,
  note             text not null default '',
  created_at       timestamptz not null default now()
);

create index if not exists card_watch_credit_user_idx
  on public.card_watch_credit_ledger (user_id, created_at);

alter table public.card_watch_credit_ledger enable row level security;
drop policy if exists card_watch_credit_select on public.card_watch_credit_ledger;
create policy card_watch_credit_select on public.card_watch_credit_ledger
  for select to authenticated
  using ((select auth.uid()) = user_id or public.is_admin());

revoke all on table public.card_watch_credit_ledger from public, anon, authenticated;
grant select on table public.card_watch_credit_ledger to authenticated;

comment on table public.card_watch_credit_ledger is
  'Referral credits. 5% earned per successful referral. Applied when that member enters their member code. confirmed by Scott Dec 17, 2026.';

create or replace function public.card_watch_credit_balance(p_user uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(case when entry_type = 'earned' then amount_pct else -amount_pct end), 0)
  from public.card_watch_credit_ledger
  where user_id = p_user;
$$;

create or replace function public.card_watch_discount_cap()
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select case
    when value is null or jsonb_typeof(value) = 'null' then null
    else (value #>> '{}')::numeric
  end
  from public.card_watch_settings
  where key = 'discount_cap_pct';
$$;

-- confirmed by Scott Dec 17, 2026. One 5% credit per referred member or per submission.
create or replace function public.card_watch_earn_referral(
  p_code text, p_referred uuid, p_submission uuid
) returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_owner uuid;
begin
  if v_code = '' then return; end if;
  select user_id into v_owner from public.card_watch_profiles where referral_code = v_code;
  if not found or v_owner is null then return; end if;
  if p_referred is not null and p_referred = v_owner then return; end if;
  if p_referred is not null and exists (
    select 1 from public.card_watch_credit_ledger
    where user_id = v_owner and entry_type = 'earned' and referred_user_id = p_referred
  ) then return; end if;
  if p_submission is not null and exists (
    select 1 from public.card_watch_credit_ledger
    where user_id = v_owner and entry_type = 'earned' and submission_id = p_submission
  ) then return; end if;
  insert into public.card_watch_credit_ledger (user_id, entry_type, amount_pct, referred_user_id, submission_id, note)
  values (v_owner, 'earned', 5, p_referred, p_submission, 'Referral credit');
end $$;

create or replace function public.card_watch_record_referral(p_code text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in before using a referral code';
  end if;
  perform public.card_watch_earn_referral(p_code, (select auth.uid()), null);
end $$;

create or replace function public.card_watch_my_credits()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    return jsonb_build_object('remaining_pct', 0, 'cap_pct', null);
  end if;
  return jsonb_build_object(
    'remaining_pct', public.card_watch_credit_balance(v_user),
    'cap_pct', public.card_watch_discount_cap()
  );
end $$;

revoke all on function public.card_watch_credit_balance(uuid) from public, anon, authenticated;
revoke all on function public.card_watch_discount_cap() from public, anon, authenticated;
-- The page reads only this number. Null means no cap line. [to confirm] whether credits can pass 10%.
revoke all on function public.card_watch_earn_referral(text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.card_watch_record_referral(text) from public, anon, authenticated;
revoke all on function public.card_watch_my_credits() from public, anon, authenticated;
grant execute on function public.card_watch_record_referral(text) to authenticated;
grant execute on function public.card_watch_my_credits() to authenticated;
grant execute on function public.card_watch_discount_cap() to anon, authenticated;

-- The sheet quote reads the percent intake_submit already stored. It does not
-- return a name, email, or the member code.
create or replace function public.card_watch_recorded_discount(p_order text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_discount text;
begin
  if to_regclass('public.submissions') is null then
    return jsonb_build_object('apply', false);
  end if;
  select card_watch_discount into v_discount
  from public.submissions
  where code = left(trim(coalesce(p_order, '')), 40)
  limit 1;
  if v_discount is null or v_discount !~ '^[0-9]+(\.[0-9]+)?%$' then
    return jsonb_build_object('apply', false);
  end if;
  return jsonb_build_object('apply', true, 'discount', v_discount);
end $$;

revoke all on function public.card_watch_recorded_discount(text) from public, anon, authenticated;
grant execute on function public.card_watch_recorded_discount(text) to anon, authenticated;

create table if not exists public.card_watch_addon_prices (
  code       text primary key check (code in ('per_day', 'pkg_5', 'pkg_15', 'pkg_30')),
  days       integer,
  price      numeric(8,2) not null check (price >= 0),
  sort_order integer not null
);

insert into public.card_watch_addon_prices (code, days, price, sort_order) values
  ('per_day', null, 1.25, 0),
  ('pkg_5', 5, 4.99, 1),
  ('pkg_15', 15, 13.99, 2),
  ('pkg_30', 30, 25.99, 3)
on conflict (code) do update
  set days = excluded.days, price = excluded.price, sort_order = excluded.sort_order;

alter table public.card_watch_addon_prices enable row level security;
drop policy if exists card_watch_addon_prices_read on public.card_watch_addon_prices;
create policy card_watch_addon_prices_read on public.card_watch_addon_prices
  for select to anon, authenticated
  using (true);

revoke all on table public.card_watch_addon_prices from public, anon, authenticated;
grant select on table public.card_watch_addon_prices to anon, authenticated;

comment on table public.card_watch_addon_prices is
  'Add-on prices confirmed by Scott Dec 17, 2026: $1.25 per day, 5 days $4.99, 15 days $13.99, 30 days $25.99. The same list is used for priority posts and nationwide promotion. confirmed by Scott Dec 17, 2026.';

-- Stripe event ids. The webhook inserts these with the service role. No client access.
create table if not exists public.card_watch_stripe_events (
  id          text primary key,
  received_at timestamptz not null default now()
);
alter table public.card_watch_stripe_events enable row level security;
revoke all on table public.card_watch_stripe_events from public, anon, authenticated;
comment on table public.card_watch_stripe_events is
  'Processed Stripe event ids so a webhook retry does not apply twice. confirmed by Scott Dec 17, 2026. Payments use Stripe.';

-- Consent records. The checkout function inserts them with the service role.
-- A member can read their own rows. They cannot insert or edit them.
create table if not exists public.card_watch_consents (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  consent_type   text not null check (consent_type in ('membership', 'addon')),
  terms_version  text not null,
  disclosure     text not null,
  ip             text,
  user_agent     text,
  created_at     timestamptz not null default now()
);
alter table public.card_watch_consents enable row level security;
drop policy if exists card_watch_consents_select on public.card_watch_consents;
create policy card_watch_consents_select on public.card_watch_consents
  for select to authenticated
  using ((select auth.uid()) = user_id);
revoke all on table public.card_watch_consents from public, anon, authenticated;
grant select on table public.card_watch_consents to authenticated;

create table if not exists public.card_watch_reports (
  id             uuid primary key default gen_random_uuid(),
  posting_id     uuid not null references public.card_watch_postings (id) on delete cascade,
  reporter_name  text not null default '',
  reporter_email text not null default '',
  reason         text not null default '',
  explanation    text not null default '',
  created_at     timestamptz not null default now()
);
alter table public.card_watch_reports enable row level security;
drop policy if exists card_watch_reports_admin on public.card_watch_reports;
create policy card_watch_reports_admin on public.card_watch_reports
  for select to authenticated
  using (public.is_admin());
revoke all on table public.card_watch_reports from public, anon, authenticated;
grant select on table public.card_watch_reports to authenticated;

-- Anyone can report a listing. The listing is hidden until an admin restores or removes it.
create or replace function public.card_watch_report_listing(
  p_id uuid, p_name text, p_email text, p_reason text, p_explanation text
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_id is null or not exists (select 1 from public.card_watch_postings where id = p_id) then
    raise exception 'That listing is not on Card Watch';
  end if;
  if char_length(trim(coalesce(p_explanation, ''))) < 2 then
    raise exception 'Tell us why you are reporting this listing';
  end if;
  insert into public.card_watch_reports (posting_id, reporter_name, reporter_email, reason, explanation)
  values (
    p_id,
    left(trim(coalesce(p_name, '')), 120),
    left(trim(coalesce(p_email, '')), 200),
    left(trim(coalesce(p_reason, '')), 80),
    left(trim(p_explanation), 2000)
  );
  perform set_config('card_watch.report', 'hide', true);
  update public.card_watch_postings set report_hold = true where id = p_id;
end $$;
revoke all on function public.card_watch_report_listing(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.card_watch_report_listing(uuid, text, text, text, text) to anon, authenticated;
