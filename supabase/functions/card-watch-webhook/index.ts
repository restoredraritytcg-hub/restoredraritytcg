// Stripe webhook. Verifies the signature, then updates membership and add-ons.
// confirmed by Scott Dec 17, 2026. The browser never sets payment_status.
import { applyStripeEvent, verifyStripeSignature } from '../_shared/card-watch-stripe.mjs';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

function serviceHeaders(env: Record<string, string>, extra: Record<string, string> = {}) {
  return Object.assign({
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY,
    'Content-Type': 'application/json'
  }, extra);
}

function db(env: Record<string, string>) {
  const rest = env.SUPABASE_URL + '/rest/v1/';
  return {
    async claim(id: string) {
      const res = await fetch(rest + 'card_watch_stripe_events', {
        method: 'POST',
        headers: serviceHeaders(env, { Prefer: 'return=minimal' }),
        body: JSON.stringify({ id })
      });
      if (res.status === 409) return false;
      if (!res.ok) throw new Error('claim');
      return true;
    },
    async release(id: string) {
      await fetch(rest + 'card_watch_stripe_events?id=eq.' + encodeURIComponent(id), {
        method: 'DELETE',
        headers: serviceHeaders(env)
      });
    },
    async setMembership(input: { userId?: string | null, customerId?: string | null, subscriptionId?: string | null, status: string }) {
      const patch: Record<string, string> = { payment_status: input.status };
      if (input.customerId) patch.stripe_customer_id = input.customerId;
      if (input.subscriptionId) patch.stripe_subscription_id = input.subscriptionId;
      let filter = '';
      if (input.userId) filter = 'user_id=eq.' + encodeURIComponent(input.userId);
      else if (input.subscriptionId) filter = 'stripe_subscription_id=eq.' + encodeURIComponent(input.subscriptionId);
      else return;
      const res = await fetch(rest + 'card_watch_members?' + filter, {
        method: 'PATCH',
        headers: serviceHeaders(env, { Prefer: 'return=minimal' }),
        body: JSON.stringify(patch)
      });
      if (!res.ok) throw new Error('membership');
    },
    async activateAddon(input: { userId: string, postingId: string, addon: string, days: number }) {
      const found = await fetch(
        rest + 'card_watch_postings?id=eq.' + encodeURIComponent(input.postingId) + '&user_id=eq.' + encodeURIComponent(input.userId) + '&select=priority_until,nationwide_until',
        { headers: serviceHeaders(env) }
      );
      if (!found.ok) throw new Error('posting');
      const rows = await found.json();
      if (!Array.isArray(rows) || !rows[0]) return;
      const column = input.addon === 'nationwide' ? 'nationwide_until' : 'priority_until';
      const flag = input.addon === 'nationwide' ? 'nationwide' : 'priority';
      const current = Date.parse(rows[0][column] || '') || 0;
      const start = Math.max(Date.now(), current);
      const until = new Date(start + input.days * 24 * 60 * 60 * 1000).toISOString();
      const patch: Record<string, string | boolean> = { [flag]: true, [column]: until };
      const res = await fetch(rest + 'card_watch_postings?id=eq.' + encodeURIComponent(input.postingId), {
        method: 'PATCH',
        headers: serviceHeaders(env, { Prefer: 'return=minimal' }),
        body: JSON.stringify(patch)
      });
      if (!res.ok) throw new Error('addon');
    }
  };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const env = Deno.env.toObject();
  if (!env.STRIPE_SECRET_KEY || !env.STRIPE_WEBHOOK_SECRET || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return json({ error: 'not_configured' }, 503);
  }
  const raw = await req.text();
  let event;
  try {
    event = await verifyStripeSignature(raw, req.headers.get('stripe-signature'), env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    return json({ error: 'bad_signature' }, 400);
  }
  try {
    return json(await applyStripeEvent(event, db(env)));
  } catch (err) {
    return json({ error: 'apply_failed' }, 500);
  }
});
