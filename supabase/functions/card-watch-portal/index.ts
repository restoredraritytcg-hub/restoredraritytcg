// Stripe Customer Portal session. Does not change membership status.
// confirmed by Scott Dec 17, 2026. Returns 503 until the Stripe env vars exist.
import { checkoutConfigured, encodeStripeForm, portalSessionBody, STRIPE_API_VERSION } from '../_shared/card-watch-stripe.mjs';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const env = Deno.env.toObject();
  if (!checkoutConfigured(env) || !env.SUPABASE_URL || !env.SUPABASE_ANON_KEY || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return json({ error: 'not_configured' }, 503);
  }
  const authorization = req.headers.get('Authorization') || '';
  const who = await fetch(env.SUPABASE_URL + '/auth/v1/user', {
    headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: authorization }
  });
  if (!who.ok) return json({ error: 'sign_in' }, 401);
  const user = await who.json();
  if (!user || !user.id) return json({ error: 'sign_in' }, 401);
  const memberRes = await fetch(
    env.SUPABASE_URL + '/rest/v1/card_watch_members?user_id=eq.' + encodeURIComponent(user.id) + '&select=stripe_customer_id',
    { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY } }
  );
  if (!memberRes.ok) return json({ error: 'member' }, 502);
  const members = await memberRes.json();
  const customer = members && members[0] && members[0].stripe_customer_id;
  if (!customer) return json({ error: 'no_membership' }, 400);
  const sessionRes = await fetch('https://api.stripe.com/v1/billing_portal/sessions', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + env.STRIPE_SECRET_KEY,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Stripe-Version': STRIPE_API_VERSION
    },
    body: encodeStripeForm(portalSessionBody(customer, env))
  });
  const session = await sessionRes.json().catch(() => ({}));
  if (!sessionRes.ok) return json({ error: 'stripe' }, 502);
  return json({ url: session.url });
});
