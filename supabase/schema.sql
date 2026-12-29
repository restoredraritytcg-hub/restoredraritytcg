-- =====================================================================
-- Restored Rarity portal — Supabase schema
-- Paste this whole file into Supabase → SQL Editor → New query → Run.
-- Safe to re-run: it only creates what's missing and replaces functions.
-- =====================================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- admins
-- Anyone whose login email is in this table can see and edit everything.
create table if not exists public.admins (
  email text primary key
);

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.admins
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

create or replace function public.rand_key(n int default 18)
returns text language sql volatile as $$ select encode(extensions.gen_random_bytes(n), 'hex') $$;

-- ------------------------------------------------------------- customers
-- A customer "profile". One private link (share_token) shows everything
-- under the profile: all submissions, cards, scans and photos.
create table if not exists public.customers (
  id           uuid primary key default gen_random_uuid(),
  name         text not null default '',
  email        text,
  phone        text,
  internal_notes text not null default '',
  share_token  text not null unique default public.rand_key(18), -- in the customer's link
  storage_key  text not null unique default public.rand_key(12), -- folder name for their files
  created_at   timestamptz not null default now()
);
create unique index if not exists customers_email_uniq
  on public.customers (lower(email)) where coalesce(email, '') <> '';

-- ----------------------------------------------------------- submissions
create sequence if not exists public.submission_seq start 1001;

create table if not exists public.submissions (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique default ('RR-' || nextval('public.submission_seq')),
  customer_id   uuid not null references public.customers on delete cascade,
  status        text not null default 'received' check (status in
                  ('submitted','received','in_progress','restored','ready','completed')),
  service       text not null default '',
  public_notes  text not null default '',  -- customer can see
  internal_notes text not null default '', -- only you
  customer_notes text not null default '', -- what they wrote on the intake form
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists submissions_customer_idx on public.submissions (customer_id);
-- Last status the customer was emailed about (null = only the intake confirmation, i.e. "submitted").
alter table public.submissions add column if not exists emailed_status text check (emailed_status in
  ('submitted','received','in_progress','restored','ready','completed'));
alter table public.submissions add column if not exists emailed_at timestamptz;
-- Your discount on the order's quote ("10%" or "15"), set in the admin portal's Quote panel.
alter table public.submissions add column if not exists quote_discount text not null default '';
-- Status the order had just before every card being completed marked the order completed.
-- Null when that rule did not complete the order. See 2026-11-24_order_completed_when_cards_completed.sql.
alter table public.submissions add column if not exists auto_completed_from text;

-- ----------------------------------------------------------------- cards
create table if not exists public.cards (
  id            uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions on delete cascade,
  card_number   int  not null,
  name          text not null default '',
  details       text not null default '',  -- set / number / year
  status        text not null default 'received' check (status in
                  ('submitted','received','in_progress','restored','ready','completed')),
  public_notes  text not null default '',
  internal_notes text not null default '',
  customer_notes text not null default '',
  created_at    timestamptz not null default now(),
  unique (submission_id, card_number)
);
-- Each card's own service (as written on the order, e.g. "Base Repair ($35) + Grading Submission ($10) — grading: PSA")
-- and the grading company it's being submitted to ('' = not being graded).
alter table public.cards add column if not exists service text not null default '';
alter table public.cards add column if not exists grading text not null default '';
-- PSA service level picked for the card (e.g. "Value"), and the result once PSA grades it.
alter table public.cards add column if not exists grade_level  text not null default '';
alter table public.cards add column if not exists grade_result text not null default '';   -- e.g. "PSA 10 GEM MT"
alter table public.cards add column if not exists cert_no      text not null default '';   -- PSA certification number
-- Picked up / shipped back. Only while status is completed; the trigger below clears it otherwise.
-- Not used to decide holding-fee emails (those follow the card's status).
alter table public.cards add column if not exists picked_up boolean not null default false;
alter table public.cards add column if not exists picked_up_at timestamptz;

-- PSA tracking + payments for a submission, edited in the admin portal (PSA panel). Customers see it on
-- their private link. Shape: {"stage":"shipped","history":[{"stage","at"}],"order_no","ship_tracking",
-- "return_tracking","pay":{"fees","deposit","deposit_paid_at","final","shipping","upcharge","final_paid_at"}}
alter table public.submissions add column if not exists grading_track jsonb not null default '{}'::jsonb;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'cards_grading_check') then
    alter table public.cards add constraint cards_grading_check
      check (grading in ('', 'PSA', 'CGC', 'BGS', 'TAG', 'Not sure yet'));
  end if;
end $$;
create index if not exists cards_grading_idx on public.cards (grading) where grading <> '';

-- ----------------------------------------------------------------- scans
-- One row per card + stage + side. "files" holds storage paths:
--   {"web": ..., "thumb": ..., "corners": {"top-left": ...}, "edges": {"top": ...},
--    "boxes": {"top-left": [x0,y0,x1,y1], ...}}
create table if not exists public.scans (
  id         uuid primary key default gen_random_uuid(),
  card_id    uuid not null references public.cards on delete cascade,
  stage      text not null check (stage in ('before','progress','after')),
  side       text not null check (side in ('front','back')),
  dpi        int,
  files      jsonb not null default '{}'::jsonb,
  scanned_at timestamptz not null default now(),
  unique (card_id, stage, side)
);

-- ---------------------------------------------------------------- photos
-- Photos from the intake form, from you, or added later by the customer.
create table if not exists public.photos (
  id            uuid primary key default gen_random_uuid(),
  customer_id   uuid not null references public.customers on delete cascade,
  submission_id uuid references public.submissions on delete set null,
  card_id       uuid references public.cards on delete set null,
  path          text not null,
  source        text not null check (source in ('intake','admin','customer')),
  caption       text not null default '',
  created_at    timestamptz not null default now()
);
create index if not exists photos_customer_idx on public.photos (customer_id);

-- keep submissions.updated_at fresh
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists submissions_touch on public.submissions;
create trigger submissions_touch before update on public.submissions
  for each row execute function public.touch_updated_at();

-- ------------------------------------------------------ row level security
-- Tables are locked down: only admins can read/write them directly.
-- Customers only ever go through the portal_* functions below.
do $$
declare t text;
begin
  foreach t in array array['admins','customers','submissions','cards','scans','photos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists admin_all on public.%I', t);
    execute format('create policy admin_all on public.%I for all to authenticated
                    using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-- =====================================================================
-- Customer-facing functions (work with just the private link token)
-- =====================================================================

-- Everything a customer may see. Internal notes are never included.
create or replace function public.portal_get(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c public.customers;
begin
  select * into c from public.customers where share_token = p_token;
  if not found or length(coalesce(p_token, '')) < 20 then
    return null;
  end if;
  return jsonb_build_object(
    'customer', jsonb_build_object('name', c.name, 'storage_key', c.storage_key),
    'submissions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'code', s.code, 'status', s.status, 'service', s.service,
        'public_notes', s.public_notes, 'created_at', s.created_at, 'updated_at', s.updated_at,
        'grading_track', s.grading_track,
        'grading_lots', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', l.id, 'grader', l.grader, 'grader_order_no', l.grader_order_no,
            'ship_tracking', l.ship_tracking, 'return_tracking', l.return_tracking,
            'notes', l.notes, 'est_fee', l.est_fee,
            'first_half_amount', l.first_half_amount, 'second_half_amount', l.second_half_amount,
            'first_half_paid_at', l.first_half_paid_at, 'second_half_paid_at', l.second_half_paid_at,
            'shipped_at', l.shipped_at, 'balance_due_on', l.balance_due_on,
            'return_shipping', l.pay -> 'return_shipping', 'upcharge', l.pay -> 'upcharge',
            'final_paid_at', l.pay -> 'final_paid_at'
          ) order by l.grader)
          from public.grading_lots l where l.submission_id = s.id), '[]'::jsonb),
        'cards', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', k.id, 'card_number', k.card_number, 'name', k.name, 'details', k.details,
            'status', k.status, 'public_notes', k.public_notes, 'customer_notes', k.customer_notes,
            'service', k.service, 'grading', k.grading, 'grade_level', k.grade_level,
            'grade_result', k.grade_result, 'cert_no', k.cert_no,
            'picked_up', k.picked_up, 'picked_up_at', k.picked_up_at,
            'grading_lot_id', k.grading_lot_id,
            'grader_stage', k.grader_stage,
            'grading_stage', k.grading_stage,
            'grading_stage_at', k.grading_stage_at,
            'grading_notes', k.grading_notes,
            'grading_history', coalesce((
              select jsonb_agg(jsonb_build_object(
                'grader', e.grader, 'grader_stage', e.grader_stage,
                'grading_stage', e.grading_stage, 'at', e.created_at
              ) order by e.created_at)
              from public.grading_stage_events e where e.card_id = k.id), '[]'::jsonb),
            'scans', coalesce((
              select jsonb_agg(jsonb_build_object('stage', x.stage, 'side', x.side, 'dpi', x.dpi,
                                                  'files', x.files, 'scanned_at', x.scanned_at))
              from public.scans x where x.card_id = k.id), '[]'::jsonb))
            order by k.card_number)
          from public.cards k where k.submission_id = s.id), '[]'::jsonb))
        order by s.created_at desc)
      from public.submissions s where s.customer_id = c.id), '[]'::jsonb),
    'photos', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'path', p.path, 'source', p.source,
                                          'caption', p.caption, 'card_id', p.card_id,
                                          'submission_id', p.submission_id, 'created_at', p.created_at)
                       order by p.created_at)
      from public.photos p where p.customer_id = c.id), '[]'::jsonb)
  );
end $$;

-- Record a photo the customer (or the intake form) already uploaded to
-- storage under u/<storage_key>/...
create or replace function public.portal_add_photo(
  p_token text, p_path text, p_caption text default '',
  p_card_id uuid default null, p_submission_code text default null, p_source text default 'customer')
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare c public.customers; v_sub uuid; v_id uuid;
begin
  select * into c from public.customers where share_token = p_token;
  if not found then raise exception 'invalid link'; end if;
  if p_source not in ('customer', 'intake') then raise exception 'bad source'; end if;
  if p_path is null or p_path not like ('u/' || c.storage_key || '/%') or p_path like '%..%' then
    raise exception 'bad path';
  end if;
  if (select count(*) from public.photos where customer_id = c.id) >= 300 then
    raise exception 'photo limit reached';
  end if;
  if p_card_id is not null then
    select k.submission_id into v_sub from public.cards k
      join public.submissions s on s.id = k.submission_id
      where k.id = p_card_id and s.customer_id = c.id;
    if not found then raise exception 'card not found'; end if;
  elsif p_submission_code is not null then
    select id into v_sub from public.submissions where code = p_submission_code and customer_id = c.id;
  end if;
  insert into public.photos (customer_id, submission_id, card_id, path, source, caption)
    values (c.id, v_sub, p_card_id, p_path, p_source, left(coalesce(p_caption, ''), 500))
    returning id into v_id;
  return v_id;
end $$;

-- Customer can remove only photos they added themselves.
create or replace function public.portal_delete_photo(p_token text, p_photo_id uuid)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare c public.customers;
begin
  select * into c from public.customers where share_token = p_token;
  if not found then return false; end if;
  delete from public.photos where id = p_photo_id and customer_id = c.id and source = 'customer';
  return found;
end $$;

-- Used by the storage upload rule below.
create or replace function public.valid_storage_key(p_key text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.customers where storage_key = p_key);
$$;

-- Intake form: creates (or reuses, by email) the customer profile, a new
-- submission and its cards. Returns the submission code + private link token
-- so the form can upload photos and show the customer their link.
create or replace function public.intake_submit(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_email text := nullif(lower(trim(p ->> 'email')), '');
  c public.customers; s public.submissions; card jsonb; n int := 0;
  v_card uuid; v_ids jsonb := '[]'::jsonb;
begin
  if coalesce(trim(p ->> 'name'), '') = '' then raise exception 'name required'; end if;
  if jsonb_typeof(p -> 'cards') <> 'array' or jsonb_array_length(p -> 'cards') = 0 then
    raise exception 'at least one card required';
  end if;
  if jsonb_array_length(p -> 'cards') > 100 then raise exception 'too many cards'; end if;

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

  -- intake_info: delivery / address / referral from the site form. Goes to
  -- internal_notes so it never shows on the customer's link.
  insert into public.submissions (customer_id, status, service, customer_notes, internal_notes)
    values (c.id, 'submitted', left(coalesce(p ->> 'service', ''), 200),
            left(coalesce(p ->> 'notes', ''), 4000), left(coalesce(p ->> 'intake_info', ''), 4000))
    returning * into s;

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

  -- card_ids are in the same order as p.cards, for attaching intake photos.
  return jsonb_build_object('code', s.code, 'token', c.share_token,
                            'storage_key', c.storage_key, 'cards', n, 'card_ids', v_ids);
end $$;

-- Admin: issue a new private link (the old one stops working).
create or replace function public.admin_new_link(p_customer uuid)
returns text language plpgsql volatile security definer set search_path = public as $$
declare t text;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  update public.customers set share_token = public.rand_key(18) where id = p_customer
    returning share_token into t;
  return t;
end $$;

-- Who may call what.
revoke all on function public.portal_get(text) from public;
revoke all on function public.portal_add_photo(text, text, text, uuid, text, text) from public;
revoke all on function public.portal_delete_photo(text, uuid) from public;
revoke all on function public.intake_submit(jsonb) from public;
revoke all on function public.admin_new_link(uuid) from public;
grant execute on function public.portal_get(text) to anon, authenticated;
grant execute on function public.portal_add_photo(text, text, text, uuid, text, text) to anon, authenticated;
grant execute on function public.portal_delete_photo(text, uuid) to anon, authenticated;
grant execute on function public.intake_submit(jsonb) to anon, authenticated;
grant execute on function public.admin_new_link(uuid) to authenticated;
grant execute on function public.valid_storage_key(text) to anon, authenticated;
grant execute on function public.is_admin() to anon, authenticated;

-- =====================================================================
-- Storage: one public bucket "portal". Files are only reachable by their
-- exact URL, and every folder name contains a random key, so a photo is
-- only visible to someone who was given the link. Nobody can list files
-- except admins.
--   s/<storage_key>/...  scans (uploaded by the scanner app)
--   p/<storage_key>/...  photos you add in the admin portal
--   u/<storage_key>/...  photos from the customer / intake form
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('portal', 'portal', true, 26214400,
        array['image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists portal_admin_all on storage.objects;
create policy portal_admin_all on storage.objects for all to authenticated
  using (bucket_id = 'portal' and public.is_admin())
  with check (bucket_id = 'portal' and public.is_admin());

drop policy if exists portal_customer_upload on storage.objects;
create policy portal_customer_upload on storage.objects for insert to anon, authenticated
  with check (
    bucket_id = 'portal'
    and (storage.foldername(name))[1] = 'u'
    and public.valid_storage_key((storage.foldername(name))[2])
  );

-- =====================================================================
-- Website content edited in the admin portal (Website section)
-- =====================================================================
-- One row per section. Only admins can change it; anyone can read it through
-- site_get(), which is what the website calls on every page load.

create table if not exists public.site_content (
  key        text primary key check (key in ('prices','announcement','news','shows','instagram')),
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

alter table public.site_content enable row level security;
drop policy if exists admin_all on public.site_content;
create policy admin_all on public.site_content for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create or replace function public.site_content_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.jwt() ->> 'email', new.updated_by);
  return new;
end $$;
drop trigger if exists site_content_touch on public.site_content;
create trigger site_content_touch before insert or update on public.site_content
  for each row execute function public.site_content_touch();

-- Everything the public website needs, as {"prices": {...}, "news": [...], ...}.
-- Sections that were never saved are simply missing (the site then uses its built-in defaults).
create or replace function public.site_get()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from public.site_content;
$$;
grant execute on function public.site_get() to anon, authenticated;

-- Card set / number / year (from supabase/2026-11-08_card_set_year.sql)
alter table public.cards add column if not exists set_name text not null default '';
alter table public.cards add column if not exists card_no  text not null default '';
alter table public.cards add column if not exists year     text not null default '';

-- "Base Set · 4/102 · 1999" -> ('Base Set', '4/102', '1999'). Parts can come in any order; unknown parts go to the set.
create or replace function public.split_card_details(d text, out set_name text, out card_no text, out year text)
language plpgsql immutable set search_path = public as $$
declare parts text[]; rest text[] := '{}'; i int; pick int := 0; p text;
begin
  set_name := ''; card_no := ''; year := '';
  select coalesce(array_agg(btrim(x)) filter (where btrim(x) <> ''), '{}') into parts from regexp_split_to_table(coalesce(d, ''), '\s*·\s*') x;
  -- the year: the last part that is a 4-digit year
  for i in reverse coalesce(array_length(parts, 1), 0) .. 1 loop
    if parts[i] ~ '^(19|20)\d{2}$' then year := parts[i]; parts := parts[1:i-1] || parts[i+1:]; exit; end if;
  end loop;
  -- the card #: a part with "/" (4/102), else a short number-like part (H01, SVP 085, #58) when there is also a set
  for i in 1 .. coalesce(array_length(parts, 1), 0) loop
    if parts[i] ~ '/' and parts[i] ~ '\d' and length(parts[i]) <= 20 then pick := i; end if;
  end loop;
  if pick = 0 then
    for i in 1 .. coalesce(array_length(parts, 1), 0) loop
      p := parts[i];
      if p ~ '^#' or (array_length(parts, 1) > 1 and p ~ '^[A-Za-z-]{0,6} ?\d+[A-Za-z]{0,3}$') then pick := i; end if;
    end loop;
  end if;
  if pick > 0 then card_no := regexp_replace(parts[pick], '^#', ''); parts := parts[1:pick-1] || parts[pick+1:]; end if;
  set_name := left(array_to_string(parts, ' · '), 120);
end $$;

create or replace function public.cards_split_details() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.details is not distinct from old.details then return new; end if;
  select s.set_name, s.card_no, s.year into new.set_name, new.card_no, new.year from public.split_card_details(new.details) s;
  return new;
end $$;
drop trigger if exists cards_split_details on public.cards;
create trigger cards_split_details before insert or update of details on public.cards
  for each row execute function public.cards_split_details();
revoke all on function public.cards_split_details() from public, anon, authenticated;

-- fill in (or refresh) cards that already have details
update public.cards c set set_name = s.set_name, card_no = s.card_no, year = s.year
  from public.cards c2, lateral public.split_card_details(c2.details) s
 where c.id = c2.id and (c.set_name, c.card_no, c.year) is distinct from (s.set_name, s.card_no, s.year);

-- --------------------------------------------------------------------- order completion
-- When every card is completed, the order is completed.
-- Same as supabase/2026-11-24_order_completed_when_cards_completed.sql (kept here so a fresh schema has it).

-- One-time update (Nov 24, 2026): when every card on an order is Completed,
-- mark the order Completed. Paste into Supabase → SQL Editor → Run.
-- Safe to re-run. (schema.sql already includes this.)
--
-- Fires when cards are inserted, deleted, or updated, including one update
-- that changes several cards at once (the portal's "Set selected to").
-- Orders with no cards are never completed by this rule.
--
-- If a card later leaves Completed, the order goes back to the status it had
-- just before this rule completed it (saved in submissions.auto_completed_from).
-- If you set the order to Completed yourself, it stays Completed when a card
-- changes — that column is cleared on a hand edit of the order status.
--
-- This does not send email. emailed_status is left alone, so the portal shows
-- the usual "hasn't been emailed" banner and you send the status email the
-- same way as any other status change.
--
-- Orders that already have every card Completed are left as they are until a
-- card on that order is added, removed, or saved again (the status value does
-- not have to change). Saving every selected card as Completed does that.

alter table public.submissions
  add column if not exists auto_completed_from text;

do $$ begin
  if not exists (
    select 1 from pg_constraint where conname = 'submissions_auto_completed_from_check'
  ) then
    alter table public.submissions
      add constraint submissions_auto_completed_from_check
      check (auto_completed_from is null or auto_completed_from in
        ('submitted', 'received', 'in_progress', 'restored', 'ready'));
  end if;
end $$;

comment on column public.submissions.auto_completed_from is
  'Status the order had just before it was marked completed because every card was completed. Null when this rule did not complete the order. Cleared when the order status is edited by hand.';

-- The write lives in a schema the API does not expose, and runs as the database
-- owner, so an admin's card save can update the order without a second request.
-- anon and authenticated are not granted access. The API cannot call it.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Lock the order, then look at its cards. Called once per order per statement,
-- so a bulk status change still completes the order a single time.
create or replace function private.sync_submission_completion(p_submission uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total int;
  v_open int;
  v_status text;
  v_from text;
begin
  if p_submission is null then
    return;
  end if;

  select status, auto_completed_from
    into v_status, v_from
  from public.submissions
  where id = p_submission
  for update;

  -- The order is being deleted and its cards are going with it.
  if not found then
    return;
  end if;

  select count(*),
         count(*) filter (where status is distinct from 'completed')
    into v_total, v_open
  from public.cards
  where submission_id = p_submission;

  if v_total > 0 and v_open = 0 then
    if v_status is distinct from 'completed' then
      update public.submissions
        set status = 'completed',
            auto_completed_from = v_status
      where id = p_submission;
    end if;
  elsif v_status = 'completed' and v_from is not null then
    update public.submissions
      set status = v_from,
          auto_completed_from = null
    where id = p_submission;
  end if;
end $$;

-- These only run as triggers. They are security definer so they may call the
-- private function above; execute is revoked so the API cannot call them.
create or replace function public.cards_order_completion_ins()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare sid uuid;
begin
  for sid in select distinct submission_id from new_cards where submission_id is not null loop
    perform private.sync_submission_completion(sid);
  end loop;
  return null;
end $$;

create or replace function public.cards_order_completion_upd()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare sid uuid;
begin
  for sid in
    select distinct q.submission_id
    from (
      select submission_id from new_cards
      union
      select submission_id from old_cards
    ) q
    where q.submission_id is not null
  loop
    perform private.sync_submission_completion(sid);
  end loop;
  return null;
end $$;

create or replace function public.cards_order_completion_del()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare sid uuid;
begin
  for sid in select distinct submission_id from old_cards where submission_id is not null loop
    perform private.sync_submission_completion(sid);
  end loop;
  return null;
end $$;

-- A hand edit of the order status forgets an earlier automatic completion,
-- so a later card edit does not put the order back to a stale status.
create or replace function public.submissions_forget_auto_complete()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status is distinct from old.status
     and new.auto_completed_from is not distinct from old.auto_completed_from then
    new.auto_completed_from := null;
  end if;
  return new;
end $$;

drop trigger if exists cards_order_completion_ins on public.cards;
create trigger cards_order_completion_ins
  after insert on public.cards
  referencing new table as new_cards
  for each statement
  execute function public.cards_order_completion_ins();

drop trigger if exists cards_order_completion_upd on public.cards;
create trigger cards_order_completion_upd
  after update on public.cards
  referencing old table as old_cards new table as new_cards
  for each statement
  execute function public.cards_order_completion_upd();

drop trigger if exists cards_order_completion_del on public.cards;
create trigger cards_order_completion_del
  after delete on public.cards
  referencing old table as old_cards
  for each statement
  execute function public.cards_order_completion_del();

drop trigger if exists submissions_forget_auto_complete on public.submissions;
create trigger submissions_forget_auto_complete
  before update of status on public.submissions
  for each row
  execute function public.submissions_forget_auto_complete();

-- Not part of the API. Triggers still run; anon and authenticated cannot call these.
drop function if exists public.sync_submission_completion(uuid);
revoke all on function private.sync_submission_completion(uuid) from public, anon, authenticated;
revoke all on function public.cards_order_completion_ins() from public, anon, authenticated;
revoke all on function public.cards_order_completion_upd() from public, anon, authenticated;
revoke all on function public.cards_order_completion_del() from public, anon, authenticated;
revoke all on function public.submissions_forget_auto_complete() from public, anon, authenticated;

-- --------------------------------------------------------------------- picked up
-- Same as supabase/2026-11-24_holding_fee_per_card.sql (kept here so a fresh schema has it).
-- A card that is not Completed cannot stay marked picked up.
-- Cards that are already Completed are marked picked up once.

comment on column public.cards.picked_up is
  'True when a Completed card has been picked up or shipped back. Cleared when the card leaves Completed. Not used to decide holding-fee emails.';

comment on column public.cards.picked_up_at is
  'When picked_up was turned on. Null when the card is not marked picked up.';

create or replace function public.cards_picked_up_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status is distinct from 'completed' then
    new.picked_up := false;
    new.picked_up_at := null;
  elsif new.picked_up is true then
    if new.picked_up_at is null then
      new.picked_up_at := now();
    end if;
  else
    new.picked_up := false;
    new.picked_up_at := null;
  end if;
  return new;
end $$;

drop trigger if exists cards_picked_up_guard on public.cards;
create trigger cards_picked_up_guard
  before insert or update on public.cards
  for each row
  execute function public.cards_picked_up_guard();

revoke all on function public.cards_picked_up_guard() from public, anon, authenticated;

-- Existing Completed cards count as already picked up, once.
-- A later run does not check the box again: the owner may have unchecked it.
-- The table comment is the marker. Replacing the trigger function does not clear it.
do $$
begin
  if coalesce(obj_description('public.cards'::regclass), '') not ilike '%backfill applied%' then
    update public.cards
    set picked_up = true,
        picked_up_at = coalesce(picked_up_at, now())
    where status = 'completed'
      and picked_up is distinct from true;
    comment on table public.cards is 'Backfill applied 2026-11-24.';
  end if;
end $$;

-- =====================================================================
-- Grading-company stages (2026-11-25_grading_stages.sql). portal_get above
-- already returns these fields; plpgsql resolves them when it runs.
-- =====================================================================
-- =====================================================================
-- Stage map: grader-specific key → normalized customer key
-- Same list as GRADER_STAGES / mapStage in portal/grading.js.
-- CGC keys are from collector reports + CGC's FAQ, not a logged-in CGC
-- account: [to confirm] with Scott.
-- =====================================================================
create or replace function public.map_grading_stage(p_grader text, p_grader_stage text)
returns text
language plpgsql
immutable
as $$
declare
  k text := lower(trim(coalesce(p_grader_stage, '')));
begin
  if k = '' then
    return null;
  end if;

  -- Restored Rarity bookends and legacy PSA panel keys (any company).
  if k in ('rr_preparing', 'cleared') then return 'preparing'; end if;
  if k in ('rr_shipped_to_grader', 'shipped') then return 'shipped_to_grader'; end if;
  if k in ('rr_grades_in', 'graded') then return 'grades_in'; end if;
  if k in ('rr_received_at_rr', 'back') then return 'received_at_rr'; end if;
  if k in ('rr_on_hold') then return 'on_hold'; end if;

  -- Legacy PSA panel keys that are company-specific.
  if k = 'arrived' then return 'received_by_grader'; end if;
  if k = 'grading' and coalesce(p_grader, 'PSA') in ('PSA', '') then return 'grading'; end if;
  if k = 'assembly' then return 'qa_assembly'; end if;
  if k = 'returning' then return 'shipped_back'; end if;

  case k
    -- PSA official tracker
    when 'psa_order_arrived' then return 'received_by_grader';
    when 'psa_order_prep' then return 'order_prep';
    when 'psa_research_id' then return 'research_id';
    when 'psa_grading' then return 'grading';
    when 'psa_assembly' then return 'qa_assembly';
    when 'psa_qa_checks' then return 'qa_assembly';
    when 'psa_complete' then return 'qa_assembly';
    when 'psa_shipped' then return 'shipped_back';
    -- CGC public tracker
    when 'cgc_received' then return 'received_by_grader';
    when 'cgc_scheduled' then return 'research_id';
    when 'cgc_grading' then return 'grading';
    when 'cgc_encapsulation' then return 'qa_assembly';
    when 'cgc_qc' then return 'qa_assembly';
    when 'cgc_shipped' then return 'shipped_back';
    -- BGS official process
    when 'bgs_receiving' then return 'received_by_grader';
    when 'bgs_invoicing' then return 'order_prep';
    when 'bgs_verification' then return 'research_id';
    when 'bgs_grading' then return 'grading';
    when 'bgs_labels' then return 'qa_assembly';
    when 'bgs_production_qc' then return 'qa_assembly';
    when 'bgs_shipping' then return 'shipped_back';
    -- TAG official process
    when 'tag_pending_receipt' then return 'shipped_to_grader';
    when 'tag_received' then return 'received_by_grader';
    when 'tag_order_prep' then return 'order_prep';
    when 'tag_card_id' then return 'research_id';
    when 'tag_image_processing' then return 'grading';
    when 'tag_verification' then return 'grading';
    when 'tag_slab_assembly' then return 'qa_assembly';
    when 'tag_qa' then return 'qa_assembly';
    when 'tag_slab_imaging' then return 'qa_assembly';
    when 'tag_order_complete' then return 'qa_assembly';
    when 'tag_shipment' then return 'shipped_back';
    else
      raise exception 'unknown grader_stage % for grader %', p_grader_stage, p_grader;
  end case;
end $$;

comment on function public.map_grading_stage(text, text) is
  'Maps a company-specific or RR bookend grading stage key to the normalized customer-facing stage.';

revoke all on function public.map_grading_stage(text, text) from public;
grant execute on function public.map_grading_stage(text, text) to authenticated;

-- =====================================================================
-- Lots: one per order + grading company
-- =====================================================================
create table if not exists public.grading_lots (
  id                       uuid primary key default gen_random_uuid(),
  submission_id            uuid not null references public.submissions on delete cascade,
  grader                   text not null check (grader in ('PSA', 'CGC', 'BGS', 'TAG')),
  grader_order_no          text not null default '',
  ship_tracking            text not null default '',
  return_tracking          text not null default '',
  notes                    text not null default '',  -- the customer can see this
  internal_notes           text not null default '',  -- admin only, never in portal_get
  est_fee                  numeric(10,2) check (est_fee is null or est_fee >= 0),
  first_half_paid_at       timestamptz,
  second_half_paid_at      timestamptz,
  shipped_at               timestamptz,
  balance_due_on           date,
  balance_reminder_sent_at timestamptz,
  pay                      jsonb not null default '{}'::jsonb,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (submission_id, grader)
);

-- 50% of the estimate, rounded to cents. The second half is the rest, so the
-- two always add up to the estimate (they can differ by 1¢ on an odd-cent total).
alter table public.grading_lots add column if not exists first_half_amount numeric(10,2)
  generated always as (round(est_fee / 2, 2)) stored;
alter table public.grading_lots add column if not exists second_half_amount numeric(10,2)
  generated always as (est_fee - round(est_fee / 2, 2)) stored;

comment on table public.grading_lots is
  'Cards from one order sent together to one grading company: order #, tracking, estimated fee, 50/50 paid dates. Never auto-charged.';
comment on column public.grading_lots.est_fee is
  'Estimated total grading fee (USD), entered by the admin. Null = not entered yet.';
comment on column public.grading_lots.first_half_paid_at is
  'When "First 50% paid" was ticked. Null = not paid. Unticking clears it.';
comment on column public.grading_lots.second_half_paid_at is
  'When "Second 50% paid" was ticked. Null = not paid. The +14-day reminder is skipped once this is set.';
comment on column public.grading_lots.shipped_at is
  'First time a card in this lot reached "Shipped to grader". Set by trigger.';
comment on column public.grading_lots.balance_due_on is
  'When the second 50% is due: shipped date + 14 days (America/Chicago) unless the admin set another date.';
comment on column public.grading_lots.balance_reminder_sent_at is
  'When the automatic second-50% reminder email went out (Apps Script, daily). Null = not sent.';
comment on column public.grading_lots.pay is
  'Final-invoice extras: return_shipping, upcharge, final_paid_at. Reminder state only, never charged.';

create index if not exists grading_lots_submission_idx on public.grading_lots (submission_id);

drop trigger if exists grading_lots_touch on public.grading_lots;
create trigger grading_lots_touch before update on public.grading_lots
  for each row execute function public.touch_updated_at();

-- =====================================================================
-- Per-card grader stage + normalized stage
-- =====================================================================
alter table public.cards add column if not exists grading_lot_id uuid references public.grading_lots on delete set null;
alter table public.cards add column if not exists grader_stage text not null default '';
alter table public.cards add column if not exists grading_stage text not null default '';
alter table public.cards add column if not exists grading_stage_at timestamptz;
alter table public.cards add column if not exists grading_notes text not null default '';

comment on column public.cards.grader_stage is
  'Company-specific or RR stage key (e.g. psa_research_id, rr_shipped_to_grader). Empty = not in the grading pipeline. Separate from cards.status.';
comment on column public.cards.grading_stage is
  'Normalized customer-facing stage, filled by trigger from grader_stage. Empty if grader_stage is empty.';
comment on column public.cards.grading_notes is
  'Customer-visible note for the current grading stage.';

create index if not exists cards_grading_lot_idx on public.cards (grading_lot_id) where grading_lot_id is not null;
create index if not exists cards_grading_stage_idx on public.cards (grading_stage) where grading_stage <> '';

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'cards_grading_stage_check') then
    alter table public.cards add constraint cards_grading_stage_check
      check (grading_stage in (
        '', 'preparing', 'shipped_to_grader', 'received_by_grader', 'order_prep',
        'research_id', 'grading', 'grades_in', 'qa_assembly', 'shipped_back',
        'received_at_rr', 'on_hold'
      ));
  end if;
end $$;

-- A stage needs a real company (not blank / Not sure yet).
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'cards_grader_stage_company_check') then
    alter table public.cards add constraint cards_grader_stage_company_check
      check (grader_stage = '' or grading in ('PSA', 'CGC', 'BGS', 'TAG'));
  end if;
end $$;

create schema if not exists private;

-- The order + company lot for a card, created on first use.
create or replace function private.grading_lot_for(p_submission uuid, p_grader text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare v uuid;
begin
  if p_submission is null or p_grader not in ('PSA', 'CGC', 'BGS', 'TAG') then
    return null;
  end if;
  insert into public.grading_lots (submission_id, grader) values (p_submission, p_grader)
    on conflict (submission_id, grader) do nothing;
  select id into v from public.grading_lots where submission_id = p_submission and grader = p_grader;
  return v;
end $$;

revoke all on function private.grading_lot_for(uuid, text) from public, anon, authenticated;

create or replace function public.cards_grading_stage_sync()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.grader_stage := btrim(coalesce(new.grader_stage, ''));

  if new.grader_stage = '' then
    new.grading_stage := '';
    new.grading_stage_at := null;
    -- Keep the lot link while the company is still a real grader.
    if new.grading not in ('PSA', 'CGC', 'BGS', 'TAG') then
      new.grading_lot_id := null;
    end if;
    return new;
  end if;

  if coalesce(new.grading, '') not in ('PSA', 'CGC', 'BGS', 'TAG') then
    raise exception 'Set a grading company (PSA, CGC, BGS, or TAG) before setting a grader stage';
  end if;

  -- Prefix must match the company. RR stages (rr_*) fit every company.
  if (new.grader_stage like 'psa\_%' and new.grading <> 'PSA')
     or (new.grader_stage like 'cgc\_%' and new.grading <> 'CGC')
     or (new.grader_stage like 'bgs\_%' and new.grading <> 'BGS')
     or (new.grader_stage like 'tag\_%' and new.grading <> 'TAG') then
    raise exception 'Stage % does not belong to %', new.grader_stage, new.grading;
  end if;

  new.grading_stage := coalesce(public.map_grading_stage(new.grading, new.grader_stage), '');

  if tg_op = 'INSERT' or new.grader_stage is distinct from old.grader_stage
     or new.grading is distinct from old.grading then
    new.grading_stage_at := now();
  end if;

  -- One lot per order + company (Scott, Nov 25, 2026).
  new.grading_lot_id := private.grading_lot_for(new.submission_id, new.grading);
  return new;
end $$;

drop trigger if exists cards_grading_stage_sync on public.cards;
create trigger cards_grading_stage_sync
  before insert or update of grading, grader_stage, submission_id
  on public.cards
  for each row
  execute function public.cards_grading_stage_sync();

revoke all on function public.cards_grading_stage_sync() from public, anon, authenticated;

-- Switching or clearing the company drops the old company's stage, unless the
-- same update already supplies a stage that fits the new company (rr_* fit all).
-- Fires before cards_grading_stage_sync (triggers run in name order).
create or replace function public.cards_clear_stage_when_ungraded()
returns trigger
language plpgsql
as $$
declare
  v_stage text := btrim(coalesce(new.grader_stage, ''));
  v_keep boolean := false;
begin
  if new.grading in ('PSA', 'CGC', 'BGS', 'TAG') and v_stage <> '' then
    v_keep :=
      v_stage like 'rr\_%'
      or (new.grading = 'PSA' and v_stage like 'psa\_%')
      or (new.grading = 'CGC' and v_stage like 'cgc\_%')
      or (new.grading = 'BGS' and v_stage like 'bgs\_%')
      or (new.grading = 'TAG' and v_stage like 'tag\_%');
  end if;
  if not v_keep then
    new.grader_stage := '';
  end if;
  return new;
end $$;

drop trigger if exists cards_clear_stage_when_ungraded on public.cards;
create trigger cards_clear_stage_when_ungraded
  before update of grading
  on public.cards
  for each row
  when (new.grading is distinct from old.grading)
  execute function public.cards_clear_stage_when_ungraded();

revoke all on function public.cards_clear_stage_when_ungraded() from public, anon, authenticated;

-- =====================================================================
-- History (append-only) + lot ship date
-- =====================================================================
create table if not exists public.grading_stage_events (
  id            uuid primary key default gen_random_uuid(),
  card_id       uuid not null references public.cards on delete cascade,
  lot_id        uuid references public.grading_lots on delete set null,
  grader        text not null check (grader in ('PSA', 'CGC', 'BGS', 'TAG')),
  grader_stage  text not null,
  grading_stage text not null,
  notes         text not null default '',
  emailed_at    timestamptz,
  created_at    timestamptz not null default now()
);

comment on table public.grading_stage_events is
  'Append-only history of grading-stage changes, used for the customer stepper and email dedupe (emailed_at).';

create index if not exists grading_stage_events_card_idx
  on public.grading_stage_events (card_id, created_at);

create or replace function public.cards_log_grading_stage()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.grader_stage = '' then
    return new;
  end if;
  if tg_op = 'INSERT' or new.grader_stage is distinct from old.grader_stage
     or new.grading is distinct from old.grading then
    insert into public.grading_stage_events (
      card_id, lot_id, grader, grader_stage, grading_stage, notes
    ) values (
      new.id, new.grading_lot_id, new.grading, new.grader_stage, new.grading_stage,
      left(coalesce(new.grading_notes, ''), 2000)
    );
    -- First "Shipped to grader" starts the second-50% clock: due 14 days later
    -- (Central time), unless the admin already set a date. Reminder only.
    if new.grading_stage = 'shipped_to_grader' and new.grading_lot_id is not null then
      update public.grading_lots
         set shipped_at = coalesce(shipped_at, now()),
             balance_due_on = coalesce(balance_due_on, ((now() at time zone 'America/Chicago')::date + 14))
       where id = new.grading_lot_id;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists cards_log_grading_stage on public.cards;
create trigger cards_log_grading_stage
  after insert or update of grader_stage, grading
  on public.cards
  for each row
  execute function public.cards_log_grading_stage();

revoke all on function public.cards_log_grading_stage() from public, anon, authenticated;

-- =====================================================================
-- RLS: admins only. Customers read through portal_get.
-- =====================================================================
alter table public.grading_lots enable row level security;
alter table public.grading_stage_events enable row level security;

drop policy if exists admin_all on public.grading_lots;
create policy admin_all on public.grading_lots for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists admin_all on public.grading_stage_events;
create policy admin_all on public.grading_stage_events for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on public.grading_lots to authenticated;
grant select, insert, update, delete on public.grading_stage_events to authenticated;

-- =====================================================================
-- Card Watch (from supabase/2026-12-17_card_watch.sql). Not in RUN-NEXT.
-- =====================================================================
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
