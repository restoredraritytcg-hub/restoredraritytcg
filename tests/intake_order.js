// Newest-first intake order: timestamps, tie-breaks, and paged loadAll().
// Run: node tests/intake_order.js
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let failed = 0;
function check(name, cond) {
  if (cond) console.log("ok  " + name);
  else { failed++; console.error("FAIL " + name); }
}

const root = path.join(__dirname, "..");
const listeners = {};
const sandbox = {
  console,
  URL, URLSearchParams, Promise, Date, Object, Array, Number, String, Math, JSON,
  setTimeout, clearTimeout, queueMicrotask,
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
  ASSET_VERSION, compareIntakesNewestFirst, sortIntakesNewestFirst, intakeMillis,
  INTAKE_PAGE_ORDER, fetchAll, demoApi
});`, { ...sandbox, __out: C });

check("asset version is 20261203a", C.ASSET_VERSION === "20261203a");

const sameInstantA = { id: "id-b", code: "RR-2000", created_at: "2026-11-20T00:00:00Z" };
const sameInstantB = { id: "id-c", code: "RR-2001", created_at: "2026-11-20T00:00:00.000Z" };
const offsetNewer = { id: "id-m", code: "RR-1500", created_at: "2025-06-01T12:00:00-05:00", status: "received" };
const utcOlder = { id: "id-z", code: "RR-1499", created_at: "2025-06-01T15:00:00Z", status: "received" };
const oldest = { id: "id-a", code: "RR-1001", created_at: "2024-01-15T12:00:00Z", status: "submitted" };
const missing = { id: "id-d", code: "RR-3000", status: "submitted" };
const invalid = { id: "id-e", code: "RR-3001", created_at: "not-a-date", status: "submitted" };
const numeric = { id: "id-n", code: "RR-1800", created_at: Date.parse("2026-01-01T00:00:00Z"), status: "ready" };

check("offset instant is newer than the later-looking UTC string",
  C.compareIntakesNewestFirst(offsetNewer, utcOlder) < 0);
check("text order would have ranked that UTC string newer",
  utcOlder.created_at.localeCompare(offsetNewer.created_at) > 0);
check("same instant, higher id first", C.compareIntakesNewestFirst(sameInstantA, sameInstantB) > 0);
check("same instant and id, higher code first",
  C.compareIntakesNewestFirst({ id: "same", code: "RR-1", created_at: "2026-11-20T00:00:00Z" },
    { id: "same", code: "RR-9", created_at: "2026-11-20T00:00:00Z" }) > 0);
check("missing timestamp sorts after a real one", C.compareIntakesNewestFirst(missing, oldest) > 0);
check("invalid timestamp sorts after a real one", C.compareIntakesNewestFirst(invalid, oldest) > 0);
check("two missing timestamps tie-break by id descending",
  C.compareIntakesNewestFirst({ id: "aaa", code: "RR-9" }, { id: "bbb", code: "RR-1" }) > 0);
check("numeric created_at is a timestamp", C.intakeMillis(numeric) === Date.parse("2026-01-01T00:00:00Z"));

const shuffled = [missing, oldest, utcOlder, sameInstantA, invalid, offsetNewer, numeric, sameInstantB];
const before = shuffled.map((r) => r.code);
const ordered = C.sortIntakesNewestFirst(shuffled);
check("sort does not mutate the input", shuffled.map((r) => r.code).join() === before.join());
check("newest-first across timestamps and tie-breaks",
  ordered.map((r) => r.code).join() === ["RR-2001", "RR-2000", "RR-1800", "RR-1500", "RR-1499", "RR-1001", "RR-3001", "RR-3000"].join());

const submitted = shuffled.filter((r) => r.status === "submitted").sort(C.compareIntakesNewestFirst);
check("a status filter keeps newest-first",
  submitted.map((r) => r.code).join() === ["RR-1001", "RR-3001", "RR-3000"].join());

const customers = [{ id: "cust-1", name: "Ada", share_token: "demo-token-000000000001", storage_key: "k" }];
sandbox.window.RR_DEMO = {
  customers,
  submissions: shuffled.map((s) => ({ ...s, customer_id: "cust-1", public_notes: "", internal_notes: "" })),
  cards: [], scans: [], photos: [],
};
(async () => {
const loaded = await C.demoApi.loadAll();
check("demo loadAll is newest-first",
  loaded.submissions.map((s) => s.code).join() === ordered.map((r) => r.code).join());
check("demo loadAll leaves the sample array in its original order",
  sandbox.window.RR_DEMO.submissions.map((s) => s.code).join() === before.join());
const profile = await C.demoApi.portalGet("demo-token-000000000001");
check("demo customer link is newest-first",
  profile.submissions.map((s) => s.code).join() === ordered.map((r) => r.code).join());

function clientFor(tableRows, calls) {
  return {
    from(table) {
      const state = { order: [] };
      const api = {
        select() { return api; },
        order(column, opts) { state.order.push([column, { ...opts }]); return api; },
        async range(from, to) {
          const rows = tableRows[table] || [];
          calls.push({ table, order: state.order.map(([column, opts]) => [column, { ...opts }]), from, to });
          const sorted = state.order.length ? [...rows].sort((a, b) => {
            for (const [column, opts] of state.order) {
              const av = a[column], bv = b[column];
              const aNull = av == null || av === "";
              const bNull = bv == null || bv === "";
              if (aNull || bNull) {
                if (aNull && bNull) continue;
                if (opts.nullsFirst === false) return aNull ? 1 : -1;
                return aNull ? -1 : 1;
              }
              const an = typeof av === "number" ? av : Date.parse(av);
              const bn = typeof bv === "number" ? bv : Date.parse(bv);
              let cmp = 0;
              if (Number.isFinite(an) && Number.isFinite(bn) && an !== bn) cmp = an < bn ? -1 : 1;
              else if (av !== bv) cmp = String(av) < String(bv) ? -1 : 1;
              if (!cmp) continue;
              return opts.ascending === false ? -cmp : cmp;
            }
            return 0;
          }) : rows;
          return { data: sorted.slice(from, to + 1), error: null };
        },
      };
      return api;
    },
  };
}

const many = [];
for (let i = 0; i < 2500; i++) {
  const id = "id-" + String(i).padStart(5, "0");
  many.push({
    id,
    code: "RR-" + String(1000 + (i % 97)),
    created_at: i % 11 === 0 ? null : new Date(Date.UTC(2020, 0, 1) + (i % 400) * 86400000 + (i % 5) * 3600000).toISOString(),
    status: i % 2 ? "submitted" : "received",
  });
}
many.push({ id: "id-tie-a", code: "RR-1", created_at: "2024-05-05T00:00:00Z" });
many.push({ id: "id-tie-b", code: "RR-2", created_at: "2024-05-05T00:00:00Z" });
const calls = [];
const paged = await C.fetchAll(clientFor({ submissions: many, site_content: [{ key: "prices" }] }, calls), "submissions");
const expectOrder = C.sortIntakesNewestFirst(many).map((r) => r.id).join();
check("paged submissions match newest-first, including ties", paged.map((r) => r.id).join() === expectOrder);
check("paging returns every submission once", new Set(paged.map((r) => r.id)).size === many.length && paged.length === many.length);
check("first loaded intake is the newest", paged[0].id === C.sortIntakesNewestFirst(many)[0].id);
const subCalls = calls.filter((c) => c.table === "submissions");
check("three pages cover 2502 rows", subCalls.length === 3);
check("page ranges are 1000 rows and do not overlap",
  subCalls[0].from === 0 && subCalls[0].to === 999 &&
  subCalls[1].from === 1000 && subCalls[1].to === 1999 &&
  subCalls[2].from === 2000 && subCalls[2].to === 2999);
check("each submissions page is ordered newest-first then id",
  subCalls.every((c) => c.order.length === 2 &&
    c.order[0][0] === "created_at" && c.order[0][1].ascending === false && c.order[0][1].nullsFirst === false &&
    c.order[1][0] === "id" && c.order[1][1].ascending === false));
check("declared page order matches the query",
  JSON.stringify(C.INTAKE_PAGE_ORDER) === JSON.stringify([
    ["created_at", { ascending: false, nullsFirst: false }],
    ["id", { ascending: false }],
  ]));

const otherCalls = [];
const prices = await C.fetchAll(clientFor({ site_content: [{ key: "prices" }, { key: "news" }] }, otherCalls), "site_content");
check("tables without an intake order are not given an id sort",
  otherCalls.length === 1 && otherCalls[0].order.length === 0 && prices.map((r) => r.key).join() === "prices,news");

const exact = Array.from({ length: 1000 }, (_, i) => ({ id: "p" + String(i).padStart(4, "0"), code: "RR-" + i, created_at: new Date(Date.UTC(2021, 0, 1) + i * 1000).toISOString() }));
const boundaryCalls = [];
const boundary = await C.fetchAll(clientFor({ submissions: exact }, boundaryCalls), "submissions");
check("a full page still requests the next page and keeps every row",
  boundaryCalls.length === 2 && boundaryCalls[1].from === 1000 && boundary.length === 1000 &&
  boundary[0].id === "p0999");

const admin = fs.readFileSync(path.join(root, "portal/admin.js"), "utf8");
const scan = fs.readFileSync(path.join(root, "portal/scan.js"), "utf8");
const view = fs.readFileSync(path.join(root, "portal/view.js"), "utf8");
check("admin submissions list uses the newest-first comparator", admin.includes(".sort(compareIntakesNewestFirst)"));
check("admin customer submissions use the shared sort", admin.includes("sortIntakesNewestFirst(S.submissions.filter"));
check("admin customers stay alphabetical", admin.includes('.sort((a, b) => (a.name || "").localeCompare(b.name || ""))'));
check("cards on an order stay in card-number order", admin.includes(".sort((a, b) => a.card_number - b.card_number)"));
check("scan station lists submissions newest-first", scan.includes("sortIntakesNewestFirst(S.submissions)"));
check("customer link re-sorts loaded submissions", view.includes("sortIntakesNewestFirst(next.submissions)") && view.includes("sortIntakesNewestFirst(data.submissions)"));

if (failed) {
  console.error(failed + " failed");
  process.exit(1);
}
console.log("all intake order checks passed");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
