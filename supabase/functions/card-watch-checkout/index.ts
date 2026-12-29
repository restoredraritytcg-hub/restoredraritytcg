// Creates a Stripe Checkout session. Does not change membership status.
// confirmed by Scott Dec 17, 2026. Switched off until the env vars exist.
import {
  addonAmountCents,
  addonSessionBody,
  checkoutConfigured,
  encodeStripeForm,
  integrationId,
  membershipConsentOk,
  membershipSessionBody,
  MEMBERSHIP_DISCLOSURE,
  STRIPE_API_VERSION,
  TERMS_VERSION
} from '../_shared/card-watch-stripe.mjs';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

async function stripeUser(env: Record<string, string>, authorization: string) {
  const res = await fetch(env.SUPABASE_URL + '/auth/v1/user', {
    headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: authorization }
  });
  if (!res.ok) return null;
  const body = await res.json();
  return body && body.id ? body : null;
}

async function priceRows(env: Record<string, string>) {
  const res = await fetch(env.SUPABASE_URL + '/rest/v1/card_watch_addon_prices?select=code,days,price', {
    headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + env.SUPABASE_ANON_KEY }
  });
  if (!res.ok) throw new Error('prices');
  return res.json();
}

async function ownsPosting(env: Record<string, string>, authorization: string, postingId: string, userId: string) {
  const res = await fetch(
    env.SUPABASE_URL + '/rest/v1/card_watch_postings?id=eq.' + encodeURIComponent(postingId) + '&select=id,user_id',
    { headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: authorization } }
  );
  if (!res.ok) return false;
  const rows = await res.json();
  return Array.isArray(rows) && rows[0] && rows[0].user_id === userId;
}

async function createSession(env: Record<string, string>, body: Record<string, unknown>) {
  const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + env.STRIPE_SECRET_KEY,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Stripe-Version': STRIPE_API_VERSION
    },
    body: encodeStripeForm(body)
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((payload && payload.error && payload.error.message) || 'stripe');
  return payload;
}

Deno.serve(async (req) => {
  const env = Deno.env.toObject();
  if (!checkoutConfigured(env) || !env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
    return json({ error: 'not_configured' }, 503);
  }
  if (req.method === 'GET') return json({ configured: true });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const authorization = req.headers.get('Authorization') || '';
  const user = await stripeUser(env, authorization);
  if (!user) return json({ error: 'sign_in' }, 401);
  const input = await req.json().catch(() => ({}));
  try {
    let sessionBody;
    if (input.kind === 'membership') {
      if (!membershipConsentOk(input) || !env.SUPABASE_SERVICE_ROLE_KEY) {
        return json({ error: input && input.consent === true ? 'not_configured' : 'consent' }, input && input.consent === true ? 503 : 400);
      }
      const saved = await fetch(env.SUPABASE_URL + '/rest/v1/card_watch_consents', {
        method: 'POST',
        headers: {
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal'
        },
        body: JSON.stringify({
          user_id: user.id,
          consent_type: 'membership',
          terms_version: TERMS_VERSION,
          disclosure: MEMBERSHIP_DISCLOSURE,
          ip: req.headers.get('x-forwarded-for') || req.headers.get('cf-connecting-ip') || '',
          user_agent: req.headers.get('user-agent') || ''
        })
      });
      if (!saved.ok) return json({ error: 'consent' }, 502);
      sessionBody = membershipSessionBody({
        env,
        userId: user.id,
        priceId: env.STRIPE_PRICE_MEMBERSHIP,
        integrationId: integrationId()
      });
    } else if (input.kind === 'addon' && (input.addon === 'priority' || input.addon === 'nationwide')) {
      if (!input.posting_id || !(await ownsPosting(env, authorization, input.posting_id, user.id))) {
        return json({ error: 'posting' }, 400);
      }
      const amountCents = addonAmountCents(await priceRows(env), input.days);
      sessionBody = addonSessionBody({
        env,
        userId: user.id,
        postingId: input.posting_id,
        addon: input.addon,
        days: Math.floor(Number(input.days)),
        amountCents,
        integrationId: integrationId()
      });
    } else {
      return json({ error: 'kind' }, 400);
    }
    const session = await createSession(env, sessionBody);
    return json({ url: session.url });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'stripe' }, 502);
  }
});
