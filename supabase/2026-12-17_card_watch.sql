-- Card Watch (Dec 17, 2026).
-- Draft migration for project bcozwalfszzuecjjqgam. Do not run this until
-- Scott confirms the open questions. It is not in RUN-NEXT-in-Supabase.sql.
-- Safe to re-run. No service key is used by the website.
--
-- Public readers see a card, its city and ZIP, and the date. Emails, phone
-- numbers, street addresses, cert numbers, and account names stay off that
-- read path. A shop or individual can insert and edit only their own rows.

create extension if not exists pgcrypto;

-- --------------------------------------------------------------------- tables

create table if not exists public.card_watch_members (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null unique references auth.users (id) on delete cascade,
  kind            text not null check (kind in ('shop', 'individual')),
  display_name    text not null check (char_length(btrim(display_name)) between 1 and 80),
  city            text not null check (char_length(btrim(city)) between 1 and 80),
  zip             text not null check (zip ~ '^[0-9]{5}$'),
  payment_status  text not null default 'pending' check (payment_status in ('pending', 'active', 'canceled')),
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
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (char_length(set_name) <= 80),
  check (char_length(card_number) <= 32),
  check (char_length(cert_no) <= 40)
);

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
  'A notice watch for the signed-in account. Delivery (email or otherwise) is not sent from here. [to confirm]';

create index if not exists card_watch_members_user_idx on public.card_watch_members (user_id);
create index if not exists card_watch_profiles_user_idx on public.card_watch_profiles (user_id);
create index if not exists card_watch_postings_user_idx on public.card_watch_postings (user_id);
create index if not exists card_watch_postings_zip_idx on public.card_watch_postings (zip);
create index if not exists card_watch_postings_created_idx on public.card_watch_postings (created_at desc);
create index if not exists card_watch_alerts_user_idx on public.card_watch_alerts (user_id);

-- --------------------------------------------------------------------- guards

create or replace function public.card_watch_touch_member()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.payment_status := 'pending';
  elsif (select auth.uid()) is not null then
    new.payment_status := old.payment_status;
    new.user_id := old.user_id;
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
    new.referral_code := 'CW-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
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

create or replace function public.card_watch_touch_posting()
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
    raise exception 'Register a Card Watch profile before posting';
  end if;
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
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
  posted_on date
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
    (p.created_at at time zone 'America/Chicago')::date as posted_on
  from public.card_watch_postings p
  where coalesce(p_scope, 'nationwide') in ('nationwide', 'zip', 'zip3')
    and coalesce(p_form, 'all') in ('all', 'raw', 'slab')
    and (p_id is null or p.id = p_id)
    and (
      p_scope = 'nationwide'
      or (p_scope = 'zip' and p_zip ~ '^[0-9]{5}$' and p.zip = p_zip)
      or (p_scope = 'zip3' and p_zip ~ '^[0-9]{5}$' and left(p.zip, 3) = left(p_zip, 3))
    )
    and (coalesce(p_form, 'all') = 'all' or p.form = p_form)
    and (
      coalesce(btrim(p_query), '') = ''
      or p.card_name ilike public.card_watch_like(btrim(p_query)) escape '\'
      or p.set_name ilike public.card_watch_like(btrim(p_query)) escape '\'
      or p.card_number ilike public.card_watch_like(btrim(p_query)) escape '\'
    )
  order by p.priority desc, p.created_at desc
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
  posted_on date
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
    (p.created_at at time zone 'America/Chicago')::date as posted_on
  from public.card_watch_alerts a
  join public.card_watch_postings p on p.user_id <> a.user_id
  where (select auth.uid()) is not null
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
  (created_at at time zone 'America/Chicago')::date as posted_on
from public.card_watch_postings;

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
