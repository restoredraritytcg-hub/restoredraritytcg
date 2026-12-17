/* Public Card Watch listings. A row keeps the card, city, ZIP, and date.
   Anything else on the object is dropped before it can be drawn. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.RRCardWatchPublic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const PUBLIC_KEYS = ['id', 'card_name', 'set_name', 'card_number', 'form', 'city', 'zip', 'posted_on', 'promoted'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  }

  function digits(value) {
    return String(value || '').replace(/\D/g, '').slice(0, 5);
  }

  function safeId(value) {
    const id = String(value || '');
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : '';
  }

  function formatPosted(value) {
    const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return '';
    const month = MONTHS[Number(match[2]) - 1];
    if (!month) return '';
    return Number(match[3]) + ' ' + month + ' ' + match[1];
  }

  function publicCard(row) {
    const src = row || {};
    const form = src.form === 'slab' ? 'slab' : src.form === 'raw' ? 'raw' : '';
    return {
      id: safeId(src.id),
      card_name: String(src.card_name || '').trim(),
      set_name: String(src.set_name || '').trim(),
      card_number: String(src.card_number || '').trim(),
      form: form,
      city: String(src.city || '').trim(),
      zip: digits(src.zip),
      posted_on: formatPosted(src.posted_on) ? String(src.posted_on).slice(0, 10) : '',
      promoted: src.promoted === true || src.priority === true || src.nationwide === true
    };
  }

  function cardLine(card) {
    const form = card.form === 'slab' ? 'Slab' : card.form === 'raw' ? 'Raw' : '';
    return [card.set_name, card.card_number, form].filter(Boolean).join(' · ');
  }

  function listingHtml(row) {
    const card = publicCard(row);
    if (!card.card_name && !card.city && !card.zip) return '';
    const line = cardLine(card);
    const when = formatPosted(card.posted_on);
    const href = card.id ? '#/posting/' + card.id : '';
    const title = href
      ? '<a href="' + href + '">' + esc(card.card_name) + '</a>'
      : esc(card.card_name);
    return '<article class="cw-post">' +
      '<h2>' + title + '</h2>' +
      (card.promoted ? '<p class="cw-promoted">Promoted</p>' : '') +
      (line ? '<p class="cw-card-line">' + esc(line) + '</p>' : '') +
      '<p class="cw-place">' + esc(card.city) + ' · ' + esc(card.zip) + '</p>' +
      '<p class="cw-date"><time datetime="' + esc(card.posted_on) + '">' + esc(when) + '</time></p>' +
      (card.id ? '<p><button type="button" data-report="' + esc(card.id) + '">Report this listing</button></p>' : '') +
      '</article>';
  }

  function browseBody(query) {
    const src = query || {};
    const scope = src.scope === 'nationwide' || src.scope === 'zip3' || src.scope === 'zip' ? src.scope : 'zip';
    const zip = digits(src.zip);
    const form = src.form === 'slab' || src.form === 'raw' ? src.form : 'all';
    const text = String(src.query || '').trim().slice(0, 80);
    const id = safeId(src.id);
    if ((scope === 'zip' || scope === 'zip3') && zip.length !== 5 && !id) {
      return { error: 'Enter a five-digit ZIP.' };
    }
    return {
      p_scope: id ? 'nationwide' : scope,
      p_zip: scope === 'nationwide' || id ? null : zip,
      p_form: id ? 'all' : form,
      p_query: id ? null : (text || null),
      p_id: id || null
    };
  }

  return {
    PUBLIC_KEYS: PUBLIC_KEYS,
    esc: esc,
    digits: digits,
    safeId: safeId,
    formatPosted: formatPosted,
    publicCard: publicCard,
    cardLine: cardLine,
    listingHtml: listingHtml,
    browseBody: browseBody
  };
});
