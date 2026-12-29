// Grading submission fee (RR-018): $20 first card, $10 each additional card on its own,
// $10 per card when grading is added to another service.
// Also checks the customer tracker and the admin "missing SQL" warning against the schema.
// Run: node tests/grading_fee.js
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let failed = 0;
function check(name, cond) {
  if (cond) console.log("ok  " + name);
  else { failed++; console.error("FAIL " + name); }
}

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const index = read("index.html");
const live = read("js/live-prices.js");
const site = read("portal/site.js");
const code = read("apps-script/Code.gs");
const admin = read("portal/admin.js");
const schema = read("supabase/schema.sql");
const stages = read("supabase/2026-11-25_grading_stages.sql");

const EXACT = "Restored Rarity's grading submission fee is $20 for the first card and $10 for each additional card. The grading company's own fees are separate.";
const INCLUDED = [
  "intake prep and inspection",
  "submission paperwork to PSA, CGC, BGS, or TAG",
  "a packed, insured, tracked shipment to the grader",
  "status on the customer's private link and on homepage Track",
  "coordinated return shipping",
];

function visible(html) {
  return html.replace(/<[^>]+>/g, "").replace(/&rsquo;/g, "’").replace(/&amp;/g, "&");
}

check("homepage fee box uses the exact price line", visible(index).includes(EXACT));
check("grading page uses the exact price line", visible(read("grading-submission/index.html")).includes(EXACT));
for (const item of INCLUDED) {
  check("homepage includes: " + item, index.includes("<li>" + item + "</li>"));
  check("grading page includes: " + item, read("grading-submission/index.html").includes("<li>" + item + "</li>"));
}
check("return insurance is optional on the homepage", index.includes("Return insurance is optional and at the customer's cost."));
check("day-25 email does not say securely packaged with insurance", !code.includes("securely packaged"));
check("day-25 email says return insurance is optional", code.includes("Return insurance is optional and at your cost."));

// Built-in numbers. A saved site_content list still overrides these at runtime.
check("index gradingNext 10", /gradingNext: 10,/.test(index));
check("index gradingAddon 10", /gradingAddon: 10,/.test(index));
check("index first-card price $20", /price:"\$20", title:"Grading Submission/.test(index));
check("live-prices first 20 / next 10 / addon 10", /type:'grading', price:20/.test(live) && /gradingNext: 10/.test(live) && /gradingAddon: 10/.test(live));
check("portal defaults 20 / 10 / 10", /"price": 20,\s*"type": "grading"/.test(site) && /"gradingNext": 10/.test(site) && /"gradingAddon": 10/.test(site));
check("Code.gs fallback 20 / 10 / 10", /price: 20, type: 'grading'/.test(code) && /gradingNext: 10/.test(code) && /gradingAddon: 10/.test(code));
check("admin addon fallback is 10", /gradingAddon : 10/.test(admin));
check("terms section 6 was not rewritten with the new fee line", !/Grading submission service\.<\/strong> If you choose a grading submission, Restored Rarity’s grading submission fee is \$20/.test(index));

// Same split the website calculator and computeQuote_ use.
// Standalone: first card at the service price, each later card at gradingNext.
// Add-on: gradingAddon per card, including the first. Evaluation is its own price.
function quoteCards(cards, pricing) {
  let gradingSeen = 0;
  return cards.map((c) => {
    if (c.kind === "grading") {
      const price = gradingSeen++ > 0 ? pricing.gradingNext : pricing.first;
      return { gradingFee: price, evalFee: 0, total: price };
    }
    const gradingFee = c.addon ? pricing.gradingAddon : 0;
    const evalFee = c.kind === "eval" ? pricing.eval : 0;
    const base = c.kind === "eval" ? pricing.eval : c.kind === "repair" ? pricing.repair : 0;
    return { gradingFee, evalFee, total: base + gradingFee };
  });
}
const pricing = { first: 20, gradingNext: 10, gradingAddon: 10, eval: 20, repair: 35 };
const one = quoteCards([{ kind: "grading" }], pricing);
const two = quoteCards([{ kind: "grading" }, { kind: "grading" }], pricing);
const addons = quoteCards([{ kind: "repair", addon: true }, { kind: "repair", addon: true }], pricing);
const evalPlus = quoteCards([{ kind: "eval", addon: true }], pricing);
check("one standalone card is $20", one[0].total === 20 && one[0].gradingFee === 20);
check("two standalone cards are $20 + $10", two[0].total === 20 && two[1].total === 10);
check("two add-on cards are $10 each, on top of the repair", addons[0].total === 45 && addons[1].total === 45 && addons[0].gradingFee === 10);
check("evaluation stays separate from the $10 add-on", evalPlus[0].evalFee === 20 && evalPlus[0].gradingFee === 10 && evalPlus[0].total === 30);
check("Code.gs still charges later standalone cards at gradingNext", /gradingSeen\+\+ > 0\) basePrice = QP\.gradingNext/.test(code));
check("Code.gs still charges the add-on at gradingAddon per card", /price \+= QP\.gradingAddon/.test(code));

// Customer tracker. portal_get returns lots with ship_tracking / return_tracking and cards with grading_lot_id.
let src = read("portal/grading.js");
src = src.replace(/^import .*$/m, "").replace(/^export (const|function|async function) /gm, "$1 ");
const names = [...src.matchAll(/^(?:const|function|async function) ([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]);
const G = {};
vm.runInNewContext(src + `\n;Object.assign(__out, {${names.join(",")}});`, {
  __out: G, api: {}, DEMO: false, esc: (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
  $: () => null, $$: () => [], toast() {}, fmtDate: (d) => "Jan 2, 2026", window: {}, console,
});
const lotId = "lot-1";
const submission = {
  grading_lots: [{ id: lotId, grader: "CGC", grader_order_no: "C-100", ship_tracking: "1Z999", return_tracking: "9400",
    notes: "", est_fee: null, first_half_paid_at: null, second_half_paid_at: null }],
  cards: [{ id: "card-1", card_number: 1, name: "Charizard", grading: "CGC", grading_lot_id: lotId,
    grader_stage: "rr_shipped_to_grader", grading_stage: "shipped_to_grader", grading_history: [] }],
};
const html = G.gradingCustomerHtml(submission);
check("a set stage renders the tracker", html.includes("Shipped to grader") && html.includes("CGC SUBMISSION"));
check("tracking numbers render on the customer block", html.includes("Tracking to CGC") && html.includes("1Z999") && html.includes("Return tracking") && html.includes("9400"));
check("no tracker when the stage was never set", G.gradingCustomerHtml({
  grading_lots: submission.grading_lots,
  cards: [{ ...submission.cards[0], grader_stage: "", grading_lot_id: lotId }],
}) === "");

// Missing-SQL warning. Main's later portal load also warns when the grading tables
// themselves failed to load (`gradingTablesReady === false`). A loaded card row with
// no grader_stage key still warns. After 2026-11-25_grading_stages.sql, select *
// includes grader_stage (default ''), so the column check stays off.
const warn = /if \(\(opts\.gradingTablesReady === false \|\| \(cards\.length && !\("grader_stage" in cards\[0\]\)\)\) && !DEMO\)/;
check("warning condition is the missing grader_stage key or unloaded grading tables", warn.test(src));
check("schema adds cards.grader_stage", /grader_stage text not null default ''/.test(schema) && /grader_stage text not null default ''/.test(stages));
check("schema has grading_lots and grading_stage_events", /create table if not exists public\.grading_lots/.test(schema) && /create table if not exists public\.grading_stage_events/.test(schema));
check("setting a stage links the card to a lot", /new\.grading_lot_id := private\.grading_lot_for/.test(schema));
check("portal_get returns both tracking numbers", /'ship_tracking', l\.ship_tracking, 'return_tracking', l\.return_tracking/.test(schema));
function wouldWarn(cards, demo, tablesReady) {
  return !!(((tablesReady === false) || (cards.length && !("grader_stage" in cards[0]))) && !demo);
}
check("no warning when the column is on the row", !wouldWarn([{ id: "c", grader_stage: "" }], false));
check("warning when the column is absent", wouldWarn([{ id: "c" }], false));
check("warning when the grading tables did not load", wouldWarn([{ id: "c", grader_stage: "" }], false, false));
check("demo does not warn when the column is absent", !wouldWarn([{ id: "c" }], true));
check("demo does not warn when the grading tables did not load", !wouldWarn([{ id: "c", grader_stage: "" }], true, false));

if (failed) {
  console.error(failed + " failed");
  process.exit(1);
}
console.log("all grading fee checks passed");
