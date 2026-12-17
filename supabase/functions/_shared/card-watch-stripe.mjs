// Card Watch Stripe. confirmed by Scott Dec 17, 2026.
// Keys come from the environment. This file does not contain a key.
// Membership status is applied from webhook events, never from the browser.

export const STRIPE_API_VERSION = '2026-11-18.dahlia';
export const TERMS_VERSION = '2026-12-17-draft';
export const MEMBERSHIP_DISCLOSURE = 'Card Watch membership: $4.99 per month, billed monthly. Your membership renews automatically every month at $4.99 (plus any applicable tax) until you cancel. You can cancel anytime online in your account under [Membership → Cancel], or by emailing [contact email]. If you cancel, your membership stays active until the end of the month you already paid for, and you won\'t be charged again. [Refund choice: see below.] By checking the box, you agree to these automatic renewal terms and to the Card Watch Terms.';

export function membershipConsentOk(input) {
  return !!(input && input.consent === true && input.terms_version === TERMS_VERSION);
}

export function checkoutConfigured(env) {
  return Boolean(env && env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET && env.STRIPE_PRICE_MEMBERSHIP);
}

export function integrationId() {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz';
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let suffix = '';
  for (const b of bytes) suffix += alphabet[b % alphabet.length];
  return 'card_watch_' + suffix;
}

export function siteUrl(env) {
  const raw = String((env && env.SITE_URL) || 'https://restoredraritytcg.com').replace(/\/$/, '');
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(raw) && raw !== 'http://127.0.0.1:8765' && raw !== 'http://localhost:8765') {
    return 'https://restoredraritytcg.com';
  }
  return raw;
}

export function addonAmountCents(rows, days) {
  const list = Array.isArray(rows) ? rows : [];
  const n = Math.floor(Number(days));
  if (!Number.isFinite(n) || n < 1 || n > 365) throw new Error('days');
  const pkg = list.filter(function (row) { return Number(row.days) === n && row.code !== 'per_day'; })[0];
  if (pkg) return Math.round(Number(pkg.price) * 100);
  const per = list.filter(function (row) { return row.code === 'per_day'; })[0];
  if (!per) throw new Error('price');
  return Math.round(n * Number(per.price) * 100);
}

export function membershipSessionBody(input) {
  const origin = siteUrl(input.env);
  return {
    mode: 'subscription',
    client_reference_id: input.userId,
    success_url: origin + '/card-watch/?checkout=return&session_id={CHECKOUT_SESSION_ID}',
    cancel_url: origin + '/card-watch/#/profile',
    metadata: { user_id: input.userId, kind: 'membership' },
    subscription_data: { metadata: { user_id: input.userId, kind: 'membership' } },
    line_items: [{ price: input.priceId, quantity: 1 }],
    integration_identifier: input.integrationId || integrationId()
  };
}

export function addonSessionBody(input) {
  const origin = siteUrl(input.env);
  const name = input.addon === 'nationwide' ? 'Nationwide promotion' : 'Priority placement';
  return {
    mode: 'payment',
    client_reference_id: input.userId,
    success_url: origin + '/card-watch/?checkout=return&session_id={CHECKOUT_SESSION_ID}',
    cancel_url: origin + '/card-watch/#/profile',
    metadata: {
      user_id: input.userId,
      kind: 'addon',
      addon: input.addon,
      days: String(input.days),
      posting_id: input.postingId
    },
    line_items: [{
      quantity: 1,
      price_data: {
        currency: 'usd',
        unit_amount: input.amountCents,
        product_data: { name: 'Card Watch ' + name + ', ' + input.days + ' days' }
      }
    }],
    integration_identifier: input.integrationId || integrationId()
  };
}

export function portalSessionBody(customerId, env) {
  return {
    customer: customerId,
    return_url: siteUrl(env) + '/card-watch/#/profile'
  };
}

export function encodeStripeForm(value, prefix) {
  const parts = [];
  if (Array.isArray(value)) {
    value.forEach(function (item, i) {
      parts.push(encodeStripeForm(item, prefix + '[' + i + ']'));
    });
    return parts.filter(Boolean).join('&');
  }
  if (value && typeof value === 'object') {
    Object.keys(value).forEach(function (key) {
      const next = prefix ? prefix + '[' + key + ']' : key;
      parts.push(encodeStripeForm(value[key], next));
    });
    return parts.filter(Boolean).join('&');
  }
  if (value == null || prefix == null) return '';
  return encodeURIComponent(prefix) + '=' + encodeURIComponent(String(value));
}

function hex(buf) {
  return Array.from(new Uint8Array(buf)).map(function (b) {
    return b.toString(16).padStart(2, '0');
  }).join('');
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyStripeSignature(rawBody, header, secret, nowSec) {
  if (!rawBody || !header || !secret) throw new Error('bad_signature');
  let timestamp = '';
  const signatures = [];
  String(header).split(',').forEach(function (part) {
    const i = part.indexOf('=');
    if (i < 0) return;
    const key = part.slice(0, i).trim();
    const val = part.slice(i + 1).trim();
    if (key === 't') timestamp = val;
    if (key === 'v1') signatures.push(val);
  });
  const stamp = Number(timestamp);
  const now = nowSec == null ? Math.floor(Date.now() / 1000) : nowSec;
  if (!stamp || !signatures.length || Math.abs(now - stamp) > 300) throw new Error('bad_signature');
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(timestamp + '.' + rawBody));
  const expected = hex(mac);
  if (!signatures.some(function (sig) { return safeEqual(sig, expected); })) throw new Error('bad_signature');
  return JSON.parse(rawBody);
}

function membershipFromStripe(status) {
  if (status === 'active' || status === 'trialing') return 'active';
  if (status === 'canceled' || status === 'incomplete_expired') return 'canceled';
  return 'lapsed';
}

async function fulfillSession(session, db) {
  if (!session || session.payment_status === 'unpaid') return;
  const meta = session.metadata || {};
  const userId = meta.user_id || session.client_reference_id;
  if (session.mode === 'subscription' || meta.kind === 'membership') {
    await db.setMembership({
      userId: userId,
      customerId: session.customer || null,
      subscriptionId: session.subscription || null,
      status: 'active'
    });
    return;
  }
  if (meta.kind === 'addon' && (meta.addon === 'priority' || meta.addon === 'nationwide')) {
    await db.activateAddon({
      userId: userId,
      postingId: meta.posting_id,
      addon: meta.addon,
      days: Number(meta.days)
    });
  }
}

export async function applyStripeEvent(event, db) {
  if (!event || !event.id || !event.type) throw new Error('event');
  const claimed = await db.claim(event.id);
  if (!claimed) return { ok: true, duplicate: true };
  try {
    const obj = (event.data && event.data.object) || {};
    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
      await fulfillSession(obj, db);
    } else if (event.type === 'customer.subscription.updated') {
      await db.setMembership({
        userId: (obj.metadata && obj.metadata.user_id) || null,
        customerId: obj.customer || null,
        subscriptionId: obj.id,
        status: membershipFromStripe(obj.status)
      });
    } else if (event.type === 'customer.subscription.deleted') {
      await db.setMembership({
        userId: (obj.metadata && obj.metadata.user_id) || null,
        customerId: obj.customer || null,
        subscriptionId: obj.id,
        status: 'canceled'
      });
    } else if (event.type === 'invoice.payment_failed') {
      await db.setMembership({
        userId: null,
        customerId: obj.customer || null,
        subscriptionId: obj.subscription || null,
        status: 'lapsed'
      });
    }
    return { ok: true };
  } catch (err) {
    await db.release(event.id);
    throw err;
  }
}
