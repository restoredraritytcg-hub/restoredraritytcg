# Restored Rarity — Card Portal, Scan Station & Desktop Scanner

Context for Claude Code. Restored Rarity is a trading card restoration business (cleaning, repair,
grading prep). This adds a card-intake and customer portal to the existing site
(restoredraritytcg.com, GitHub Pages, repo `restoredraritytcg-hub/restoredraritytcg`).

## What's here

| Path | What it is |
|---|---|
| `portal/` | Static web app (no build step). Deployed as-is under `/portal/` on GitHub Pages. |
| `portal/admin.html` + `admin.js` | Owner's admin portal (Supabase email/password login): submissions, all cards, customer profiles, card detail, photos, notes, statuses, customer links. Hash router (`#/`, `#/cards`, `#/customers`, `#/customer/<id>`, `#/submission/<id>`, `#/card/<id>`, `#/new[/<customerId>]`). |
| `portal/site.js` | Admin **Website** section (`#/site/<tab>`: reviews on/off, prices, announcement bar, news, events, Instagram) + the **Quote** panel on each submission. Content saved in Supabase `site_content`; reviews + quotes go through the Apps Script with the admin token. |
| `portal/psa.js` | **PSA submissions**: admin PSA panel on each submission (step, PSA order #, tracking #s, grades + cert #s, 4-step payments (up front · 50% at shipping · 50% 14 days later · final invoice), per-order agreed date, email) and the PSA tracker on the customer link (`psaCustomerHtml`). |
| `portal/grading.js` | **Grading stages (PSA, CGC, BGS, TAG)**, Nov 25, 2026: the admin **Grading** panel on each submission (per card or in bulk: company → that company's stages between Restored Rarity's own before/after stages, plus On hold; an Email box per change with the design's defaults; grade + cert #; one lot per order + company with order #, tracking #s, notes, estimated total grading fee, First 50% / Second 50% paid boxes) and the grading tracker on the customer link (`gradingCustomerHtml`). Replaces the PSA-only panel on the submission page; `psa.js` is kept for older `grading_track` records on the customer link. |
| `portal/view.html` + `view.js` | Customer view opened by a private link `view.html#t=<share_token>` (no login). Shows everything on that customer's profile; customer can upload/delete their own photos. |
| `portal/scan.html` + `scan.js` | **Scan station** (Mac or Windows, Chrome/Edge): watches a scan folder via the File System Access API, processes each new scan in the browser and saves it to the portal. Front → back → auto-save → next card. Moves originals into `<folder>/<code>/<code>_C001_<stage>_<side>.<ext>`. Folder handle remembered in IndexedDB. |
| `portal/scanproc.js` | Browser image processing: card detection, straighten/crop, corner/edge regions, centering measurement, dpi from PNG pHYs / JPEG JFIF/EXIF. Port of `desktop-scanner/cardcrop.py` + `detail.py`. |
| `portal/check.html` + `check.js` + `photoproc.js` | **Card Check**: public, no-login tool (no Supabase, nothing uploaded). Phone photo or scanner file → straightened card, centering (editable), corners/edges, surface relief view, PSA/CGC/BGS centering caps, eBay listing photos + text. `photoproc.js` flattens tilted phone photos (edge line fits → homography); files with ≥150 dpi metadata use the scan path (`scanupload.analyze`, up to 3 cards). |
| `portal/centering.js` | Interactive centering tool (plain script, `window.RRCentering`): zoom/pan canvas, draggable markers, save/reset. Used by portal and by the desktop app's local reports. |
| `portal/common.js` | Shared: data API (`realApi` = Supabase, `demoApi` = in-memory), card report renderer, lightbox, helpers. |
| `portal/cardsearch.js` + `cards.json` | Card-name suggestions (plain script, `window.RRCardSearch.attach(input[, {details}])`) on the intake form in `index.html` and the admin portal's card fields (add card, card detail, new submission). `cards.json` = 21k English cards from TCGdex, built by `tools/build_card_catalog.py`; pictures load from assets.tcgdex.net. Free typing still allowed. **Updates itself** on the 1st and 15th (`.github/workflows/update-card-list.yml`, see Status 18). |
| `portal/config.js` | Supabase URL + anon key (public by design). **Never put the service_role key here.** Placeholder values ⇒ demo mode. |
| `portal/demo/` | Sample data/images for `?demo` previews (built by `tools/make_demo.py`). Optional to deploy. |
| `apps-script/Code.gs` + `PortalEmails.gs` | The Sheet's Apps Script project (copies; the live code is pasted into the Sheet's Extensions → Apps Script). Code.gs = submissions, emails, pickup reminders, automatic quotes, `portalReviews`; PortalEmails.gs = Send status email + Supabase admin check. |
| `supabase/schema.sql` | Whole database: tables, RLS, RPC functions, storage bucket + policies. Idempotent — re-run safely in the Supabase SQL editor. |
| `supabase/RUN-NEXT-in-Supabase.sql` | **Owner's one place to look for database updates.** Holds every SQL change the owner hasn't run yet (newest last, listed in its header), ready to paste whole into Supabase → SQL Editor. Whenever a change needs SQL: keep the dated file (`supabase/YYYY-MM-DD_name.sql`) + schema.sql as before, **and** append it to this file on `main` and send the owner this file. When the owner says they ran it, empty it back to the header ("Nothing waiting"). |
| `scanner/` | **Scan Station by Restored Rarity** (public app; not the admin-only `portal/scan.html`): a standalone public app at `/scanner/` (its own accounts, its **own Supabase project** + `scanner/schema.sql`, config `scanner/config.js` → `window.SCANNER_CONFIG`). Bulk "Add cards" queue (continuous camera with bubble level/auto-capture in `camera.js`, multi-pick, drag & drop, watched folder; front/back pairing; auto-save) + "To finish" list, perspective-correcting crop (`photo.js`, reuses `portal/scanproc.js` for close-ups + centering), private `cards` bucket at `<user id>/<card id>/<side>_<kind>_<ver>.jpg`, eBay .zip download (`zip.js`, `listing.txt`). See `scanner/README.md`. |
| `desktop-scanner/` | Windows Python/Tk app (backup scanning path) for the Canon CanoScan LiDE 400 via WIA. Same processing in Python; pushes to Supabase with the service_role key stored locally in `config.json`. |
| `tools/make_demo.py` | Rebuilds `portal/demo/` from a desktop-scanner output folder. |
| `tests/` | `make_parity_images.py` (synthetic scans + Python results) and `parity.html` (runs `scanproc.js` on them). |

## Architecture & decisions (already made with the owner — don't relitigate)

- **Backend: Supabase** (Postgres + Storage + Auth). Free tier to start; Pro ($25/mo) recommended for real customers.
- **Customer access: private link per customer profile** (`customers.share_token`), no passwords. Admin can issue a new link (`admin_new_link`).
- **Customers see everything** (scans, close-ups, before/after, centering) except internal notes and ⚠ "check" warnings.
- **Photos**: from the intake form (`source='intake'`), added by admin (`'admin'`), or added by the customer (`'customer'`; they can delete only these).
- **Scanner hardware**: Canon CanoScan LiDE 400 (USB flatbed, no duplex — user flips the card). Chosen for budget + resolution. 1200 dpi default.
- **Full-res originals live in a Google Drive folder ("Card Scans")** synced to the owner's Mac and Windows PC. The portal stores processed JPGs only.
- **Scan station is the primary scanning path; the Windows desktop app is kept as a backup.** Both write the same storage layout and `scans` rows.
- Brand: dark navy/black, gold `#f5b301` and cyan `#2ad4e6` accents (Mewtwo mascot on the main site).

## Data model (see `supabase/schema.sql`)

`customers` (profile; `share_token` for the link, `storage_key` = random folder name) → `submissions`
(`code` like `RR-1042` from a sequence; status `submitted|received|in_progress|restored|ready|completed`;
`public_notes` / `internal_notes` / `customer_notes`) → `cards` (`card_number` unique per submission; same
status set and notes) → `scans` (unique `card_id, stage, side`; stage `before|progress|after`; `files` jsonb).
`photos` belong to a customer, optionally a submission/card.

`scans.files` shape:
```json
{"web": "path", "thumb": "path",
 "corners": {"top-left": "path", ...4}, "edges": {"top": "path", ...4},
 "boxes": {"top-left": [x0,y0,x1,y1], ...8},          // fractions of the image, for overlay hot-spots
 "centering": {"w_in","h_in","auto","lines": {"top@left": {"axis":"y","pos","outer","inner","found"}, ...8},
               "summary": {...}, "edited_at"?},
 "centering_auto": {...},                               // original auto measurement once a human edits
 "original": {"file": "RR-1042/RR-1042_C001_before_front.png", "folder": "Card Scans"}}
```
Storage bucket `portal` (public-read by exact URL, no listing except admin):
`s/<storage_key>/<code>/C001/<stage>/{side}_web_<ver>.jpg`, `.../corners/{side}_{corner}_<ver>.jpg`,
`.../edges/...`; admin photos `p/<storage_key>/<uuid>.jpg`; customer/intake uploads `u/<storage_key>/<uuid>.jpg`.
Versioned filenames bust caches; stale files are deleted on rescan.

## Security model

- RLS on every table: only emails in `admins` (via `is_admin()`) can read/write directly.
- Customers only use SECURITY DEFINER RPCs: `portal_get(token)` (never returns internal notes),
  `portal_add_photo`, `portal_delete_photo` (own `customer` photos only), and `intake_submit(jsonb)`.
- Storage: anon may only INSERT under `u/<valid storage_key>/`; admin full access. Image MIME types only, 25 MB cap.
- These rules were tested against a local Postgres with Supabase stand-ins (anon sees nothing, link ≠ other
  profiles, no cross-folder uploads, non-admin login sees nothing).

## Centering (owner's spec)

8 measurements per side: each border measured **0.5 in from each corner** (top@left, top@right, bottom@left,
bottom@right, left@top, left@bottom, right@top, right@bottom). Gold marker = card's outer edge, cyan = inner edge
of the border. L/R = avg left ÷ (left+right), same for T/B; displayed as e.g. `61/39` (second number = 100 − first).
Auto-detection flags `found:false` when the border isn't a uniform color (full-art cards) and lists sides whose two
measurements differ by > 0.025 in (`summary.check`). Admin can drag markers (constrained to their line), nudge with
arrow keys (Alt = outer marker), save, or reset to auto.

## Phone app (home-screen web app, no App Store)

- Admin portal installs from Safari → Share → Add to Home Screen as "RR Portal": `portal/manifest.webmanifest`
  (scope `portal/`, start `admin.html`), icons in `portal/icons/` (cropped from the site's Mewtwo logo), Apple
  meta tags in `admin.html` / `scan.html`. No service worker on purpose (uploads must never be served stale).
  Local JS/CSS (and the portal manifest link) carry `?v=YYYYMMDDx`, the same string as `ASSET_VERSION` in
  `portal/common.js` and `<meta name="rr-asset">`. Search for the old string and bump them together. The public
  footer's `build vMM-DDx` is a separate stamp for customer-facing copy. Returning to the installed
  app (standalone, or iOS `navigator.standalone`) renews the Supabase session with `refreshSession()` and
  reloads data (including grading lots). A desktop window `focus`, or a hide shorter than 45 seconds, does not.
  Open forms are left alone until the user leaves them or taps Refresh: `#/new`, `#/site`, Adjust services
  (`#svbody`), a dirty or focused field (customer, submission, card, quote discount, grading lot), a photo or
  scan upload, an open modal, and an unsaved scan-station capture. A newer `rr-asset` on the server reloads
  the page once, and that reload waits too while a form is open. An expired session shows the sign-in form.
- Customer page `view.html` has Apple tags + icon ("My Cards") but **no manifest**, so iOS keeps the full private
  link; `view.js` also remembers the last valid token in localStorage (`rr-view-token`) and uses it when the hash
  has none.
- In-app there's no browser reload, so admin has a "↻ Refresh" button (reloads data). `installHint()` in
  `common.js` shows an install tip on iPhone Safari only (dismiss stored in `rr-install-hint`).
- Phones: compact sticky header (≤700px), 16px inputs (no iOS zoom), sign-in fields without autocapitalize/
  autocorrect and readable errors (`signInError`), centering markers use a 28px touch target.
- iPhone has no folder access, so the scan station falls back to "choose a file" there.

## Keep in sync

- Built-in prices: `index.html` (`CLEAN_TIERS`/`REPAIR_TIERS`/`ADDON_TIERS`/`PRICE_RULES`) ⇄ `portal/site.js` `DEFAULT_PRICES` ⇄
  `apps-script/Code.gs` `QUOTE_PRICING` (fallback only). Once prices are saved in the portal, all three read `site_content.prices`.
  Bulk tiers use the same bands for both services (1–25, 26–50, 51+). Card Cleaning is $10, then $7.50
  (`CLEANING_26_50_PRICE` in `pricing-defaults.js`), then $5 at 51+. Grade-Ready Evaluation is
  $20, $16 for 26–50, and $14 at 51+ (`PRICE_RULES.evalBulk`). The tier follows the order's card count; one rate applies
  to every card of that service. Saved lists without `evalBulk` use the built-in evaluation tiers.
  Service types: `clean`, `repair`, `addon` (slab cracking on its own) and `grading` (grading submission on its own; rules
  `gradingNext` / `gradingAddon`). All three places add the built-in grading service back if a saved list predates it.
  Grading submission on its own is $20 for the first card and $10 for each additional card (`gradingNext`). Added to
  another service it is $10 per card (`gradingAddon`). Grade-Ready Evaluation is not part of that fee. The grading
  company's own fees stay separate. A saved `site_content.prices` list still wins until Website → Prices is saved again.
- Service text wording is shared by the website form, the portal's New submission (`withGrading` in admin.js) and Code.gs's
  `computeQuote_` parser: `Base Repair ($35) + Slab Cracking ($10) + Grading Submission ($10) — grading: PSA`,
  `Grading Submission (PSA, CGC, BGS, TAG) only ($20) — grading company not chosen yet`.

- PSA: the step list (`cleared, shipped, arrived, grading, assembly, graded, returning, back`) lives in `index.html` `PSA_STEPS`,
  `portal/psa.js` `PSA_STEPS` and `apps-script/Code.gs` `PSA_STEPS_`; built-in PSA levels + `psaPay` ({atShip 50, laterDays 14, dueHours 72}) in `index.html`
  `PRICE_RULES`, `portal/site.js` `DEFAULT_PRICES` and `Code.gs` `QUOTE_PRICING`. Service text for PSA ends `— grading: PSA (Value)`.
- Grading stages: company stage lists, Restored Rarity bookends and the grader → customer stage map live in `portal/grading.js`
  (`GRADER_STAGES`, `RR_BEFORE`/`RR_AFTER`/`RR_SIDE`, `MAP`) and `public.map_grading_stage` in `supabase/2026-11-25_grading_stages.sql`
  (+ `schema.sql`); the customer stage list is also in `index.html` `GRADING_NORMAL` and `Code.gs` `GRADING_NORMAL_`.
  `node tests/grading_stages.js` fails if the JS and SQL maps differ. Grading stages are **not** work statuses: never fold them
  into `cards.status`. CGC labels are [to confirm] (marked only in the admin dropdown).
- `portal/centering.js` ⇄ `desktop-scanner/assets/centering.js` (identical copies).
- `portal/scanproc.js` ⇄ `desktop-scanner/cardcrop.py` + `detail.py` (same constants: crop pad 0.06 in, corner 0.40 in,
  edge 0.22 in, outside 0.06 in, centering search 0.75 in, default inner 0.125 in, thresholds).
- Storage path scheme and `scans.files` shape are shared by `portal/scan.js` and `desktop-scanner/uploader.py`.

## Testing

- Desktop/Python: `cd desktop-scanner && python tests/test_pipeline.py && python tests/test_centering.py && python tests/test_library.py`
  (needs `opencv-python numpy Pillow requests`; the GUI needs Tk on Windows).
- Browser parity: `python tests/make_parity_images.py tests/parity` then serve the repo root
  (`python -m http.server`) and run `runCase()` in `tests/parity.html`. JS and Python agree within 0.05 mm per border.
  Don't commit `tests/parity/` (large generated images).
- Grading stages: `node tests/grading_stages.js` (JS/SQL map, 50/50 rounding, email defaults, customer block, the
  second-50% reminder decision). SQL on a scratch local Postgres: `tests/grading_stages_stubs.sql` → `supabase/schema.sql` (or main's
  schema + `supabase/2026-11-25_grading_stages.sql`) → `tests/grading_stages.sql`.
- Portal preview without Supabase: serve `portal/` and open `admin.html?demo`, `view.html?demo#t=demo-token`, `scan.html?demo`.

## Status / next steps

1. **Done: intake wired.** There is no `intake.html`; the intake form lives in `index.html` (`#intake-form`).
   Decisions: **Apps Script stays in parallel** (it still does confirmation emails, referral codes, reviews,
   Track Your Submission and the Sheet; photos still go to Cloudinary too). **The portal code (`RR-1042`) is the
   customer's reference**: the form calls `intake_submit` first and sends that code to Apps Script as `id`.
   If `portal/config.js` still has placeholders, or Supabase errors, the form falls back to the old random
   `RR-XXXXXX` and Apps Script only. A retry after an Apps Script error reuses the same portal submission.
   After success, intake photos (compressed blobs kept in `cardEntries[id].blobs` / detail `item.blob`) go to
   `u/<storage_key>/<uuid>.jpg` + `portal_add_photo` with the card id, and the customer sees their link.
   Mapping: card name/set → `cards.name`; service + NM value + damage notes → `cards.customer_notes`;
   unique services → `submissions.service`; delivery/address/insured/referral → `submissions.internal_notes`
   (via `intake_submit`'s `intake_info`, so it never appears on the customer link). `intake_submit` now also
   returns `card_ids` in input order.
   Unverified: whether Apps Script stores the `id` it's sent (a console warning fires if it returns a different `ref`).
2. **Done: owner setup.** Supabase project `bcozwalfszzuecjjqgam` (free tier), schema run, admin login
   `restoredraritytcg@gmail.com` works, public sign-ups off, `portal/config.js` filled (publishable key), deployed.
   The owner updates the site by uploading files on GitHub.com (git on their Mac isn't signed in).
3. **Done: Google Sheet import.** `tools/import_sheet.py Submissions.csv Cards.csv OUT_DIR [--skip ID ...]`
   combines the Sheet's Submissions + Cards tabs (customers matched by email, then phone) and writes
   `combined.csv`, `customers.csv`, `issues.txt` and an idempotent `import.sql` (DO block; skips existing
   submission codes). Old references (`sub_…`, `RR-XXXXXX`) kept as `submissions.code`; Cloudinary URLs stored
   as photo paths (`mediaUrl` passes absolute URLs through). Sheet statuses: Submission Received→submitted,
   In Queue→received, In Progress→in_progress, Ready to Ship / Pick Up→ready. First run (Oct 2026) skipped
   a customer's duplicate `sub_1790523531181_rh90ar` and 3 cards with no submission. OUT_DIR has customer
   details — never commit it (repo is public). **No customer names in this file or code comments** — use
   submission codes (RR-…) instead.
4. Owner setup reference (see README.md): create Supabase project, run `schema.sql`, create admin user + `insert into admins`,
   disable public sign-ups, fill `portal/config.js`, deploy.
5. **Verified on Windows (Oct 24, 2026):** Chrome's `showDirectoryPicker` opens and watches the Google Drive
   folder `G:\My Drive\Card Scans` (Google Drive for desktop, live site `portal/scan.html?demo` showed
   "Watching Card Scans"). The `Card Scans` folder was created then; it's empty so far.
   Not yet verified: a scan actually being picked up/processed from that folder; Canon LiDE 400 output via
   Image Capture (Mac) / IJ Scan Utility (Windows); whether Chrome on macOS lets `showDirectoryPicker` open the
   Google Drive folder (`~/Library/CloudStorage/...`) — README documents a fallback (local folder backed up by Drive).
6. Free tier: 1 GB storage, project pauses after a week idle.
7. **Done: client data imported (Oct 24, 2026).** Owner ran `import.sql` in Supabase; customers show in the portal.
   (The earlier "first run" in step 3 was never applied.) Built from the "Restored Rarity Intakes" Sheet's Submissions + Cards CSVs with
   `--skip sub_1790523531181_rh90ar`: 26 customers, 30 submissions, 74 cards, 171 photos. Output in the owner's
   `Downloads\RR import 2026-10-24\` (never commit). The scan station reads customers/submissions live from Supabase.
   Open question: the owner hasn't decided whether statuses get updated in the portal or the Sheet going forward
   (re-running the import won't sync Sheet changes to existing submissions). Python 3.12 is at
   `%LOCALAPPDATA%\Programs\Python\Python312\python.exe` on the owner's Windows PC.
   Fixed in `import_sheet.py`: the `submissions_touch` trigger was overwriting the Sheet's "Status Updated"
   time with the import time; the DO block now disables it for the run.
   Limitation: re-running skips submissions that already exist, so later Sheet status changes are not synced.

8. **Done (Oct 24, 2026), not yet uploaded: card-name suggestions.** `tools/build_card_catalog.py` → `portal/cards.json`
   (21,256 English cards, 201 sets, 0.5 MB; TCG Pocket left out). Tested locally in the admin portal (`?demo`) and the
   intake form, desktop + phone width. Picking a card in admin fills name + "Set · 4/102 · 1999" details; on the intake
   form it fills "Name — Set 4/102 (year)". Re-run the builder when a new set releases and upload `portal/cards.json`.
   Owner's choices: English only for now; Japanese can be added later (TCGdex has it).

9. **In progress: status emails from the portal (decided Oct 24, 2026).** Owner wants statuses managed in the
   portal, with a record of whether the customer was emailed about each status. Decisions: **per submission**
   (not per card), and **emails are sent by the existing Apps Script** (keeps the owner's Gmail + templates).
   Built (not yet uploaded): `submissions.emailed_status` / `emailed_at` (in `schema.sql`; owner must run
   `supabase/2026-10-24_emailed_status.sql` **before** uploading the portal, or every imported submission looks
   un-emailed). Admin portal: "✉ Needs email" filter + ✉ marker on the list, a banner on each submission
   ("hasn't been emailed about …") with **Mark as emailed** and, once `RR_CONFIG.emailEndpoint` is set,
   **Send status email**. `null` emailed_status counts as "submitted" (the intake confirmation email).
   **Send path built (Oct 24):** `apps-script/PortalEmails.gs` (a new file for the owner's Apps Script project,
   which otherwise lives only in the Sheet's Extensions → Apps Script; main file = "Submission backend",
   version 2026-10-19). Portal pings `?action=portalEmails` (guard: an old script would treat the POST as a new
   submission), then POSTs `{type:"statusEmail", token, code}`. The script checks the token via `rpc/is_admin`,
   reads the submission over REST with that token, maps portal → Sheet stage (received→In Queue,
   in_progress→In Progress, restored→Stabilizing, ready→Ready to Ship / Pick Up, completed→Order Completed…),
   sends the main file's `sendCardUpdateEmail_` for cards whose Sheet "Last Emailed Status" differs, and mirrors
   the change into the Cards tab (status, last emailed, pickup clock, history, overall status), so Track Your
   Submission and the pickup reminders keep working. Portal-only submissions (made in admin "+ New") have no
   Sheet rows: they get the email, but the website tracker won't find them.
   **Apps Script updated + redeployed (Oct 25, 2026):** project is now `Code.gs` + `Portal Emails.gs` (the old
   `Emails.gs`, which clashed with Code.gs's globals, was deleted); the 2 routing lines are in doPost/doGet;
   `setup` was run (onStatusEdit + hourly runPickupReminders triggers, Cards columns J–R, 78 card rows), so
   pickup clocks for already-Ready cards start Oct 25. Live web app answers `?action=portalEmails`.
   (A test POST sent before the redeploy created one blank junk row on the Submissions tab — owner told to delete it.)
   Branch `docs/windows-drive-scan-test` (card suggestions + email tracking + Send status email) is merged and live;
   the owner sees the Send status email button (needed Ctrl+Shift+R — GitHub Pages caches ~10 min).
   **Not yet confirmed (end of Oct 25 session):** that `2026-10-24_emailed_status.sql` was run in Supabase, and a
   real test send to the owner's own email. Ask about both before relying on it with customers.
   Possible next work: add "Assessment Complete" (the "cleared to ship" email), "On Hold", "Cancelled" and a
   return-tracking-# field to the portal; move the website's Track Your Submission to Supabase so portal-only
   submissions show up; upload `email-logo.jpg`.
   Gaps vs. the Sheet: the portal has no "Assessment Complete", "On Hold" or "Cancelled" statuses and no return
   tracking # field. `email-logo.jpg` isn't in the repo, so emails fall back to the text header.

10. **Bug found Oct 26, 2026: website intakes were silently skipping the portal.** Several submissions (e.g.
   `RR-B37QLP`) reached only the Sheet: the form's `portalIntake` loaded supabase-js from jsdelivr
   (`@supabase/supabase-js@2/+esm`, unpinned) at submit time; when that failed, it fell back to a random
   `RR-XXXXXX` code with only a console error. Worked from desktop Chromium, so likely phones/Safari or blockers.
   **Rule of thumb: a 6-character code (`RR-B37QLP`) = not in the portal; `RR-` + digits = in the portal.**
   Fix (branch `fix/intake-portal-direct`, not yet live): index.html now calls Supabase with plain `fetch`
   (`portalRpc`, storage upload via `/storage/v1/object/…`), no CDN; retries connection errors twice; older-Safari
   fallback for `crypto.randomUUID`. Verified locally against the live project with harmless invalid requests only.
   Fixed `index.html` handed to the owner (`Downloads\RR website fix 2026-10-26\`) to upload via GitHub web —
   not yet confirmed live. Catch-up import built Oct 26 from fresh exports
   (`Downloads\RR import 2026-10-26\import.sql`): adds RR-PE98Y8, RR-B37QLP,
   RR-AJ3T6A, RR-JJMY7X (no email) — 4 customers, 16 cards, 19 photos;
   the other 30 submissions are skipped as already present. Waiting for the owner to run it.
   Not yet verified: a real end-to-end submission from a phone after the fix is live.

11. **Scanner arrived (Oct 27, 2026) — setting up on Windows.** Canon LiDE 400 + IJ Scan Utility. Findings: IJ Scan
   Utility's Custom scan tops out at 600 dpi; 1200 dpi needs **ScanGear** (IJ Scan Utility → Driver; save folder/format
   under Settings → Driver Settings). ScanGear setup that works: Advanced Mode, Color, 1200 dpi, Output Size 100%,
   Unsharp Mask OFF; Preferences → Preview → Cropping Frame = **Display Last Frame** (otherwise it auto-crops tight to
   the card every preview); whole-glass view (not thumbnail view); frame ≈ 3.0 × 4.0 in around a card placed in the
   top-left corner; **black sheet behind the card** (lid is white). Full-glass uncompressed at 1200 dpi ≈ 408 MB —
   always crop to the card; JPEG ≈ 3–6 MB per side (≈1,500 cards in 15 GB free Drive). Cloudinary was ruled out for
   originals (10 MB free-plan file cap). Not yet verified: first real scan picked up by the scan station.
   Offered, not built: scan station re-saving originals as high-quality JPEG after processing.
   **Built (not yet uploaded): 📷 Scan buttons.** Admin submission page (per card row + "📷 Scan cards") and card page
   (Before / In progress / After; suggested stage in gold) link to `scan.html#sub=<id>&card=<n>&stage=<stage>` with
   `target="rr-scan"`; scan.js names its window `rr-scan` and applies the hash on load and on `hashchange`, so an open
   scan tab keeps watching the folder (reloads data if the submission/card is new; asks before discarding an unsaved
   front).
   **Built (not yet uploaded): centering grade caps.** `common.js` `CENTERING_RULES` + `centeringGrades(front, back)`:
   best grade the centering alone allows, from the official pages read Oct 27, 2026 — PSA (psacard.com/gradingstandards:
   10 55/45 front 75/25 back; 9 60/40 & 90/10; 8 65/35; 7 70/30; 6 80/20; 5–4 85/15; 3–1.5 90/10, all 90/10 back) and
   CGC (cgccards.com grading scale: Pristine 10 50/50; 10 55/45 & 75/25; 9 60/40 & 90/10; 8 65/35; 7.5 65/35; 7 70/30;
   6 75/25; 4.5 85/15; 3.5 90/10; 9.5/8.5/6.5/5.5/5/4 publish no number, so they're skipped). Uses the worse axis,
   rounded. Shown admin-only (hidden when `RR_CUSTOMER_VIEW`) as a panel atop each stage of the card report, with what the
   next grade needs, and as a one-liner in the scan station after each capture. Owner wants **PSA, CGC and Beckett only**.
   **Beckett partly added:** beckett.com/grading/scale sits behind a Cloudflare human check; the owner sent screenshots
   (Oct 27): Pristine 10 (and Black Label) 50/50 front, 55/45 back; 9.5 55/45 both ways front, 60/40 back; 9 55/45 front,
   70/30 back; 8 60/40 & 80/20; 7 65/35 & 90/10; 6 70/30 & 95/5. Anything worse shows "BGS 5.5 or lower" until the
   5-and-below centering lines are added (asked for).
   Files to upload: `portal/admin.js`, `portal/scan.js`, `portal/common.js` (copies in `Downloads\RR scan buttons 2026-10-27\`).
   Owner uploaded these 3 via GitHub web (Oct 27). **First real scan worked end to end** (IJ Scan Utility/ScanGear →
   `G:\My Drive\Card Scans` → scan station found, cropped, measured; 1200 dpi PNG 26 MB, sharp at 1:1). That test was at
   ScanGear Output Size 105% (must be 100%) and showed ⚠ check; ScanGear's "Retouch and save the image" option is what
   saves each scan (closes ScanGear; reopen with Driver). Suggested to the owner: JPEG instead of PNG, NAPS2 for one-click
   scanning (not installed).
   **Built (not yet uploaded): up to 3 cards per scan.** Scan station "Cards per scan" 1/2/3 (`detectCards` already
   handles any count, ordered by row then left to right); "⇄ Reverse backs" for any multi-card scan; warns when the
   numbers run past the submission's last card (extra cards would be created) or the back finds a different count than the
   front. Cards in one scan are consecutive card numbers of the selected submission. Tested with synthetic 3-card scans.
   Upload: `portal/scan.js` (copy in `Downloads\RR 3 cards per scan 2026-10-27\`).
   **Fixed (not yet uploaded): card backs cropped too small.** The black sheet scans as dark gray (RGB ~50) and the
   Pokémon back's dark-blue border (d8 ~90) fell under the Otsu threshold (134), so detection cut the border off.
   `foregroundMask` (scanproc.js) / `foreground_mask` (cardcrop.py) now cap the threshold at the outer band's 99th
   percentile + 20 (floor 40). Verified on the owner's real back + front scans and the Python tests. No backing-color
   change needed. Upload `portal/scanproc.js` with `scan.js` (same Downloads folder); `desktop-scanner/cardcrop.py`
   only matters for the backup Windows app. The owner's second test scan was still at ~105% Output Size.
   **Built (not yet uploaded): delete / replace / upload scans in the admin portal.** New `portal/scanupload.js`
   (shared by scan.js and admin.js): `analyze`, `asIs`, `saveSide`, `deleteScan` — the scan station's processing +
   upload moved there unchanged. Card page: each scan side has ⤴ Replace and 🗑 Delete (admin only, hidden when
   `RR_CUSTOMER_VIEW`); "⤴ Upload a scan or photo" with stage + side pickers. Uploads are cropped/measured like a scan;
   if no card edge is found the owner can save the picture as-is (no close-ups/centering). `files.original` =
   `{file, folder:"uploaded"}`. Replacing deletes the old storage files. Tested in demo with the owner's real scan.
   All of item 11 went live Oct 27 (owner uploaded the 5 files to `portal/`; a first attempt landed in the repo root
   and was deleted). The fixed `index.html` from item 10 is live too (main matched this branch).

12. **Customer link broke Oct 27, 2026 — fixed, waiting on upload.** The owner had committed the phone-app work
   (see "Phone app" above: icons, manifest, `installHint`, Refresh button, `signInError`, touch-size centering markers)
   straight to main on Oct 25 (`16ab0ab`), and this branch never had it. The `admin.js`/`common.js` handed over on
   Oct 27 overwrote main's copies, so `view.js` (which imports `installHint`) failed with a module SyntaxError and every
   customer link stuck on "Loading your cards…" from the first Oct 27 upload (~2:49 PM CT) until the fix. Fixed by
   merging origin/main into `fix/intake-portal-direct` and re-adding `installHint`, the Refresh handler and the sign-in
   changes. Upload `portal/admin.js` + `portal/common.js` from `Downloads\RR customer link fix 2026-10-27\`.
   **Lesson: the owner edits main directly on GitHub — always `git fetch` + merge origin/main before handing out files.**
   Still not uploaded as of the evening of Oct 27 (live `common.js` had no `installHint`).

13. **3-card backs cut off again (Oct 27 evening).** The owner switched to 3 cards per scan at **600 dpi** with a
   frame ≈ 8.5 × 3.8 in (5104 × 2288 px). Cards are 3.5 in, so there's < 0.15 in spare; after flipping, the backs sat
   lower and ran off the bottom edge. That put card border into the bottom band, the band's 99th percentile jumped
   (117 vs ~26), and the Otsu threshold (137–145) cut every back's blue border again. Fix: `foregroundMask` /
   `foreground_mask` now take the noise as the **quietest side's** 99th percentile (per-side strips), so one edge
   touching a card no longer raises the threshold. Verified on the owner's RR-JJMY7X and RR-45KCTP 3-card backs
   (≈1500 px wide = 2.5 in) and the Python tests. Cards that truly run off the scan are still cut, so the owner was
   told to make the frame ≈ 4.2 in tall and keep cards pushed to the top. Upload `admin.js`, `common.js`,
   `scanproc.js` from `Downloads\RR portal fixes 2026-10-27 night\` (includes item 12's fix).
   The owner then switched to a different backing color, which fixed the backs for them (color not recorded).
   The code fix still helps when a card touches the scan edge.

14. **Card Check built (Oct 28, 2026), not yet uploaded: first piece of a standalone product.** Owner wants to
   monetize the image processing: a standalone tool for eBay sellers, working from phone photos (owner sent a
   screen recording of the "gradevalue" app: centering lines, corner loupe, surface relief view) and from computer
   uploads/scans. Proposed plan (not yet agreed): free tool → Pro (~$5–10/mo) → Shop tier (the portal as SaaS),
   with a "Send to Restored Rarity" funnel; interview raw-card eBay/Whatnot sellers, people deciding whether to
   grade, card shops, other restorers (start with existing customers). Built `portal/check.html` (see table).
   Test (synthetic phone photos made from a real 600 dpi scan, flat/tilted/steep, 72 dpi JPEG): card edges land
   within ~0.008 in of where they should after flattening; T/B matched the scan within 0.2; L/R differed by up to
   2 points on that card because its right border is crowded (the scan itself flags ⚠ check there). Not yet
   tested with real phone photos. `scanproc.js` now exports `components` (no behavior change).
   Upload together (also fixes the still-broken customer links from items 12–13): `portal/admin.js`, `common.js`,
   `scanproc.js`, `check.html`, `check.js`, `photoproc.js` from `Downloads\RR card check 2026-10-28\`.
   Not built yet: live camera guide with auto-capture, accounts/payments, eBay API listing drafts, Beckett 5-and-below.
   **Uploaded Oct 28 (~2:11 PM CT, `ad479af`), verified live:** all 6 files in `portal/`; view.html loads again (fake
   token → "link isn't valid" message via Supabase), so the customer-link outage from items 12–13 is over;
   check.html loads. Waiting on the owner's real phone-photo test.

15. **Oct 30, 2026: everything moved to GitHub `main`** so the owner can work from their other computer (Mac).
   Before this, the work lived on the Windows PC's local branch `fix/intake-portal-direct`; only `CLAUDE.md` and
   `desktop-scanner/cardcrop.py` differed from main (the portal files were already uploaded). Customer names were
   removed from `CLAUDE.md` and `tools/import_sheet.py` first (one name was already public in older commits).
   Not in the repo on purpose: the owner's `Downloads\RR import …` folders (customer data) and Claude's local
   memory on the Windows PC (its one lesson — merge origin/main before handing out files — is in item 12).
   Habits that also apply on the Mac: `git pull` before starting (the owner edits main on GitHub's website), and
   prefer committing + pushing over handing files to upload once git is signed in there.
   **Owner's standing rule (Nov 8, 2026): when the owner asks for a change to any of their websites (Restored Rarity,
   RipperDoc TCG `restoredraritytcg-hub/theripperdoctcg`, PH Restoration Lab `restoredraritytcg-hub/phrestorationlab`),
   Claude makes it on GitHub directly — commit, push and merge — instead of handing files to upload.** Pull/merge main first
   (the owner also uploads on GitHub.com). Apps Script (`Code.gs`) and Supabase SQL still have to be pasted/run by the owner, so
   anything that depends on them is held until the owner confirms they're done.

16. **Built (Oct 31, 2026), not yet set up/uploaded: standalone "Scan Station by Restored Rarity" (`scanner/`,
   URL stays `/scanner/`).** Goal: a paid product, so ease of use comes first. Any browser/device. Adding is bulk and
   automatic (camera card-after-card, multi-pick, drag & drop, watched scanner/sync folder; front/back pairing;
   each card auto-saves; cards missing a name or a usable photo show under "To finish" with Save & next).
   Owner's decisions:
   anyone can sign up (email + password, email confirmation); images saved **in the cloud with a per-user cap**
   (`profiles.card_limit`, default 200; ~1–1.5 MB per card, so Supabase Pro is needed for real use);
   **separate Supabase project** (keeps sign-ups off on the business portal); lives at
   **restoredraritytcg.com/scanner/**; eBay package = straightened front/back (1600 px), corner + edge close-ups
   (corners enlarged to 800 px), and `listing.txt` (title ≤ 80 chars + description with centering + notes).
   Photo path: find card quad (hull → 4 corners → line fit per side, skipping rounded corners) → homography warp
   at the photo's own resolution (150–800 dpi) → `detailRegions` + `measureCentering`. Synthetic tilted photos
   measure within 0.5 points of truth. Schema tested on local Postgres with stand-ins (own rows only, quota,
   no `card_limit` self-edit, no cross-folder storage, `delete_me`). Not yet tested on a real phone or real photos.
   Owner steps: create the project, run `scanner/schema.sql`, auth URL settings, fill `scanner/config.js`, upload
   `scanner/` (see `scanner/README.md`). Open: custom SMTP before public launch; pricing/payments (not built: e.g. Stripe subscription raising `card_limit`).

17. **Built Nov 3–4, 2026 (branch `feature/site-content`), not yet live: portal Website section + automatic quotes.**
   Found first: the zip the owner called "source of truth" (build v10-06b: new surcharge tiers ≤$250 none / 10% to $1,500 /
   12% to $3,000 / custom above, value-basis note, desktop layout) **had never been uploaded**; live main was v10-01b + portal
   intake. Owner confirmed the new tiers are real. `index.html` = 3-way merge (base 6f29a08) of v10-06b onto main, clean, then
   build **v11-04a**. Don't upload any older zip `index.html` (no portal intake). Owner's live Apps Script (2026-10-19 + portal
   hooks) is now in `apps-script/Code.gs` with: automatic quotes (Cards: Quote / Quote Breakdown / Price Override; Submissions:
   Quote Subtotal / Referral Discount ($) / Your Discount / Your Discount ($) / Quote Total / Quote Notes — all found by header
   name after column R, because Cards O–R are the pickup clock; quote in the owner alert email), prices read from
   `site_get()` (5-min cache, `QUOTE_PRICING` fallback), `portalQuote` and `portalReviews` POSTs (token checked by `sbIsAdmin_`),
   `?action=portalEmails` now also returns `quotes:true, reviews:true`. Helper names are `quote*` to avoid clashes with
   PortalEmails.gs (shared global namespace). Supabase: `site_content` (key prices|announcement|news|shows|instagram, jsonb,
   admin RLS, public `site_get()`) + `submissions.quote_discount` — `supabase/2026-11-04_site_content.sql`, tested on local
   Postgres (anon read-only via RPC, non-admin blocked). Site reads `site_get()` on load (localStorage cache `rr-site-content-v1`,
   `?nocms` = built-in only) and redraws prices/surcharge text/calculator/form options, announcement bar, News section, shows,
   Instagram embeds (posts the owner picks; Meta's tokenless embeds since June 2026; auto-latest needs a Meta app, declined).
   Reviews stay in the Sheet (portal toggles column F). Terms & Conditions are NOT driven by the portal (owner's rule).
   Tested: mock Apps Script runs, Playwright on site + portal (`?demo`) at 390/1280 px, portal → site → quote round trip,
   website intake still calls `intake_submit` then Apps Script with the portal code.
   Owner steps, in order: run the SQL → paste Code.gs, run `setup`, deploy new version → merge/upload `index.html` +
   `portal/{admin.html,admin.js,common.js,portal.css,site.js}` → open Website → Prices and Save once.

18. **Built Nov 7, 2026 (branch `feature/card-list-auto-update`): card list updates itself.** Owner asked for new cards
   to show up without anyone re-running the builder. `.github/workflows/update-card-list.yml` runs on the 1st and 15th
   (cron `17 11 1,15 * *` = 11:17 UTC) and on demand (Actions → "Update card list" → Run workflow): it runs
   `tools/build_card_catalog.py` into a temp file, then `tools/compare_card_catalog.py` refuses a list that looks broken
   (< 1,000 cards, < 95% of the live count, or 3+ fewer sets, e.g. TCGdex down) and reports `changed` ignoring the
   date stamp. Only real changes are committed to `portal/cards.json` (as github-actions[bot], message
   "Card list update: +N cards, …"); GitHub Pages republishes on its own. Tested: the compare script against the live
   list (unchanged → no commit; added set → commit; partial download → fails). Not yet verified: a real run on GitHub
   (do one by hand after merging). Note: GitHub pauses scheduled workflows after 60 days with no repo activity; the
   Actions tab then shows a button to turn it back on.
   Merged Nov 7 (PR #5). **First manual run failed:** TCGdex answered one per-set request with HTTP 503 and the builder
   gave up after ~12 s (live list untouched). Fix (branch `fix/card-list-retries`): `get()` retries 8× with 5→60 s
   pauses and honors Retry-After (4xx other than 408/425/429 fail at once), 3 parallel requests instead of 6, and the
   workflow retries the whole build 3× 10 min apart; actions bumped to checkout@v5 / setup-python@v6 (Node 24).
   **Verified on GitHub Nov 7:** a manual run on the fix branch succeeded and committed +176 cards / 1 new set
   (Delta Reign) → 21,432 cards in 202 sets. Merging PR #6 brings the fix and that list to main.
   **Other sites use this list (Nov 7):** the owner's client sites RipperDoc TCG (theripperdoctcg.com) and PH Restoration Lab
   load `https://restoredraritytcg.com/portal/cards.json` (fallback: raw.githubusercontent.com copy of `main`) for their
   card-name suggestions, then pokemontcg.io / TCGdex online. **Don't move, rename or change the format of
   `portal/cards.json`** (`{v, img, sets:[[id,name,year,total,path]], cards:[[name,setIndex,number,pic]]}`) without
   updating those sites.

19. **Built Nov 8, 2026: scan station for the client sites (RipperDoc TCG, PH Restoration Lab), PR #2 on each repo.**
   Owner's choices: keep their Sheets + Apps Script + Cloudinary backend; scan station **inside the intake page only**
   (Scan tab), **no eBay zip** (reserved for the paid standalone app); **don't change their services, prices or terms**
   (Restored Rarity's grading service / services editor / fee terms are NOT ported). Each repo has `scan/` with copies of
   `portal/scanproc.js`, `portal/centering.js`, `scanner/photo.js`, `scanner/camera.js` (**keep in sync**) plus new
   `scanview.js` (viewer + grade caps, copy of `CENTERING_RULES`), `station.js`, `scan.css`, and `help.html`. One straightened
   JPEG (≤3200 px) per side goes to their Cloudinary; close-ups are Cloudinary `c_crop` URLs from `boxes`; the scan JSON lives
   in the Items tab column V "Scans" (Code.gs `saveScanAction_`, `itemMedia_` feeds the customer link). Shared guide:
   Claude Docs "Scan Station & Intake App — Setup Guide". Merge each PR only after that site's new Code.gs is deployed.
   **RipperDoc: owner pasted the new Code.gs (Nov 8); PR #2 merged, help.html confirmed live.** PH: waiting on its Code.gs.

20. **Nov 8, 2026: standalone Scan Station split out + launch plan.** Built locally at `/home/claude/scan-station` (new repo
   `restoredraritytcg-hub/scan-station` → the owner created it as **`restoredraritytcg-hub/ScanStationIQ`** (public); full app pushed
   Nov 8 evening, `business/` kept out because the repo is public). Contents: `app/` (copy of `scanner/` with `shared/` copies of portal modules, plans + upgrade prompts, eBay zip only
   on paid plans), `supabase/plans.sql` (plans, `whop_memberships`, `sync_plan`/`sync_membership`/`my_plan`; tested on local
   Postgres), Edge Functions `whop-webhook` + `create-checkout` (Whop field names unverified — sandbox), `discord/` (server
   blueprint + `setup-server.mjs`, tested on a mock API), `business/` (go-to-market, launch checklist, support). Docs: Claude
   docs "Scan Station — Launch Plan". The `scanner/` folder here stays as the origin; future work goes to the new repo.
   Owner's Mac packages: "Card Business Projects" zip (one folder per project + Claude Project briefs) — folder access to the
   Mac was refused, so it was sent as a download. The "Websites" Claude project is over its knowledge limit (writes refused).
   **Later Nov 8:** repo made private (`business/` back in), live on Cloudflare at `scanstationiq.restoredraritytcg.workers.dev`,
   own Supabase project `djkbpiaaqxspmbknluky`. ScanStationIQ's own CLAUDE.md is the status log from here on.
   **Nov 11, 2026:** `portal/cardsearch.js` now tries `window.RR_CARDS_URL` / `SCANNER_CONFIG.cardsUrl` first, then the
   `cards.json` next to the script (unchanged behavior here), then the raw GitHub copy — so ScanStationIQ's identical copy loads
   this site's live card list. Keep the two files identical.

21. **Built Nov 7, 2026 (branch `feature/grading-addon`), not yet live: grading submission service + company per card.**
   Owner's decisions: grading submissions to **PSA, CGC, BGS or TAG**; **$15 first card + $5 each after on its own, $5 per card
   as an add-on**; shown on the website and in the portal; **the customer picks the company on the order form ("Not sure yet"
   allowed) and the owner can change it in the portal**. Built: `cards.service` + `cards.grading` (check: '' / PSA / CGC / BGS /
   TAG / Not sure yet) in `supabase/2026-11-07_card_grading.sql` (+ schema.sql), saved by `intake_submit`, returned by
   `portal_get`; website price list, calculator (grading box + first/next math), order form (grading box + "Which grading
   company?" picker, required when grading is chosen; service text ends "— grading: PSA"); Code.gs quotes (solo first/next
   across the submission, cancelled cards don't count; add-on $5); portal price editor (Grading submission prices section, the
   grading row can't be removed); portal New submission rebuilt with a per-card service menu from the price list, slab/grading
   add-ons, company picker and card value (→ `customer_notes` "Card value: $…" for repair surcharges); card page Service +
   Grading submission fields (changing the company rewrites the service text via `withGrading`); submission page Grading column
   + "Grading submission: 2 × PSA, 1 × CGC" summary; All cards "Grading" filter (also `#/cards?grading=PSA`) and a → PSA tag on
   tiles. Tested: SQL on local Postgres from main's schema with data (old orders kept, re-run safe, bad company refused, anon
   can't read cards, customer link shows the company); quote math in Node (first/next, add-on with crack + surcharge, cancelled,
   price list saved before grading, custom grading prices, old orders unchanged); Playwright on the site (built-in and saved
   price lists, desktop + phone) and the portal in `?demo` (desktop + phone). Website orders are quoted from the Sheet's
   Service column; since item 22, saving a card's service in the portal writes it there too.
   Owner steps, in order: run `supabase/2026-11-07_card_grading.sql` → paste `apps-script/Code.gs`, deploy a new version →
   merge (uploads `index.html`, `portal/admin.js`, `portal/site.js`) → in the portal open Website → Prices and Save once
   (optional: keeps the grading prices with the rest of the saved list). Item 22 ships in the same PR with the same steps.

22. **Built Nov 7, 2026 (same branch / PR #7): adjust services in the portal + evaluation → grading note.**
   Owner wants to correct customers' services and levels so quotes are accurate. Submission page: **Services & levels** panel
   ("Adjust services") with one editor per card; card page: the same editor in place of the old free-text Service field.
   Editor = service menu from the price list (pre-selects the card's current service via `parseService`; unmatched text is kept
   as "As written: …"), slab/grading add-ons, grading company, card value. Saving writes `cards.service` / `cards.grading` /
   the "Card value: $…" line in `customer_notes`, then POSTs `{type:'portalCardServices', token, code, cards:[{num, service,
   value}]}` → Code.gs `portalCardServices_` writes the Cards tab Service (E) + Value (D) for that submission's rows and returns
   `recalcQuote_(id)`; portal-only orders answer `{onSheet:false}`. The portal only posts when `?action=portalEmails` reports
   `services:true` (an older script would treat the POST as a new submission); otherwise it saves in the portal and says the
   Sheet wasn't updated. The customer's original choice stays in the card's intake notes ("Service: …").
   Website: the Grade-Ready Evaluation tier (`isEvalTier`: clean + /evaluation|grade-ready/) gets an automatic note "Add a
   grading submission for $5 more: I submit it to PSA, CGC, BGS or TAG for you." (owner chose the $5 add-on over a separate
   package). Tested: `portalCardServices_` on a mock Sheet (only that order's rows change, quote $20 → $125, non-admin refused,
   portal-only answer, capability flag); portal editor in `?demo` on desktop + phone (pre-select, missing company caught, save,
   Grading column/summary refresh, card page editor); website eval note.

23. **Built Nov 7, 2026 (same PR #7): grading fee terms.** Owner's rule: the grading company's **base fee for the chosen
   service level is due once the card is evaluated and ready to ship to the grader**; any grading-company upcharge (e.g. a
   higher value tier) is billed/invoiced to the customer when the grading company invoices Restored Rarity. Shown in a
   "How grading submission fees work" box under Additional services (`#grading-fees`, amounts follow saved prices), a short
   note under the order form's "Which grading company?" picker, and the calculator hint whenever grading is included.
   The grading tier's description no longer says return shipping is separate (index.html + site.js default). Terms &
   Conditions: on Nov 8 the owner asked for the same rule in the T&C: section 6 (Grading) got "Grading submission service",
   "When grading fees are due", "Grading company upcharges" and a fees-set-by-the-grader paragraph; section 19 (Payment) and
   the Acknowledgment got one sentence each; Effective Date → November 8, 2026 (build v11-08a). Same day, owner changed the rule to staged payment: **50% of the
   grader's base fee when the card is ready to ship, the other 50% when it enters the holder and label stage; return shipping
   + any upcharge once grades are complete** (box, form note, calculator, T&C §6/§19/Acknowledgment; build v11-08b). Owner reported Nov 7 that grading wasn't showing on the live site: PR #7 isn't merged yet.

24. **Built Nov 8, 2026 (branch `feature/card-set-year`, on top of PR #7): every card's set, number and year saved.**
   Owner wants the set/year clear on every submission (groundwork for a future "safety sheet" feature). Owner's choices: all
   three sites; **auto-match + editable** — fill set/year when the typed name clearly matches one card in `cards.json`,
   otherwise leave blank and show **"Set needed"** for the owner to fill in. `RRCardSearch.info(input)` (cardsearch.js):
   picked suggestion → exact label → the only card matching every word → unique name; `detailsOf` → "Set · 4/102 · 1999".
   Website form sends `set/cardNo/year` per card (portal `details`; Apps Script `writeCardSetInfo_` → Cards tab columns
   **"Set" / "Set No." / "Year"** found by header (not "Card #": column B already uses that name)). Supabase:
   `cards.set_name/card_no/year` filled by trigger `cards_split_details` from `details` (+ backfill) —
   `supabase/2026-11-08_card_set_year.sql`, tested on local Postgres. Portal: "Set needed" badge + count on the submission,
   on the card page, and auto-fill on card save and New submission. Tested: Apps Script on a mock Sheet, portal `?demo`
   desktop + phone. RipperDoc / PH: same lookup in index.html + intake.html, Items columns W–Y (Set / Card # / Year),
   editable on each intake card (action `cardInfo`); PR #3 on each repo (PH's sits on its PR #2).
   Owner steps: RR — PR #7 steps first, then run `supabase/2026-11-08_card_set_year.sql`, paste `apps-script/Code.gs` and
   deploy a new version, then merge. RD/PH — paste the new Code.gs (keep the PIN), deploy, run `setup`, then merge.
   **Live Nov 8, 2026 (~5:55 PM CT):** owner ran both SQL files (`2026-11-07_card_grading.sql` + `2026-11-08_card_set_year.sql`,
   verified: cards has service/grading/set_name/card_no/year) and pasted the new Code.gs; PR #7 (grading, items 21–23) and
   PR #8 (set/year) merged, site shows build v11-08c. Not yet confirmed: the Apps Script "New version" deploy, a real test order.
   RipperDoc/PH PR #3 still waiting on their Code.gs.

25. **Live Nov 13, 2026 (PR #9 merged after the owner ran the SQL and deployed Code.gs): PSA submission service levels, tracking + 50/50 payments.**
   Owner's request: PSA submissions for clients, $15 first card / $5 each after (existing grading fee), PSA's own service-level
   fee, and tracking when the service is chosen on the order form or switched on in the portal. Owner's payment rule (final,
   Nov 13 — replaces item 23's 50/50-at-invoice, an interim 75/25 and a $500-threshold version): **for all grading
   submissions: (1) up front: grading fee ($15/$5) + Grade-Ready Evaluation fee if chosen; (2) 50% of the grader's base fee
   when the cards ship to the grader; (3) the remaining 50% two weeks later, unless otherwise agreed by Restored Rarity and
   the submitting party; (4) final invoice: return shipping + any upcharge, due within 72 hours.** % / days / hours editable
   in portal Prices ("When PSA's fee is due"); the PSA panel has "Agreed on a different date?" per order
   (`grading_track.pay.balance_due`; shown date `balance_due_on`). Updated everywhere: fee box, form note, calculator,
   T&C §6/§19/Acknowledgment (Effective Date Nov 13, 2026), build **v11-13c**. Assumed (owner didn't answer): **PSA only**
   gets levels + tracking (CGC/BGS/TAG unchanged; the Terms' 50/50 covers all graders), and customers see tracking **on
   their private link and in Track Your Submission**, with an email per step (owner can untick).
   PSA levels (pass-through, editable in portal Prices; defaults from cardgrade.io "last verified Oct 29, 2026": Value $39.99 ≤$500,
   Standard $59.99 ≤$1,000, Priority $79.99 ≤$1,500, Express $199 ≤$2,500, Super Express $349 ≤$5,000, Premier $599 ≤$10,000,
   Premium 1 $999 ≤$25,000; Value Bulk paused). Website: order form "PSA service level" (required for PSA; suggests the cheapest
   level covering the card value until the customer picks; estimate + upcharge warning), calculator PSA level + fee lines
   (referral discount not applied to PSA's fee), PSA level table in the fee box, PSA block in Track Your Submission.
   Supabase (`supabase/2026-11-13_psa_tracking.sql` + schema.sql): `cards.grade_level/grade_result/cert_no`,
   `submissions.grading_track` jsonb (stage, history, order_no, ship/return tracking, pay), `intake_submit` saves
   `grade_level`, `portal_get` returns all of it. Apps Script: quotes add `psa` {fees, gradingFees, evalFees, upfront, deposit, balance, depositPct, laterDays, dueHours} +
   `grandTotal` (owner email quote box shows PSA lines), `portalPsa` (admin token) copies step/order #/tracking/history/payments to
   Submissions columns "PSA Step … PSA Payments" and Cards "PSA Level / Grade / Cert #" (by header), emails the step
   (`sendPsaEmail_`; 50% due before shipping + any unpaid up-front fees on "cleared", the other 50% + its due date on "shipped", grades + final invoice (72 h) on "graded"; portal-only orders email via Supabase lookup),
   `trackSubmission_` returns `psa`; `?action=portalEmails` reports `psa:true`. Tested: SQL on local Postgres (upgrade from main
   with an old order, re-run, anon blocked, customer link fields, fresh schema twice); Apps Script on a mock Sheet (quote math,
   step emails, Sheet columns, tracker, portal-only email, non-admin/bad step refused); Playwright site + portal `?demo` +
   customer link at 390/1280 px.
   Owner steps, in order: run `supabase/2026-11-13_psa_tracking.sql` → paste `apps-script/Code.gs` and deploy a new version →
   then merge — all done Nov 13. **Still to do (owner):** portal Website → Prices: check PSA levels against psacard.com and Save.

26. **Fixed Nov 15, 2026: portal `site_content` was never created.** Grading, set/year, PSA, and email-status columns were
   on the live database, but `public.site_content`, `site_get()`, and `submissions.quote_discount` were not. The website's
   `site_get` call and the portal Website section (prices, announcement, news, events, Instagram) could not read or save
   content, so the site stayed on its built-in defaults. Applied `supabase/2026-11-04_site_content.sql` (safe to re-run)
   on project `bcozwalfszzuecjjqgam`. Verified: `POST /rest/v1/rpc/site_get` with the publishable key returns `{}` (no
   sections saved yet). Owner still needs to open Website → Prices and Save once so the live site and quotes pick up the
   saved list.

27. **Built Nov 22, 2026 (not yet live): Card Cleaning and Grade-Ready Evaluation bulk tiers.**
    Both services use the same bands. Cleaning: 1–25 cards $10/card, 26–50 $7.50/card (`CLEANING_26_50_PRICE`), 51+ $5/card.
    Evaluation: 1–25 $20/card, 26–50 $16/card, 51+ $14/card. The Card Cleaning note is
    "Bulk pricing: $7.50/card for 26–50 cards, $5/card for 51+ cards." The order form says
    "Card Cleaning — $10 (bulk: $7.50 at 26–50, $5 at 51+)".
    The tier follows the order's card count (cancelled cards don't count) and that one rate applies to every card of that service.
    Other services are unchanged, including grading submission ($15 first card, $5 each after, $5 as an add-on).
    Built-in lists: `index.html` `PRICE_RULES.bulk` / `evalBulk`, `portal/site.js` `DEFAULT_PRICES`, `apps-script/Code.gs` `QUOTE_PRICING`.
    A saved `site_content.prices` row still wins until `supabase/2026-11-22_cleaning_eval_pricing.sql` (also in
    `RUN-NEXT-in-Supabase.sql`) is run; it sets `bulk` and `evalBulk` only. A saved list with no `evalBulk` key uses the built-in
    evaluation tiers. Quotes need the new `Code.gs` pasted and deployed. The desktop scanner has no cleaning or evaluation prices.
    FAQ, terms, and the October repair notice don't state these per-card amounts. No meta description or structured data lists them.
    Build **v11-22a**.

28. **Built Nov 24, 2026 (not yet live): an order is Completed when every card is Completed.**
    Postgres (not the portal alone) does it. `public.sync_submission_completion` runs after cards are
    inserted, deleted, or updated — including one update of several cards — and, when the order has at
    least one card and every card is `completed`, sets `submissions.status` to `completed`. The status the
    order had just before that is kept in `submissions.auto_completed_from`. An order with no cards is never
    completed by this rule. If a card later leaves `completed` and the order was completed by this rule, the
    order goes back to `auto_completed_from`. If the owner set the order to Completed on the order itself,
    that column is cleared and the order stays Completed when a card changes. No email is sent;
    `emailed_status` is left alone, so the existing "hasn't been emailed" banner shows and Send status email
    works the same way as a status change made by hand. The Google Sheet is unchanged: its overall status
    already follows the furthest-behind card. Portal: each order's card table has checkboxes and
    **Set selected to** (one update for the ticked cards); the order badge on that page, on the card page,
    and on the scan station refreshes from the saved row. Demo mode applies the same rule in the browser.
    SQL: `supabase/2026-11-24_order_completed_when_cards_completed.sql`, also in `schema.sql` and
    `RUN-NEXT-in-Supabase.sql`. Existing orders are not rewritten until a card on that order is saved.
    **Owner step:** run `supabase/RUN-NEXT-in-Supabase.sql` (it still includes the Nov 22 price tiers).
    Not on the live database until the owner says they ran it.

29. **Built Nov 24, 2026 (draft PR, not merged): public-site copy, SEO, and page weight.**
    `index.html` build **v11-24a**. Approved copy is on the public page only: title and description,
    social title and description, canonical and `og:url` `https://restoredraritytcg.com/`, hero `<h1>`
    "Restore. Repair. Revive." with the Conroe / mail-in subhead, centering calculator line, a
    ScanStationIQ band directly after the calculator, Conroe location and support hours, and the footer
    line plus one "Site by 10Point Studios" credit. `og-image.jpg` is 1200×630, made from the existing
    mascot art and a gallery pair, and is referenced with an absolute URL. LocalBusiness JSON-LD has no
    street address. `aggregateRating` is written when the review list the page already loads has entries
    (same average and count as the reviews summary) and removed when that list is empty. `robots.txt`
    disallows `/portal/` and `/admin` and points at `sitemap.xml` (the homepage). The twelve gallery
    before/after photos are `images/gallery/*.webp` (`loading="lazy"`, width, height, `decoding="async"`)
    instead of base64 in the HTML. The viewport meta no longer sets `maximum-scale=1`. At 600px and
    under, the header links sit behind a menu button. Upcoming shows stays hidden when nothing is
    scheduled; News and Show older posts stay hidden when there are no posts. Pricing values and the
    portal and admin are unchanged. **Owner step:** review and merge the draft PR when this should go
    live on GitHub Pages. No Supabase SQL and no Apps Script paste for this change.

30. **Built Nov 24, 2026 (draft PR, not merged): holding-fee emails follow the card, and Completed cards have a Picked up checkbox.**
    The day-25 reminder and the day-30 holding-fee notice are sent by the Sheet's hourly Apps Script
    (`runPickupReminders` in `apps-script/Code.gs`), not by SQL, an edge function, or the browser.
    Each card qualifies on its own status. A card that is Completed (`completed` in the portal, or
    `Order Completed / Picked Up / Shipped` on the Sheet) is left out even when the order is still open.
    If none of the cards in that notice are still eligible, nothing is sent. The list and the $/day total
    count only the cards that remain. The wording is unchanged. `picked_up` does not start or stop the email.
    Opening the portal writes Completed onto those Sheet rows (no email) once the new Apps Script is deployed
    (`?action=portalEmails` reports `holding:true`). Optional: Script property `SUPABASE_SERVICE_ROLE`
    (not stored in the repo) lets the hourly job read portal Completed cards directly.
    Portal: a Completed card shows a Picked up checkbox (admin can change it; the customer link shows it
    read-only). The checkbox stays hidden until `cards.picked_up` exists, so the portal still loads if the
    SQL hasn't been run. Cards that are already Completed are marked picked up by the SQL. A card that
    leaves Completed is unchecked. Build **v11-24b**.
    SQL: `supabase/2026-11-24_holding_fee_per_card.sql`, also in `schema.sql` and `RUN-NEXT-in-Supabase.sql`.
    **Owner steps:** run `supabase/RUN-NEXT-in-Supabase.sql` (still includes the Nov 22 prices and the
    order-completion trigger) before relying on the checkbox, then paste `apps-script/Code.gs` and
    `apps-script/PortalEmails.gs`, deploy a new version, and open the portal once so the Sheet learns
    which cards are Completed. Not on the live database until the owner says they ran the SQL.

31. **Built Nov 25, 2026 (draft PR, not merged): grading-company stages for PSA, CGC, BGS and TAG.**
    Owner's request (via Jarvis, design `/workspace/rr-grading-status/design.md` approved): pick the company per card or in bulk,
    then set each change from that company's own stage list, with Restored Rarity's stages before and after the grader.
    Owner's decisions: one lot per order + company (each grader package holds one customer's order); the second 50% gets an
    automatic **reminder only** 14 days after "Shipped to grader" (no charge); an "On hold / problem at grader" stage; "Received
    at Restored Rarity" does **not** change the work status (the owner sets Ready himself, which starts the holding-fee clock);
    no PSA backfill from the Sheet. Added the same day: each lot has an admin-entered **Estimated total grading fee** and
    **First 50% paid** / **Second 50% paid** boxes showing 50% of the estimate (rounded to cents; the second half is the rest),
    storing the time when ticked and clearing it when unticked; the customer link and Track Your Submission show the paid
    status (and amounts when the estimate is set); the reminder is skipped once Second 50% is ticked.
    Built: `portal/grading.js` (admin Grading panel replaces the PSA-only panel; company changes go through the service editor so
    the service text + Sheet quote follow), `view.js` (customer block; falls back to the old PSA block), `site.js`
    (`portalGrading`), `index.html` (generic grading block in Track Your Submission, build **v11-25a**), `Code.gs`
    (`portalGrading_` → "Grading Lots" tab, `sendGradingEmail_` (PSA email wording with the company name), daily
    `runGradingReminders` + `setupGradingReminders`, `gradingTrackFor_`), `PortalEmails.gs` (optional service-key re-check of
    Second 50% paid and recording the reminder). SQL: `supabase/2026-11-25_grading_stages.sql` (also in `schema.sql` and
    `RUN-NEXT-in-Supabase.sql`). CGC stage names are [to confirm]. New customer-facing wording to confirm: the reminder email,
    the on-hold line, and the generic "<Company> update for your cards: <stage>" line for Order prep / Research.
    **Owner steps (after OK):** run `supabase/RUN-NEXT-in-Supabase.sql` → paste `apps-script/Code.gs` + `PortalEmails.gs`, deploy a
    new version → run `setupGradingReminders` once (daily 9 AM Central trigger + "Grading Lots" tab) → merge. Optional: Script
    property `SUPABASE_SERVICE_ROLE` lets the reminder re-check the portal right before sending.

32. **Built Dec 1, 2026 (draft PR, not merged): iPhone Home Screen app loads current code and data (RR-020).**
    The installed portal (`apple-mobile-web-app-capable`) was keeping old JS and, on resume, could treat an
    expired sign-in as "isn't on the admin list" or show an empty grading panel. No service worker (still on
    purpose). Local JS/CSS/manifest links on the portal pages and the public pages (`/site.css`, `/js/live-prices.js`,
    `/js/site-chrome.js`, `/js/centering.js`, portal scripts, `pricing-defaults.js`) use `?v=20261201a`. The same
    string is `portal/common.js` `ASSET_VERSION` and `<meta name="rr-asset">`. The public footer stays **build v11-25a**
    because this did not change customer-facing copy; that `build vMM-DDx` stamp and the `?v=YYYYMMDDx` asset string
    are bumped separately. Admin, customer link, and scan station listen for `visibilitychange` (when visible),
    `pageshow` (including bfcache), and `focus`, debounced into one refresh that calls `refreshSession()` before
    `loadAll()`. Refresh stays on the admin header and is on the customer link and scan station, sized for a phone
    width. `loadAll()` also reads `grading_lots` and `grading_stage_events` (a missing table warns; an auth or
    permission error is not turned into an empty list). `?demo` does not prompt for a sign-in. No Supabase SQL and
    no Apps Script paste. **Owner step:** review and merge the draft PR when this should go live. The first open
    after merge still depends on iOS fetching the HTML once; after this version is running, a later `rr-asset`
    change reloads the installed app without deleting the Home Screen icon. The standalone Scan Station at
    `/scanner/` was left as-is (its own app).

33. **Built Dec 1, 2026 (draft PR, not merged): newest intakes stay at the top of the list.**
    Admin submissions, each customer's submissions, the scan station's submission list, demo mode, and the
    customer link list intakes by `created_at` descending. A missing or invalid timestamp sorts after every
    real one. When two timestamps match, the higher `id` comes first, then the higher submission code.
    `api.loadAll()` asks Supabase for submissions in that order (`created_at` descending, nulls last, then
    `id` descending) on every 1,000-row page, then sorts the loaded rows the same way, so a later page cannot
    drop or repeat an intake. Status filters and "Needs email" keep this order. The customer list stays
    alphabetical, and cards on an order stay in card-number order. Cache-bust is `20261201b` (`ASSET_VERSION`,
    `rr-asset`, and `?v=` on local JS/CSS), up from `20261201a`, so an installed Home Screen app reloads this
    code. No Supabase SQL and no Apps Script paste. **Owner step:** review and merge the draft PR when this
    should go live.

34. **Built Dec 3, 2026 (draft PR, not merged): clicking back into the desktop window no longer wipes New submission (RR-021).**
    Regression from the RR-020 resume listener (status 32): `watchResume` treated every window `focus` as a
    resume, so alt-tabbing out of the desktop browser and back called `refreshAll` → `route()` → `newSubmission()`,
    which replaced `#/new` with "Loading your services…" and a blank card row. `focus` is no longer a resume
    signal. A `visibilitychange` refreshes only after the page was hidden for 45 seconds, or immediately when
    the portal is the installed home-screen app. `pageshow` (including bfcache) still schedules a refresh, and
    the same form guard applies: while a form, editor, modal, upload, or unsaved scan is open, the automatic
    refresh renews the session but does not call `route()` or the stale-code `location.replace`. That covers
    `#/new`, `#/site/*`, open Adjust services, dirty or focused customer / submission / card fields, the quote
    discount, grading lot and stage edits, photo and scan uploads, and an unsaved scan-station capture.
    Manual Refresh and the first load (including `?demo`) still rebuild. Cache-bust is `20261203a`
    (`ASSET_VERSION`, `rr-asset`, and `?v=` on local JS/CSS), up from `20261201b`. No Supabase SQL and no
    Apps Script paste. **Owner step:** review and merge the draft PR when this should go live.

35. **Built Nov 30, 2026, updated Dec 29, 2026 onto current main: grading submission fee is $20 for the first card
    and $10 for each additional card.** The grading company's own fees stay separate, and Grade-Ready Evaluation
    stays its own service. The same four payment steps remain. Added to another service, grading is $10 per card
    (`gradingAddon`). The fee includes a packed, insured, tracked shipment to the grader. Return insurance is
    optional and at the customer's cost. The day-25 pickup reminder no longer says the return trip is packaged
    with insurance. What's included: intake prep and inspection; submission paperwork to PSA, CGC, BGS, or TAG;
    that shipment to the grader; status on the customer's private link and on homepage Track; coordinated return
    shipping. The grading company alone assigns the grade. Defaults live in `index.html`, `js/live-prices.js`,
    `portal/site.js`, and `apps-script/Code.gs`. A price list already saved in `site_content` still wins until
    Website → Prices is updated and saved. Quotes follow the new `Code.gs` after it is pasted and deployed.
    Cleaning and evaluation bulk tiers, the Dec 3 asset-version scheme, and the later portal resume/intake-order
    work stay as they are on `main`. Cache-bust is `20261229a` (`ASSET_VERSION`, `rr-asset`, and `?v=` on local
    JS/CSS), up from `20261203a`, so the new `live-prices.js` and portal price fallbacks load. Build **v11-30a**.
    No Supabase SQL for this price change. Terms section 6 was not edited.
    **Owner steps:** if Website → Prices already has a saved list, set Grading Submission to 20, "On its own,
    each card after the first" to 10, and "Added to another service, per card" to 10, then Save. Paste
    `apps-script/Code.gs` and deploy a new version so quotes and the day-25 email use this copy.

36. **Built Dec 17, 2026, merged Dec 29, 2026 (SQL not run):** Card Watch at `/card-watch/`.
    Free browsing by ZIP, by the first three ZIP digits, or nationwide. Shops and individuals register at
    $4.99 per month, billed monthly. Registration creates a profile with `payment_status` pending. Checkout is a
    visible placeholder, `[payment setup to confirm]`. Alerts are included in the $4.99 membership.
    There is no separate alerts fee. That is confirmed by Scott Dec 17, 2026. How a notice is sent is
    still `[to confirm]`. Add-on prices are $1.25 per day, 5 days $4.99, 15 days $13.99, and 30 days $25.99,
    confirmed by Scott Dec 17, 2026. The same list is used for both priority posts and nationwide promotion,
    confirmed by Scott Dec 17, 2026. Buy stays "Coming soon" until the Stripe env vars below are set. Profiles have a private
    logo upload and a referral code. Members see
    10% off Restored Rarity services. How they claim it, by entering their member code on the
    submission form, is confirmed by Scott Dec 17, 2026. The page says registration helps
    widen the search. It does not say a card will be located. Public rows are the card, the city and ZIP, and
    the date. The detective-hat mascot is `card-watch/card-watch-logo.png`, confirmed by Scott Dec 17, 2026.
    The label is "Run and sponsored by Restored Rarity TCG". The menu link
    sits after Gallery. Placement is `[to confirm]`. Terms, disclaimer, and privacy blocks are
    `[pending legal review]`. No sample listings. The page uses `portal/config.js` and plain `fetch`, same as
    the public site. SQL is `supabase/2026-12-17_card_watch.sql` (also appended to `schema.sql`). It is **not**
    in `RUN-NEXT-in-Supabase.sql`, so it is not in the paste-and-run queue. Do not run it, and do not turn on
    public sign-ups, until Scott confirms the open questions. The live project still has public sign-ups off,
    so a registration attempt cannot finish until that setting changes.
    Same draft: each member also gets a separate discount code (`CW-` plus 6 unambiguous
    characters), distinct from the referral code. It is shown on the profile. The submission
    form has an optional Card Watch member code field. `intake_submit` checks it and records
    the code and a 10% member discount only while the membership is active. A referral-code
    discount is not added on top of that 10%. Those four rules are confirmed by Scott Dec 17, 2026.
    Each successful referral also earns the referring member a 5% credit, confirmed by Scott
    Dec 17, 2026. Credits stack in `card_watch_credit_ledger` and are added on top of the 10% member
    discount when that member's code is entered. There is no cap: `card_watch_settings.discount_cap_pct`
    defaults to null, so one 5% credit makes the total 15%. That is confirmed by Scott Dec 17, 2026.
    The profile shows the banked amount. The public pages do not show a "total discount up to 10%" line.
    New posts start `pending` and stay off the public list until an admin approves them (`approved` or
    `rejected`, with an optional reason). The review queue is `#/review` and uses `is_admin()`. The poster
    sees Pending review. That moderation is confirmed by Scott Dec 17, 2026. Registration itself is
    immediate: there is no account-approval step, confirmed by Scott Dec 17, 2026.
    Payments are Stripe, confirmed by Scott Dec 17, 2026, and they stay switched off until the env vars
    exist. Checkout is `supabase/functions/card-watch-checkout` (subscription for the $4.99 membership,
    one-time payment for an add-on, price taken from `card_watch_addon_prices`). The webhook is
    `supabase/functions/card-watch-webhook`. It verifies the Stripe signature and is the only thing that
    sets `payment_status` or an add-on's end time. If `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, or
    `STRIPE_PRICE_MEMBERSHIP` is missing, both endpoints return 503 `not_configured` and the buttons stay
    "Coming soon". Do not put keys in the repo. The SQL is still only in the dated file and `schema.sql`,
    not in `RUN-NEXT`, and it has not been run on the live database. The functions have not been deployed.
    The Sheet quote uses the stored percent only after `apps-script/Code.gs` is pasted and redeployed.
    Public Card Watch pages and the submission form do not show “confirmed by Scott”, `[to confirm]`,
    or similar notes. Those stay in comments, this file, and the SQL.

    Stripe setup, when Scott asks to turn it on (do not do this as part of the draft):
    1. In a Stripe sandbox, create a product for Card Watch membership at $4.99 per month, billed monthly.
       Put that Price id in `STRIPE_PRICE_MEMBERSHIP`. Add-on amounts are sent as `price_data` from
       `card_watch_addon_prices` ($1.25 per day, 5 days $4.99, 15 days $13.99, 30 days $25.99), so they
       do not need their own Price ids.
    2. Create a webhook endpoint pointing at
       `https://bcozwalfszzuecjjqgam.supabase.co/functions/v1/card-watch-webhook`.
       Events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
       `checkout.session.async_payment_failed`, `customer.subscription.updated`,
       `customer.subscription.deleted`, `invoice.payment_failed`.
       Put the signing secret in `STRIPE_WEBHOOK_SECRET`.
    3. Set these Supabase Edge Function secrets (a restricted secret key, not a full-access `sk_` key):
       `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_MEMBERSHIP`.
       Optional `SITE_URL` (defaults to `https://restoredraritytcg.com`).
       `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are provided by Supabase.
    4. Deploy `card-watch-checkout` and `card-watch-webhook` with `supabase/config.toml`
       (`card-watch-webhook` has `verify_jwt = false` because Stripe does not send a user JWT).
    5. Run `supabase/2026-12-17_card_watch.sql` before relying on the webhook tables. Not until Scott asks.

    Leroy's Dec 17 draft legal wording is on public pages under `/card-watch/terms/`, `/disclaimer/`,
    `/privacy/`, `/membership/`, `/disputes/`, and `/referrals/`. Bracketed blanks stay bracketed.
    Each page says "Draft - not yet in effect". Scott and an attorney still have to review it. The short
    disclaimer banner is on the Card Watch pages and links to the full disclaimer. The footer, sign-up,
    and checkout link these pages.
    Before membership checkout, the page shows the $4.99 auto-renewal disclosure and an unchecked consent
    box. Checkout stays disabled until the box is checked. The checkout function stores the consent
    (member, type, terms version `2026-12-17-draft`, time, IP, user agent) in `card_watch_consents` and
    refuses a membership session without it. "Manage or cancel membership" opens a Stripe Customer Portal
    session from `card-watch-portal` and returns 503 `not_configured` until the same Stripe env vars exist.
    Paid placement is labeled "Promoted" on public listings. A post cannot be approved or shown while the
    poster's membership payment is pending; the posting trigger forces that, and browse checks it too.
    Obvious accusation words are flagged for review. "Report this listing" calls `card_watch_report_listing`,
    hides the listing, and the `#/review` queue can restore or remove it.
    Still [to confirm], and not built: a per-order credit cap, earning a referral credit only after the
    referred member's first payment, what the nationwide add-on changes on the public list, whether the
    public pages should say "stolen", and data retention or account deletion.

37. **Built Dec 29, 2026 (PR, not merged): Card Watch member codes can call pgcrypto.**
    `supabase/2026-12-17_card_watch.sql` was applied on the live project. `card_watch_member_code()`
    failed with `function gen_random_bytes(integer) does not exist` because the function sets
    `search_path = public` and pgcrypto is in `extensions`. The same pin is on
    `card_watch_touch_profile()`, which calls `gen_random_uuid()`. No other Card Watch function
    calls pgcrypto. Fix: `supabase/2026-12-29_card_watch_pgcrypto_fix.sql` recreates those two
    functions with `extensions.gen_random_bytes` and `extensions.gen_random_uuid`, same signature,
    security, search_path, and grants. The same calls are updated in `2026-12-17_card_watch.sql`
    and `schema.sql`. Not in `RUN-NEXT-in-Supabase.sql`.
    **Owner step:** run `supabase/2026-12-29_card_watch_pgcrypto_fix.sql` on the live project.
    Do not merge this until that is reviewed.

**Keep this file current:** the owner wants this Status section updated whenever a step is finished or a
next step is decided — do it as part of the work, without being asked.

## 10Point footer credit (required)

Public pages must keep the “Site by 10Point Studios” footer credit linking to https://10pointstudios.com/?utm_source=restoredrarity&utm_medium=referral&utm_campaign=footer_credit. Do not remove it. Compass & Oak sites are the exception and must not mention 10Point.
