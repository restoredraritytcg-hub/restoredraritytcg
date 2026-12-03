// Scan station: works on any Mac or Windows computer in Chrome/Edge.
// Scan with the computer's own scanner software into a folder (ideally a Google Drive
// folder so originals sync between computers). This page watches that folder, finds the
// card(s) in each new scan, straightens them, cuts corner/edge close-ups, measures
// centering and saves everything to the portal under the chosen submission and card.
import { api, DEMO, esc, $, $$, pill, toast, STAGE_LABEL,   centeringGrades, classifyAdminAccess,
  renewSession, watchResume, reloadIfCodeIsStale, signInMessage, pageHref, isAuthError,
  ASSET_VERSION, sortIntakesNewestFirst, readEditingState, editingBlocksResume,
  planResumeRefresh } from "./common.js?v=20261203a";
import * as U from "./scanupload.js?v=20261203a";

const app = $("#app");
let S = null;
const SETTINGS_KEY = "rr-scan-settings";
const cfg = Object.assign({ defaultDpi: 1200, perScan: 1, autoSave: true, organize: true, webLong: 2400 },
  JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}"));
const saveCfg = () => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(cfg)); } catch {} };

const st = { subId: null, stage: "before", next: 1, side: "front", cap: { front: null, back: null },
             dir: null, watching: false, queue: [], busy: false, seen: new Map(), timer: null };
const IMG_RE = /\.(png|jpe?g)$/i;
const pad3 = (n) => String(n).padStart(3, "0");

if (DEMO) $("#demo").innerHTML = '<div class="demo-banner">Demo mode — sample data, nothing is saved to the cloud.</div>';

// ------------------------------------------------------------------ start
let stationReady = false;
let refreshing = null;
let resumeDeferred = false;

function capturePending() {
  return !!(st.cap.front || st.cap.back || st.busy || st.queue.length);
}
function resumeBlocked() {
  return editingBlocksResume(readEditingState(document, location.hash, { unsavedCapture: capturePending() }));
}
function maybeFlushDeferred() {
  if (!resumeDeferred || refreshing || !stationReady) return;
  if (resumeBlocked()) return;
  resumeDeferred = false;
  refreshAll({ quiet: true, manual: false });
}

function stampNav() {
  $$("a[href]").forEach((a) => {
    const href = a.getAttribute("href");
    if (!href || href.startsWith("#") || /^https?:/.test(href) || href.startsWith("mailto:")) return;
    const u = new URL(href, location.href);
    if (!/\.html$/.test(u.pathname)) return;
    u.searchParams.set("v", ASSET_VERSION);
    if (DEMO) u.searchParams.set("demo", "1");
    a.setAttribute("href", u.pathname.split("/").pop() + u.search + u.hash);
  });
}

function refreshSubmissionList() {
  const list = $("#subs");
  if (!list || !S) return;
  const subs = sortIntakesNewestFirst(S.submissions);
  const cust = (s) => S.customers.find((c) => c.id === s.customer_id) || {};
  list.innerHTML = subs.map((s) => `<option value="${esc(s.code)} · ${esc(cust(s).name || "")}">`).join("");
  if (st.subId && S.submissions.some((s) => s.id === st.subId)) renderSub();
}

async function refreshAll({ quiet = false, manual = false } = {}) {
  if (refreshing) return refreshing;
  const b = $("#refresh");
  const job = (async () => {
    if (b) { b.disabled = true; b.textContent = "Refreshing…"; }
    try {
      const plan = planResumeRefresh({ manual, blocked: !manual && resumeBlocked() });
      if (plan.stale && await reloadIfCodeIsStale()) return;
      let session = null, sessionError = null;
      try { session = await renewSession(); }
      catch (err) { sessionError = err; }
      let isAdmin = false, adminError = sessionError;
      if (session && !sessionError) {
        try { isAdmin = await api.isAdmin(); }
        catch (err) { adminError = err; }
      }
      const gate = classifyAdminAccess({ session, isAdmin, error: adminError });
      if (gate === "login") {
        stationReady = false;
        $("#topbar").hidden = true;
        if (!$("#lf")) login();
        return;
      }
      if (gate === "not-admin") {
        stationReady = false;
        $("#topbar").hidden = true;
        app.innerHTML = `<div class="empty">Signed in as ${esc(session.user?.email || "this account")}, but this account isn't on the admin list.</div>`;
        return;
      }
      if (gate === "error") {
        if (stationReady) throw adminError;
        $("#topbar").hidden = true;
        login(signInMessage(adminError));
        return;
      }
      $("#topbar").hidden = false;
      if (!plan.render) {
        resumeDeferred = true;
        return;
      }
      resumeDeferred = false;
      S = await api.loadAll();
      if (!stationReady) {
        stationReady = true;
        stampNav();
        $("#signout").onclick = async () => { await api.signOut(); location.reload(); };
        $("#refresh").onclick = () => refreshAll({ quiet: false, manual: true });
        document.addEventListener("click", () => queueMicrotask(maybeFlushDeferred));
        document.addEventListener("focusout", () => queueMicrotask(maybeFlushDeferred));
        watchResume(() => refreshAll({ quiet: true, manual: false }));
        skeleton();
        const remembered = await idbGet("dir").catch(() => null);
        if (remembered) offerResume(remembered);
        // Admin "📷 Scan" links open scan.html#sub=<id>&card=<n>&stage=<stage> in the tab named "rr-scan";
        // only the hash changes when this tab is already open, so folder watching keeps running.
        window.name = "rr-scan";
        window.addEventListener("hashchange", () => {
          applyHash();
          if (resumeDeferred && !resumeBlocked()) refreshAll({ quiet: true, manual: false });
        });
        applyHash();
        window.rrScan = { useDirectory: (d) => startWatching(d), state: st, process: (f) => enqueue({ file: f, name: f.name }) };
      } else {
        refreshSubmissionList();
        if (!quiet) toast("Up to date.");
      }
    } catch (err) {
      if (isAuthError(err)) {
        stationReady = false;
        $("#topbar").hidden = true;
        if (!$("#lf")) login();
        return;
      }
      if (stationReady) toast("Couldn't refresh: " + err.message);
      else { $("#topbar").hidden = true; login(signInMessage(err)); }
    } finally {
      const btn = $("#refresh");
      if (btn) { btn.disabled = false; btn.textContent = "↻ Refresh"; }
    }
  })();
  refreshing = job.finally(() => { refreshing = null; });
  return refreshing;
}

async function start() {
  if (DEMO) await import("./demo/demo-data.js?v=20261203a").catch(() => {});
  await refreshAll({ quiet: true, manual: true });
}

function login(message = "") {
  app.innerHTML = `<div class="panel" style="max-width:380px;margin:60px auto"><h1>Sign in</h1>
    <form id="lf"><label class="f">Email</label><input type="email" id="le" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required>
    <label class="f">Password</label><input type="password" id="lp" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" required>
    <div style="margin-top:14px"><button class="btn gold">Sign in</button></div><p class="login-err" id="lerr" role="alert"></p></form></div>`;
  $("#lerr").textContent = message;
  $("#lf").onsubmit = async (e) => { e.preventDefault();
    try { await api.signIn($("#le").value.trim(), $("#lp").value); location.reload(); }
    catch (err) { $("#lerr").textContent = signInMessage(err); } };
}

// --------------------------------------------------------------- layout
function skeleton() {
  const subs = sortIntakesNewestFirst(S.submissions);
  const cust = (s) => S.customers.find((c) => c.id === s.customer_id) || {};
  const fsOK = "showDirectoryPicker" in window;
  app.innerHTML = `<div class="station">
  <div>
    <div class="panel">
      <label class="f" style="margin-top:0">1 · Submission</label>
      <input type="search" id="subq" data-resume-live="1" list="subs" placeholder="Type a code or customer name…" autocomplete="off">
      <datalist id="subs">${subs.map((s) => `<option value="${esc(s.code)} · ${esc(cust(s).name || "")}">`).join("")}</datalist>
      <div id="subinfo"></div>
      <label class="f">2 · Stage</label>
      <div class="seg" id="stage">${["before", "progress", "after"].map((k) =>
        `<button data-v="${k}" class="${k === st.stage ? "on" : ""}">${esc(STAGE_LABEL[k].split(" (")[0])}</button>`).join("")}</div>
      <div class="grid2" style="gap:10px">
        <div><label class="f">3 · Card #</label><input type="text" id="cardno" data-resume-live="1" inputmode="numeric" value="1"></div>
        <div><label class="f">Cards per scan</label><div class="seg" id="perscan">
          ${[1, 2, 3].map((n) => `<button data-v="${n}" class="${cfg.perScan === n ? "on" : ""}">${n}</button>`).join("")}</div></div>
      </div>
      <div style="margin-top:14px" class="muted small">Next scan</div>
      <div class="next" id="nextlbl"></div>
      <div class="muted small" id="nexthint"></div>
    </div>
    <div class="panel" style="margin-top:14px">
      <label class="f" style="margin-top:0">4 · Where scans arrive</label>
      ${fsOK ? `<div id="watchbox"></div>` : `<p class="small" style="color:var(--gold)">Automatic folder watching needs
        <b>Chrome</b> or <b>Edge</b>. In this browser, drop each scan below.</p>`}
      <div class="drop2" id="drop">Drop a scan here, or <label style="color:var(--cyan);cursor:pointer;text-decoration:underline">
        choose a file<input type="file" id="pick" accept="image/png,image/jpeg" multiple hidden></label></div>
      <details style="margin-top:12px"><summary class="small muted" style="cursor:pointer">Settings</summary>
        <label class="f">Resolution if the file doesn't say</label>
        <select id="ddpi" data-resume-live="1">${[600, 1200, 2400].map((d) => `<option ${d === cfg.defaultDpi ? "selected" : ""}>${d}</option>`).join("")}</select>
        <label class="small" style="display:block;margin-top:10px"><input type="checkbox" id="autosave" data-resume-live="1" ${cfg.autoSave ? "checked" : ""}>
          Save to the portal automatically after the back is scanned</label>
        <label class="small" style="display:block;margin-top:6px"><input type="checkbox" id="organize" data-resume-live="1" ${cfg.organize ? "checked" : ""}>
          Move each original into a folder named after its submission</label>
      </details>
    </div>
  </div>
  <div>
    <div class="panel"><div class="row" style="margin-bottom:10px"><h2 style="margin:0" class="grow">Current card</h2>
      <button class="btn" id="redoF">Redo front</button><button class="btn" id="redoB">Redo back</button>
      <button class="btn" id="swap" hidden title="The backs came out in the opposite order (cards flipped as a row)">⇄ Reverse backs</button>
      <button class="btn" id="discard">Discard</button><button class="btn gold" id="save" disabled>Save to portal</button></div>
      <div id="capture"></div></div>
    <div class="panel" style="margin-top:14px"><h3 style="margin-top:0">Activity</h3><div class="log" id="log"></div></div>
  </div></div>`;

  $("#subq").addEventListener("change", () => {
    const code = $("#subq").value.split(" · ")[0].trim().toUpperCase();
    const s = S.submissions.find((x) => x.code.toUpperCase() === code);
    if (!s) return toast("No submission with that code.");
    selectSub(s.id);
  });
  $("#stage").onclick = (e) => { const b = e.target.closest("[data-v]"); if (!b) return;
    setStage(b.dataset.v);
    st.next = firstUnscanned(); $("#cardno").value = st.next; renderSub(); renderNext(); };
  $("#perscan").onclick = (e) => { const b = e.target.closest("[data-v]"); if (!b) return;
    cfg.perScan = +b.dataset.v; saveCfg(); $$("#perscan button").forEach((x) => x.classList.toggle("on", x === b)); renderNext(); };
  $("#cardno").oninput = () => { const n = parseInt($("#cardno").value, 10); if (n > 0) { st.next = n; renderNext(); renderSub(); } };
  $("#ddpi").onchange = () => { cfg.defaultDpi = +$("#ddpi").value; saveCfg(); };
  $("#autosave").onchange = () => { cfg.autoSave = $("#autosave").checked; saveCfg(); };
  $("#organize").onchange = () => { cfg.organize = $("#organize").checked; saveCfg(); };
  $("#pick").onchange = () => { [...$("#pick").files].forEach((f) => enqueue({ file: f, name: f.name })); $("#pick").value = ""; };
  const drop = $("#drop");
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over");
    [...e.dataTransfer.files].filter((f) => IMG_RE.test(f.name)).forEach((f) => enqueue({ file: f, name: f.name })); };
  $("#redoF").onclick = () => { st.side = "front"; renderNext(); toast("Next scan replaces the front."); };
  $("#redoB").onclick = () => { if (!st.cap.front) return; st.side = "back"; renderNext(); toast("Next scan replaces the back."); };
  $("#swap").onclick = () => { const b = st.cap.back; if (b?.cards.length > 1) { b.cards.reverse(); renderCapture(); } };
  $("#discard").onclick = () => { st.cap = { front: null, back: null }; st.side = "front"; renderCapture(); renderNext(); };
  $("#save").onclick = () => save();
  renderWatch(); renderSub(); renderNext(); renderCapture();
}

// ------------------------------------------------------------ submission
const sub = () => S.submissions.find((s) => s.id === st.subId);
const subCards = () => S.cards.filter((c) => c.submission_id === st.subId).sort((a, b) => a.card_number - b.card_number);
const scansOf = (cardId) => S.scans.filter((x) => x.card_id === cardId);

function firstUnscanned() {
  const cards = subCards();
  const c = cards.find((k) => !scansOf(k.id).some((x) => x.stage === st.stage && x.side === "front"));
  return c ? c.card_number : (cards.length ? cards[cards.length - 1].card_number + 1 : 1);
}

function selectSub(id, cardNo) {
  st.subId = id; st.next = cardNo || firstUnscanned(); $("#cardno").value = st.next;
  const s = sub(), c = S.customers.find((x) => x.id === s.customer_id) || {};
  $("#subq").value = `${s.code} · ${c.name || ""}`;
  renderSub(); renderNext(); pump();
}

function setStage(stage) {
  st.stage = stage; $$("#stage button").forEach((x) => x.classList.toggle("on", x.dataset.v === stage));
}

// Pick up submission / card / stage from the link (admin's "📷 Scan" buttons).
async function applyHash() {
  if (!stationReady || !S) return;
  const h = new URLSearchParams(location.hash.slice(1)), id = h.get("sub");
  if (!id) return;
  const cardNo = parseInt(h.get("card"), 10) || null, stage = h.get("stage");
  if (!S.submissions.some((x) => x.id === id) || (cardNo && !S.cards.some((k) => k.submission_id === id && k.card_number === cardNo))) {
    try {
      S = await api.loadAll();          // added in admin after this tab loaded
    } catch (err) {
      if (isAuthError(err)) { stationReady = false; $("#topbar").hidden = true; login(); return; }
      return toast("Couldn't refresh: " + err.message);
    }
    refreshSubmissionList();
  }
  if (!S.submissions.some((x) => x.id === id)) return toast("That submission wasn't found.");
  if (st.cap.front && !confirm("Discard the scan that hasn't been saved yet?")) return;
  if (st.cap.front || st.cap.back) { st.cap = { front: null, back: null }; renderCapture(); }
  st.side = "front";
  if (["before", "progress", "after"].includes(stage)) setStage(stage);
  selectSub(id, cardNo);
  const s = sub(), k = subCards().find((c) => c.card_number === st.next);
  log(`Ready to scan ${s.code} card #${st.next}${k?.name ? " · " + esc(k.name) : ""} (${STAGE_LABEL[st.stage]}).`, "ok");
  window.focus();
}

function renderSub() {
  const s = sub(), box = $("#subinfo");
  if (!s) { box.innerHTML = `<p class="muted small">Pick the submission you're scanning.</p>`; return; }
  const c = S.customers.find((x) => x.id === s.customer_id) || {};
  const mark = (k, stage) => { const xs = scansOf(k.id).filter((x) => x.stage === stage);
    return ["front", "back"].map((sd) => (xs.some((x) => x.side === sd) ? "✓" : "·")).join(""); };
  box.innerHTML = `<div class="row" style="margin-top:8px"><b class="grow">${esc(c.name || "")}</b>${pill(s.status)}</div>
    <div class="cardlist">${subCards().map((k) => `<div data-n="${k.card_number}" class="${k.card_number === st.next ? "cur" : ""}">
      <span>#${k.card_number}</span><span>${esc(k.name || "—")}</span>
      <span class="st" title="front/back scanned for this stage">${esc(STAGE_LABEL[st.stage].split(" (")[0])} ${mark(k, st.stage)}</span></div>`).join("")
      || `<p class="muted">No cards yet — scanning adds them.</p>`}</div>`;
  $$(".cardlist [data-n]", box).forEach((d) => d.onclick = () => {
    st.next = +d.dataset.n; $("#cardno").value = st.next; renderSub(); renderNext(); });
}

function renderNext() {
  const nums = Array.from({ length: cfg.perScan }, (_, i) => st.next + i);
  const names = nums.map((n) => { const k = subCards().find((c) => c.card_number === n); return k?.name ? `${k.name}` : ""; })
    .filter(Boolean).join(" + ");
  $("#nextlbl").textContent = s(sub()) ? `Card ${nums.map((n) => "#" + n).join(" + ")} — ${st.side.toUpperCase()}` : "Pick a submission";
  const last = subCards().at(-1)?.card_number || 0, extra = nums.filter((n) => n > last);
  const over = sub() && last && extra.length
    ? (extra.length === nums.length ? `${sub().code} has only ${last} cards — scanning now adds new cards (#${extra.join(", #")}). `
      : `${sub().code} has ${last} cards, so put only ${nums.length - extra.length} on the glass. `) : "";
  $("#nexthint").textContent = sub()
    ? `${over}${names ? names + " · " : ""}${st.side === "front" ? "Place the card face-down on the glass and scan" : "Flip the card in place, then scan again"}${st.queue.length ? ` · ${st.queue.length} scan(s) waiting` : ""}`
    : (st.queue.length ? `${st.queue.length} scan(s) waiting for a submission` : "");
  $("#save").disabled = !st.cap.front || st.busy;
}
const s = (x) => !!x;

// ------------------------------------------------------------ watching
async function renderWatch() {
  const box = $("#watchbox"); if (!box) return;
  if (st.watching) {
    box.innerHTML = `<div class="watch"><span class="dot on"></span><div class="grow"><b>Watching “${esc(st.dir.name)}”</b>
      <div class="muted small">New scans saved there are picked up automatically.</div></div>
      <button class="btn sm" id="stopw">Stop</button></div>`;
    $("#stopw").onclick = stopWatching;
  } else {
    box.innerHTML = `<button class="btn gold" id="choose">📁 Choose scan folder</button>
      <p class="muted small" style="margin:8px 0 0">Pick the folder your scanner software saves into
      (e.g. <b>Google Drive › Card Scans</b>). Chrome or Edge will ask to allow access.</p><div id="resume"></div>`;
    $("#choose").onclick = async () => {
      try {
        const dir = await window.showDirectoryPicker({ id: "rr-scans", mode: "readwrite" });
        await idbSet("dir", dir).catch(() => {});
        startWatching(dir);
      } catch (e) { if (e.name !== "AbortError") log(`Couldn't open that folder: ${e.message}. See the setup guide for a workaround.`, "err"); }
    };
  }
}
function offerResume(dir) {
  const box = $("#resume"); if (!box) return;
  box.innerHTML = `<button class="btn" style="margin-top:8px" id="res">▶ Resume watching “${esc(dir.name)}”</button>`;
  $("#res").onclick = async () => {
    const perm = await dir.requestPermission({ mode: "readwrite" }).catch(() => "denied");
    if (perm === "granted") startWatching(dir); else log("Permission to the folder wasn't granted.", "err");
  };
}

async function startWatching(dir) {
  st.dir = dir; st.watching = true; st.seen = new Map();
  let n = 0;
  for await (const [name, h] of dir.entries()) {
    if (h.kind !== "file" || !IMG_RE.test(name)) continue;
    const f = await h.getFile(); st.seen.set(name, { size: f.size, lm: f.lastModified, done: true }); n++;
  }
  log(`Watching “${dir.name}”.${n ? ` ${n} scan(s) already there were left alone.` : ""}`, "ok");
  renderWatch();
  clearInterval(st.timer); st.timer = setInterval(poll, 1500);
}
function stopWatching() { clearInterval(st.timer); st.watching = false; log("Stopped watching."); renderWatch(); }

async function poll() {
  if (!st.watching || st.polling) return;
  st.polling = true;
  try {
    for await (const [name, h] of st.dir.entries()) {
      if (h.kind !== "file" || !IMG_RE.test(name) || name.startsWith(".") || name.startsWith("~")) continue;
      const f = await h.getFile(), prev = st.seen.get(name);
      if (!prev) { st.seen.set(name, { size: f.size, lm: f.lastModified, done: false }); continue; }
      if (prev.done) continue;
      if (f.size > 0 && f.size === prev.size && f.lastModified === prev.lm) {   // finished writing
        prev.done = true; enqueue({ file: f, handle: h, name });
      } else { prev.size = f.size; prev.lm = f.lastModified; }
    }
  } catch (e) {
    log(`Lost access to the folder (${e.message}). Click “Resume watching”.`, "err"); stopWatching();
    const d = await idbGet("dir").catch(() => null); if (d) offerResume(d);
  } finally { st.polling = false; }
}

// ------------------------------------------------------------ processing
function enqueue(item) { st.queue.push(item); log(`New scan: ${item.name}`); renderNext(); pump(); }

async function pump() {
  if (st.busy || !st.queue.length) return;
  if (!sub()) { toast(`Pick a submission — ${st.queue.length} scan(s) waiting.`, 4000); return; }
  st.busy = true; renderNext();
  const item = st.queue.shift();
  const side = st.side;
  try {
    setCaptureBusy(`Reading ${item.name}…`);
    const res = await analyze(item.file);
    if (!res.cards.length) throw new Error("No card found. Use a dark backing sheet and close the lid, then scan again.");
    if (res.cards.length > cfg.perScan || (side === "back" && st.cap.front && res.cards.length !== st.cap.front.cards.length))
      log(`Found ${res.cards.length} card(s) in ${item.name} — check that every card is fully on the black sheet with a gap between them.`, "err");
    else if (res.cards.length < cfg.perScan) log(`Found ${res.cards.length} card(s) (set for ${cfg.perScan}) — that's fine for the last cards of a submission.`);
    for (const c of st.cap[side]?.cards || []) URL.revokeObjectURL(c.thumbUrl);
    st.cap[side] = { ...res, name: item.name, handle: item.handle || null };
    const sm = res.cards.map((c) => c.centering?.summary).filter(Boolean)
      .map((x) => `L/R ${Math.round(x.lr[0])}/${100 - Math.round(x.lr[0])} T/B ${Math.round(x.tb[0])}/${100 - Math.round(x.tb[0])}`).join(" · ");
    log(`${side === "front" ? "Front" : "Back"}: ${res.cards.length} card(s) at ${res.dpi} dpi${sm ? " — " + sm : ""}.`, "ok");
    if (side === "front") st.side = "back";
    st.busy = false;
    renderCapture(); renderNext();
    if (side === "back" && st.cap.front && cfg.autoSave) await save();
  } catch (e) {
    st.busy = false; log(`${item.name}: ${e.message}`, "err"); renderCapture(); renderNext();
  }
  pump();
}

const analyze = (file) => U.analyze(file, { maxCards: cfg.perScan, defaultDpi: cfg.defaultDpi });

// --------------------------------------------------------------- capture
function setCaptureBusy(msg) { $("#capture").innerHTML = `<div class="big-hint"><span class="spinner"></span> ${esc(msg)}</div>`; }

function renderCapture() {
  const f = st.cap.front, b = st.cap.back;
  $("#swap").hidden = !(b && b.cards.length > 1);
  $("#save").disabled = !f || st.busy;
  if (!f && !b) {
    $("#capture").innerHTML = `<div class="big-hint">Scan the <b>front</b> of the card${cfg.perScan > 1 ? "s (left to right = card order)" : ""} with your
      scanner software. It will show up here a few seconds after it's saved.</div>`; return;
  }
  const n = Math.max(f?.cards.length || 0, b?.cards.length || 0);
  const tile = (side, c) => {
    if (!c) return `<div><div class="ph">${side === "back" ? "Flip & scan the back" : "Waiting for front"}</div><div class="cap"></div></div>`;
    const sm = c.centering?.summary;
    return `<div><div class="ph"><img src="${esc(c.thumbUrl)}" alt=""></div><div class="cap">
      ${sm ? window.RRCentering.badge(c.centering) : ""}${!c.ok ? '<span style="color:var(--red)">⚠ couldn\'t find the card edge</span>' : ""}
      <div>${c.dpi} dpi · ${side === "front" ? esc(f.name) : esc(b?.name || "")}</div></div></div>`;
  };
  let h = `<div class="slots">`;
  for (let i = 0; i < n; i++) {
    const num = st.next + i, k = subCards().find((c) => c.card_number === num);
    const g = centeringGrades(window.RRCentering.summary(f?.cards[i]?.centering), window.RRCentering.summary(b?.cards[i]?.centering));
    h += `<div class="slot"><h3>Card #${num}${k?.name ? " · " + esc(k.name) : ""}</h3>
      <div class="pair">${tile("front", f?.cards[i])}${tile("back", b?.cards[i])}</div>
      ${g ? `<div class="small" style="margin-top:6px">Centering allows ${Object.entries(g.companies).map(([co, r]) =>
        `<b style="color:var(--gold)">${co} ${esc(r.grade)}</b>`).join(" · ")}${g.back == null ? ' <span class="muted">(front only)</span>' : ""}</div>` : ""}</div>`;
  }
  $("#capture").innerHTML = h + `</div>`;
}

// ------------------------------------------------------------------ save
async function save() {
  const s = sub(); if (!s || !st.cap.front || st.busy) return;
  const cust = S.customers.find((c) => c.id === s.customer_id);
  st.busy = true; renderNext(); $("#save").textContent = "Saving…";
  const cap = st.cap, stage = st.stage, count = Math.max(cap.front.cards.length, cap.back?.cards.length || 0);
  const nums = Array.from({ length: count }, (_, i) => st.next + i);
  const tag = `${s.code}_${nums.map((n) => "C" + pad3(n)).join("+")}_${stage}`;
  const savedAs = {};
  for (const side of ["front", "back"]) if (cap[side]) {
    const ext = (cap[side].name.match(/\.[^.]+$/) || [".png"])[0].toLowerCase();
    savedAs[side] = cap[side].handle && cfg.organize ? `${s.code}/${tag}_${side}${ext}` : cap[side].name;
  }
  try {
    const done = [];
    for (let i = 0; i < count; i++) {
      const num = nums[i];
      let card = S.cards.find((c) => c.submission_id === s.id && c.card_number === num);
      if (!card) {
        card = await api.insert("cards", { submission_id: s.id, card_number: num, name: "", status: "received" });
        S.cards.push(card); log(`Added card #${num} to ${s.code}.`);
      } else if (card.status === "submitted") {
        Object.assign(card, await api.update("cards", card.id, { status: "received" }));
      }
      for (const side of ["front", "back"]) {
        const c = cap[side]?.cards[i]; if (!c) continue;
        $("#save").textContent = `Uploading #${num} ${side}…`;
        const old = S.scans.find((x) => x.card_id === card.id && x.stage === stage && x.side === side);
        const row = await U.saveSide({ storageKey: cust.storage_key, code: s.code, card, stage, side, c, oldRow: old,
          original: { file: savedAs[side], folder: st.dir?.name || "" }, webLong: cfg.webLong });
        S.scans = S.scans.filter((x) => !(x.card_id === card.id && x.stage === stage && x.side === side)).concat([row]);
      }
      done.push(`<a href="${pageHref("admin.html", `/card/${card.id}`)}" target="_blank">#${num}</a>`);
    }
    // A new card, or a card leaving "submitted", can complete the order or put it back.
    try {
      const fresh = await api.get("submissions", s.id);
      if (fresh) Object.assign(s, fresh);
    } catch { /* the badge catches up on the next load */ }
    if (cfg.organize) await organize(cap, savedAs);
    log(`Saved ${s.code} card ${done.join(", ")} (${STAGE_LABEL[stage]}) to the portal.`, "ok");
    toast(`Saved card ${nums.map((n) => "#" + n).join(" + ")}.`);
    for (const sd of ["front", "back"]) for (const c of cap[sd]?.cards || []) URL.revokeObjectURL(c.thumbUrl);
    st.cap = { front: null, back: null }; st.side = "front"; st.next += count; $("#cardno").value = st.next;
  } catch (e) {
    log(`Save failed: ${e.message}. Nothing was lost — click “Save to portal” to try again.`, "err");
  } finally {
    st.busy = false; $("#save").textContent = "Save to portal";
    renderSub(); renderNext(); renderCapture(); pump();
  }
}

// Move the original scan files into <scan folder>/<submission code>/ with clear names.
async function organize(cap, savedAs) {
  for (const side of ["front", "back"]) {
    const c = cap[side]; if (!c?.handle || !st.dir || !savedAs[side].includes("/")) continue;
    try {
      const [folder, name] = savedAs[side].split("/");
      const sub = await st.dir.getDirectoryHandle(folder, { create: true });
      let target = name, n = 2;
      while (await sub.getFileHandle(target).then(() => true, () => false)) target = name.replace(/(\.[^.]+)$/, `-${n++}$1`);
      const fh = await sub.getFileHandle(target, { create: true });
      const w = await fh.createWritable(); await w.write(await c.handle.getFile()); await w.close();
      await st.dir.removeEntry(c.name);
      st.seen.set(c.name, { done: true });
    } catch (e) { log(`Couldn't move ${c.name} (${e.message}); the original is still in the folder.`, "err"); }
  }
}

// ------------------------------------------------------------------- log
function log(msg, cls = "") {
  const box = $("#log"); if (!box) return;
  const t = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
  box.insertAdjacentHTML("afterbegin", `<div class="${cls}"><span class="muted">${t}</span> ${msg.includes("<a ") ? msg : esc(msg)}</div>`);
}

// ------------------------------------------------- remember the folder (IndexedDB)
function idb() {
  return new Promise((res, rej) => { const r = indexedDB.open("rr-scan", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
async function idbSet(k, v) { const db = await idb(); return new Promise((res, rej) => {
  const t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
async function idbGet(k) { const db = await idb(); return new Promise((res, rej) => {
  const r = db.transaction("kv").objectStore("kv").get(k); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }

start().catch((e) => { app.innerHTML = `<div class="empty">Couldn't start the scan station: ${esc(e.message)}</div>`; });
