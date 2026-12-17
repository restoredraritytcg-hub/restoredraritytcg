// Mocked Stripe events for Card Watch. No network and no real keys.
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  addonAmountCents,
  addonSessionBody,
  applyStripeEvent,
  checkoutConfigured,
  encodeStripeForm,
  membershipConsentOk,
  membershipSessionBody,
  portalSessionBody,
  TERMS_VERSION,
  verifyStripeSignature
} from '../supabase/functions/_shared/card-watch-stripe.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const secret = 'unit-test-webhook-secret';
const prices = [
  { code: 'per_day', days: null, price: 1.25 },
  { code: 'pkg_5', days: 5, price: 4.99 },
  { code: 'pkg_15', days: 15, price: 13.99 },
  { code: 'pkg_30', days: 30, price: 25.99 }
];

assert.strictEqual(checkoutConfigured({}), false);
assert.strictEqual(checkoutConfigured({ STRIPE_SECRET_KEY: 'present', STRIPE_WEBHOOK_SECRET: 'present' }), false);
assert.strictEqual(checkoutConfigured({
  STRIPE_SECRET_KEY: 'present',
  STRIPE_WEBHOOK_SECRET: 'present',
  STRIPE_PRICE_MEMBERSHIP: 'price_membership'
}), true);

assert.strictEqual(addonAmountCents(prices, 5), 499);
assert.strictEqual(addonAmountCents(prices, 15), 1399);
assert.strictEqual(addonAmountCents(prices, 30), 2599);
assert.strictEqual(addonAmountCents(prices, 3), 375);
assert.throws(() => addonAmountCents(prices, 0));

const member = membershipSessionBody({
  env: {},
  userId: 'user-1',
  priceId: 'price_membership',
  integrationId: 'card_watch_abcdefgh'
});
assert.strictEqual(member.mode, 'subscription');
assert.strictEqual(member.line_items[0].price, 'price_membership');
assert.strictEqual(member.metadata.kind, 'membership');
assert.strictEqual(member.subscription_data.metadata.user_id, 'user-1');
assert.strictEqual(Object.prototype.hasOwnProperty.call(member, 'payment_method_types'), false);
assert.ok(member.integration_identifier.startsWith('card_watch_'));
assert.ok(decodeURIComponent(encodeStripeForm(member)).includes('mode=subscription'));
assert.strictEqual(decodeURIComponent(encodeStripeForm(member)).includes('payment_method_types'), false);

const addon = addonSessionBody({
  env: {},
  userId: 'user-1',
  postingId: 'post-1',
  addon: 'priority',
  days: 5,
  amountCents: addonAmountCents(prices, 5),
  integrationId: 'card_watch_abcdefgh'
});
assert.strictEqual(addon.mode, 'payment');
assert.strictEqual(addon.line_items[0].price_data.unit_amount, 499);
assert.strictEqual(addon.metadata.days, '5');
assert.ok(decodeURIComponent(encodeStripeForm(addon)).includes('[unit_amount]=499'));

function memoryDb() {
  const state = { events: new Set(), members: [], posts: [] };
  return {
    state,
    async claim(id) {
      if (state.events.has(id)) return false;
      state.events.add(id);
      return true;
    },
    async release(id) { state.events.delete(id); },
    async setMembership(input) {
      let row = state.members.find((item) => (
        (input.userId && item.userId === input.userId) ||
        (input.subscriptionId && item.subscriptionId === input.subscriptionId)
      ));
      if (!row) {
        row = { userId: input.userId, subscriptionId: input.subscriptionId };
        state.members.push(row);
      }
      row.status = input.status;
      if (input.customerId) row.customerId = input.customerId;
      if (input.subscriptionId) row.subscriptionId = input.subscriptionId;
      if (input.userId) row.userId = input.userId;
    },
    async activateAddon(input) {
      let row = state.posts.find((item) => item.id === input.postingId && item.userId === input.userId);
      if (!row) {
        row = { id: input.postingId, userId: input.userId, priorityUntil: 0, nationwideUntil: 0 };
        state.posts.push(row);
      }
      const key = input.addon === 'nationwide' ? 'nationwideUntil' : 'priorityUntil';
      const start = Math.max(Date.now(), row[key] || 0);
      row[key] = start + input.days * 24 * 60 * 60 * 1000;
      row[input.addon] = true;
    }
  };
}

async function signed(event, now) {
  const raw = JSON.stringify(event);
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(now + '.' + raw));
  const hex = Array.from(new Uint8Array(mac)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return { raw, header: 't=' + now + ',v1=' + hex };
}

const now = 1_700_000_000;
const paid = {
  id: 'evt_paid',
  type: 'checkout.session.completed',
  data: { object: {
    mode: 'subscription',
    payment_status: 'paid',
    customer: 'cus_1',
    subscription: 'sub_1',
    client_reference_id: 'user-1',
    metadata: { user_id: 'user-1', kind: 'membership' }
  } }
};
const good = await signed(paid, now);
const parsed = await verifyStripeSignature(good.raw, good.header, secret, now);
assert.strictEqual(parsed.id, 'evt_paid');
await assert.rejects(() => verifyStripeSignature(good.raw, 't=' + now + ',v1=00', secret, now));
await assert.rejects(() => verifyStripeSignature(good.raw, good.header, secret, now + 1000));

const store = memoryDb();
await applyStripeEvent(paid, store);
assert.strictEqual(store.state.members[0].status, 'active');
assert.strictEqual(store.state.members[0].subscriptionId, 'sub_1');
await applyStripeEvent(paid, store);
assert.strictEqual(store.state.members.length, 1);

const unpaid = memoryDb();
await applyStripeEvent({
  id: 'evt_unpaid',
  type: 'checkout.session.completed',
  data: { object: { mode: 'subscription', payment_status: 'unpaid', metadata: { user_id: 'user-1', kind: 'membership' } } }
}, unpaid);
assert.strictEqual(unpaid.state.members.length, 0);

const later = memoryDb();
await applyStripeEvent({
  id: 'evt_async',
  type: 'checkout.session.async_payment_succeeded',
  data: { object: { mode: 'subscription', payment_status: 'paid', customer: 'cus_2', subscription: 'sub_2', metadata: { user_id: 'user-2', kind: 'membership' } } }
}, later);
assert.strictEqual(later.state.members[0].status, 'active');

await applyStripeEvent({
  id: 'evt_sub',
  type: 'customer.subscription.updated',
  data: { object: { id: 'sub_2', customer: 'cus_2', status: 'past_due', metadata: { user_id: 'user-2' } } }
}, later);
assert.strictEqual(later.state.members[0].status, 'lapsed');

await applyStripeEvent({
  id: 'evt_fail',
  type: 'invoice.payment_failed',
  data: { object: { customer: 'cus_2', subscription: 'sub_2' } }
}, later);
assert.strictEqual(later.state.members[0].status, 'lapsed');

await applyStripeEvent({
  id: 'evt_del',
  type: 'customer.subscription.deleted',
  data: { object: { id: 'sub_2', customer: 'cus_2', status: 'canceled', metadata: { user_id: 'user-2' } } }
}, later);
assert.strictEqual(later.state.members[0].status, 'canceled');

const adds = memoryDb();
await applyStripeEvent({
  id: 'evt_add',
  type: 'checkout.session.completed',
  data: { object: {
    mode: 'payment',
    payment_status: 'paid',
    metadata: { user_id: 'user-1', kind: 'addon', addon: 'priority', days: '5', posting_id: 'post-1' }
  } }
}, adds);
const firstEnd = adds.state.posts[0].priorityUntil;
await applyStripeEvent({
  id: 'evt_add',
  type: 'checkout.session.completed',
  data: { object: {
    mode: 'payment',
    payment_status: 'paid',
    metadata: { user_id: 'user-1', kind: 'addon', addon: 'priority', days: '5', posting_id: 'post-1' }
  } }
}, adds);
assert.strictEqual(adds.state.posts[0].priorityUntil, firstEnd);
await applyStripeEvent({
  id: 'evt_add_2',
  type: 'checkout.session.completed',
  data: { object: {
    mode: 'payment',
    payment_status: 'paid',
    metadata: { user_id: 'user-1', kind: 'addon', addon: 'nationwide', days: '15', posting_id: 'post-1' }
  } }
}, adds);
assert.ok(adds.state.posts[0].nationwideUntil > Date.now());

const checkoutSrc = read('supabase/functions/card-watch-checkout/index.ts');
const webhookSrc = read('supabase/functions/card-watch-webhook/index.ts');
assert.strictEqual(membershipConsentOk({ consent: false, terms_version: TERMS_VERSION }), false);
assert.strictEqual(membershipConsentOk({ consent: true, terms_version: 'other' }), false);
assert.strictEqual(membershipConsentOk({ consent: true, terms_version: TERMS_VERSION }), true);
assert.strictEqual(portalSessionBody('cus_1', {}).customer, 'cus_1');
assert.ok(portalSessionBody('cus_1', {}).return_url.endsWith('/card-watch/#/profile'));
assert.strictEqual(checkoutSrc.includes('payment_status'), false);
assert.ok(checkoutSrc.includes('membershipConsentOk'));
assert.ok(read('supabase/functions/card-watch-portal/index.ts').includes('not_configured'));
assert.ok(webhookSrc.includes('not_configured'));
assert.ok(checkoutSrc.includes('not_configured'));
assert.strictEqual(read('supabase/functions/_shared/card-watch-stripe.mjs').includes('sk_test_'), false);
assert.strictEqual(read('supabase/functions/_shared/card-watch-stripe.mjs').includes('sk_live_'), false);
assert.strictEqual(read('supabase/functions/_shared/card-watch-stripe.mjs').includes('whsec_'), false);

console.log('card watch stripe checks passed');
