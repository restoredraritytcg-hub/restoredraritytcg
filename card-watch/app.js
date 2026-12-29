/* Card Watch page. Talks to Supabase with fetch(), the same way the public
   site already does. The publishable key comes from portal/config.js.
   Accounts, profiles, and posts are stored there once the migration is applied.
   There is no payment charge and no invented listings. */
(function () {
  const PUB = window.RRCardWatchPublic;
  const CFG = window.RR_CONFIG || {};
  const root = document.getElementById('cw-app');
  if (!root || !PUB) return;

  const SESSION_KEY = 'rr-card-watch-session';
  const DRAFT_KEY = 'rr-card-watch-draft';
  const PRICE = '$4.99';
  const PERIOD = 'per month, billed monthly';
  // Customer pages do not show internal notes.
  // confirmed by Scott Dec 17, 2026: alerts are included, registration is immediate,
  // posts wait for review, each referral earns 5%, and there is no discount cap.
  // Priority posts and nationwide promotion share one price list. confirmed by Scott Dec 17, 2026.
  // Payments use Stripe and stay off until STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET,
  // and STRIPE_PRICE_MEMBERSHIP are set. Membership status comes from the webhook.
  let checkoutReady = false;
  const ADDON_FALLBACK = {
    perDay: 1.25,
    packages: [{ days: 5, price: 4.99 }, { days: 15, price: 13.99 }, { days: 30, price: 25.99 }]
  };
  let addonPrices = ADDON_FALLBACK;
  const MEMBERSHIP = 'A registration membership helps continue and widen the search. That support goes to additional development, search accuracy, and computing power, so the search can reach a broader audience.';
  const ready = !!(CFG.supabaseUrl && CFG.supabaseAnonKey && !/YOUR-/.test(String(CFG.supabaseUrl) + String(CFG.supabaseAnonKey)));

  const reg = { step: 'details', kind: 'shop', name: '', email: '', password: '', zip: '', city: '', referral: '', error: '', busy: false };
  const sign = { email: '', password: '', error: '', busy: false };
  let session = readSession();

  function base() { return String(CFG.supabaseUrl || '').replace(/\/$/, ''); }

  function headers(token, extra) {
    return Object.assign({
      apikey: CFG.supabaseAnonKey,
      Authorization: 'Bearer ' + (token || CFG.supabaseAnonKey),
      'Content-Type': 'application/json'
    }, extra || {});
  }

  function readSession() {
    try {
      const saved = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
      if (!saved || !saved.access_token || !saved.user || !saved.user.id) return null;
      return saved;
    } catch (e) {
      return null;
    }
  }

  function writeSession(next) {
    session = next;
    if (!next) localStorage.removeItem(SESSION_KEY);
    else localStorage.setItem(SESSION_KEY, JSON.stringify(next));
  }

  function readDraft() {
    try { return JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null'); }
    catch (e) { return null; }
  }

  async function refreshIfNeeded() {
    if (!session || !session.refresh_token) return;
    const expires = Number(session.expires_at || 0);
    if (expires && expires * 1000 - Date.now() > 60000) return;
    const response = await fetch(base() + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: headers(null),
      body: JSON.stringify({ refresh_token: session.refresh_token })
    });
    const body = await response.json().catch(function () { return null; });
    if (!response.ok || !body || !body.access_token) {
      writeSession(null);
      return;
    }
    writeSession(sessionFromAuth(body, session.user.email));
  }

  function sessionFromAuth(body, email) {
    const user = body.user || {};
    return {
      access_token: body.access_token,
      refresh_token: body.refresh_token,
      expires_at: Math.floor(Date.now() / 1000) + Number(body.expires_in || 3600),
      user: { id: user.id, email: user.email || email || '' }
    };
  }

  async function request(path, options) {
    if (!ready) throw new Error('Card Watch is not connected yet.');
    await refreshIfNeeded();
    const token = options && options.auth ? (session && session.access_token) : null;
    const response = await fetch(base() + path, {
      method: (options && options.method) || 'GET',
      headers: headers(token, options && options.headers),
      body: options && options.body ? JSON.stringify(options.body) : undefined
    });
    const body = await response.json().catch(function () { return null; });
    if (!response.ok) {
      const message = (body && (body.message || body.msg || body.error_description)) || ('The server answered ' + response.status);
      const error = new Error(message);
      error.status = response.status;
      throw error;
    }
    return body;
  }

  function route() {
    const raw = (location.hash || '#/').replace(/^#/, '') || '/';
    const bits = raw.split('?');
    const parts = bits[0].split('/').filter(Boolean);
    return { parts: parts, params: new URLSearchParams(bits[1] || ''), path: '/' + parts.join('/') };
  }

  function shell(current, inner) {
    const items = [
      ['browse', '#/browse', 'Your region'],
      ['post', '#/post', 'Post a card'],
      ['alerts', '#/alerts', 'Alerts'],
      ['profile', '#/profile', 'Members'],
      ['review', '#/review', 'Review']
    ];
    const links = items.map(function (item) {
      const on = current === item[0] ? ' aria-current="page"' : '';
      return '<a href="' + item[1] + '"' + on + '>' + item[2] + '</a>';
    }).join('');
    const account = session
      ? '<button type="button" class="btn btn-outline" id="cw-signout">Sign out</button>'
      : '<a href="#/signin">Sign in</a><a class="btn btn-primary" href="#/register">Register</a>';
    return '<p class="cw-sponsor"><a href="/card-watch/"><img class="cw-mark" src="/card-watch/card-watch-logo.png?v=20261217g" alt="Card Watch — Restored Rarity TCG" width="44" height="44"></a> Run and sponsored by <a href="/">Restored Rarity TCG</a></p>' +
      '<p class="cw-banner"><strong>Listings are posted by users and are not verified.</strong> Restored Rarity does not investigate reports or confirm ownership or theft, and does not promise that any card will be found or recovered. Card Watch is not law enforcement. If a card was stolen, report it to your local police. <a href="/card-watch/disclaimer/">Full disclaimer</a></p>' +
      '<div class="cw-bar"><nav class="cw-subnav" aria-label="Card Watch">' + links + '</nav><div class="cw-account">' + account + '</div></div>' +
      inner;
  }

  function paint(html) {
    root.innerHTML = html;
    if (checkoutReady) enableCheckout();
    const params = new URLSearchParams(location.search);
    if (params.get('checkout') === 'return' && !document.getElementById('cw-paid-note')) {
      const note = document.createElement('p');
      note.id = 'cw-paid-note';
      note.textContent = 'If you just paid, your membership or add-on updates when the payment is confirmed. Refresh this page in a moment.';
      root.insertBefore(note, root.firstChild);
    }
  }

  function enableCheckout() {
    const box = document.getElementById('cw-consent');
    root.querySelectorAll('[data-buy]').forEach(function (btn) {
      if (btn.getAttribute('data-buy') === 'membership') {
        btn.disabled = !(checkoutReady && box && box.checked);
        btn.textContent = checkoutReady ? 'Continue to payment' : 'Coming soon';
        return;
      }
      if (checkoutReady) {
        btn.disabled = false;
        btn.textContent = 'Buy';
      }
    });
  }

  function consentBlock() {
    return '<section class="cw-block" id="cw-consent-block">' +
      '<h2>Before you pay</h2>' +
      '<p><strong>Card Watch membership: $4.99 per month, billed monthly.</strong> Your membership renews automatically every month at $4.99 (plus any applicable tax) until you cancel. You can cancel anytime online in your account under [Membership → Cancel], or by emailing [contact email]. If you cancel, your membership stays active until the end of the month you already paid for, and you won\'t be charged again. [Refund choice: see below.] By checking the box, you agree to these automatic renewal terms and to the Card Watch Terms.</p>' +
      '<p><label><input type="checkbox" id="cw-consent"> I agree that my Card Watch membership costs $4.99 per month and <strong>renews automatically each month until I cancel</strong>, and I agree to the <a href="/card-watch/terms/">Card Watch Terms</a> and <a href="/card-watch/membership/">Membership and Add-On Terms</a>.</label></p>' +
      '<p><a href="/card-watch/privacy/">Card Watch Privacy Notice</a></p>' +
      '<div class="cw-actions"><button type="button" class="btn btn-primary" data-buy="membership" disabled>Coming soon</button>' +
      '<button type="button" class="btn btn-outline" id="cw-portal">Manage or cancel membership</button></div>' +
      '<p id="pay-note" class="cw-error" role="alert" hidden></p>' +
      '</section>';
  }

  function money(amount) {
    const cents = Math.round(Number(amount) * 100);
    return '$' + (cents / 100).toFixed(2);
  }

  function addonPicker(id, title, postingId) {
    const packages = addonPrices.packages.map(function (pkg) {
      return '<label class="delivery-option"><input type="radio" name="' + id + '-plan" value="' + pkg.days + '"><span>' +
        pkg.days + ' days, ' + money(pkg.price) + '</span></label>';
    }).join('');
    return '<fieldset class="cw-addon" data-addon="' + id + '">' +
      '<legend>' + title + '</legend>' +
      '<div class="cw-choice">' +
      '<label class="delivery-option"><input type="radio" name="' + id + '-plan" value="per_day" checked><span>Day to day, ' + money(addonPrices.perDay) + ' per day</span></label>' +
      packages +
      '</div>' +
      '<div class="field cw-days"><label for="' + id + '-days">Number of days</label>' +
      '<input id="' + id + '-days" data-days type="number" min="1" max="365" value="1" inputmode="numeric"></div>' +
      '<p>Total <strong class="cw-total" data-total>' + money(addonPrices.perDay) + '</strong></p>' +
      '<button type="button" class="btn btn-outline" data-buy="' + id + '"' +
      (postingId ? ' data-posting="' + PUB.esc(postingId) + '"' : '') + ' disabled>Coming soon</button>' +
      '</fieldset>';
  }

  function pricingHtml() {
    return '<section class="cw-block" id="cw-pricing">' +
      '<h2>Membership and add-ons</h2>' +
      '<section class="cw-price"><p class="cw-kicker">Membership</p><strong>' + PRICE + '</strong>' +
      '<p>' + PERIOD + '. Alerts are included. There is no separate alerts fee.</p></section>' +
      '<p>Nothing is charged on this page until payment is available. Priority placement and nationwide promotion use the same prices.</p>' +
      '<p id="buy-note" class="cw-error" role="alert" hidden></p>' +
      addonPicker('priority', 'Priority placement') +
      addonPicker('nationwide', 'Nationwide promotion') +
      '</section>';
  }

  function updateAddon(picker) {
    const chosen = picker.querySelector('input[type="radio"]:checked');
    const plan = chosen ? chosen.value : 'per_day';
    const daysWrap = picker.querySelector('.cw-days');
    const daysInput = picker.querySelector('[data-days]');
    const totalEl = picker.querySelector('[data-total]');
    let total = 0;
    if (plan === 'per_day') {
      if (daysWrap) daysWrap.hidden = false;
      const days = Math.min(365, Math.max(1, parseInt(daysInput && daysInput.value, 10) || 1));
      total = Math.round(days * addonPrices.perDay * 100) / 100;
    } else {
      if (daysWrap) daysWrap.hidden = true;
      const pkg = addonPrices.packages.filter(function (item) { return String(item.days) === plan; })[0];
      total = pkg ? Number(pkg.price) : 0;
    }
    if (totalEl) totalEl.textContent = money(total);
  }

  function refreshAddons() {
    root.querySelectorAll('[data-addon]').forEach(updateAddon);
  }

  function radiusField() {
    return '<div class="field">' +
      '<label for="cw-radius">Radius</label>' +
      '<select id="cw-radius" disabled>' +
      '<option>25 miles</option><option>50 miles</option><option>100 miles</option><option>200 miles</option>' +
      '</select>' +
      '<p class="hint">Region search uses the first three digits of the ZIP.</p>' +
      '</div>';
  }

  function scopeFields(scope) {
    const options = [
      ['zip', 'This ZIP'],
      ['zip3', 'This region'],
      ['nationwide', 'Nationwide']
    ];
    return '<fieldset class="field cw-wide"><legend>Where to look</legend><div class="cw-choice">' +
      options.map(function (item) {
        const on = scope === item[0] ? ' checked' : '';
        return '<label class="delivery-option"><input type="radio" name="scope" value="' + item[0] + '"' + on + '><span>' + item[1] + '</span></label>';
      }).join('') +
      '</div></fieldset>';
  }

  function formFields(form) {
    const options = [['all', 'All cards'], ['slab', 'Slabs'], ['raw', 'Raw cards']];
    return '<fieldset class="field cw-wide"><legend>Card form</legend><div class="cw-choice">' +
      options.map(function (item) {
        const on = form === item[0] ? ' checked' : '';
        return '<label class="delivery-option"><input type="radio" name="form" value="' + item[0] + '"' + on + '><span>' + item[1] + '</span></label>';
      }).join('') +
      '</div></fieldset>';
  }

  function listHtml(rows, emptyText) {
    if (!rows.length) return '<div class="cw-empty" role="status"><p>' + emptyText + '</p></div>';
    return '<div class="cw-list" id="public-list">' + rows.map(PUB.listingHtml).join('') + '</div>';
  }

  function loadError(error) {
    const missing = error && (error.status === 404 || /card_watch|schema cache|could not find the function|PGRST/i.test(error.message || ''));
    const extra = missing ? ' If Card Watch was just added, its database update has not been applied yet.' : '';
    return '<div class="cw-empty" role="status"><p>The list could not be loaded.' + extra + '</p></div>';
  }

  async function render() {
    const here = route();
    const name = here.parts[0] || 'home';
    if (name === 'home') return renderHome();
    if (name === 'browse') return renderBrowse(here.params);
    if (name === 'register') return renderRegister();
    if (name === 'signin') return renderSignIn();
    if (name === 'post') return renderPost();
    if (name === 'alerts') return renderAlerts();
    if (name === 'profile') return renderProfile();
    if (name === 'review') return renderReview();
    if (name === 'report') return renderReport(here.params.get('id'));
    if (name === 'posting') return renderPosting(here.parts[1]);
    if (name === 'legal') return renderLegal();
    paint(shell('', '<h1>That page is not part of Card Watch</h1><p class="cw-lede"><a href="#/">Back to Card Watch</a></p>'));
  }

  function homeHtml() {
    return shell('home',
      '<div class="cw-hero">' +
        '<div class="cw-mascot">' +
          '<img src="/card-watch/card-watch-logo.png?v=20261217g" alt="Card Watch — Restored Rarity TCG" width="400" height="400">' +
        '</div>' +
        '<div>' +
          '<p class="cw-kicker">Browse free</p>' +
          '<h1>Card Watch</h1>' +
          '<p class="cw-lede">Anyone can look through card postings. Shops and individuals register to post. Card Watch is run and sponsored by Restored Rarity TCG.</p>' +
          '<ul class="cw-points">' +
            '<li><strong>Browsing stays free.</strong> Search by ZIP and region, or nationwide, with no account.</li>' +
            '<li><strong>' + PRICE + '</strong> ' + PERIOD + ' to register a shop or an individual. Alerts are included. There is no separate alerts fee.</li>' +
            '<li class="cw-highlight"><a href="#/browse?scope=nationwide&amp;form=slab">Check slab postings</a> Graded slabs and raw cards can both be posted.</li>' +
            '<li><a href="#/browse?scope=nationwide">Search nationwide</a> The public list shows the card, the city and ZIP, and the date.</li>' +
          '</ul>' +
          '<p>' + MEMBERSHIP + '</p>' +
          '<div class="cw-actions">' +
            (session ? '<a class="btn btn-primary" href="#/post">Post a card</a>' : '<a class="btn btn-primary" href="#/register">Register · ' + PRICE + '</a>') +
            '<a class="btn btn-outline" href="#/browse">Browse free</a>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<form class="cw-panel" id="home-search">' +
        '<h2>See postings near a ZIP</h2>' +
        '<div class="cw-filters">' +
          '<div class="field"><label for="home-zip">ZIP code</label><input id="home-zip" name="zip" inputmode="numeric" autocomplete="postal-code" maxlength="5"></div>' +
          radiusField() +
          scopeFields('zip') +
        '</div>' +
        '<div class="cw-actions"><button class="btn btn-primary" type="submit">Show the list</button><a class="btn btn-outline" href="#/browse?scope=nationwide">Nationwide</a></div>' +
        '<p>A street address is not collected. The list shows a city and a ZIP.</p>' +
      '</form>' +
      pricingHtml() +
      '<section class="cw-block">' +
        '<h2>How a shop or a person uses it</h2>' +
        '<ol class="cw-steps">' +
          '<li class="cw-step"><b>1</b><div><h3>Register</h3><p>A shop or an individual. The price is ' + PRICE + ' ' + PERIOD + '. No phone number and no street address.</p></div></li>' +
          '<li class="cw-step"><b>2</b><div><h3>Post a card</h3><p>Post one card, raw or in a slab. A new post stays hidden until it is approved. Priority placement and nationwide promotion are optional add-ons.</p></div></li>' +
          '<li class="cw-step"><b>3</b><div><h3>Your region sees the list</h3><p>People nearby can filter the list with no account. Browsing stays free.</p></div></li>' +
        '</ol>' +
      '</section>' +
      '<section class="cw-block" id="cw-recent"><h2>Latest postings</h2><p class="cw-loading">Loading the list…</p></section>' +
      perkHtml(true) +
      legalHtml()
    );
  }

  function perkHtml(compact) {
    return '<section class="cw-price" id="member-perk">' +
      '<p class="cw-kicker">Member perk</p>' +
      '<h2>10% off Restored Rarity services</h2>' +
      '<p>Registered members receive 10% off Restored Rarity services. Browsing Card Watch stays free.</p>' +
      '<p>Enter the member code on the Restored Rarity submission form. It is checked there. The 10% member discount does not stack with a referral-code discount. Referral credits are added on top.</p>' +
      '<div class="cw-actions"><a class="btn btn-outline" href="/#pricing">Restored Rarity services</a>' +
      (compact ? '<a class="btn btn-outline" href="#/profile">Open the member panel</a>' : '') +
      '</div></section>';
  }

  function legalHtml() {
    return '<section class="cw-legal" id="legal">' +
      '<h2>Terms, disclaimer, and privacy</h2>' +
      '<p><a href="/card-watch/terms/">Card Watch Terms</a> · <a href="/card-watch/disclaimer/">Disclaimer</a> · <a href="/card-watch/privacy/">Privacy</a> · <a href="/card-watch/membership/">Membership and add-ons</a> · <a href="/card-watch/disputes/">Disputes</a> · <a href="/card-watch/referrals/">Referral credits</a></p>' +
      '</section>';
  }

  async function renderHome() {
    paint(homeHtml());
    refreshAddons();
    const slot = document.getElementById('cw-recent');
    try {
      const rows = await request('/rest/v1/rpc/card_watch_browse', {
        method: 'POST',
        body: { p_scope: 'nationwide', p_zip: null, p_form: 'all', p_query: null, p_id: null }
      });
      const list = Array.isArray(rows) ? rows.slice(0, 4) : [];
      slot.innerHTML = '<h2>Latest postings</h2>' + listHtml(list, 'No postings yet. When a shop or a member posts a card, it will show here as the card, the city and ZIP, and the date.');
    } catch (error) {
      slot.innerHTML = '<h2>Latest postings</h2>' + loadError(error);
    }
  }

  function headingFor(params) {
    const scope = params.get('scope') === 'nationwide' ? 'nationwide' : params.get('scope') === 'zip3' ? 'zip3' : 'zip';
    const slab = params.get('form') === 'slab';
    if (scope === 'nationwide') return slab ? 'Slab postings nationwide' : 'Card postings nationwide';
    if (scope === 'zip3') return slab ? 'Slab postings in this region' : 'Card postings in this region';
    return slab ? 'Slab postings for this ZIP' : 'Card postings for this ZIP';
  }

  async function renderBrowse(params) {
    const scope = params.get('scope') === 'nationwide' ? 'nationwide' : params.get('scope') === 'zip3' ? 'zip3' : 'zip';
    const form = params.get('form') === 'slab' || params.get('form') === 'raw' ? params.get('form') : 'all';
    const zip = PUB.digits(params.get('zip'));
    const query = params.get('q') || '';
    const untouched = !params.has('scope') && !params.has('zip') && !params.has('form') && !params.has('q');
    paint(shell('browse',
      '<p class="cw-kicker">' + (untouched ? 'Browse free' : scope === 'nationwide' ? 'Nationwide' : scope === 'zip3' ? 'Region' : 'ZIP') + '</p>' +
      '<h1>' + (untouched ? 'Your region' : headingFor(params)) + '</h1>' +
      '<p class="cw-lede">Public rows show the card, the city and ZIP, and the date.</p>' +
      browseForm({ scope: scope, form: form, zip: zip, query: query }) +
      '<div id="browse-results"><p class="cw-loading">Loading the list…</p></div>'
    ));
    const slot = document.getElementById('browse-results');
    const asked = params.has('scope') || params.has('zip') || params.has('form') || params.has('q');
    if (!asked) {
      slot.innerHTML = '<div class="cw-empty" role="status"><p>Enter a ZIP to see postings in that area, or switch to nationwide.</p></div>';
      return;
    }
    const body = PUB.browseBody({ scope: scope, zip: zip, form: form, query: query });
    if (body.error) {
      slot.innerHTML = '<div class="cw-empty" role="status"><p>' + PUB.esc(body.error) + ' Or switch to nationwide.</p></div>';
      return;
    }
    if (scope !== 'nationwide' && !params.get('zip') && !params.get('scope')) {
      slot.innerHTML = '<div class="cw-empty" role="status"><p>Enter a ZIP to see postings in that area, or switch to nationwide.</p></div>';
      return;
    }
    try {
      const rows = await request('/rest/v1/rpc/card_watch_browse', { method: 'POST', body: body });
      const list = Array.isArray(rows) ? rows : [];
      const noun = list.length === 1 ? 'posting' : 'postings';
      slot.innerHTML = '<p><strong>' + list.length + ' ' + noun + '</strong></p>' +
        listHtml(list, 'No postings in this search yet.');
    } catch (error) {
      slot.innerHTML = loadError(error);
    }
  }

  function browseForm(values) {
    return '<form class="cw-panel" id="browse-search">' +
      '<div class="cw-filters">' +
      '<div class="field"><label for="browse-zip">ZIP code</label><input id="browse-zip" name="zip" inputmode="numeric" autocomplete="postal-code" maxlength="5" value="' + PUB.esc(values.zip) + '"></div>' +
      '<div class="field"><label for="browse-q">Card</label><input id="browse-q" name="q" value="' + PUB.esc(values.query) + '" maxlength="80"></div>' +
      radiusField() +
      scopeFields(values.scope) +
      formFields(values.form) +
      '</div>' +
      '<div class="cw-actions"><button class="btn btn-primary" type="submit">Show the list</button></div>' +
      '<p>A region is the first three digits of the ZIP.</p>' +
      '</form>';
  }

  function renderRegister() {
    if (session) {
      paint(shell('profile', '<h1>You are signed in</h1><p class="cw-lede"><a href="#/profile">Go to your profile</a></p>'));
      return;
    }
    const price = '<section class="cw-price" id="register-price"><p class="cw-kicker">Price</p><strong>' + PRICE + '</strong><p>' + PERIOD + ' for a shop or an individual. Alerts are included. There is no separate alerts fee.</p><p>' + MEMBERSHIP + '</p></section>';
    if (reg.step === 'review') {
      paint(shell('', price +
        '<section class="cw-panel" id="register-review">' +
        '<p class="cw-kicker">Registration</p><h1>Review ' + PRICE + '</h1>' +
        '<dl class="cw-facts">' +
        '<div><dt>Account</dt><dd>' + (reg.kind === 'shop' ? 'Shop' : 'Individual') + '</dd></div>' +
        '<div><dt>Name</dt><dd>' + PUB.esc(reg.name) + '</dd></div>' +
        '<div><dt>Email</dt><dd>' + PUB.esc(reg.email) + '</dd></div>' +
        '<div><dt>Region</dt><dd>' + PUB.esc(reg.city) + ' · ' + PUB.esc(reg.zip) + '</dd></div>' +
        '<div><dt>Price</dt><dd>' + PRICE + ' ' + PERIOD + '</dd></div>' +
        '<div><dt>Billing</dt><dd>Billed monthly</dd></div>' +
        (reg.referral ? '<div><dt>Referral code</dt><dd>' + PUB.esc(reg.referral) + '</dd></div>' : '') +
        '</dl>' +
        '<aside class="cw-pay" id="pay-placeholder"><p class="cw-kicker">Payment</p><p>Nothing is charged here. The account is saved as pending payment.</p></aside>' +
        (reg.error ? '<p class="cw-error" role="alert">' + PUB.esc(reg.error) + '</p>' : '') +
        '<div class="cw-actions"><button class="btn btn-primary" type="button" id="cw-create"' + (reg.busy ? ' disabled' : '') + '>Create account</button><button class="btn btn-outline" type="button" id="cw-back">Back</button></div>' +
        '<p>Your account is created right away. A new post stays hidden until it is approved.</p>' +
        '<p><a href="/card-watch/terms/">Card Watch Terms</a> · <a href="/card-watch/privacy/">Privacy</a> · <a href="/card-watch/membership/">Membership and add-ons</a></p>' +
        '</section>'));
      return;
    }
    paint(shell('', price +
      '<form class="cw-panel" id="register-form">' +
      '<p class="cw-kicker">Registration</p><h1>Register a shop or an individual</h1>' +
      '<p class="cw-lede">Browsing stays free. Registration is for posting cards and setting up a profile.</p>' +
      '<fieldset class="field"><legend>Who is registering?</legend><div class="cw-choice">' +
      kindChoice('shop', 'Shop') + kindChoice('individual', 'Individual') +
      '</div><p>A shop posts for the business. An individual posts their own card. No phone number and no street address.</p></fieldset>' +
      field('Name', 'reg-name', 'text', reg.name, reg.kind === 'shop' ? 'organization' : 'name') +
      field('Email', 'reg-email', 'email', reg.email, 'email') +
      '<p>The email is the sign-in. It is not shown on a public posting.</p>' +
      field('Password', 'reg-password', 'password', '', 'new-password') +
      '<div class="row2">' +
      field('City', 'reg-city', 'text', reg.city, 'address-level2') +
      field('ZIP code', 'reg-zip', 'text', reg.zip, 'postal-code') +
      '</div>' +
      '<p>We use the city and ZIP as your region. A street address is not collected.</p>' +
      '<div class="field"><label for="reg-referral">Referral code <span class="hint-inline">(optional)</span></label><input id="reg-referral" maxlength="20" autocomplete="off" value="' + PUB.esc(reg.referral) + '"><p>A friend\'s Card Watch referral code. Each successful referral earns them 5% credit.</p></div>' +
      (reg.error ? '<p class="cw-error" role="alert">' + PUB.esc(reg.error) + '</p>' : '') +
      '<div class="cw-actions"><button class="btn btn-primary" type="submit">Review registration</button></div>' +
      '<p>Next is not a checkout. Already registered? <a href="#/signin">Sign in</a></p>' +
      '<p><a href="/card-watch/terms/">Card Watch Terms</a> · <a href="/card-watch/privacy/">Privacy</a> · <a href="/card-watch/membership/">Membership and add-ons</a> · <a href="/card-watch/referrals/">Referral credits</a></p>' +
      '</form>' + legalHtml()));
  }

  function kindChoice(value, label) {
    const on = reg.kind === value ? ' checked' : '';
    return '<label class="delivery-option"><input type="radio" name="kind" value="' + value + '"' + on + '><span>' + label + '</span></label>';
  }

  function field(label, id, type, value, auto, optional) {
    const mode = id.indexOf('zip') >= 0 ? ' inputmode="numeric" maxlength="5"' : '';
    const required = optional ? '' : ' required';
    return '<div class="field"><label for="' + id + '">' + label + '</label><input id="' + id + '" name="' + id + '" type="' + type + '" value="' + PUB.esc(value) + '" autocomplete="' + auto + '"' + mode + required + '></div>';
  }

  function renderSignIn() {
    paint(shell('',
      '<form class="cw-panel" id="signin-form">' +
      '<p class="cw-kicker">Sign in</p><h1>Welcome back</h1>' +
      '<p class="cw-lede">Use the email and password from registration.</p>' +
      field('Email', 'sign-email', 'email', sign.email, 'email') +
      field('Password', 'sign-password', 'password', '', 'current-password') +
      (sign.error ? '<p class="cw-error" role="alert">' + PUB.esc(sign.error) + '</p>' : '') +
      '<div class="cw-actions"><button class="btn btn-primary" type="submit"' + (sign.busy ? ' disabled' : '') + '>Sign in</button></div>' +
      '<p>Need an account? <a href="#/register">Register</a></p>' +
      '</form>'));
  }

  async function renderPost() {
    if (!session) {
      paint(shell('post', '<h1>Post a card</h1><p class="cw-lede">Sign in to post. <a href="#/signin">Sign in</a> or <a href="#/register">register</a>.</p><p>A new post stays hidden until it is approved.</p>'));
      return;
    }
    let city = '';
    let zip = '';
    try {
      const account = await loadAccount();
      if (account.member) {
        city = account.member.city || '';
        zip = account.member.zip || '';
      }
    } catch (e) { /* the form still opens */ }
    paint(shell('post',
      '<form class="cw-panel" id="post-form">' +
      '<p class="cw-kicker">Post</p><h1>Post a card</h1>' +
      '<p class="cw-lede">The public list keeps the card, the city and ZIP, and the date. A cert number stays on your account.</p>' +
      '<p>Do not name, identify, or accuse any person, seller, shop, or business.</p>' +
      '<p>A new post stays hidden until it is approved. A post is not shown publicly while membership payment is pending.</p>' +
      field('Card name', 'post-name', 'text', '', 'off') +
      '<div class="row2">' + field('Set', 'post-set', 'text', '', 'off', true) + field('Number', 'post-number', 'text', '', 'off', true) + '</div>' +
      '<fieldset class="field"><legend>Form</legend><div class="cw-choice">' +
      '<label class="delivery-option"><input type="radio" name="post-form" value="raw" checked><span>Raw</span></label>' +
      '<label class="delivery-option"><input type="radio" name="post-form" value="slab"><span>Slab</span></label>' +
      '</div></fieldset>' +
      '<div class="field"><label for="post-cert">Cert number</label><input id="post-cert" maxlength="40" autocomplete="off"><p>The cert number stays on your account. It is not on the public list.</p></div>' +
      '<div class="row2">' + field('City', 'post-city', 'text', city, 'address-level2') + field('ZIP code', 'post-zip', 'text', zip, 'postal-code') + '</div>' +
      '<section class="cw-price" id="post-addons"><h2>Add-ons</h2><p>Optional. Buy is not connected yet, so nothing on this form is charged.</p>' +
      addonPicker('priority', 'Priority placement') +
      addonPicker('nationwide', 'Nationwide promotion') +
      '</section>' +
      '<p id="post-error" class="cw-error" role="alert" hidden></p>' +
      '<div class="cw-actions"><button class="btn btn-primary" type="submit">Save posting</button></div>' +
      '</form>'));
    refreshAddons();
  }

  async function renderAlerts() {
    if (!session) {
      paint(shell('alerts', '<h1>Alerts</h1><p class="cw-lede"><a href="#/signin">Sign in</a> to keep a notice for a card.</p><p>Alerts are included in the ' + PRICE + ' membership. There is no separate alerts fee.</p>'));
      return;
    }
    paint(shell('alerts', '<h1>Alerts</h1><p class="cw-loading">Loading your notices…</p>'));
    try {
      const watches = await request('/rest/v1/card_watch_alerts?select=id,card_name,set_name,card_number,form,zip,scope,created_at&order=created_at.desc', { auth: true });
      let notices = [];
      try {
        notices = await request('/rest/v1/rpc/card_watch_my_notices', { method: 'POST', auth: true, body: {} });
      } catch (e) {
        notices = null;
      }
      const watchRows = Array.isArray(watches) ? watches : [];
      const noticeHtml = notices == null
        ? loadError({ status: 404, message: 'card_watch_my_notices' })
        : listHtml(notices, 'No matching postings for your notices yet.');
      paint(shell('alerts',
        '<h1>Alerts</h1>' +
        '<p class="cw-lede">A notice stays on this page when a posting matches a card you are watching. Alerts are included in the ' + PRICE + ' membership. There is no separate alerts fee.</p>' +
        '<form class="cw-panel" id="alert-form">' +
        '<h2>Watch a card</h2>' +
        field('Card name', 'alert-name', 'text', '', 'off') +
        '<div class="row2">' + field('Set', 'alert-set', 'text', '', 'off', true) + field('Number', 'alert-number', 'text', '', 'off', true) + '</div>' +
        '<fieldset class="field"><legend>Form</legend><div class="cw-choice">' +
        '<label class="delivery-option"><input type="radio" name="alert-form" value="any" checked><span>Any</span></label>' +
        '<label class="delivery-option"><input type="radio" name="alert-form" value="slab"><span>Slab</span></label>' +
        '<label class="delivery-option"><input type="radio" name="alert-form" value="raw"><span>Raw</span></label>' +
        '</div></fieldset>' +
        field('ZIP code', 'alert-zip', 'text', '', 'postal-code', true) +
        scopeFields('zip') +
        '<p id="alert-error" class="cw-error" role="alert" hidden></p>' +
        '<div class="cw-actions"><button class="btn btn-primary" type="submit">Save notice</button></div>' +
        '</form>' +
        '<section class="cw-block"><h2>Matching postings</h2>' + noticeHtml + '</section>' +
        '<section class="cw-block"><h2>Your watches</h2>' +
        (watchRows.length ? '<ul class="cw-points">' + watchRows.map(function (watch) {
          return '<li><strong>' + PUB.esc(watch.card_name) + '</strong> ' + PUB.esc(watch.scope) +
            (watch.zip ? ' · ' + PUB.esc(watch.zip) : '') +
            ' <button type="button" class="btn btn-outline" data-delete-alert="' + PUB.esc(watch.id) + '">Remove</button></li>';
        }).join('') + '</ul>' : '<div class="cw-empty"><p>You have no card notices yet.</p></div>') +
        '</section>'));
    } catch (error) {
      paint(shell('alerts', '<h1>Alerts</h1>' + loadError(error)));
    }
  }

  async function loadAccount() {
    const id = session.user.id;
    const members = await request('/rest/v1/card_watch_members?user_id=eq.' + id + '&select=id,kind,display_name,city,zip,payment_status,member_discount_code', { auth: true });
    const profiles = await request('/rest/v1/card_watch_profiles?user_id=eq.' + id + '&select=id,logo_path,referral_code,bio', { auth: true });
    const posts = await request('/rest/v1/card_watch_postings?user_id=eq.' + id + '&select=id,card_name,set_name,card_number,form,city,zip,cert_no,priority,nationwide,priority_until,nationwide_until,status,reject_reason,created_at&order=created_at.desc', { auth: true });
    return {
      member: Array.isArray(members) ? members[0] : null,
      profile: Array.isArray(profiles) ? profiles[0] : null,
      posts: Array.isArray(posts) ? posts : []
    };
  }

  function creditsHtml(balance) {
    const amount = balance == null
      ? (session ? 'The balance could not be loaded.' : 'Sign in to see the amount banked on your code.')
      : (balance + '%');
    return '<section class="cw-block" id="cw-credits">' +
      '<h2>Banked referral credits</h2>' +
      '<p>Remaining: <strong id="credit-balance">' + PUB.esc(String(amount)) + '</strong></p>' +
      '<p>Each successful referral earns 5% credit. Credits stack and are added to the 10% member discount on the next order.</p>' +
      '<p>The 10% member discount does not stack with a referral-code discount.</p>' +
      '</section>';
  }

  function reviewState(post) {
    if (post.status === 'approved') return 'Approved';
    if (post.status === 'rejected') return 'Not approved' + (post.reject_reason ? ': ' + post.reject_reason : '');
    return 'Pending review';
  }

  async function renderProfile() {
    if (!session) {
      paint(shell('profile', '<h1>Members</h1><p class="cw-lede"><a href="#/signin">Sign in</a> or <a href="#/register">register</a> to open a profile.</p>' + consentBlock() + creditsHtml(null) + perkHtml(false)));
      return;
    }
    paint(shell('profile', '<h1>Your profile</h1><p class="cw-loading">Loading your profile…</p>'));
    let account;
    try {
      account = await loadAccount();
    } catch (error) {
      paint(shell('profile', '<h1>Your profile</h1>' + loadError(error)));
      return;
    }
    if (!account.member || !account.profile) {
      const draft = readDraft() || {};
      reg.kind = draft.kind === 'individual' ? 'individual' : 'shop';
      paint(shell('profile',
        '<form class="cw-panel" id="finish-form">' +
        '<h1>Finish your profile</h1>' +
        '<p>The account is saved as pending payment. Nothing is charged.</p>' +
        '<p><strong>' + PRICE + '</strong> ' + PERIOD + '</p>' +
        '<fieldset class="field"><legend>Who is registering?</legend><div class="cw-choice">' +
        kindChoice('shop', 'Shop') + kindChoice('individual', 'Individual') +
        '</div></fieldset>' +
        field('Name', 'fin-name', 'text', draft.display_name || draft.name || '', 'name') +
        '<div class="row2">' + field('City', 'fin-city', 'text', draft.city || '', 'address-level2') + field('ZIP code', 'fin-zip', 'text', draft.zip || '', 'postal-code') + '</div>' +
        '<p id="finish-error" class="cw-error" role="alert" hidden></p>' +
        '<div class="cw-actions"><button class="btn btn-primary" type="submit">Save pending profile</button></div>' +
        '</form>'));
      return;
    }
    const member = account.member;
    const profile = account.profile;
    const posts = account.posts.map(function (post) {
      const shown = Object.assign({}, post, { posted_on: centralDate(post.created_at) });
      const privateLines = [];
      privateLines.push(reviewState(post));
      if (post.cert_no) privateLines.push('Cert number, only on your account: ' + post.cert_no);
      if (post.priority_until) privateLines.push('Priority through ' + centralDate(post.priority_until));
      if (post.nationwide_until) privateLines.push('Nationwide promotion through ' + centralDate(post.nationwide_until));
      return '<div class="cw-own">' + PUB.listingHtml(shown) +
        '<div class="cw-private">' + privateLines.map(function (line) { return '<p>' + PUB.esc(line) + '</p>'; }).join('') +
        '<div class="cw-addon"><p>Priority and nationwide use the same prices.</p>' +
        '<label>Days <input data-days type="number" min="1" max="365" value="5"></label>' +
        '<button type="button" class="btn btn-outline" data-buy="priority" data-posting="' + PUB.esc(post.id) + '" disabled>Coming soon</button> ' +
        '<button type="button" class="btn btn-outline" data-buy="nationwide" data-posting="' + PUB.esc(post.id) + '" disabled>Coming soon</button></div>' +
        '<button type="button" class="btn btn-outline" data-delete-post="' + PUB.esc(post.id) + '">Delete this posting</button></div></div>';
    }).join('');
    let creditBalance = '0';
    try {
      const credits = await request('/rest/v1/rpc/card_watch_my_credits', { method: 'POST', auth: true, body: {} });
      if (credits && credits.remaining_pct != null) creditBalance = String(credits.remaining_pct);
    } catch (e) { creditBalance = null; }
    paint(shell('profile',
      '<p class="cw-kicker">Members</p><h1>' + PUB.esc(member.display_name) + '</h1>' +
      '<section class="cw-pay"><p class="cw-kicker">Payment</p><p>Status: <strong>' + PUB.esc(member.payment_status) + '</strong></p><p>The membership price is ' + PRICE + ' ' + PERIOD + '.</p></section>' +
      consentBlock() +
      creditsHtml(creditBalance) +
      '<form class="cw-panel" id="profile-form">' +
      '<h2>Profile</h2>' +
      '<div class="field"><label for="logo-file">Logo</label><input id="logo-file" type="file" accept="image/jpeg,image/png,image/webp"><p>The logo is stored in a private folder for your account. It is not shown on the public list. JPG, PNG, or WebP, up to 2 MB.</p><img id="logo-preview" class="cw-logo-preview" alt="" hidden></div>' +
      '<p>Member discount code <strong id="member-discount-code">' + PUB.esc(member.member_discount_code || '') + '</strong> <button type="button" class="btn btn-outline" id="copy-member-code">Copy</button></p>' +
      '<p>Enter this code in Card Watch member code on the Restored Rarity submission form. It is 10% off Restored Rarity services while the membership is active. The 10% does not stack with a referral-code discount. Banked referral credits on this code are added on that order.</p>' +
      (member.payment_status === 'active'
        ? ''
        : '<p>This code is saved. It works once the membership is active.</p>') +
      '<p>Referral code <strong id="referral-code">' + PUB.esc(profile.referral_code || '') + '</strong> <button type="button" class="btn btn-outline" id="copy-referral">Copy</button></p>' +
      '<p>Each successful referral earns 5% credit on this code. This is not the member discount code.</p>' +
      '<div class="field"><label for="bio">Short note</label><textarea id="bio" maxlength="500">' + PUB.esc(profile.bio || '') + '</textarea><p>This note stays on your account. It is not a public listing.</p></div>' +
      '<div class="row2">' + field('City', 'pro-city', 'text', member.city, 'address-level2') + field('ZIP code', 'pro-zip', 'text', member.zip, 'postal-code') + '</div>' +
      '<p id="profile-error" class="cw-error" role="alert" hidden></p><p id="profile-ok" class="cw-ok" role="status" hidden></p>' +
      '<div class="cw-actions"><button class="btn btn-primary" type="submit">Save profile</button></div>' +
      '</form>' +
      perkHtml(false) +
      '<section class="cw-block"><h2>Your postings</h2>' +
      (posts ? '<div class="cw-list">' + posts + '</div>' : '<div class="cw-empty"><p>You have not posted a card yet.</p></div>') +
      '</section>'));
    const setRequiredOff = ['pro-city'];
    setRequiredOff.forEach(function () {});
    if (profile.logo_path) loadLogo(profile.logo_path);
  }

  async function loadLogo(path) {
    try {
      await refreshIfNeeded();
      const response = await fetch(base() + '/storage/v1/object/authenticated/card-watch-logos/' + path, {
        headers: { apikey: CFG.supabaseAnonKey, Authorization: 'Bearer ' + session.access_token }
      });
      if (!response.ok) return;
      const blob = await response.blob();
      const img = document.getElementById('logo-preview');
      if (!img) return;
      img.src = URL.createObjectURL(blob);
      img.hidden = false;
      img.alt = 'Your logo';
    } catch (e) { /* the profile still shows without the file */ }
  }

  function reviewTable(rows) {
    const head = '<table class="cw-review"><thead><tr><th>Card</th><th>Place</th><th>Date</th><th>Approve</th><th>Reject</th></tr></thead>';
    if (!rows || !rows.length) {
      return head + '<tbody><tr><td colspan="5">No posts are waiting.</td></tr></tbody></table>';
    }
    const body = rows.map(function (post) {
      const id = PUB.esc(post.id);
      return '<tr><td>' + PUB.esc(post.card_name) + (post.flagged ? ' · Flagged for review' : '') + (post.set_name ? ' · ' + PUB.esc(post.set_name) : '') +
        (post.card_number ? ' ' + PUB.esc(post.card_number) : '') + ' · ' + PUB.esc(post.form) + '</td>' +
        '<td>' + PUB.esc(post.city) + ' ' + PUB.esc(post.zip) + '</td>' +
        '<td>' + PUB.esc(centralDate(post.created_at)) + '</td>' +
        '<td><button type="button" class="btn btn-primary" data-approve="' + id + '">Approve</button></td>' +
        '<td><input data-reason="' + id + '" maxlength="300" placeholder="Reason, optional" aria-label="Reject reason"><button type="button" class="btn btn-outline" data-reject="' + id + '">Reject</button></td></tr>';
    }).join('');
    return head + '<tbody>' + body + '</tbody></table>';
  }

  async function renderReview() {
    const intro = '<p class="cw-kicker">Review</p><h1>Post review</h1>' +
      '<p class="cw-lede">New posts stay hidden until an admin approves them.</p>';
    if (!session) {
      paint(shell('review', intro + '<h2>Reports</h2>' + reportTable([]) + '<p><a href="#/signin">Sign in</a> with a Restored Rarity admin account to approve or reject posts.</p>' + reviewTable([])));
      return;
    }
    paint(shell('review', intro + '<p class="cw-loading">Loading the queue…</p>'));
    let admin = false;
    try {
      admin = await request('/rest/v1/rpc/is_admin', { method: 'POST', auth: true, body: {} }) === true;
    } catch (e) { admin = false; }
    if (!admin) {
      paint(shell('review', intro + '<h2>Reports</h2>' + reportTable([]) + '<p>This queue is for Restored Rarity admins.</p>' + reviewTable([])));
      return;
    }
    try {
      const rows = await request('/rest/v1/card_watch_postings?status=eq.pending&select=id,card_name,set_name,card_number,form,city,zip,flagged,created_at&order=created_at.asc', { auth: true });
      const held = await request('/rest/v1/card_watch_postings?report_hold=eq.true&select=id,card_name,city,zip&order=created_at.asc', { auth: true });
      paint(shell('review', intro + '<h2>Reports</h2><p id="review-error" class="cw-error" role="alert" hidden></p>' + reportTable(Array.isArray(held) ? held : []) + reviewTable(Array.isArray(rows) ? rows : [])));
    } catch (error) {
      paint(shell('review', intro + loadError(error)));
    }
  }

  function reportTable(rows) {
    const head = '<table class="cw-review"><thead><tr><th>Listing</th><th>Place</th><th>Restore</th><th>Remove</th></tr></thead>';
    if (!rows || !rows.length) {
      return head + '<tbody><tr><td colspan="4">No reports are waiting.</td></tr></tbody></table>';
    }
    return head + '<tbody>' + rows.map(function (post) {
      const id = PUB.esc(post.id);
      return '<tr><td>' + PUB.esc(post.card_name) + '</td><td>' + PUB.esc(post.city) + ' ' + PUB.esc(post.zip) + '</td>' +
        '<td><button type="button" class="btn btn-outline" data-restore="' + id + '">Restore</button></td>' +
        '<td><button type="button" class="btn btn-outline" data-remove="' + id + '">Remove</button></td></tr>';
    }).join('') + '</tbody></table>';
  }

  function renderReport(id) {
    const safe = PUB.safeId(id || '');
    paint(shell('',
      '<form class="cw-panel" id="report-form">' +
      '<h1>Report this listing</h1>' +
      '<p>Use this form if you think a listing is wrong, for example: you lawfully own the card; the card was lost, sold, or recovered; the listing describes the wrong card; or the listing breaks our rules.</p>' +
      '<p>Listing: <strong id="report-listing">' + (safe || 'Open this form from a listing.') + '</strong></p>' +
      '<input type="hidden" id="report-id" value="' + PUB.esc(safe) + '">' +
      '<div class="field"><label for="report-name">Your name</label><input id="report-name" autocomplete="name"></div>' +
      '<div class="field"><label for="report-email">Your email</label><input id="report-email" type="email" autocomplete="email"></div>' +
      '<fieldset class="field"><legend>Why are you reporting it?</legend><div class="cw-choice">' +
      '<label class="delivery-option"><input type="radio" name="report-reason" value="I lawfully own this card"><span>I lawfully own this card</span></label>' +
      '<label class="delivery-option"><input type="radio" name="report-reason" value="The card was recovered, sold, or not stolen"><span>The card was recovered, sold, or not stolen</span></label>' +
      '<label class="delivery-option"><input type="radio" name="report-reason" value="The listing names or identifies a person or business"><span>The listing names or identifies a person or business</span></label>' +
      '<label class="delivery-option"><input type="radio" name="report-reason" value="The listing shows personal information"><span>The listing shows personal information</span></label>' +
      '<label class="delivery-option"><input type="radio" name="report-reason" value="Other"><span>Other</span></label>' +
      '</div></fieldset>' +
      '<div class="field"><label for="report-note">Explain</label><textarea id="report-note" maxlength="2000"></textarea></div>' +
      '<p><label><input type="checkbox" id="report-true"> I confirm that what I say here is true to the best of my knowledge.</label></p>' +
      '<p id="report-error" class="cw-error" role="alert" hidden></p>' +
      '<div class="cw-actions"><button class="btn btn-primary" type="submit">Send report</button></div>' +
      '<p>We may contact you and the person who posted the listing. We share dispute information with law enforcement only on a valid legal request or as the law requires.</p>' +
      '<p><a href="/card-watch/disputes/">Disputed and false reports</a></p>' +
      '</form>'));
  }

  async function renderPosting(id) {
    paint(shell('', '<h1>Posting</h1><p class="cw-loading">Loading the posting…</p>'));
    const body = PUB.browseBody({ id: id, scope: 'nationwide' });
    if (!body.p_id) {
      paint(shell('', '<h1>Posting</h1><div class="cw-empty"><p>That posting is not on the list.</p></div>'));
      return;
    }
    try {
      const rows = await request('/rest/v1/rpc/card_watch_browse', { method: 'POST', body: body });
      const row = Array.isArray(rows) ? rows[0] : null;
      paint(shell('', '<p class="cw-kicker">Public posting</p>' +
        (row ? '<div class="cw-list" id="public-list">' + PUB.listingHtml(row) + '</div>' : '<div class="cw-empty"><p>That posting is not on the list.</p></div>') +
        '<p>This page shows the card, the city and ZIP, and the date.</p>'));
    } catch (error) {
      paint(shell('', '<h1>Posting</h1>' + loadError(error)));
    }
  }

  function renderLegal() {
    paint(shell('', '<h1>Card Watch notices</h1>' + legalHtml()));
  }

  function centralDate(iso) {
    if (!iso) return '';
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
    } catch (e) {
      return String(iso).slice(0, 10);
    }
  }

  function valueOf(id) {
    const el = document.getElementById(id);
    return el ? el.value : '';
  }

  function checked(name) {
    const el = root.querySelector('input[name="' + name + '"]:checked');
    return el ? el.value : '';
  }

  function show(id, message) {
    const el = document.getElementById(id);
    if (!el) return;
    el.hidden = !message;
    el.textContent = message || '';
  }

  async function createAccount() {
    reg.busy = true;
    reg.error = '';
    renderRegister();
    try {
      const body = await request('/auth/v1/signup', {
        method: 'POST',
        body: { email: reg.email, password: reg.password }
      });
      const tokenBody = body && body.access_token ? body : (body && body.session && body.session.access_token ? body.session : null);
      if (tokenBody && tokenBody.access_token) {
        const user = (body && body.user) || tokenBody.user || {};
        writeSession({
          access_token: tokenBody.access_token,
          refresh_token: tokenBody.refresh_token,
          expires_at: Math.floor(Date.now() / 1000) + Number(tokenBody.expires_in || body.expires_in || 3600),
          user: { id: user.id, email: user.email || reg.email }
        });
        await saveNewProfile({
          kind: reg.kind,
          display_name: reg.name,
          city: reg.city,
          zip: reg.zip
        });
        if (reg.referral) {
          try {
            await request('/rest/v1/rpc/card_watch_record_referral', { method: 'POST', auth: true, body: { p_code: reg.referral } });
          } catch (e) { /* an unknown code earns nothing; the account still exists */ }
        }
        reg.password = '';
        location.hash = '#/profile';
        return;
      }
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify({
        email: reg.email, kind: reg.kind, display_name: reg.name, city: reg.city, zip: reg.zip
      }));
      reg.password = '';
      reg.step = 'details';
      reg.error = 'The account was created without a sign-in session. If a confirmation email arrives, open it and then sign in. The profile is saved as pending payment after you sign in. Nothing was charged.';
      renderRegister();
    } catch (error) {
      reg.busy = false;
      const off = /signups not allowed|signup is disabled|signups are disabled/i.test(error.message || '');
      reg.error = error.message + (off ? ' New accounts are not open yet.' : '');
      renderRegister();
    }
  }

  async function saveNewProfile(input) {
    const id = session.user.id;
    const zip = PUB.digits(input.zip);
    if (zip.length !== 5) throw new Error('Enter a five-digit ZIP.');
    if (!String(input.display_name || '').trim() || !String(input.city || '').trim()) {
      throw new Error('Enter a name and a city.');
    }
    const members = await request('/rest/v1/card_watch_members?user_id=eq.' + id + '&select=id', { auth: true });
    if (!Array.isArray(members) || !members.length) {
      await request('/rest/v1/card_watch_members', {
        method: 'POST',
        auth: true,
        headers: { Prefer: 'return=minimal' },
        body: {
          user_id: id,
          kind: input.kind === 'individual' ? 'individual' : 'shop',
          display_name: String(input.display_name).trim(),
          city: String(input.city).trim(),
          zip: zip,
          payment_status: 'pending'
        }
      });
    }
    const profiles = await request('/rest/v1/card_watch_profiles?user_id=eq.' + id + '&select=id', { auth: true });
    if (!Array.isArray(profiles) || !profiles.length) {
      await request('/rest/v1/card_watch_profiles', {
        method: 'POST',
        auth: true,
        headers: { Prefer: 'return=minimal' },
        body: { user_id: id, bio: '' }
      });
    }
    sessionStorage.removeItem(DRAFT_KEY);
  }

  async function onSubmit(event) {
    const form = event.target;
    if (!form || !form.id) return;
    if (form.id === 'home-search' || form.id === 'browse-search') {
      event.preventDefault();
      const prefix = form.id === 'home-search' ? 'home' : 'browse';
      const zip = PUB.digits(valueOf(prefix === 'home' ? 'home-zip' : 'browse-zip'));
      const scope = checked('scope') || 'zip';
      const params = new URLSearchParams();
      params.set('scope', scope);
      if (zip) params.set('zip', zip);
      if (form.id === 'browse-search') {
        const formValue = checked('form');
        const query = valueOf('browse-q').trim();
        if (formValue && formValue !== 'all') params.set('form', formValue);
        if (query) params.set('q', query);
      }
      location.hash = '#/browse?' + params.toString();
      return;
    }
    if (form.id === 'register-form') {
      event.preventDefault();
      reg.kind = checked('kind') || 'shop';
      reg.name = valueOf('reg-name').trim();
      reg.email = valueOf('reg-email').trim();
      reg.password = valueOf('reg-password');
      reg.city = valueOf('reg-city').trim();
      reg.zip = PUB.digits(valueOf('reg-zip'));
      reg.referral = valueOf('reg-referral').trim().toUpperCase();
      reg.error = '';
      if (reg.zip.length !== 5) reg.error = 'Enter a five-digit ZIP.';
      else if (reg.password.length < 8) reg.error = 'Use at least 8 characters for the password.';
      else reg.step = 'review';
      renderRegister();
      return;
    }
    if (form.id === 'signin-form') {
      event.preventDefault();
      sign.email = valueOf('sign-email').trim();
      sign.password = valueOf('sign-password');
      sign.busy = true;
      sign.error = '';
      renderSignIn();
      try {
        const body = await request('/auth/v1/token?grant_type=password', {
          method: 'POST',
          body: { email: sign.email, password: sign.password }
        });
        writeSession(sessionFromAuth(body, sign.email));
        sign.password = '';
        sign.busy = false;
        const account = await loadAccount();
        const draft = readDraft();
        if ((!account.member || !account.profile) && draft && draft.email && draft.email.toLowerCase() === sign.email.toLowerCase()) {
          await saveNewProfile(draft);
        }
        location.hash = '#/profile';
      } catch (error) {
        sign.busy = false;
        sign.error = error.message;
        renderSignIn();
      }
      return;
    }
    if (form.id === 'report-form') {
      event.preventDefault();
      const id = valueOf('report-id');
      const note = valueOf('report-note').trim();
      const agreed = document.getElementById('report-true') && document.getElementById('report-true').checked;
      if (!PUB.safeId(id)) return show('report-error', 'Open this form from a listing.');
      if (note.length < 2) return show('report-error', 'Tell us why you are reporting this listing.');
      if (!agreed) return show('report-error', 'Confirm that what you say here is true.');
      show('report-error', '');
      try {
        await request('/rest/v1/rpc/card_watch_report_listing', {
          method: 'POST',
          body: {
            p_id: id,
            p_name: valueOf('report-name').trim(),
            p_email: valueOf('report-email').trim(),
            p_reason: checked('report-reason'),
            p_explanation: note
          }
        });
        location.hash = '#/browse';
      } catch (error) {
        show('report-error', error.message);
      }
      return;
    }
    if (form.id === 'post-form') {
      event.preventDefault();
      show('post-error', '');
      try {
        await savePostFromForm();
        location.hash = '#/profile';
      } catch (error) {
        show('post-error', error.message);
      }
      return;
    }
    if (form.id === 'alert-form') {
      event.preventDefault();
      const scope = checked('scope') || 'zip';
      const payload = {
        user_id: session.user.id,
        card_name: valueOf('alert-name').trim(),
        set_name: valueOf('alert-set').trim(),
        card_number: valueOf('alert-number').trim(),
        form: checked('alert-form') || 'any',
        zip: scope === 'nationwide' ? '' : PUB.digits(valueOf('alert-zip')),
        scope: scope
      };
      if (payload.card_name.length < 2) return show('alert-error', 'Enter the card name.');
      if (scope !== 'nationwide' && payload.zip.length !== 5) return show('alert-error', 'Enter a five-digit ZIP, or switch to nationwide.');
      try {
        await request('/rest/v1/card_watch_alerts', {
          method: 'POST', auth: true, headers: { Prefer: 'return=minimal' }, body: payload
        });
        renderAlerts();
      } catch (error) {
        show('alert-error', error.message);
      }
      return;
    }
    if (form.id === 'finish-form') {
      event.preventDefault();
      try {
        await saveNewProfile({
          kind: checked('kind') || 'shop',
          display_name: valueOf('fin-name').trim(),
          city: valueOf('fin-city').trim(),
          zip: PUB.digits(valueOf('fin-zip'))
        });
        renderProfile();
      } catch (error) {
        show('finish-error', error.message);
      }
      return;
    }
    if (form.id === 'profile-form') {
      event.preventDefault();
      show('profile-error', '');
      show('profile-ok', '');
      try {
        const file = document.getElementById('logo-file').files[0];
        let logoPath = null;
        if (file) {
          if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Use a JPG, PNG, or WebP logo.');
          if (file.size > 2097152) throw new Error('The logo needs to be 2 MB or smaller.');
          const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
          logoPath = session.user.id + '/logo.' + ext;
          await refreshIfNeeded();
          const upload = await fetch(base() + '/storage/v1/object/card-watch-logos/' + logoPath, {
            method: 'POST',
            headers: {
              apikey: CFG.supabaseAnonKey,
              Authorization: 'Bearer ' + session.access_token,
              'Content-Type': file.type,
              'x-upsert': 'true'
            },
            body: file
          });
          if (!upload.ok) {
            const uploadBody = await upload.json().catch(function () { return null; });
            throw new Error((uploadBody && uploadBody.message) || 'The logo was not saved.');
          }
        }
        await request('/rest/v1/card_watch_members?user_id=eq.' + session.user.id, {
          method: 'PATCH', auth: true, headers: { Prefer: 'return=minimal' },
          body: { city: valueOf('pro-city').trim(), zip: PUB.digits(valueOf('pro-zip')) }
        });
        const profileBody = { bio: valueOf('bio').trim() };
        if (logoPath) profileBody.logo_path = logoPath;
        await request('/rest/v1/card_watch_profiles?user_id=eq.' + session.user.id, {
          method: 'PATCH', auth: true, headers: { Prefer: 'return=minimal' }, body: profileBody
        });
        show('profile-ok', 'Saved.');
      } catch (error) {
        show('profile-error', error.message);
      }
    }
  }

  async function onClick(event) {
    const target = event.target.closest('button');
    if (!target) return;
    if (target.id === 'cw-signout') {
      try {
        await fetch(base() + '/auth/v1/logout', { method: 'POST', headers: headers(session && session.access_token) });
      } catch (e) { /* local sign-out still happens */ }
      writeSession(null);
      location.hash = '#/';
      render();
      return;
    }
    if (target.id === 'cw-back') {
      reg.step = 'details';
      reg.error = '';
      reg.busy = false;
      renderRegister();
      return;
    }
    if (target.id === 'cw-create') {
      createAccount();
      return;
    }
    const approveId = target.getAttribute('data-approve');
    const rejectId = target.getAttribute('data-reject');
    if ((approveId || rejectId) && session) {
      const id = approveId || rejectId;
      const reasonEl = document.querySelector('[data-reason="' + id + '"]');
      const reason = reasonEl ? reasonEl.value.trim() : '';
      try {
        await request('/rest/v1/card_watch_postings?id=eq.' + id, {
          method: 'PATCH',
          auth: true,
          headers: { Prefer: 'return=minimal' },
          body: approveId ? { status: 'approved', reject_reason: '' } : { status: 'rejected', reject_reason: reason }
        });
        renderReview();
      } catch (error) {
        show('review-error', error.message);
      }
      return;
    }
    const reportId = target.getAttribute('data-report');
    if (reportId) {
      location.hash = '#/report?id=' + reportId;
      return;
    }
    if (target.id === 'cw-portal') {
      openPortal();
      return;
    }
    const restoreId = target.getAttribute('data-restore');
    const removeId = target.getAttribute('data-remove');
    if ((restoreId || removeId) && session) {
      const id = restoreId || removeId;
      try {
        await request('/rest/v1/card_watch_postings?id=eq.' + id, {
          method: 'PATCH',
          auth: true,
          headers: { Prefer: 'return=minimal' },
          body: restoreId ? { report_hold: false, status: 'approved' } : { report_hold: false, status: 'rejected' }
        });
        renderReview();
      } catch (error) {
        show('review-error', error.message);
      }
      return;
    }
    const buy = target.getAttribute('data-buy');
    if (buy) {
      startBuy(target, buy);
      return;
    }
    if (target.id === 'copy-referral' || target.id === 'copy-member-code') {
      const code = document.getElementById(target.id === 'copy-member-code' ? 'member-discount-code' : 'referral-code');
      const text = code ? (code.textContent || '').trim() : '';
      if (text && navigator.clipboard) navigator.clipboard.writeText(text);
      return;
    }
    const alertId = target.getAttribute('data-delete-alert');
    const postId = target.getAttribute('data-delete-post');
    if (alertId && session) {
      await request('/rest/v1/card_watch_alerts?id=eq.' + alertId, { method: 'DELETE', auth: true, headers: { Prefer: 'return=minimal' } });
      renderAlerts();
    }
    if (postId && session) {
      await request('/rest/v1/card_watch_postings?id=eq.' + postId, { method: 'DELETE', auth: true, headers: { Prefer: 'return=minimal' } });
      renderProfile();
    }
  }

  async function openPortal() {
    if (!session) { location.hash = '#/signin'; return; }
    try {
      await refreshIfNeeded();
      const res = await fetch(base() + '/functions/v1/card-watch-portal', {
        method: 'POST',
        headers: {
          apikey: CFG.supabaseAnonKey,
          Authorization: 'Bearer ' + session.access_token,
          'Content-Type': 'application/json'
        },
        body: '{}'
      });
      const data = await res.json().catch(function () { return {}; });
      if (res.status === 503) {
        show('pay-note', 'Membership management is not available yet.');
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Membership management could not be opened.');
      if (data.url) location.href = data.url;
    } catch (error) {
      show('pay-note', error.message);
    }
  }

  function onAddonChange(event) {
    if (event.target && event.target.id === 'cw-consent') enableCheckout();
    const picker = event.target.closest && event.target.closest('[data-addon]');
    if (picker) updateAddon(picker);
  }

  function postPayload() {
    return {
      user_id: session.user.id,
      card_name: valueOf('post-name').trim(),
      set_name: valueOf('post-set').trim(),
      card_number: valueOf('post-number').trim(),
      form: checked('post-form') === 'slab' ? 'slab' : 'raw',
      cert_no: valueOf('post-cert').trim(),
      city: valueOf('post-city').trim(),
      zip: PUB.digits(valueOf('post-zip')),
      priority: false,
      nationwide: false
    };
  }

  async function savePostFromForm() {
    const payload = postPayload();
    if (payload.zip.length !== 5) throw new Error('Enter a five-digit ZIP.');
    if (!payload.card_name || !payload.city) throw new Error('Enter the card name and city.');
    const rows = await request('/rest/v1/card_watch_postings', {
      method: 'POST', auth: true, headers: { Prefer: 'return=representation' }, body: payload
    });
    const row = Array.isArray(rows) ? rows[0] : rows;
    if (!row || !row.id) throw new Error('The posting was not saved.');
    return row.id;
  }

  async function startBuy(button, kind) {
    if (!checkoutReady) return;
    if (!session) { location.hash = '#/signin'; return; }
    const picker = button.closest('[data-addon]') || button.closest('.cw-addon');
    let postingId = button.getAttribute('data-posting');
    let days = 1;
    if (picker) {
      const chosen = picker.querySelector('input[type="radio"]:checked');
      const plan = chosen ? chosen.value : '';
      if (!plan || plan === 'per_day') {
        const input = picker.querySelector('[data-days]');
        days = Math.min(365, Math.max(1, parseInt(input && input.value, 10) || 1));
      } else days = parseInt(plan, 10) || 1;
    }
    try {
      if (kind !== 'membership' && !postingId && document.getElementById('post-form')) {
        postingId = await savePostFromForm();
      }
      if (kind === 'membership' && !(document.getElementById('cw-consent') && document.getElementById('cw-consent').checked)) {
      return;
    }
    if (kind !== 'membership' && !postingId) {
        show('buy-note', 'Save a posting first. You can buy an add-on from that card.');
        return;
      }
      await refreshIfNeeded();
      const res = await fetch(base() + '/functions/v1/card-watch-checkout', {
        method: 'POST',
        headers: {
          apikey: CFG.supabaseAnonKey,
          Authorization: 'Bearer ' + session.access_token,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(kind === 'membership'
          ? { kind: 'membership', consent: true, terms_version: '2026-12-17-draft' }
          : { kind: 'addon', addon: kind, days: days, posting_id: postingId })
      });
      const data = await res.json().catch(function () { return {}; });
      if (res.status === 503) return;
      if (!res.ok) throw new Error(data.error || 'Payment could not start.');
      if (data.url) location.href = data.url;
    } catch (error) {
      const slot = document.getElementById('post-error') || document.getElementById('profile-error') || document.getElementById('buy-note');
      if (slot) { slot.hidden = false; slot.textContent = error.message; }
    }
  }

  async function probeCheckout() {
    if (!ready) return;
    try {
      const res = await fetch(base() + '/functions/v1/card-watch-checkout', {
        headers: { apikey: CFG.supabaseAnonKey }
      });
      checkoutReady = res.ok;
    } catch (e) { checkoutReady = false; }
    if (checkoutReady) enableCheckout();
  }

  async function loadAddonPrices() {
    if (!ready) return;
    try {
      const rows = await request('/rest/v1/card_watch_addon_prices?select=code,days,price&order=sort_order.asc');
      if (!Array.isArray(rows) || !rows.length) return;
      const perDay = rows.filter(function (row) { return row.code === 'per_day'; })[0];
      const packages = rows.filter(function (row) { return row.code !== 'per_day' && row.days; })
        .map(function (row) { return { days: Number(row.days), price: Number(row.price) }; });
      if (perDay && packages.length) addonPrices = { perDay: Number(perDay.price), packages: packages };
    } catch (e) { /* built-in prices match the migration */ }
  }

  root.addEventListener('submit', onSubmit);
  root.addEventListener('click', onClick);
  root.addEventListener('change', onAddonChange);
  root.addEventListener('input', onAddonChange);
  window.addEventListener('hashchange', render);
  loadAddonPrices().then(probeCheckout).then(refreshIfNeeded).then(render, render);
})();
