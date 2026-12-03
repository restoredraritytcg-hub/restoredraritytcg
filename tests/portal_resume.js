// Home-screen resume: session expiry must not look like "not an admin",
// resume events collapse into one refresh, and grading tables load without
// hiding auth errors. Run: node tests/portal_resume.js
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let failed = 0, passed = 0;
function check(name, cond) {
  if (cond) { passed++; console.log("ok  " + name); }
  else { failed++; console.error("FAIL " + name); }
}

const VERSION = "20261203a";
const root = path.join(__dirname, "..");

// ---- load portal/common.js with a browser stand-in (demo, so nothing calls Supabase)
const listeners = {};
const sandbox = {
  console,
  URL, URLSearchParams, Promise, setTimeout, clearTimeout, queueMicrotask,
  listeners,
  window: null,
  document: {
    visibilityState: "visible",
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    removeEventListener(type, fn) {
      const list = listeners[type] || [];
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    createElement() { return {}; },
    body: { prepend() {}, append() {} },
  },
  location: {
    search: "?demo",
    href: "http://localhost/portal/admin.html?demo",
    pathname: "/portal/admin.html",
    protocol: "http:",
    origin: "http://localhost",
    replace() {},
  },
  navigator: { userAgent: "node", platform: "Linux", maxTouchPoints: 0 },
  sessionStorage: { getItem() { return null; }, setItem() {} },
  localStorage: { getItem() { return null; }, setItem() {} },
  crypto: { randomUUID: () => "00000000-0000-4000-8000-000000000000" },
  fetch: async () => { throw new Error("fetch should not run in these tests"); },
  matchMedia: () => ({ matches: false }),
};
sandbox.window = {
  RR_CONFIG: { supabaseUrl: "https://example.supabase.co", supabaseAnonKey: "k", bucket: "portal" },
  addEventListener(type, fn) { (listeners["win:" + type] ||= []).push(fn); },
  removeEventListener(type, fn) {
    const list = listeners["win:" + type] || [];
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  },
  location: sandbox.location,
};
let src = fs.readFileSync(path.join(root, "portal/common.js"), "utf8");
src = src.replace(/^export /gm, "");
const C = {};
vm.runInNewContext(src + `\n;Object.assign(__out, {
  ASSET_VERSION, isAuthError, isPermissionError, isMissingTableError, sessionUsable,
  classifyAdminAccess, signInMessage, pageHref, createResumeScheduler, watchResume,
  reloadIfCodeIsStale, readGradingTables, renewSession, DEMO,
  RESUME_HIDDEN_MS, isStandaloneDisplay, hashIsEditorRoute, readEditingState,
  editingBlocksResume, planResumeRefresh
});`, { ...sandbox, __out: C });

check("asset version constant", C.ASSET_VERSION === VERSION);
check("demo mode in the stand-in", C.DEMO === true);

const future = Math.floor(Date.now() / 1000) + 3600;
const past = Math.floor(Date.now() / 1000) - 120;
const live = { access_token: "tok", expires_at: future, user: { email: "owner@example.com" } };
const expired = { access_token: "tok", expires_at: past, user: { email: "owner@example.com" } };

check("expired session is not usable", C.sessionUsable(expired) === false);
check("live session is usable", C.sessionUsable(live) === true);
check("session without a token is not usable", C.sessionUsable({ user: {} }) === false);
check("null session is not usable", C.sessionUsable(null) === false);

const jwt = Object.assign(new Error("JWT expired"), { code: "PGRST301", status: 401 });
const missing = Object.assign(new Error("Could not find the table 'public.grading_lots' in the schema cache"), { code: "PGRST205" });
const relation = Object.assign(new Error('relation "public.grading_stage_events" does not exist'), { code: "42P01" });
const denied = Object.assign(new Error("permission denied for table grading_lots"), { code: "42501" });
const network = new Error("Failed to fetch");
const sessionMissing = Object.assign(new Error("Auth session missing!"), { name: "AuthSessionMissingError" });

check("JWT expired is an auth error", C.isAuthError(jwt));
check("auth session missing is an auth error", C.isAuthError(sessionMissing));
check("refresh token failure is an auth error", C.isAuthError(new Error("Invalid Refresh Token: Refresh Token Not Found")));
check("missing table is not an auth error", !C.isAuthError(missing));
check("permission denied is not an auth error", !C.isAuthError(denied));
check("network failure is not an auth error", !C.isAuthError(network));
check("missing table detected", C.isMissingTableError(missing) && C.isMissingTableError(relation));
check("JWT is not a missing table", !C.isMissingTableError(jwt));
check("permission denied is not a missing table", !C.isMissingTableError(denied));
check("permission denied detected", C.isPermissionError(denied));

// The bug: isAdmin().catch(() => false) turned an expired session into "not on the admin list".
check("expired session + isAdmin false shows sign-in",
  C.classifyAdminAccess({ session: expired, isAdmin: false }) === "login");
check("auth error inside isAdmin shows sign-in",
  C.classifyAdminAccess({ session: live, isAdmin: false, error: jwt }) === "login");
check("no session shows sign-in", C.classifyAdminAccess({ session: null, isAdmin: false }) === "login");
check("live session that is not an admin stays not-admin",
  C.classifyAdminAccess({ session: live, isAdmin: false }) === "not-admin");
check("live admin session is ok", C.classifyAdminAccess({ session: live, isAdmin: true }) === "ok");
check("network error is not 'not an admin'",
  C.classifyAdminAccess({ session: null, error: network }) === "error");
check("permission error on a live session is not 'not an admin'",
  C.classifyAdminAccess({ session: live, error: denied }) === "error");

(async () => {
  const session = await C.renewSession();
  check("demo renewSession returns a usable session", C.sessionUsable(session));

  const ready = await C.readGradingTables(async (t) => [{ id: t }]);
  check("grading tables load", ready.gradingTablesReady === true
    && ready.grading_lots[0].id === "grading_lots"
    && ready.grading_stage_events[0].id === "grading_stage_events");

  const warns = [];
  const origWarn = console.warn;
  console.warn = (m) => warns.push(String(m));
  const absent = await C.readGradingTables(async () => { throw missing; });
  console.warn = origWarn;
  check("missing grading tables are empty and not fatal",
    absent.gradingTablesReady === false && absent.grading_lots.length === 0 && absent.grading_stage_events.length === 0);
  check("missing grading tables warn", warns.length === 2);

  let threw = false;
  try {
    await C.readGradingTables(async (t) => {
      if (t === "grading_lots") throw missing;
      throw jwt;
    });
  } catch (err) {
    threw = err === jwt || /JWT expired/.test(err.message);
  }
  check("auth error while loading grading tables is not swallowed", threw);

  // Debounce: two schedules before the timer fires become one run.
  let runs = 0;
  let queued = [];
  const debounced = C.createResumeScheduler(() => { runs++; }, {
    debounceMs: 500,
    setTimer(fn) { queued.push(fn); return queued.length; },
    clearTimer(id) { queued[id - 1] = null; },
  });
  debounced.schedule();
  debounced.schedule();
  const liveTimers = queued.filter(Boolean);
  check("rapid resume events share one timer", liveTimers.length === 1);
  await liveTimers[0]();
  check("debounced resume runs once", runs === 1);

  // Overlap: a second kick while the first refresh is in flight runs once more, not in parallel.
  let active = 0, maxActive = 0, overlapRuns = 0, release = null;
  const overlap = C.createResumeScheduler(() => {
    overlapRuns++;
    active++;
    maxActive = Math.max(maxActive, active);
    return new Promise((r) => { release = () => { active--; r(); }; });
  }, {
    debounceMs: 1,
    setTimer(fn) { fn(); return 1; },
    clearTimer() {},
  });
  overlap.schedule();
  overlap.schedule();
  await Promise.resolve();
  check("second resume waits", overlapRuns === 1 && maxActive === 1 && typeof release === "function");
  release();
  await new Promise((r) => setTimeout(r, 0));
  check("queued resume runs after the first finishes", overlapRuns === 2 && maxActive === 1);
  if (typeof release === "function" && active > 0) release();

  // Desktop focus never refreshes. A short hide does not either. A real hide,
  // the installed app, and bfcache do. Form guards are applied by the pages.
  check("resume waits 45 seconds, inside the 30–60s window", C.RESUME_HIDDEN_MS >= 30000 && C.RESUME_HIDDEN_MS <= 60000);
  check("desktop display is not standalone", C.isStandaloneDisplay({
    matchMedia: () => ({ matches: false }), navigator: { standalone: false },
  }) === false);
  check("display-mode standalone is the installed app", C.isStandaloneDisplay({
    matchMedia: (q) => ({ matches: q === "(display-mode: standalone)" }), navigator: {},
  }) === true);
  check("iOS home screen navigator.standalone is the installed app", C.isStandaloneDisplay({
    matchMedia: () => ({ matches: false }), navigator: { standalone: true },
  }) === true);

  let resumed = 0;
  let timerFn = null;
  let now = 1_000_000;
  const arm = (extra = {}) => C.watchResume(() => { resumed++; }, {
    debounceMs: 400,
    now: () => now,
    hiddenMs: C.RESUME_HIDDEN_MS,
    standalone: () => false,
    setTimer(fn) { timerFn = fn; return 1; },
    clearTimer() { timerFn = null; },
    ...extra,
  });
  sandbox.document.visibilityState = "visible";
  let stop = arm();
  check("desktop focus is not a resume listener", !(listeners["win:focus"] || []).length);
  check("desktop focus alone does not schedule", timerFn == null);
  sandbox.document.visibilityState = "hidden";
  listeners.visibilitychange.at(-1)();
  now += 5_000;
  sandbox.document.visibilityState = "visible";
  listeners.visibilitychange.at(-1)();
  check("a 5s hide on the desktop does not schedule", timerFn == null);
  sandbox.document.visibilityState = "hidden";
  listeners.visibilitychange.at(-1)();
  now += C.RESUME_HIDDEN_MS - 1;
  sandbox.document.visibilityState = "visible";
  listeners.visibilitychange.at(-1)();
  check("hiding for just under the threshold does not schedule", timerFn == null);
  sandbox.document.visibilityState = "hidden";
  listeners.visibilitychange.at(-1)();
  now += C.RESUME_HIDDEN_MS;
  sandbox.document.visibilityState = "visible";
  listeners.visibilitychange.at(-1)();
  check("hiding for the full threshold schedules one refresh", timerFn != null);
  await timerFn();
  check("that long hide ran one refresh", resumed === 1);
  timerFn = null;
  listeners["win:pageshow"].at(-1)({ persisted: true });
  check("bfcache pageshow schedules", timerFn != null);
  timerFn = null;
  sandbox.document.visibilityState = "visible";
  listeners["win:pageshow"].at(-1)({ persisted: false });
  check("pageshow while visible schedules", timerFn != null);
  timerFn = null;
  sandbox.document.visibilityState = "hidden";
  listeners["win:pageshow"].at(-1)({ persisted: false });
  check("ordinary pageshow while hidden does not schedule", timerFn == null);
  listeners["win:pageshow"].at(-1)({ persisted: true });
  check("bfcache pageshow schedules even if the visibility flag has not flipped", timerFn != null);
  stop();
  timerFn = null;
  resumed = 0;
  now = 2_000_000;
  sandbox.document.visibilityState = "visible";
  stop = arm({ standalone: () => true });
  sandbox.document.visibilityState = "hidden";
  listeners.visibilitychange.at(-1)();
  now += 1000;
  sandbox.document.visibilityState = "visible";
  listeners.visibilitychange.at(-1)();
  check("installed app refreshes after a short hide", timerFn != null);
  await timerFn();
  check("installed app short hide ran one refresh", resumed === 1);
  stop();

  const replaced = [];
  const stored = {};
  const stale = await C.reloadIfCodeIsStale({
    demo: false,
    version: VERSION,
    href: "http://localhost/portal/admin.html?demo=1",
    fetchHtml: async () => '<meta name="rr-asset" content="20261201c">',
    replace: (url) => replaced.push(url),
    storage: { get: () => stored.v || null, set: (v) => { stored.v = v; } },
  });
  check("newer rr-asset reloads once", stale === true && replaced.length === 1 && /[?&]v=20261201c/.test(replaced[0]) && /demo=1/.test(replaced[0]));
  const again = await C.reloadIfCodeIsStale({
    demo: false,
    version: VERSION,
    href: "http://localhost/portal/admin.html",
    fetchHtml: async () => '<meta name="rr-asset" content="20261201c">',
    replace: (url) => replaced.push(url),
    storage: { get: () => stored.v || null, set: (v) => { stored.v = v; } },
  });
  check("stale reload does not loop", again === false && replaced.length === 1);
  const same = await C.reloadIfCodeIsStale({
    demo: false,
    version: VERSION,
    fetchHtml: async () => `<meta name="rr-asset" content="${VERSION}">`,
    replace: () => { throw new Error("should not navigate"); },
  });
  check("matching rr-asset does not reload", same === false);
  const skipped = await C.reloadIfCodeIsStale({
    demo: true,
    fetchHtml: async () => { throw new Error("demo must not fetch"); },
  });
  check("demo does not check the asset version", skipped === false);

  // Cache-bust is the same string on every local JS/CSS reference we ship.
  const htmlFiles = [
    "index.html", "404.html", "privacy/index.html",
    "card-cleaning/index.html", "centering-calculator/index.html", "crease-repair/index.html",
    "gallery/index.html", "grade-ready-evaluation/index.html", "grading-submission/index.html",
    "slab-cracking/index.html",
    "portal/admin.html", "portal/view.html", "portal/scan.html", "portal/check.html",
  ];
  for (const file of htmlFiles) {
    const html = fs.readFileSync(path.join(root, file), "utf8");
    check(file + " names rr-asset", html.includes(`name="rr-asset" content="${VERSION}"`));
    const refs = [...html.matchAll(/\b(?:src|href)="([^"]+\.(?:js|css|webmanifest)(?:\?[^"]*)?)"/g)].map((m) => m[1]);
    const local = refs.filter((u) => !/^https?:/i.test(u));
    check(file + " has local assets", local.length > 0);
    for (const u of local) check(file + " " + u, u.includes("v=" + VERSION));
  }
  const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
  check("homepage module import is cache-busted", index.includes('pricing-defaults.js?v=' + VERSION));
  check("homepage still credits 10Point", index.includes("10pointstudios.com/?utm_source=restoredrarity"));

  for (const file of fs.readdirSync(path.join(root, "portal")).filter((f) => f.endsWith(".js"))) {
    const js = fs.readFileSync(path.join(root, "portal", file), "utf8");
    for (const spec of js.matchAll(/(?:from|import\()\s*["'](\.[^"']+)["']/g)) {
      check(file + " import " + spec[1], spec[1].includes("?v=" + VERSION));
    }
    check(file + " has no service worker", !/serviceWorker\.register/.test(js));
  }
  const admin = fs.readFileSync(path.join(root, "portal/admin.js"), "utf8");
  const scan = fs.readFileSync(path.join(root, "portal/scan.js"), "utf8");
  check("admin does not treat isAdmin errors as false", !/isAdmin\(\)\.catch/.test(admin));
  check("scan does not treat isAdmin errors as false", !/isAdmin\(\)\.catch/.test(scan));
  check("admin refresh uses renewSession", admin.includes("renewSession("));
  check("scan refresh uses renewSession", scan.includes("renewSession("));
  const view = fs.readFileSync(path.join(root, "portal/view.js"), "utf8");
  check("view refreshes on resume", view.includes("watchResume("));
  const grading = fs.readFileSync(path.join(root, "portal/grading.js"), "utf8");
  check("grading no longer swallows select errors", !/\.catch\(\(\)\s*=>\s*\[\]\)/.test(grading));
  check("no service worker file", !fs.existsSync(path.join(root, "portal/sw.js")));

  // ---- form / editor / modal / upload guards (admin, customer link, scan station)
  function field(spec) {
    const el = Object.assign({
      tagName: "INPUT", type: "text", disabled: false, hidden: false,
      value: "", defaultValue: "", checked: false, defaultChecked: false,
      files: null, className: "", id: "", textContent: "", dataset: {},
      options: null, selectedIndex: 0, open: false, role: "", ariaModal: "",
    }, spec);
    el.getAttribute = (name) => {
      if (name === "type") return el.type;
      if (name === "data-resume-live") return el.dataset.resumeLive || null;
      if (name === "hidden") return el.hidden ? "" : null;
      return null;
    };
    el.classList = { contains: (c) => String(el.className).split(/\s+/).includes(c) };
    return el;
  }
  function fakeDoc(nodes, active = null) {
    return {
      activeElement: active,
      getElementById: (id) => nodes.find((n) => n.id === id) || null,
      querySelector: (sel) => {
        if (sel === ".rrc") return nodes.find((n) => String(n.className).split(/\s+/).includes("rrc")) || null;
        if (sel === "dialog[open]") return nodes.find((n) => n.tagName === "DIALOG" && n.open) || null;
        if (sel === "[aria-modal='true']") return nodes.find((n) => n.ariaModal === "true") || null;
        if (sel === "[role='dialog']") return nodes.find((n) => n.role === "dialog") || null;
        return null;
      },
      querySelectorAll: (sel) => {
        if (sel === "input, textarea, select") return nodes.filter((n) => ["INPUT", "TEXTAREA", "SELECT"].includes(n.tagName));
        if (sel === "button") return nodes.filter((n) => n.tagName === "BUTTON");
        if (sel === ".rrcs") return nodes.filter((n) => String(n.className).split(/\s+/).includes("rrcs")) || null;
        return [];
      },
    };
  }
  // Same decision admin.js, view.js, and scan.js make before route() / location.replace.
  async function resumeEffect({ manual = false, hash = "#/", nodes = [], active = null, unsaved = false, demo = false, asset = VERSION }) {
    const state = C.readEditingState(fakeDoc(nodes, active), hash, { unsavedCapture: unsaved });
    const blocked = C.editingBlocksResume(state);
    const plan = C.planResumeRefresh({ manual, blocked });
    let fetched = false, navigated = false, form = "Charizard";
    if (plan.stale) {
      const did = await C.reloadIfCodeIsStale({
        demo,
        version: VERSION,
        href: "http://localhost/portal/admin.html?demo=1",
        fetchHtml: async () => { fetched = true; return `<meta name="rr-asset" content="${asset}">`; },
        replace: () => { navigated = true; },
        storage: { get: () => null, set: () => {} },
      });
      if (did) form = "";
    }
    if (!navigated && plan.render) form = "Loading your services…";
    return { blocked, plan, fetched, navigated, form };
  }

  check("#/new is an editor route", C.hashIsEditorRoute("#/new") && C.hashIsEditorRoute("#/new/cust-1"));
  check("#/site is an editor route", C.hashIsEditorRoute("#/site/prices"));
  check("list and record routes are not editors by themselves",
    !C.hashIsEditorRoute("#/") && !C.hashIsEditorRoute("#/cards")
    && !C.hashIsEditorRoute("#/customer/abc") && !C.hashIsEditorRoute("#/submission/abc")
    && !C.hashIsEditorRoute("#/card/abc") && !C.hashIsEditorRoute("#t=token"));

  const freshNew = await resumeEffect({ hash: "#/new" });
  check("long hide on #/new does not wipe the form", freshNew.blocked && freshNew.plan.defer
    && !freshNew.plan.render && !freshNew.plan.stale && !freshNew.fetched && freshNew.form === "Charizard");
  const focusedNew = await resumeEffect({
    hash: "#/new",
    nodes: [field({ className: "kn", value: "Charizard", defaultValue: "" })],
    active: null,
  });
  check("dirty #/new defers stale reload and rebuild", focusedNew.form === "Charizard" && !focusedNew.fetched);
  const focusOnly = field({ id: "q", value: "", defaultValue: "" });
  const focusedSearch = await resumeEffect({ hash: "#/", nodes: [focusOnly], active: focusOnly });
  check("a focused input on the list defers rebuild", focusedSearch.blocked && !focusedSearch.plan.render && focusedSearch.form === "Charizard");
  const typedSearch = await resumeEffect({
    hash: "#/",
    nodes: [field({ id: "q", value: "char", defaultValue: "" })],
  });
  check("a dirty list search defers rebuild", typedSearch.blocked && typedSearch.form === "Charizard");
  const list = await resumeEffect({ hash: "#/" });
  check("a clean submission list still reloads and renders", !list.blocked && list.plan.render && list.plan.stale
    && list.fetched && !list.navigated && list.form === "Loading your services…");
  const listStale = await resumeEffect({ hash: "#/", asset: "20261203c" });
  check("a clean list hard-reloads when rr-asset is newer", listStale.navigated && listStale.form === "");
  const newStale = await resumeEffect({ hash: "#/new", asset: "20261203c" });
  check("#/new defers a stale-code hard reload", !newStale.fetched && !newStale.navigated && newStale.form === "Charizard");

  const openServices = await resumeEffect({
    hash: "#/submission/sub-1",
    nodes: [field({ id: "svbody", tagName: "DIV", hidden: false })],
  });
  check("open Adjust services defers even before an edit", openServices.blocked && !openServices.plan.render);
  const closedServices = await resumeEffect({
    hash: "#/submission/sub-1",
    nodes: [
      field({ id: "svbody", tagName: "DIV", hidden: true }),
      field({ id: "ss", tagName: "SELECT", value: "received", selectedIndex: 1, options: [
        { value: "submitted", selected: false, defaultSelected: false },
        { value: "received", selected: true, defaultSelected: true },
      ] }),
    ],
  });
  check("a submission being viewed still refreshes", !closedServices.blocked && closedServices.plan.render);
  const dirtyStatus = await resumeEffect({
    hash: "#/submission/sub-1",
    nodes: [field({ id: "ss", tagName: "SELECT", value: "in_progress", selectedIndex: 2, options: [
      { value: "received", selected: false, defaultSelected: true },
      { value: "in_progress", selected: true, defaultSelected: false },
    ] })],
  });
  check("a changed submission status defers", dirtyStatus.blocked && dirtyStatus.form === "Charizard");
  const dirtyCustomer = await resumeEffect({
    hash: "#/customer/cust-1",
    nodes: [field({ id: "cn", value: "New name", defaultValue: "Old name" })],
  });
  check("a dirty customer profile defers", dirtyCustomer.blocked);
  const cleanCard = field({ id: "kn", value: "Charizard", defaultValue: "Charizard" });
  const viewingCard = await resumeEffect({ hash: "#/card/card-1", nodes: [cleanCard] });
  check("a clean card page still refreshes", !viewingCard.blocked && viewingCard.plan.render);
  const editingCard = await resumeEffect({ hash: "#/card/card-1", nodes: [cleanCard], active: cleanCard });
  check("a focused card field defers", editingCard.blocked && editingCard.form === "Charizard");
  const dirtyNotes = await resumeEffect({
    hash: "#/card/card-1",
    nodes: [field({ id: "ki", tagName: "TEXTAREA", value: "watch the corner", defaultValue: "" })],
  });
  check("dirty card notes defer", dirtyNotes.blocked);
  const site = await resumeEffect({ hash: "#/site/prices" });
  check("#/site editors defer even before typing", site.blocked && !site.plan.stale);
  const quote = await resumeEffect({
    hash: "#/submission/sub-1",
    nodes: [field({ id: "qd", value: "10%", defaultValue: "" })],
  });
  check("a quote discount being typed defers", quote.blocked);
  const grade = await resumeEffect({
    hash: "#/submission/sub-1",
    nodes: [field({ className: "ggr", value: "PSA 10", defaultValue: "" }), field({ className: "lord", value: "PSA-99", defaultValue: "" })],
  });
  check("grading lot and grade edits defer", grade.blocked);
  const modal = await resumeEffect({
    hash: "#/card/card-1",
    nodes: [field({ className: "rrc", tagName: "DIV" })],
  });
  check("the centering modal defers", modal.blocked && !modal.plan.render);
  const lightbox = await resumeEffect({
    hash: "#/",
    nodes: [field({ id: "lb", tagName: "DIV", className: "on fit" })],
  });
  check("an open lightbox defers", lightbox.blocked);
  const dialog = await resumeEffect({
    hash: "#/",
    nodes: [field({ tagName: "DIALOG", open: true })],
  });
  check("an open dialog defers", dialog.blocked);
  const suggest = await resumeEffect({
    hash: "#/card/card-1",
    nodes: [field({ className: "rrcs", tagName: "DIV", hidden: false, role: "listbox" })],
  });
  check("an open card-name list defers", suggest.blocked);
  const upload = await resumeEffect({
    hash: "#/card/card-1",
    nodes: [field({ id: "upfile", type: "file", files: [{}] })],
  });
  check("a chosen scan file defers the hard reload", upload.blocked && !upload.fetched);
  const uploadMsg = await resumeEffect({
    hash: "#/card/card-1",
    nodes: [field({ id: "upmsg", tagName: "SPAN", textContent: "Finding the card…" })],
  });
  check("an in-progress scan upload defers", uploadMsg.blocked);
  const uploadingBtn = await resumeEffect({
    hash: "#t=token",
    nodes: [field({ tagName: "BUTTON", textContent: "Uploading 1/2…" })],
  });
  check("a customer photo upload defers the view rebuild", uploadingBtn.blocked && !uploadingBtn.plan.render);
  const caption = await resumeEffect({
    hash: "#t=token&c=card-1",
    nodes: [field({ id: "upcap", value: "crease", defaultValue: "" })],
  });
  check("a customer caption defers", caption.blocked && caption.form === "Charizard");
  const cleanView = await resumeEffect({ hash: "#t=token" });
  check("a clean customer link still refreshes", !cleanView.blocked && cleanView.plan.render && cleanView.fetched);
  const refreshBtn = await resumeEffect({
    hash: "#/",
    nodes: [field({ id: "refresh", tagName: "BUTTON", textContent: "Refreshing…" })],
  });
  check("the Refresh button's own label does not look like an upload", !refreshBtn.blocked);
  const live = field({ id: "subq", value: "RR-1042 · Pat", defaultValue: "", dataset: { resumeLive: "1" } });
  const scanIdle = await resumeEffect({ hash: "#sub=sub-1", nodes: [live] });
  check("scan station search filled by the app does not defer", !scanIdle.blocked && scanIdle.plan.render);
  const scanTyping = await resumeEffect({ hash: "#sub=sub-1", nodes: [live], active: live });
  check("typing in the scan station defers", scanTyping.blocked);
  const scanCapture = await resumeEffect({ hash: "#sub=sub-1", unsaved: true, asset: "20261203c" });
  check("an unsaved scan capture defers the hard navigation", scanCapture.blocked && !scanCapture.fetched && !scanCapture.navigated && scanCapture.form === "Charizard");

  const manualNew = await resumeEffect({ manual: true, hash: "#/new", demo: true });
  check("manual Refresh still rebuilds #/new", manualNew.plan.render && !manualNew.plan.defer && manualNew.form === "Loading your services…");
  check("manual Refresh in ?demo does not fetch the asset", manualNew.fetched === false && manualNew.navigated === false);
  const manualDirty = await resumeEffect({
    manual: true,
    hash: "#/customer/cust-1",
    nodes: [field({ id: "cn", value: "New", defaultValue: "Old" })],
    demo: true,
  });
  check("manual Refresh still runs on a dirty form", manualDirty.plan.render && manualDirty.form === "Loading your services…");

  check("admin automatic resume is not manual", admin.includes("watchResume(() => refreshAll({ quiet: true, keepScroll: true, manual: false }))"));
  check("admin Refresh button is manual", admin.includes("refreshAll({ quiet: false, keepScroll: false, manual: true })"));
  check("admin first load is manual so ?demo still paints", admin.includes("refreshAll({ quiet: true, keepScroll: false, manual: true })"));
  check("admin gates the stale reload and the rebuild",
    admin.includes("if (plan.stale && await reloadIfCodeIsStale()) return;") && admin.includes("if (!plan.render)"));
  check("view automatic resume is not manual", view.includes("watchResume(() => refreshView({ quiet: true, keepScroll: true, manual: false }))"));
  check("view Refresh button is manual", view.includes("refreshView({ quiet: false, keepScroll: false, manual: true })"));
  check("view first load is manual", view.includes("refreshView({ quiet: true, keepScroll: false, manual: true })"));
  check("view gates the stale reload and the rebuild",
    view.includes("if (plan.stale && await reloadIfCodeIsStale()) return;") && view.includes("if (!plan.render)"));
  check("scan automatic resume is not manual", scan.includes("watchResume(() => refreshAll({ quiet: true, manual: false }))"));
  check("scan Refresh button is manual", scan.includes("refreshAll({ quiet: false, manual: true })"));
  check("scan first load is manual", scan.includes("refreshAll({ quiet: true, manual: true })"));
  check("scan reports an unsaved capture to the guard", scan.includes("unsavedCapture: capturePending()"));
  check("scan gates the stale reload", scan.includes("if (plan.stale && await reloadIfCodeIsStale()) return;"));
  check("scan station fields filled by the app are live",
    scan.includes('id="subq" data-resume-live="1"') && scan.includes('id="cardno" data-resume-live="1"'));
  const commonSrc = fs.readFileSync(path.join(root, "portal/common.js"), "utf8");
  check("watchResume does not listen for window focus", !/addEventListener\("focus"/.test(commonSrc));

  console.log(passed + " passed, " + failed + " failed");
  if (failed) process.exit(1);
  console.log("all portal resume checks passed");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
