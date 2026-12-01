// Home-screen resume: session expiry must not look like "not an admin",
// resume events collapse into one refresh, and grading tables load without
// hiding auth errors. Run: node tests/portal_resume.js
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let failed = 0;
function check(name, cond) {
  if (cond) console.log("ok  " + name);
  else { failed++; console.error("FAIL " + name); }
}

const VERSION = "20261201a";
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
    removeEventListener() {},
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
  removeEventListener() {},
  location: sandbox.location,
};
let src = fs.readFileSync(path.join(root, "portal/common.js"), "utf8");
src = src.replace(/^export /gm, "");
const C = {};
vm.runInNewContext(src + `\n;Object.assign(__out, {
  ASSET_VERSION, isAuthError, isPermissionError, isMissingTableError, sessionUsable,
  classifyAdminAccess, signInMessage, pageHref, createResumeScheduler, watchResume,
  reloadIfCodeIsStale, readGradingTables, renewSession, DEMO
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

  // visibility + focus + pageshow collapse, and a hidden page does not refresh.
  let resumed = 0;
  let timerFn = null;
  sandbox.document.visibilityState = "hidden";
  C.watchResume(() => { resumed++; }, {
    debounceMs: 400,
    setTimer(fn) { timerFn = fn; return 1; },
    clearTimer() { timerFn = null; },
  });
  listeners.visibilitychange.at(-1)();
  check("hidden page does not schedule", timerFn == null);
  sandbox.document.visibilityState = "visible";
  listeners.visibilitychange.at(-1)();
  listeners["win:focus"].at(-1)();
  listeners["win:pageshow"].at(-1)({ persisted: true });
  check("visible, focus, and pageshow share one refresh", timerFn != null);
  await timerFn();
  check("those events ran one refresh", resumed === 1);
  timerFn = null;
  listeners["win:pageshow"].at(-1)({ persisted: false });
  check("pageshow while visible schedules", timerFn != null);
  timerFn = null;
  sandbox.document.visibilityState = "hidden";
  listeners["win:pageshow"].at(-1)({ persisted: false });
  check("ordinary pageshow while hidden does not schedule", timerFn == null);
  listeners["win:pageshow"].at(-1)({ persisted: true });
  check("bfcache pageshow schedules even if the visibility flag has not flipped", timerFn != null);

  const replaced = [];
  const stored = {};
  const stale = await C.reloadIfCodeIsStale({
    demo: false,
    version: VERSION,
    href: "http://localhost/portal/admin.html?demo=1",
    fetchHtml: async () => '<meta name="rr-asset" content="20261201b">',
    replace: (url) => replaced.push(url),
    storage: { get: () => stored.v || null, set: (v) => { stored.v = v; } },
  });
  check("newer rr-asset reloads once", stale === true && replaced.length === 1 && /[?&]v=20261201b/.test(replaced[0]) && /demo=1/.test(replaced[0]));
  const again = await C.reloadIfCodeIsStale({
    demo: false,
    version: VERSION,
    href: "http://localhost/portal/admin.html",
    fetchHtml: async () => '<meta name="rr-asset" content="20261201b">',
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
  check("view refreshes on resume", fs.readFileSync(path.join(root, "portal/view.js"), "utf8").includes("watchResume("));
  const grading = fs.readFileSync(path.join(root, "portal/grading.js"), "utf8");
  check("grading no longer swallows select errors", !/\.catch\(\(\)\s*=>\s*\[\]\)/.test(grading));
  check("no service worker file", !fs.existsSync(path.join(root, "portal/sw.js")));

  if (failed) {
    console.error(failed + " failed");
    process.exit(1);
  }
  console.log("all portal resume checks passed");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
