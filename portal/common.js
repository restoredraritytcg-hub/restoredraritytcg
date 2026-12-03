// Shared code for the admin portal and the customer view.
const CFG = window.RR_CONFIG || {};
export const DEMO = new URLSearchParams(location.search).has("demo") ||
  !CFG.supabaseUrl || CFG.supabaseUrl.includes("YOUR-PROJECT");

// Cache-bust for local JS/CSS. Bump this together with every `?v=` and
// `<meta name="rr-asset">` (search for the old string). The public footer's
// "build vMM-DDx" is a separate stamp for customer-facing copy.
export const ASSET_VERSION = "20261203a";

// ------------------------------------------------------------ helpers
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const fmtDate = (d) => d ? new Date(d).toLocaleDateString(undefined,
  { month: "short", day: "numeric", year: "numeric" }) : "";
export const fmtDateTime = (d) => d ? new Date(d).toLocaleString(undefined,
  { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";

export const STATUSES = [
  ["submitted", "Submitted online"],
  ["received", "Received"],
  ["in_progress", "Restoration in progress"],
  ["restored", "Restored"],
  ["ready", "Ready for pickup / shipping"],
  ["completed", "Completed"],
];
export const STATUS_LABEL = Object.fromEntries(STATUSES);
export const pill = (s) => `<span class="pill ${esc(s)}">${esc(STATUS_LABEL[s] || s)}</span>`;

// Completed cards can be marked picked up. Hidden when the card isn't Completed,
// and when the row has no picked_up value yet (the SQL hasn't been run).
export function pickedUpBox(card, opts = {}) {
  if (!card || card.status !== "completed" || typeof card.picked_up !== "boolean") return "";
  const when = card.picked_up && card.picked_up_at
    ? ` <span class="muted">· ${esc(fmtDate(card.picked_up_at))}</span>` : "";
  return `<label class="pickup-flag"><input type="checkbox" class="pick pickup" data-card="${esc(card.id || "")}"
    ${card.picked_up ? "checked" : ""} ${opts.editable ? "" : "disabled"}> Picked up${when}</label>`;
}
export function pickedUpNote(card) {
  if (!card || card.status !== "completed" || card.picked_up !== true) return "";
  return ` <span class="muted small">Picked up</span>`;
}
export const STAGE_LABEL = { before: "Before (intake)", progress: "In progress", after: "After (restored)" };
const STAGE_ORDER = ["before", "progress", "after"];
const CORNERS = [["top-left", "Top left"], ["top-right", "Top right"],
                 ["bottom-left", "Bottom left"], ["bottom-right", "Bottom right"]];
const EDGES = [["top", "Top edge"], ["bottom", "Bottom edge"], ["left", "Left edge"], ["right", "Right edge"]];
const LABEL = Object.fromEntries([...CORNERS, ...EDGES]);

export function progressSteps(status) {
  const keys = STATUSES.map((s) => s[0]).filter((k) => k !== "submitted");
  const idx = Math.max(0, keys.indexOf(status));
  const bars = keys.map((_, i) => `<div class="${status !== "submitted" && i <= idx ? "on" : ""}"></div>`).join("");
  const labels = ["Received", "Restoring", "Restored", "Ready", "Done"]
    .map((l, i) => `<span class="${i === idx ? "cur" : ""}">${l}</span>`).join("");
  return `<div class="steps">${bars}</div><div class="steplbl">${labels}</div>`;
}

export function mediaUrl(path) {
  if (!path) return "";
  if (/^https?:|^data:|^blob:/.test(path)) return path;
  if (DEMO) return "demo/" + path;
  return `${CFG.supabaseUrl}/storage/v1/object/public/${CFG.bucket || "portal"}/${path
    .split("/").map(encodeURIComponent).join("/")}`;
}

export function toast(msg, ms = 2600) {
  let t = $("#toast");
  if (!t) { t = document.createElement("div"); t.id = "toast"; t.className = "toast"; document.body.append(t); }
  t.textContent = msg; t.classList.add("on");
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("on"), ms);
}

export const uid = () => (crypto.randomUUID ? crypto.randomUUID()
  : Date.now().toString(36) + Math.random().toString(36).slice(2));

// Shrink big phone photos before upload (keeps storage and data use down).
export async function prepareImage(file, maxSide = 3000) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return { blob: file, ext: (file.name.split(".").pop() || "jpg").toLowerCase() };
  try {
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    if (s === 1 && file.size < 4e6) return { blob: file, ext: file.type.split("/")[1].replace("jpeg", "jpg") };
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
    return { blob, ext: "jpg" };
  } catch { return { blob: file, ext: "jpg" }; }
}

// ------------------------------------------------------------ lightbox
export function installLightbox() {
  if ($("#lb")) return;
  document.body.insertAdjacentHTML("beforeend",
    `<div id="lb" class="fit"><img alt=""></div><div id="lbbar"><button class="btn sm" id="lbfit">Actual size</button>
     <button class="btn sm" id="lbx">Close ✕</button></div>`);
  const lb = $("#lb"), im = lb.querySelector("img"), fit = $("#lbfit");
  const close = () => { lb.classList.remove("on"); im.removeAttribute("src"); };
  document.addEventListener("click", (e) => {
    const t = e.target.closest(".zoom");
    if (!t) return;
    e.preventDefault();
    im.src = t.dataset.full || t.src; lb.classList.add("on", "fit"); fit.textContent = "Actual size";
  });
  lb.addEventListener("click", close); $("#lbx").addEventListener("click", close);
  fit.addEventListener("click", () => { lb.classList.toggle("fit");
    fit.textContent = lb.classList.contains("fit") ? "Actual size" : "Fit to screen"; });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
}

// ---------------------------------------------------------- card report
const img = (path, alt = "", cls = "") => path
  ? `<img class="zoom ${cls}" src="${esc(mediaUrl(path))}" data-full="${esc(mediaUrl(path))}" alt="${esc(alt)}" loading="lazy">`
  : `<div class="muted small">—</div>`;
const fig = (path, cap) => `<figure>${img(path, cap)}<figcaption>${esc(cap)}</figcaption></figure>`;

function sidePanel(scan) {
  const f = scan.files || {}, c = f.corners || {}, e = f.edges || {}, b = f.boxes || {};
  let h = `<div class="panel"><h3>${scan.side === "front" ? "Front" : "Back"}
    <span class="muted small" style="text-transform:none;letter-spacing:0">· ${scan.dpi || ""} dpi · ${esc(fmtDateTime(scan.scanned_at))}</span></h3>`;
  if (!window.RR_CUSTOMER_VIEW) {
    const id = `${esc(scan.stage)}|${esc(scan.side)}`;
    h += `<div class="row" style="margin:-4px 0 10px;gap:6px"><span class="grow"></span>
      <button class="btn sm" data-scanact="rep|${id}" title="Upload a new image for this side; it's cropped and measured like a scan">⤴ Replace</button>
      <button class="btn sm danger" data-scanact="del|${id}">🗑 Delete</button></div>`;
  }
  h += centeringRow(scan);
  h += `<div class="ov">${img(f.web, scan.side)}`;
  for (const [group, cls] of [[e, "e"], [c, "c"]]) {
    for (const [k, path] of Object.entries(group)) {
      const bx = b[k]; if (!bx) continue;
      const st = `left:${bx[0] * 100}%;top:${bx[1] * 100}%;width:${(bx[2] - bx[0]) * 100}%;height:${(bx[3] - bx[1]) * 100}%`;
      h += `<button class="hot ${cls} zoom" style="${st}" data-full="${esc(mediaUrl(path))}" title="${esc(LABEL[k] || k)}" aria-label="${esc(LABEL[k] || k)}"></button>`;
    }
  }
  h += `</div>`;
  if (Object.keys(c).length) {
    h += `<p class="hint">Tap a gold corner or blue edge box to zoom in.</p>`;
    h += `<h4>Corners</h4><div class="corners">${CORNERS.map(([k, l]) => fig(c[k], l)).join("")}</div>`;
    h += `<h4>Edges</h4><div class="hedges">${fig(e.top, "Top edge")}${fig(e.bottom, "Bottom edge")}</div>`;
    h += `<div class="vedges">${fig(e.left, "Left edge")}${fig(e.right, "Right edge")}</div>`;
  }
  return h + `</div>`;
}

function compare(stA, stB, byStage) {
  let h = `<p class="muted small">Same spot, side by side. Tap any image to zoom.</p>`;
  for (const side of ["front", "back"]) {
    const a = byStage[stA]?.[side], b = byStage[stB]?.[side];
    if (!a || !b) continue;
    const fa = a.files || {}, fb = b.files || {};
    h += `<div class="panel" style="margin-top:12px"><h3>${side === "front" ? "Front" : "Back"}</h3><div class="cmp">
      <div></div><div class="h">${esc(STAGE_LABEL[stA])}</div><div class="h">${esc(STAGE_LABEL[stB])}</div>
      <div class="small">Whole card</div><div>${img(fa.web)}</div><div>${img(fb.web)}</div>`;
    for (const [k, l] of CORNERS) h += `<div class="small">${l}</div><div>${img(fa.corners?.[k])}</div><div>${img(fb.corners?.[k])}</div>`;
    for (const [k, l] of EDGES) h += `<div class="small">${l}</div><div>${img(fa.edges?.[k])}</div><div>${img(fb.edges?.[k])}</div>`;
    h += `</div></div>`;
  }
  return h;
}

// ------------------------------------------------- centering → grade caps
// Best grade the centering alone allows, from each company's published standards
// (psacard.com/gradingstandards and cgccards.com/card-grading/grading-scale, read Oct 27, 2026).
// [grade, front, back]: the larger share of the worse axis, rounded, may be at most this (55 = 55/45).
// back null = not stated. CGC publishes numbers for only some grades, so the ones in between are left out.
export const CENTERING_RULES = {
  PSA: { floor: "1", rules: [["10", 55, 75], ["9", 60, 90], ["8", 65, 90], ["7", 70, 90], ["6", 80, 90], ["5", 85, 90], ["3", 90, 90]] },
  CGC: { floor: "3 or lower", rules: [["Pristine 10", 50, 50], ["10", 55, 75], ["9", 60, 90], ["8", 65, null], ["7", 70, null],
                                       ["6", 75, null], ["4.5", 85, null], ["3.5", 90, null]] },
  // beckett.com/grading/scale (owner's screenshots, Oct 27, 2026). Black Label 10 has the same centering as Pristine 10.
  // TODO: 5 and below not added yet.
  BGS: { floor: "5.5 or lower", rules: [["Pristine 10", 50, 55], ["9.5", 55, 60], ["9", 55, 70], ["8", 60, 80],
                                         ["7", 65, 90], ["6", 70, 95]] },
};
const worstShare = (s) => (s?.lr && s?.tb ? Math.round(Math.max(s.lr[0], s.lr[1], s.tb[0], s.tb[1])) : null);

// front/back: RRCentering.summary() results (back may be null). Returns null without a front.
export function centeringGrades(front, back) {
  const f = worstShare(front), b = worstShare(back);
  if (f == null) return null;
  const fits = (r) => f <= r[1] && (b == null || r[2] == null || b <= r[2]);
  const companies = {};
  for (const [co, { floor, rules }] of Object.entries(CENTERING_RULES)) {
    const i = rules.findIndex(fits), up = i < 0 ? rules.at(-1) : rules[i - 1];
    companies[co] = { grade: i < 0 ? floor : rules[i][0],
      next: up && { grade: up[0], front: f > up[1] ? up[1] : null, back: b != null && up[2] != null && b > up[2] ? up[2] : null } };
  }
  return { front: f, back: b, companies };
}

// Admin-only panel above a stage's scans: "PSA 9 · a 10 needs front 55/45 (now 57/43)".
function gradePanel(bySide) {
  if (window.RR_CUSTOMER_VIEW || !window.RRCentering) return "";
  const cen = (s) => (s?.files?.centering?.lines ? s.files.centering : null);
  const fc = cen(bySide.front), bc = cen(bySide.back);
  const g = centeringGrades(window.RRCentering.summary(fc), window.RRCentering.summary(bc));
  if (!g) return "";
  const pair = (x) => `${x}/${100 - x}`;
  const rows = Object.entries(g.companies).map(([co, r]) => {
    const need = r.next && [r.next.front && `front ${pair(r.next.front)} (now ${pair(g.front)})`,
      r.next.back && `back ${pair(r.next.back)} (now ${pair(g.back)})`].filter(Boolean).join(" and ");
    return `<div><b style="color:var(--gold)">${co} ${esc(r.grade)}</b>${need ? `<span class="muted small"> · a ${esc(r.next.grade)} needs ${need}</span>` : ""}</div>`;
  }).join("");
  const unsure = [fc, bc].some((c) => c && c.auto !== false && (Object.values(c.lines).some((l) => l.found === false)
    || window.RRCentering.summary(c).check.length));
  return `<div class="panel grades"><h3 style="margin-top:0">Best grade the centering allows</h3>${rows}
    <p class="muted small" style="margin:8px 0 0">Front ${pair(g.front)}${g.back != null ? ` · back ${pair(g.back)}` : " · back not scanned, so back limits aren't applied"}
    (worse direction). Centering only — corners, edges and surface can still lower the grade.</p>
    ${unsure ? `<p class="small" style="color:var(--gold);margin:6px 0 0">⚠ Some borders weren't measured cleanly — check them with 📐 before trusting this.</p>` : ""}</div>`;
}

// Returns HTML for one card's scans; call wireReport(root) after inserting it.
function centeringRow(scan) {
  const c = scan.files?.centering;
  if (!c?.lines || !window.RRCentering) return "";
  return `<div class="row centering-row"><span class="grow">${window.RRCentering.badge(c)}</span>
    <button class="btn sm" data-center="${esc(scan.stage)}|${esc(scan.side)}">📐 Centering tool</button></div>`;
}

export function renderReport(scans) {
  if (!scans?.length) return `<div class="empty">No scans yet for this card.</div>`;
  const byStage = {};
  for (const s of scans) (byStage[s.stage] ||= {})[s.side] = s;
  const stages = STAGE_ORDER.filter((k) => byStage[k]);
  const tabs = stages.map((k) => [k, STAGE_LABEL[k]]);
  const cmp = byStage.before && stages.length > 1 ? stages[stages.length - 1] : null;
  if (cmp) tabs.push(["compare", "Before / after"]);
  const first = cmp ? "compare" : stages[stages.length - 1];
  let h = `<div class="report"><div class="stagebar">${tabs.map(([k, l]) =>
    `<button data-tab="${k}" class="${k === first ? "on" : ""}">${esc(l)}</button>`).join("")}</div>`;
  for (const k of stages) {
    h += `<section data-pane="${k}" ${k === first ? "" : "hidden"}>${gradePanel(byStage[k])}<div class="sides">${
      ["front", "back"].filter((s) => byStage[k][s]).map((s) => sidePanel(byStage[k][s])).join("")}</div></section>`;
  }
  if (cmp) h += `<section data-pane="compare" ${first === "compare" ? "" : "hidden"}>${compare("before", cmp, byStage)}</section>`;
  return h + `</div>`;
}

// opts: { scans, editable, onSaveCentering(scan, centering), onScanAction("rep"|"del", stage, side, scan) }
export function wireReport(root, opts = {}) {
  $$(".report", root).forEach((r) => r.addEventListener("click", (e) => {
    const ab = e.target.closest("[data-scanact]");
    if (ab) {
      const [act, stage, side] = ab.dataset.scanact.split("|");
      opts.onScanAction?.(act, stage, side, (opts.scans || []).find((x) => x.stage === stage && x.side === side));
      return;
    }
    const cb = e.target.closest("[data-center]");
    if (cb) {
      const [stage, side] = cb.dataset.center.split("|");
      const scan = (opts.scans || []).find((x) => x.stage === stage && x.side === side);
      if (!scan) return;
      const f = scan.files;
      window.RRCentering.open({
        imageUrl: mediaUrl(f.web), centering: f.centering,
        autoCentering: f.centering_auto || (f.centering.auto !== false ? f.centering : null),
        title: `${opts.title ? opts.title + " · " : ""}${side === "front" ? "Front" : "Back"} · ${STAGE_LABEL[stage] || stage}`,
        editable: !!opts.editable,
        onSave: async (c) => { await opts.onSaveCentering(scan, c); },
        onClose: () => opts.onClose && opts.onClose(),
      });
      return;
    }
    const b = e.target.closest("[data-tab]"); if (!b) return;
    $$("[data-tab]", r).forEach((x) => x.classList.toggle("on", x === b));
    $$("[data-pane]", r).forEach((p) => { p.hidden = p.dataset.pane !== b.dataset.tab; });
  }));
}

export function thumbOf(scans) {
  for (const st of ["after", "progress", "before"]) {
    const s = scans.find((x) => x.stage === st && x.side === "front") || scans.find((x) => x.stage === st);
    if (s?.files?.thumb || s?.files?.web) return s.files.thumb || s.files.web;
  }
  return null;
}

// ------------------------------------------------------------- data API
let _sb = null;
async function sb() {
  if (_sb) return _sb;
  const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
  _sb = createClient(CFG.supabaseUrl, CFG.supabaseAnonKey);
  return _sb;
}
const bucket = () => CFG.bucket || "portal";

function apiError(error) {
  const e = new Error(error?.message || String(error || "Request failed"));
  if (error && typeof error === "object") {
    if (error.code) e.code = error.code;
    if (error.status) e.status = error.status;
    else if (error.statusCode) e.status = error.statusCode;
    if (error.name) e.name = error.name;
  }
  return e;
}
const must = ({ data, error }) => { if (error) throw apiError(error); return data; };

// A dead or missing sign-in. Never treat this as "isn't on the admin list".
export function isAuthError(err) {
  if (!err) return false;
  const status = Number(err.status || err.statusCode || 0);
  const code = String(err.code || "");
  const name = String(err.name || "");
  const m = String(err.message || err || "");
  if (status === 401 || code === "PGRST301" || code === "PGRST303") return true;
  if (/AuthSessionMissing/i.test(name) || /AuthSessionMissing/i.test(m)) return true;
  return /jwt|invalid claim|not authenticated|auth session missing|refresh token|invalid token|invalid refresh|session expired/i.test(m);
}

// Postgres / PostgREST "table not created yet". Permission and auth failures are not this.
export function isPermissionError(err) {
  if (!err) return false;
  const code = String(err.code || "");
  const m = String(err.message || "");
  if (code === "42501") return true;
  return /permission denied|row-level security/i.test(m);
}
export function isMissingTableError(err) {
  if (!err || isAuthError(err) || isPermissionError(err)) return false;
  const code = String(err.code || "");
  const m = String(err.message || err || "");
  if (code === "42P01" || code === "PGRST205") return true;
  return /could not find the table|relation ["']?.+["']? does not exist/i.test(m);
}

// Supabase access tokens carry expires_at in seconds. A session with no token,
// or one that is already expired (15s of leeway), is not usable.
export function sessionUsable(session, nowMs = Date.now()) {
  if (!session || !session.access_token) return false;
  if (session.expires_at == null || session.expires_at === "") return true;
  const expMs = Number(session.expires_at) * 1000;
  if (!Number.isFinite(expMs)) return false;
  return expMs > nowMs + 15000;
}

// "login" = show the sign-in form (missing, expired, or auth error).
// "not-admin" = a live session whose is_admin() answer was false.
// "error" = something else failed (network, permission). Don't call that "not an admin".
export function classifyAdminAccess({ session, isAdmin, error, nowMs } = {}) {
  if (error && isAuthError(error)) return "login";
  if (!sessionUsable(session, nowMs)) return error ? "error" : "login";
  if (error) return "error";
  if (isAdmin === true) return "ok";
  if (isAdmin === false) return "not-admin";
  return "error";
}

export function signInMessage(err) {
  const m = String((err && err.message) || err || "");
  if (/invalid login credentials/i.test(m)) return "Wrong email or password. Passwords are case-sensitive.";
  if (/email not confirmed/i.test(m)) return "This login hasn't been confirmed yet. Confirm the user in Supabase → Authentication → Users.";
  if (/rate limit|too many/i.test(m)) return "Too many tries. Wait a minute and try again.";
  if (/fetch|network|load|import|module/i.test(m))
    return "Couldn't reach the sign-in service. Check your connection (turn off any content blocker for this site) and try again.";
  return m || "Sign-in failed. Please try again.";
}

export function pageHref(file, hash = "") {
  const q = new URLSearchParams();
  q.set("v", ASSET_VERSION);
  if (DEMO) q.set("demo", "1");
  const h = hash ? (String(hash).startsWith("#") ? hash : `#${hash}`) : "";
  return `${file}?${q}${h}`;
}

// One follow-up when events arrive while a refresh is already running.
// schedule() debounces so a real resume (hidden tab, installed app, or bfcache)
// becomes a single refresh. A desktop window focus is not a resume.
export function createResumeScheduler(run, {
  debounceMs = 500,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
} = {}) {
  let timer = null;
  let inflight = false;
  let pending = false;
  const kick = () => {
    timer = null;
    if (inflight) { pending = true; return; }
    inflight = true;
    pending = false;
    Promise.resolve()
      .then(() => run())
      .catch((err) => { console.warn("resume refresh:", err); })
      .finally(() => {
        inflight = false;
        if (pending) { pending = false; kick(); }
      });
  };
  return {
    schedule() {
      if (timer != null) clearTimer(timer);
      timer = setTimer(kick, debounceMs);
    },
  };
}

// A desktop click away and back fires window focus (and often a very short
// visibilitychange). That must not reload the portal. Resume only after the
// page was actually hidden, the installed home-screen app is coming back, or
// the browser restored the page from bfcache. Form guards live in the pages
// that call this, because a scheduled refresh still has to skip a rebuild
// while someone is typing.
export const RESUME_HIDDEN_MS = 45000;

export function isStandaloneDisplay(env = {}) {
  const nav = env.navigator || (typeof navigator !== "undefined" ? navigator : null);
  let mm = env.matchMedia;
  if (typeof mm !== "function") mm = typeof matchMedia === "function" ? matchMedia : null;
  if (typeof mm === "function") {
    for (const q of ["(display-mode: standalone)", "(display-mode: minimal-ui)"]) {
      try { if (mm(q)?.matches) return true; } catch { /* some engines reject the query */ }
    }
  }
  return !!(nav && nav.standalone === true);
}

// #/new and #/site are editors even before the first keystroke: routing them
// again replaces the form with "Loading…". Customer, submission, and card
// pages are views until a field is dirty or focused (see readEditingState).
export function hashIsEditorRoute(hash) {
  const path = String(hash || "").replace(/^#/, "").split("?")[0].replace(/^\//, "");
  const top = path.split("/")[0];
  return top === "new" || top === "site";
}

function classNames(el) {
  if (!el) return [];
  if (el.classList && typeof el.classList.contains === "function") return el.classList;
  return String(el.className || "").trim().split(/\s+/).filter(Boolean);
}
function hasClass(el, name) {
  const names = classNames(el);
  if (typeof names.contains === "function") return names.contains(name);
  return names.includes(name);
}
function isHiddenEl(el) {
  if (!el) return true;
  if (el.hidden === true) return true;
  if (el.hidden === false) return false;
  return el.getAttribute?.("hidden") != null;
}
const NON_EDIT_INPUT = new Set(["button", "submit", "reset", "hidden", "image"]);
function inputType(el) {
  return String(el?.type || el?.getAttribute?.("type") || "").toLowerCase();
}
function isLiveField(el) {
  return el?.dataset?.resumeLive === "1" || el?.getAttribute?.("data-resume-live") === "1";
}
function isEditField(el) {
  if (!el || el.disabled) return false;
  const tag = el.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") return !NON_EDIT_INPUT.has(inputType(el) || "text");
  return !!el.isContentEditable;
}
function isDirtyField(el) {
  if (!el) return false;
  const type = inputType(el);
  if (type === "file") return !!(el.files && el.files.length);
  if (!isEditField(el) || isLiveField(el)) return false;
  if (type === "checkbox" || type === "radio") return !!el.checked !== !!el.defaultChecked;
  if (el.tagName === "SELECT") {
    const opts = [...(el.options || [])];
    if (!opts.length) return String(el.value ?? "") !== String(el.defaultValue ?? "");
    const defaults = opts.filter((o) => o.defaultSelected);
    if (!defaults.length) return el.selectedIndex > 0;
    return opts.some((o) => !!o.selected !== !!o.defaultSelected);
  }
  return String(el.value ?? "") !== String(el.defaultValue ?? "");
}
function isFocusedField(el) {
  if (!isEditField(el)) return false;
  return true;
}
function textOf(el) {
  return String(el?.textContent || "").trim();
}
function uploadBusy(doc) {
  for (const id of ["upmsg", "svmsg", "gmsg"]) {
    const text = textOf(doc.getElementById?.(id));
    if (text && !/^saved\b/i.test(text)) return true;
  }
  for (const b of doc.querySelectorAll?.("button") || []) {
    if (b.id === "refresh") continue;
    if (/uploading|finding the card|sending…/i.test(b.textContent || "")) return true;
  }
  return false;
}
function modalOpen(doc) {
  const q = (sel) => doc.querySelector?.(sel);
  if (q(".rrc") || q("dialog[open]") || q("[aria-modal='true']")) return true;
  const dialog = q("[role='dialog']");
  if (dialog && !isHiddenEl(dialog)) return true;
  const lb = doc.getElementById?.("lb");
  if (lb && hasClass(lb, "on")) return true;
  for (const box of doc.querySelectorAll?.(".rrcs") || []) if (!isHiddenEl(box)) return true;
  return false;
}

// Snapshot of "don't rebuild the page". `unsavedCapture` is the scan station's
// in-memory front/back that has not been saved yet (it is not a form field).
export function readEditingState(doc = document, hash = "", extra = {}) {
  const fields = [...(doc?.querySelectorAll?.("input, textarea, select") || [])];
  const sv = doc?.getElementById?.("svbody");
  const active = doc?.activeElement;
  return {
    hash: hash || "",
    editorRoute: hashIsEditorRoute(hash),
    adjustServicesOpen: !!(sv && !isHiddenEl(sv)),
    modalOpen: doc ? modalOpen(doc) : false,
    focusedField: !!(active && isFocusedField(active)),
    dirtyField: fields.some(isDirtyField),
    uploadOpen: fields.some((el) => inputType(el) === "file" && el.files && el.files.length) || (doc ? uploadBusy(doc) : false),
    unsavedCapture: !!extra.unsavedCapture,
  };
}

export function editingBlocksResume(state = {}) {
  return !!(state.editorRoute || state.adjustServicesOpen || state.modalOpen
    || state.focusedField || state.dirtyField || state.uploadOpen || state.unsavedCapture);
}

// Automatic resume must not hard-reload or re-render while a form is open.
// The Refresh button and the first load pass manual:true and always proceed.
export function planResumeRefresh({ manual = false, blocked = false } = {}) {
  if (manual || !blocked) return { stale: true, render: true, defer: false };
  return { stale: false, render: false, defer: true };
}

export function watchResume(run, opts = {}) {
  const sched = createResumeScheduler(run, opts);
  const hiddenMs = opts.hiddenMs ?? RESUME_HIDDEN_MS;
  const now = opts.now || (() => Date.now());
  const standalone = opts.standalone || (() => isStandaloneDisplay());
  let hiddenAt = document.visibilityState === "hidden" ? now() : null;
  const awayLongEnough = () => hiddenAt != null && now() - hiddenAt >= hiddenMs;
  const onVis = () => {
    if (document.visibilityState === "hidden") {
      if (hiddenAt == null) hiddenAt = now();
      return;
    }
    if (document.visibilityState !== "visible") return;
    const resume = standalone() || awayLongEnough();
    hiddenAt = null;
    if (resume) sched.schedule();
  };
  // pageshow covers the first display and bfcache (event.persisted). The
  // refresh handler applies the same form guards as a long hide.
  const onPage = (event) => {
    if (event?.persisted || document.visibilityState === "visible") sched.schedule();
  };
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("pageshow", onPage);
  return () => {
    document.removeEventListener("visibilitychange", onVis);
    window.removeEventListener("pageshow", onPage);
  };
}

// The installed home-screen app can keep an old copy of this page. When the
// server HTML names a newer rr-asset version, go there once so the new JS/CSS
// URLs load. A loop guard covers the case where the document itself is still cached.
export async function reloadIfCodeIsStale({
  demo = DEMO,
  version = ASSET_VERSION,
  fetchHtml,
  replace,
  storage,
  href,
} = {}) {
  if (demo) return false;
  const read = storage || {
    get: () => { try { return sessionStorage.getItem("rr-asset-reload"); } catch { return null; } },
    set: (v) => { try { sessionStorage.setItem("rr-asset-reload", v); } catch { /* private mode */ } },
  };
  let html = "";
  try {
    html = fetchHtml ? await fetchHtml() : await defaultAssetHtml();
  } catch {
    return false;
  }
  if (html == null || html === false) return false;
  const m = String(html).match(/name="rr-asset"\s+content="([^"]+)"/);
  if (!m || m[1] === version) return false;
  if (read.get() === m[1]) return false;
  read.set(m[1]);
  const next = new URL(href || location.href);
  next.searchParams.set("v", m[1]);
  (replace || ((url) => location.replace(url)))(next.href);
  return true;
}
async function defaultAssetHtml() {
  if (location.protocol === "file:") return null;
  const res = await fetch(location.pathname, { cache: "no-store", headers: { Accept: "text/html" } });
  if (!res.ok) return null;
  return res.text();
}

// Newest intake first. A parseable created_at beats a missing or invalid one.
// Equal timestamps (including two missing ones) break the tie by id descending,
// then by submission code descending, so the order does not depend on fetch order.
export function intakeMillis(row) {
  if (!row) return null;
  const raw = row.created_at;
  if (raw == null || raw === "") return null;
  if (raw instanceof Date) {
    const t = raw.getTime();
    return Number.isFinite(t) ? t : null;
  }
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const t = Date.parse(raw);
  return Number.isFinite(t) ? t : null;
}
function compareTextDesc(a, b) {
  const sa = a == null ? "" : String(a);
  const sb = b == null ? "" : String(b);
  if (sa === sb) return 0;
  return sa < sb ? 1 : -1;
}
export function compareIntakesNewestFirst(a, b) {
  const ta = intakeMillis(a);
  const tb = intakeMillis(b);
  if (ta !== tb) {
    if (ta == null) return 1;
    if (tb == null) return -1;
    return tb - ta;
  }
  return compareTextDesc(a && a.id, b && b.id) || compareTextDesc(a && a.code, b && b.code);
}
export function sortIntakesNewestFirst(rows) {
  return [...(rows || [])].sort(compareIntakesNewestFirst);
}

// PostgREST page order for submissions. created_at descending puts the newest
// intakes on the first page; id descending is a total order, so a later page
// cannot skip or repeat a row. nullsFirst:false keeps missing timestamps last.
export const INTAKE_PAGE_ORDER = Object.freeze([
  Object.freeze(["created_at", Object.freeze({ ascending: false, nullsFirst: false })]),
  Object.freeze(["id", Object.freeze({ ascending: false })]),
]);
const PAGE_SIZE = 1000;

export async function fetchAll(client, table) {
  const out = [];
  const order = table === "submissions" ? INTAKE_PAGE_ORDER : null;
  for (let from = 0; ; from += PAGE_SIZE) {
    let query = client.from(table).select("*");
    if (order) {
      for (const [column, opts] of order) query = query.order(column, opts);
    }
    const rows = must(await query.range(from, from + PAGE_SIZE - 1));
    out.push(...(rows || []));
    if (!rows || rows.length < PAGE_SIZE) {
      return table === "submissions" ? sortIntakesNewestFirst(out) : out;
    }
  }
}

// grading_lots / grading_stage_events shipped after the rest of the portal.
// A missing table is a warning and an empty list. Auth and permission errors propagate.
export async function readGradingTables(fetchTable) {
  const names = ["grading_lots", "grading_stage_events"];
  const out = { gradingTablesReady: true, grading_lots: [], grading_stage_events: [] };
  await Promise.all(names.map(async (t) => {
    try {
      out[t] = await fetchTable(t);
    } catch (err) {
      if (!isMissingTableError(err)) throw err;
      console.warn(`Grading table ${t} is not in the database yet. Run supabase/RUN-NEXT-in-Supabase.sql when grading lots should load.`);
      out[t] = [];
      out.gradingTablesReady = false;
    }
  }));
  return out;
}

export const realApi = {
  // customer
  async portalGet(token) { return must(await (await sb()).rpc("portal_get", { p_token: token })); },
  async customerUpload(token, storageKey, file, caption, cardId, source = "customer", submissionCode = null) {
    const c = await sb();
    const { blob, ext } = await prepareImage(file);
    const path = `u/${storageKey}/${uid()}.${ext}`;
    must(await c.storage.from(bucket()).upload(path, blob, { contentType: blob.type || "image/jpeg" }));
    must(await c.rpc("portal_add_photo", { p_token: token, p_path: path, p_caption: caption || "",
      p_card_id: cardId || null, p_submission_code: submissionCode, p_source: source }));
    return path;
  },
  async customerDeletePhoto(token, id) {
    return must(await (await sb()).rpc("portal_delete_photo", { p_token: token, p_photo_id: id }));
  },
  // admin
  async session() { return (await (await sb()).auth.getSession()).data.session; },
  // New access token. getSession() only reads the stored session, which may already be expired.
  async refreshSession() {
    const c = await sb();
    const { data, error } = await c.auth.refreshSession();
    if (error) throw apiError(error);
    return data?.session || null;
  },
  async signIn(email, password) { must(await (await sb()).auth.signInWithPassword({ email, password })); },
  async signOut() { await (await sb()).auth.signOut(); },
  async isAdmin() { return must(await (await sb()).rpc("is_admin")); },
  async loadAll() {
    const c = await sb();
    const [customers, submissions, cards, scans, photos] = await Promise.all(
      ["customers", "submissions", "cards", "scans", "photos"].map((t) => fetchAll(c, t)));
    const grading = await readGradingTables((t) => fetchAll(c, t));
    return { customers, submissions, cards, scans, photos, ...grading };
  },
  async insert(table, row) { return must(await (await sb()).from(table).insert(row).select().single()); },
  async update(table, id, patch) { return must(await (await sb()).from(table).update(patch).eq("id", id).select().single()); },
  // One update for many rows, so a bulk status change is a single statement
  // and the order-completion trigger sees every selected card together.
  async updateMany(table, ids, patch) {
    if (!ids?.length) return [];
    return must(await (await sb()).from(table).update(patch).in("id", ids).select());
  },
  async get(table, id) { return must(await (await sb()).from(table).select("*").eq("id", id).maybeSingle()); },
  async remove(table, id) { must(await (await sb()).from(table).delete().eq("id", id)); },
  async adminUpload(storageKey, file) {
    const c = await sb();
    const { blob, ext } = await prepareImage(file);
    const path = `p/${storageKey}/${uid()}.${ext}`;
    must(await c.storage.from(bucket()).upload(path, blob, { contentType: blob.type || "image/jpeg" }));
    return path;
  },
  async removeFiles(paths) {
    if (paths.length) must(await (await sb()).storage.from(bucket()).remove(paths));
  },
  async putFile(path, blob) {
    must(await (await sb()).storage.from(bucket()).upload(path, blob,
      { contentType: blob.type || "image/jpeg", upsert: true, cacheControl: "31536000" }));
    return path;
  },
  async upsert(table, row, onConflict) {
    return must(await (await sb()).from(table).upsert(row, { onConflict }).select().single());
  },
  async newLink(customerId) { return must(await (await sb()).rpc("admin_new_link", { p_customer: customerId })); },
  async select(table) { return fetchAll(await sb(), table); },
};

// Demo stand-in for the database trigger in
// supabase/2026-11-24_order_completed_when_cards_completed.sql.
// Every card completed → order completed, and the previous order status is kept.
// A later card leaving completed puts the order back. Zero cards never completes it.
// A status saved on the order itself is left alone (auto_completed_from is cleared there).
function syncOrderCompletion(store, submissionId) {
  if (!submissionId) return;
  const sub = store.submissions.find((s) => s.id === submissionId);
  if (!sub) return;
  const cards = store.cards.filter((c) => c.submission_id === submissionId);
  const allDone = cards.length > 0 && cards.every((c) => c.status === "completed");
  if (allDone) {
    if (sub.status !== "completed") {
      sub.auto_completed_from = sub.status;
      sub.status = "completed";
      sub.updated_at = new Date().toISOString();
    }
    return;
  }
  if (sub.status === "completed" && sub.auto_completed_from) {
    sub.status = sub.auto_completed_from;
    sub.auto_completed_from = null;
    sub.updated_at = new Date().toISOString();
  }
}

// Demo backend: in-memory copy of demo/demo-data.js so the portal can be
// tried before Supabase is set up. Nothing is saved.
// Same rule as cards_picked_up_guard: the flag only sticks on a Completed card.
function normalizePickedUp(card, { backfill = false } = {}) {
  if (typeof card.picked_up !== "boolean") card.picked_up = backfill && card.status === "completed";
  if (card.status !== "completed" || !card.picked_up) {
    card.picked_up = false;
    card.picked_up_at = null;
  } else if (!card.picked_up_at) {
    card.picked_up_at = card.updated_at || new Date().toISOString();
  }
  return card;
}
function demoStore() {
  if (!window._rrDemo) {
    const d = JSON.parse(JSON.stringify(window.RR_DEMO || {
      customers: [], submissions: [], cards: [], scans: [], photos: [] }));
    // Cards already Completed in the sample data count as picked up, matching the SQL backfill.
    (d.cards || []).forEach((c) => normalizePickedUp(c, { backfill: true }));
    window._rrDemo = d;
  }
  return window._rrDemo;
}
export const demoApi = {
  async portalGet(token) {
    const d = demoStore(), c = d.customers.find((x) => x.share_token === token);
    if (!c) return null;
    return {
      customer: { name: c.name, storage_key: c.storage_key },
      submissions: sortIntakesNewestFirst(d.submissions.filter((s) => s.customer_id === c.id)).map((s) => ({
          ...s, internal_notes: undefined,
          grading_lots: (d.grading_lots || []).filter((l) => l.submission_id === s.id).map((l) => ({ ...l, internal_notes: undefined })),
          cards: d.cards.filter((k) => k.submission_id === s.id).sort((a, b) => a.card_number - b.card_number)
            .map((k) => ({ ...k, internal_notes: undefined, scans: d.scans.filter((x) => x.card_id === k.id) })),
        })),
      photos: d.photos.filter((p) => p.customer_id === c.id),
    };
  },
  async customerUpload(token, storageKey, file, caption, cardId) {
    const d = demoStore(), c = d.customers.find((x) => x.share_token === token);
    const k = d.cards.find((x) => x.id === cardId);
    d.photos.push({ id: uid(), customer_id: c.id, card_id: cardId || null, submission_id: k?.submission_id || null,
      path: URL.createObjectURL(file), source: "customer", caption: caption || "", created_at: new Date().toISOString() });
  },
  async customerDeletePhoto(token, id) { const d = demoStore(); d.photos = d.photos.filter((p) => p.id !== id); return true; },
  async session() {
    return { user: { email: "demo@restoredrarity" }, access_token: "demo",
      expires_at: Math.floor(Date.now() / 1000) + 3600 };
  },
  async refreshSession() { return this.session(); },
  async signIn() {}, async signOut() {}, async isAdmin() { return true; },
  async loadAll() { // copies, so the admin page's own bookkeeping doesn't double-add rows
    const d = demoStore();
    const out = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, Array.isArray(v) ? [...v] : v]));
    out.submissions = sortIntakesNewestFirst(out.submissions);
    if (!Array.isArray(out.grading_lots)) out.grading_lots = [];
    if (!Array.isArray(out.grading_stage_events)) out.grading_stage_events = [];
    out.gradingTablesReady = true;
    return out;
  },
  async insert(table, row) {
    const d = demoStore(), r = { id: uid(), created_at: new Date().toISOString(), ...row };
    if (table === "customers") Object.assign(r, { share_token: uid().replace(/-/g, ""), storage_key: uid().slice(0, 12) });
    if (table === "submissions") {
      r.code ||= "RR-" + (1 + Math.max(1000, ...d.submissions.map((x) => +x.code.slice(3) || 0)));
      r.auto_completed_from ??= null;
    }
    d[table].push(r);
    if (table === "cards") {
      normalizePickedUp(r);
      syncOrderCompletion(d, r.submission_id);
    }
    return r;
  },
  async update(table, id, patch) {
    const d = demoStore(), r = d[table].find((x) => x.id === id);
    const oldStatus = r.status, oldSub = r.submission_id;
    Object.assign(r, patch);
    // Editing the order status by hand forgets an automatic completion.
    if (table === "submissions" && Object.prototype.hasOwnProperty.call(patch, "status")
        && patch.status !== oldStatus && !Object.prototype.hasOwnProperty.call(patch, "auto_completed_from")) {
      r.auto_completed_from = null;
    }
    // Any card save rechecks the order, matching the database trigger
    // (a bulk "Completed" on cards that are already completed still counts).
    if (table === "cards") {
      normalizePickedUp(r);
      syncOrderCompletion(d, r.submission_id);
      if (oldSub !== r.submission_id) syncOrderCompletion(d, oldSub);
    }
    return r;
  },
  async updateMany(table, ids, patch) {
    const rows = [];
    for (const id of ids || []) rows.push(await this.update(table, id, patch));
    return rows;
  },
  async get(table, id) { return demoStore()[table]?.find((x) => x.id === id) || null; },
  async remove(table, id) {
    const d = demoStore();
    const row = (d[table] || []).find((x) => x.id === id);
    d[table] = d[table].filter((x) => x.id !== id);
    if (table === "cards" && row) syncOrderCompletion(d, row.submission_id);
  },
  async adminUpload(storageKey, file) { return URL.createObjectURL(file); },
  async removeFiles() {},
  async putFile(path, blob) { return URL.createObjectURL(blob); },
  async upsert(table, row, onConflict) {
    const d = demoStore(), keys = onConflict.split(",");
    d[table] ||= [];
    const ex = d[table].find((r) => keys.every((k) => r[k] === row[k]));
    if (ex) { Object.assign(ex, row); return ex; }
    const r = { id: uid(), ...row }; d[table].push(r); return r;
  },
  async newLink(customerId) { const c = demoStore().customers.find((x) => x.id === customerId);
    c.share_token = uid().replace(/-/g, ""); return c.share_token; },
  async select(table) { return [...(demoStore()[table] || [])]; },
};

export const api = DEMO ? demoApi : realApi;

// Renew the stored session before a data reload. Demo never hits the network.
// A missing or rejected session returns null (show the sign-in form). Other failures throw.
export async function renewSession() {
  if (DEMO) return api.session();
  try {
    const session = await api.refreshSession();
    return sessionUsable(session) ? session : null;
  } catch (err) {
    if (isAuthError(err)) return null;
    throw err;
  }
}

export function customerLink(token) {
  const base = location.origin + location.pathname.replace(/[^/]*$/, "");
  return `${base}view.html${DEMO ? "?demo" : ""}#t=${token}`;
}

// "Add to Home Screen" tip for iPhone/iPad Safari (they have no install prompt of their own).
// Shown until dismissed; never inside the installed app.
export function installHint(appName) {
  const ios = /iP(hone|od|ad)/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const installed = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  let dismissed = false;
  try { dismissed = localStorage.getItem("rr-install-hint") === "no"; } catch {}
  if (!ios || installed || dismissed || $("#install-hint")) return;
  const d = document.createElement("div");
  d.id = "install-hint"; d.className = "install-hint";
  d.innerHTML = `<span>Install <b>${esc(appName)}</b> as an app: tap <b>Share</b>
    <svg width="14" height="16" viewBox="0 0 14 16" aria-label="Share icon" style="vertical-align:-2px"><path d="M7 1v9M3.5 4.5 7 1l3.5 3.5M2 7v7.5h10V7" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>
    then <b>Add to Home Screen</b>.</span><button type="button" aria-label="Dismiss">✕</button>`;
  d.querySelector("button").onclick = () => { d.remove(); try { localStorage.setItem("rr-install-hint", "no"); } catch {} };
  document.body.prepend(d);
}
