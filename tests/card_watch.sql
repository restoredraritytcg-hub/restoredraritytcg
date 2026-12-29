-- Local Card Watch checks. Never run this against the live project.
-- After tests/grading_stages_stubs.sql and supabase/2026-12-17_card_watch.sql.
-- Also re-apply supabase/2026-12-29_card_watch_pgcrypto_fix.sql before this file
-- when checking the live upgrade path. Never run these files in Supabase.
\set ON_ERROR_STOP on
begin;

-- The member-code function pins search_path to public. pgcrypto is in extensions.
set local search_path = public;
select public.card_watch_member_code() as member_code_probe;
do $$
declare
  code text;
begin
  code := public.card_watch_member_code();
  if code !~ '^CW-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$' then
    raise exception 'member code function returned %', code;
  end if;
end $$;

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
  dcode text;
begin
  select payment_status, user_id into status, owner from public.card_watch_members;
  if status <> 'pending' then raise exception 'payment status was %', status; end if;
  if owner <> 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' then raise exception 'owner was rewritten to %', owner; end if;
  select referral_code into code from public.card_watch_profiles;
  if code !~ '^CW-[A-Z0-9]{8}$' then raise exception 'referral code %', code; end if;
  select member_discount_code into dcode from public.card_watch_members;
  if dcode !~ '^CW-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$' then
    raise exception 'member discount code %', dcode;
  end if;
  if dcode = code then raise exception 'member discount code reused the referral code'; end if;
  if (select count(*) from public.card_watch_postings where cert_no like 'SECRET%') <> 2 then
    raise exception 'owner could not read the private cert';
  end if;
  update public.card_watch_postings set status = 'approved';
  if (select priority from public.card_watch_postings where card_name = 'Example Card') then
    raise exception 'the poster turned on priority without payment';
  end if;
  if (select count(*) from public.card_watch_postings p where p.status <> 'pending') <> 0 then
    raise exception 'the poster approved their own post';
  end if;
  if (select count(*) from public.card_watch_browse('nationwide', null, 'all', null, null)) <> 0 then
    raise exception 'a pending post was public';
  end if;
end $$;

update public.card_watch_members
   set payment_status = 'active', display_name = 'Shop A renamed', member_discount_code = 'CW-AAAAAA';
do $$
begin
  if (select payment_status from public.card_watch_members) <> 'pending' then
    raise exception 'member cleared the pending payment';
  end if;
  if (select display_name from public.card_watch_members) <> 'Shop A renamed' then
    raise exception 'member could not edit their own name';
  end if;
  if (select member_discount_code from public.card_watch_members) = 'CW-AAAAAA' then
    raise exception 'member changed their own discount code';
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
update public.card_watch_members set payment_status = 'pending'
  where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
update public.card_watch_postings set status = 'approved'
  where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
do $$
begin
  if exists (
    select 1 from public.card_watch_postings
    where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and status = 'approved'
  ) then
    raise exception 'an unpaid membership was made public';
  end if;
end $$;
update public.card_watch_members set payment_status = 'active'
  where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
update public.card_watch_postings set status = 'approved';
update public.card_watch_postings set priority = true where card_name = 'Example Card';
update public.card_watch_postings set nationwide = true where card_name = 'Other Card';

do $$
declare cols text;
begin
  select string_agg(column_name, ',' order by ordinal_position) into cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'card_watch_public_postings';
  if cols <> 'id,card_name,set_name,card_number,form,city,zip,posted_on,promoted' then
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

-- Member discount on a submission. Skipped when this file is run without the portal schema.
select set_config('request.jwt.claims', '', true);
update public.card_watch_members set payment_status = 'pending'
  where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
set local role anon;
do $$
begin
  if public.card_watch_discount_cap() is not null then
    raise exception 'default cap was set';
  end if;
end $$;
reset role;
do $$
declare
  v_code text;
  result jsonb;
  notes text;
  discount text;
begin
  if to_regclass('public.submissions') is null or to_regproc('public.intake_submit') is null then
    return;
  end if;
  select member_discount_code into v_code
    from public.card_watch_members
   where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  begin
    perform public.intake_submit(jsonb_build_object(
      'name', 'Buyer', 'email', 'buyer-pending@example.com', 'card_watch_code', v_code,
      'cards', jsonb_build_array(jsonb_build_object('name', 'Card'))
    ));
    raise exception 'pending membership was accepted';
  exception when others then
    if sqlerrm not like '%isn''t active%' then raise; end if;
  end;

  update public.card_watch_members set payment_status = 'active' where member_discount_code = v_code;
  result := public.intake_submit(jsonb_build_object(
    'name', 'Buyer', 'email', 'buyer-active@example.com',
    'card_watch_code', lower(v_code), 'referral_code', 'FRIEND', 'discount', '50%',
    'cards', jsonb_build_array(jsonb_build_object('name', 'Card'))
  ));
  if result ->> 'card_watch_discount' <> '10%' then
    raise exception 'applied discount was %', result ->> 'card_watch_discount';
  end if;
  if result ->> 'card_watch_code' <> v_code then
    raise exception 'recorded code was %', result ->> 'card_watch_code';
  end if;
  select card_watch_discount, internal_notes into discount, notes
    from public.submissions where code = result ->> 'code';
  if discount <> '10%' then raise exception 'stored discount %', discount; end if;
  if notes not like '%takes precedence%' then raise exception 'precedence note missing: %', notes; end if;
  if notes like '%50%' then raise exception 'client discount was stored'; end if;

  update public.card_watch_members set payment_status = 'canceled' where member_discount_code = v_code;
  begin
    perform public.intake_submit(jsonb_build_object(
      'name', 'Buyer', 'email', 'buyer-canceled@example.com', 'card_watch_code', v_code,
      'cards', jsonb_build_array(jsonb_build_object('name', 'Card'))
    ));
    raise exception 'canceled membership was accepted';
  exception when others then
    if sqlerrm not like '%isn''t active%' then raise; end if;
  end;

  update public.card_watch_members set payment_status = 'lapsed' where member_discount_code = v_code;
  begin
    perform public.intake_submit(jsonb_build_object(
      'name', 'Buyer', 'email', 'buyer-lapsed@example.com', 'card_watch_code', v_code,
      'cards', jsonb_build_array(jsonb_build_object('name', 'Card'))
    ));
    raise exception 'lapsed membership was accepted';
  exception when others then
    if sqlerrm not like '%isn''t active%' then raise; end if;
  end;

  begin
    perform public.intake_submit(jsonb_build_object(
      'name', 'Buyer', 'email', 'buyer-unknown@example.com', 'card_watch_code', 'CW-ZZZZZ9',
      'cards', jsonb_build_array(jsonb_build_object('name', 'Card'))
    ));
    raise exception 'unknown code was accepted';
  exception when others then
    if sqlerrm not like '%isn''t recognized%' then raise; end if;
  end;

  result := public.intake_submit(jsonb_build_object(
    'name', 'Buyer', 'email', 'buyer-blank@example.com',
    'cards', jsonb_build_array(jsonb_build_object('name', 'Card'))
  ));
  if coalesce(result ->> 'card_watch_discount', 'x') <> '' then
    raise exception 'blank code stored a discount';
  end if;

  perform public.card_watch_earn_referral(
    (select referral_code from public.card_watch_profiles
      where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    null
  );
  if public.card_watch_credit_balance('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') <> 5 then
    raise exception 'signup referral did not earn 5';
  end if;
  update public.card_watch_members set payment_status = 'active'
    where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  result := public.intake_submit(jsonb_build_object(
    'name', 'Buyer', 'email', 'buyer-nocap@example.com',
    'card_watch_code', (select member_discount_code from public.card_watch_members
      where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
    'cards', jsonb_build_array(jsonb_build_object('name', 'Card'))
  ));
  if result ->> 'card_watch_discount' <> '15%' then
    raise exception 'uncapped discount was %', result ->> 'card_watch_discount';
  end if;
  if (public.card_watch_recorded_discount(result ->> 'code') ->> 'discount') <> '15%' then
    raise exception 'recorded discount was not 15';
  end if;
  if public.card_watch_credit_balance('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') <> 0 then
    raise exception 'uncapped credit was not consumed';
  end if;
end $$;

do $$
declare
  v_id uuid;
  n int;
begin
  select id into v_id from public.card_watch_postings where card_name = 'Example Card';
  update public.card_watch_postings set card_name = 'Stolen Example' where id = v_id;
  if not (select flagged from public.card_watch_postings where id = v_id) then
    raise exception 'accusation was not flagged';
  end if;
  update public.card_watch_postings set card_name = 'Example Card' where id = v_id;
  perform public.card_watch_report_listing(v_id, 'Pat', 'pat@example.com', 'other', 'This listing is wrong');
  if not (select report_hold from public.card_watch_postings where id = v_id) then
    raise exception 'report did not hide the listing';
  end if;
  select count(*) into n from public.card_watch_browse('nationwide', null, 'all', null, v_id);
  if n <> 0 then raise exception 'a reported listing stayed public'; end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"}', true);
do $$
begin
  insert into public.card_watch_consents (user_id, consent_type, terms_version, disclosure)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'membership', 'v', 'text');
  raise exception 'a member inserted a consent row';
exception when others then
  if sqlerrm not like '%row-level security%' and sqlerrm not like '%permission denied%' then
    raise;
  end if;
end $$;

rollback;
