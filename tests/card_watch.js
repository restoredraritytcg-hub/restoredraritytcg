#!/usr/bin/env node
// Card Watch: public rows, copy limits, and the unapplied migration.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const pub = require('../card-watch/public-list.js');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const page = ['card-watch/index.html', 'card-watch/app.js', 'card-watch/card-watch.css', 'card-watch/public-list.js']
  .map(read).join('\n');
const sql = read('supabase/2026-12-17_card_watch.sql');

const secret = {
  id: '11111111-1111-4111-8111-111111111111',
  card_name: 'Example Card',
  set_name: 'Example Set',
  card_number: '4',
  form: 'slab',
  city: 'Conroe',
  zip: '77301',
  posted_on: '2026-12-17',
  email: 'secret@example.com',
  phone: '2815550100',
  street: '123 Secret Street',
  cert_no: 'SECRET-CERT',
  display_name: 'Secret Shop',
  user_id: '22222222-2222-4222-8222-222222222222',
  notes: 'call me at secret@example.com',
  priority: true,
  nationwide: true
};

const card = pub.publicCard(secret);
assert.deepStrictEqual(Object.keys(card).sort(), pub.PUBLIC_KEYS.slice().sort());
assert.strictEqual(card.card_name, 'Example Card');
assert.strictEqual(card.form, 'slab');
assert.strictEqual(card.zip, '77301');
assert.strictEqual(card.posted_on, '2026-12-17');
assert.strictEqual(pub.formatPosted(card.posted_on), '17 Dec 2026');

const html = pub.listingHtml(secret);
for (const hidden of ['secret@example.com', '2815550100', '123 Secret Street', 'SECRET-CERT', 'Secret Shop', 'call me', 'Priority', 'nationwide']) {
  assert.strictEqual(html.includes(hidden), false, hidden);
}
assert.ok(html.includes('Example Card'));
assert.ok(html.includes('Conroe'));
assert.ok(html.includes('77301'));
assert.ok(html.includes('17 Dec 2026'));
assert.ok(html.includes('Promoted'));
assert.ok(html.includes('Report this listing'));
assert.ok(html.includes('Slab'));
assert.ok(html.includes('#/posting/11111111-1111-4111-8111-111111111111'));
assert.strictEqual(pub.listingHtml({ card_name: '<script>', city: 'A&B', zip: '1', posted_on: '2026-01-02' }).includes('<script>'), false);
assert.ok(pub.listingHtml({ card_name: '<b>', city: 'A&B', zip: '12345', posted_on: '2026-01-02' }).includes('&lt;b&gt;'));
assert.ok(pub.listingHtml({ card_name: 'A', city: 'A&B', zip: '12345', posted_on: '2026-01-02' }).includes('A&amp;B'));

assert.strictEqual(pub.browseBody({ scope: 'zip', zip: '77-301' }).p_zip, '77301');
assert.strictEqual(pub.browseBody({ scope: 'zip', zip: '12' }).error, 'Enter a five-digit ZIP.');
assert.strictEqual(pub.browseBody({ scope: 'nationwide', form: 'slab', query: '  char  ' }).p_form, 'slab');
assert.strictEqual(pub.browseBody({ scope: 'nationwide', query: '  char  ' }).p_query, 'char');
assert.strictEqual(pub.browseBody({ id: secret.id, scope: 'zip', zip: '' }).p_id, secret.id);
assert.strictEqual(pub.browseBody({ id: 'not-an-id' }).error, 'Enter a five-digit ZIP.');
assert.strictEqual(pub.browseBody({ id: 'not-an-id', scope: 'nationwide' }).p_id, null);
assert.strictEqual(pub.safeId('javascript:alert(1)'), '');

const returns = sql.slice(sql.indexOf('function public.card_watch_browse'), sql.indexOf('language sql', sql.indexOf('function public.card_watch_browse')));
for (const col of ['card_name', 'set_name', 'card_number', 'form', 'city', 'zip', 'posted_on']) {
  assert.ok(returns.includes(col), col);
}
for (const hidden of ['cert_no', 'email', 'phone', 'street', 'user_id', 'display_name', 'notes']) {
  assert.strictEqual(returns.includes(hidden), false, hidden);
}
assert.ok(sql.includes('enable row level security'));
assert.ok(sql.includes('revoke all on table public.card_watch_postings from public, anon, authenticated'));
assert.ok(sql.includes('grant select on table public.card_watch_public_postings to anon, authenticated'));
assert.ok(/create policy card_watch_addon_prices_read[\s\S]{0,80}to anon, authenticated/i.test(sql));
assert.strictEqual(/create policy card_watch_(members|profiles|postings|alerts)/i.test(sql) && /create policy card_watch_(members|profiles|postings|alerts)[\s\S]{0,160}to anon/i.test(sql), false);
assert.ok(sql.includes("'card-watch-logos'"));
assert.ok(sql.includes('false,\n  2097152') || sql.includes('set public = false'));
assert.ok(sql.includes("(select auth.uid()) = user_id"));
assert.ok(sql.includes("with check ((select auth.uid()) = user_id)"));
assert.strictEqual(sql.includes('service_role'), false);
assert.ok(sql.includes("new.payment_status := 'pending'"));
assert.strictEqual(read('supabase/RUN-NEXT-in-Supabase.sql').includes('card_watch_members'), false);
assert.ok(read('supabase/schema.sql').includes('card_watch_members'));

const surfaces = ['card-watch/index.html', 'card-watch/public-list.js'].map(read).join('\n');
for (const banned of [/\bstolen\b/i, /\btheft\b/i, /\brecover/i]) {
  assert.strictEqual(banned.test(surfaces), false, banned);
}
for (const banned of [/\bPBG\b/, /Gem Mint/i, /\bDemo\b/, /\bsample\b/i]) {
  assert.strictEqual(banned.test(page), false, banned);
}
assert.ok(page.includes('$4.99'));
assert.strictEqual(page.includes('$9.99'), false);
assert.ok(page.includes('Run and sponsored by'));
assert.ok(page.includes('10% off Restored Rarity services'));
assert.ok(page.includes('https://10pointstudios.com/?utm_source=restoredrarity&amp;utm_medium=referral&amp;utm_campaign=footer_credit'));
const allowedPrices = { '$4.99': true, '$1.25': true, '$13.99': true, '$25.99': true };
assert.strictEqual((page.match(/\$\d+(?:\.\d+)?/g) || []).filter((n) => !allowedPrices[n]).length, 0);
assert.ok(page.includes('There is no separate alerts fee'));
assert.ok(page.includes('Coming soon'));
assert.strictEqual(page.includes('Total discount up to '), false);
assert.ok(sql.includes('card_watch_addon_prices'));
assert.ok(sql.includes('1.25') && sql.includes('4.99') && sql.includes('13.99') && sql.includes('25.99'));
assert.ok(sql.includes('no separate alerts fee'));
assert.ok(read('index.html').includes('href="/card-watch/"'));
assert.ok(read('card-watch/app.js').includes("'/rest/v1/rpc/card_watch_browse'"));
assert.ok(read('card-watch/app.js').includes('member_discount_code'));
assert.ok(read('card-watch/app.js').includes('id="copy-member-code"'));
assert.ok(read('card-watch/app.js').includes('Enter this code in Card Watch member code'));
assert.ok(sql.includes('member_discount_code'));
assert.ok(sql.includes('extensions.gen_random_bytes(1)'));
assert.ok(sql.includes('extensions.gen_random_uuid()'));
assert.strictEqual(sql.includes('get_byte(gen_random_bytes(1)'), false);
assert.ok(read('supabase/schema.sql').includes('extensions.gen_random_bytes(1)'));
assert.ok(read('supabase/schema.sql').includes('extensions.gen_random_uuid()'));
const pgcryptoFix = read('supabase/2026-12-29_card_watch_pgcrypto_fix.sql');
assert.ok(pgcryptoFix.includes('create or replace function public.card_watch_member_code()'));
assert.ok(pgcryptoFix.includes('create or replace function public.card_watch_touch_profile()'));
assert.ok(pgcryptoFix.includes('extensions.gen_random_bytes(1)'));
assert.ok(pgcryptoFix.includes('extensions.gen_random_uuid()'));
assert.ok(pgcryptoFix.includes('security definer'));
assert.ok(pgcryptoFix.includes('set search_path = public'));
assert.ok(pgcryptoFix.includes('revoke all on function public.card_watch_member_code() from public, anon, authenticated'));
assert.ok(pgcryptoFix.includes('revoke all on function public.card_watch_touch_profile() from public, anon, authenticated'));
assert.ok(pgcryptoFix.includes('grant usage on schema extensions to anon, authenticated'));
assert.ok(pgcryptoFix.includes('grant execute on function extensions.gen_random_uuid() to anon, authenticated'));
assert.strictEqual(read('supabase/RUN-NEXT-in-Supabase.sql').includes('card_watch_member_code'), false);
assert.ok(sql.includes('card_watch_member_offer'));
assert.ok(sql.includes('card_watch_discount'));
assert.ok(sql.includes('card_watch_credit_ledger'));
assert.ok(sql.includes('discount_cap_pct'));
assert.ok(sql.includes("status = 'approved'"));
assert.ok(sql.includes('card_watch_recorded_discount'));
assert.ok(sql.includes('takes precedence'));
assert.ok(page.includes('Banked referral credits'));
assert.ok(page.includes('Pending review') || page.includes('pending review'));
assert.strictEqual(page.includes('Vendor verification'), false);

function jsStrings(source) {
  const noComments = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1');
  return noComments.match(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g) || [];
}
function visibleText(rel) {
  const source = read(rel);
  if (!rel.endsWith('.html')) return jsStrings(source).join('\n');
  const scripts = [];
  let html = source.replace(/<script\b[^>]*>([\s\S]*?)<\/script>/gi, (_, js) => {
    scripts.push(js);
    return '';
  });
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  html = html.replace(/\s(?:src|href)="data:[^"]*"/gi, '');
  html = html.replace(/\s(?:src|href)='data:[^']*'/gi, '');
  return html + '\n' + scripts.flatMap(jsStrings).join('\n');
}
const markers = [
  /confirmed by Scott/i,
  /\[to confirm\]/i,
  /\[payment setup to confirm\]/i,
  /\[pending legal review\]/i,
  /\bTBD\b/,
  /\bFIXME\b/
];
for (const rel of ['card-watch/index.html', 'card-watch/app.js', 'card-watch/public-list.js', 'card-watch/card-watch.css', 'index.html']) {
  const visible = visibleText(rel).split('Draft - not yet in effect').join('');
  for (const marker of markers) {
    assert.strictEqual(marker.test(visible), false, rel + ' shows ' + marker);
  }
}
for (const rel of ['card-watch/terms/index.html', 'card-watch/privacy/index.html', 'card-watch/membership/index.html', 'card-watch/disputes/index.html', 'card-watch/referrals/index.html', 'card-watch/disclaimer/index.html']) {
  const html = read(rel);
  assert.ok(html.includes('Draft - not yet in effect'), rel);
  assert.strictEqual(/confirmed by Scott/i.test(html), false, rel);
}
assert.strictEqual(/confirmed by Scott/i.test(jsStrings('// confirmed by Scott Dec 17, 2026\nconst x = 1;').join('\n')), false);
assert.ok(/confirmed by Scott/i.test(jsStrings('const x = "confirmed by Scott";').join('\n')));
assert.ok(read('apps-script/Code.gs').includes('function cardWatchRecorded_'));
assert.strictEqual(sql.includes("p ->> 'discount'"), false);
assert.ok(read('index.html').includes('id="f-card-watch"'));
assert.ok(read('index.html').includes('card_watch_code: cardWatchCode'));
assert.ok(read('apps-script/Code.gs').includes('function cardWatchOffer_'));
assert.ok(read('apps-script/Code.gs').includes('function cardWatchPercent_'));
assert.ok(read('card-watch/index.html').includes('/portal/config.js'));
assert.strictEqual(read('card-watch/app.js').includes('supabase-js'), false);

console.log('card watch checks passed');
