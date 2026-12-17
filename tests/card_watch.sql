-- Local Card Watch checks. Never run this against the live project.
-- After tests/grading_stages_stubs.sql and supabase/2026-12-17_card_watch.sql.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"}', true);

insert into public.card_watch_members (user_id, kind, display_name, city, zip, payment_status)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'shop', 'Shop A', 'Conroe', '77301', 'active');

insert into public.card_watch_profiles (user_id, bio)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '');

insert into public.card_watch_postings
  (user_id, card_name, set_name, card_number, form, cert_no, city, zip, priority, nationwide)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Example Card', 'Example Set', '4', 'slab', 'SECRET-CERT', 'Conroe', '77301', true, false),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Other Card', 'Other Set', '9', 'raw', 'SECRET-TWO', 'Austin', '78701', false, true);

do $$
declare
  status text;
  owner uuid;
  code text;
begin
  select payment_status, user_id into status, owner from public.card_watch_members;
  if status <> 'pending' then raise exception 'payment status was %', status; end if;
  if owner <> 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' then raise exception 'owner was rewritten to %', owner; end if;
  select referral_code into code from public.card_watch_profiles;
  if code !~ '^CW-[A-Z0-9]{8}$' then raise exception 'referral code %', code; end if;
  if (select count(*) from public.card_watch_postings where cert_no like 'SECRET%') <> 2 then
    raise exception 'owner could not read the private cert';
  end if;
end $$;

update public.card_watch_members set payment_status = 'active', display_name = 'Shop A renamed';
do $$
begin
  if (select payment_status from public.card_watch_members) <> 'pending' then
    raise exception 'member cleared the pending payment';
  end if;
  if (select display_name from public.card_watch_members) <> 'Shop A renamed' then
    raise exception 'member could not edit their own name';
  end if;
end $$;

do $$
begin
  update public.card_watch_profiles set logo_path = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/logo.jpg';
  raise exception 'logo escaped the account folder';
exception when others then
  if sqlerrm not like '%logo path%' and sqlerrm not like '%check%' then
    raise;
  end if;
end $$;

reset role;
select set_config('request.jwt.claims', '', true);

do $$
declare cols text;
begin
  select string_agg(column_name, ',' order by ordinal_position) into cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'card_watch_public_postings';
  if cols <> 'id,card_name,set_name,card_number,form,city,zip,posted_on' then
    raise exception 'public view columns: %', cols;
  end if;
end $$;

set local role anon;
do $$
begin
  begin
    perform 1 from public.card_watch_postings;
    raise exception 'anon read the posting table';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform 1 from public.card_watch_members;
    raise exception 'anon read members';
  exception when insufficient_privilege then
    null;
  end;
end $$;

do $$
declare n int;
begin
  select count(*) into n from public.card_watch_browse('zip', '77301', 'slab', null, null);
  if n <> 1 then raise exception 'zip slab count %', n; end if;
  select count(*) into n from public.card_watch_browse('zip3', '77304', 'all', null, null);
  if n <> 1 then raise exception 'region count %', n; end if;
  select count(*) into n from public.card_watch_browse('nationwide', null, 'all', 'Example', null);
  if n <> 1 then raise exception 'name search count %', n; end if;
  select count(*) into n from public.card_watch_browse('nationwide', null, 'all', null, null);
  if n <> 2 then raise exception 'nationwide count %', n; end if;
  if exists (
    select 1 from information_schema.columns
    where table_name = 'card_watch_browse'
      and column_name in ('cert_no', 'email', 'phone', 'street', 'user_id')
  ) then
    raise exception 'browse exposes a private column';
  end if;
end $$;

select card_name, city, zip, posted_on from public.card_watch_public_postings;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"}', true);

do $$
begin
  if (select count(*) from public.card_watch_postings) <> 0 then
    raise exception 'the other account can read postings';
  end if;
  if (select count(*) from public.card_watch_members) <> 0 then
    raise exception 'the other account can read the member row';
  end if;
end $$;

update public.card_watch_postings set city = 'Taken';
do $$
begin
  if (select count(*) from public.card_watch_postings where city = 'Taken') <> 0 then
    raise exception 'the other account edited a posting';
  end if;
end $$;

insert into public.card_watch_members (user_id, kind, display_name, city, zip)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'individual', 'Person B', 'Austin', '78701');
insert into public.card_watch_profiles (user_id, bio)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '');
insert into public.card_watch_alerts (user_id, card_name, scope)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Example', 'nationwide');

do $$
declare n int;
begin
  select count(*) into n from public.card_watch_my_notices();
  if n <> 1 then raise exception 'notice count %', n; end if;
  if exists (select 1 from public.card_watch_my_notices() where card_name <> 'Example Card') then
    raise exception 'notice returned the wrong card';
  end if;
end $$;

reset role;
do $$
begin
  if (select city from public.card_watch_postings where card_name = 'Example Card') <> 'Conroe' then
    raise exception 'posting city changed';
  end if;
  if (select cert_no from public.card_watch_postings where card_name = 'Example Card') <> 'SECRET-CERT' then
    raise exception 'cert changed';
  end if;
end $$;

rollback;
