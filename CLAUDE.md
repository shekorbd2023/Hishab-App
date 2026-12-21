# Hishab — Project Memory

Business-management app for Bangladeshi SMEs (Karbar-style: parties ledger, inventory,
sales/purchase, POS, accounts, expenses, reports). Bilingual EN/BN, BDT (`Tk.`).

## Stack
- Next.js 15 (App Router, TypeScript), `output: "standalone"`.
- DB: **`@libsql/client`** (async). Online: `TURSO_DATABASE_URL` + `TURSO_DATABASE_TURSO_AUTH_TOKEN` (set by the Vercel Turso
  integration; `TURSO_AUTH_TOKEN` also accepted). Vercel project `hishab` (team shekorbd2023s-projects), region bom1.
  Local/dev/tests: file `<SMS_DATA_DIR>/hishab.db` (defaults to `./data`). Schema is created/migrated on the
  first query of each cold start (`ready()` in `src/lib/db.ts`).
- All DB helpers are async: `await all/get/run`, `await tx(async () => …)` (AsyncLocalStorage routes helpers
  inside tx to the transaction; nested tx joins; write txs are queued per process and retried on SQLITE_BUSY).
  `batchWrite([...])` = many statements atomically in one round trip (restore uses it).
  NEVER call a DB helper inside `.forEach/.some/.every/.filter` — use for…of or Promise.all.
- SPEED: every query is a network round trip to Turso, so independent reads must run together:
  `const [a, b] = await par(() => all(...), () => get(...))` (`par` in db.ts; sequential inside tx).
  `requireCtx` / `getCurrentUser` / `businessesForUser` are React `cache()`d (one lookup per request).
  Route `loading.tsx` files (app, parties, accounts) show a skeleton instantly on every click.
- Styling: Tailwind CSS v4 (`@tailwindcss/postcss`). Theme via CSS variables +
  `data-theme` on `<html>`.
- Auth: email/password, scrypt hash, `sessions` table, `hishab_session` cookie.
- No external UI/chart deps — charts are hand-rolled inline SVG.

## Commands
- Build: `npm run build` · Dev: `npm run dev` (no flags needed since libSQL).

## Key conventions & gotchas
- Build trap: `src/lib/db.ts` uses `:memory:` when `NEXT_PHASE=phase-production-build`.
- Restore keeps a pre-restore snapshot in the `restore_snapshots` table (last 5 per business), not on disk.
- Every domain table has `business_id`; all queries are scoped to the active business.
- Currency renders Western digits with thousands separators (`Tk. 40,711.54`), never
  Bangla numerals, in both locales.
- Money math lives in `src/lib/domain.ts`; balances are DERIVED, never stored:
  - Party balance (+ = receivable / "To Receive", − = payable / "To Give") =
    opening + sales − salesReturn − paymentIn − purchase + paymentOut + purchaseReturn.
  - Account balance = opening + paymentIn − paymentOut + income − expense + transferIn − transferOut.
  - Item stock = opening + purchases + salesReturns − sales − purchaseReturns.
  - Cost of goods = FIFO (`src/lib/fifo.ts`, replays all stock moves; landed purchase cost incl. bill discount/charges).
    Used by the P&L (default method) and the "Item Wise Profit (FIFO)" report.
  - Investors (`src/lib/investors.ts`, `/investors`): two profit rules. Fixed %: share_pct × net profit
    (P&L, FIFO) of the active days. Scheme/pool (`investment_schemes`, `investments.scheme_id`, e.g.
    mudaraba 50-50): pool_pct × net profit of the scheme window, split by capital × days (`capitalDays()`
    from the moves — top-ups / new cash earn from their own date). Due = earned − paid − reinvested; loss → 0.
    Rollover may add new cash on its own date (`extraDate`); `add_capital` tops up a running term.
    Withdrawal (v0.9, op `withdraw`, move kind `withdrawal`): part of the money taken out of a running term; capital
    drops the day after; fixed %: investments.share_pct becomes the new % and the move keeps the OLD % in share_pct, so
    shareOf() splits the window at each withdrawal (earlier days at the old %). Deleting it restores the old % (latest only).
    Investor screens are plain Bangla: term card = 3 numbers + টাকা যোগ / টাকা তুলুন / লাভ দিন / মেয়াদ শেষ করুন.
    Cash moves (`investment_moves.account_id` set: capital_in +, profit_paid −, principal_return −, withdrawal −) count in
    account balances/ledgers; rollovers & reinvested profit are book-only. Investor money is capital, never P&L.
- All documents (sales invoice, purchase bill, quotation, sales/purchase return) share
  the `documents` + `doc_items` tables, keyed by `kind`.
- Doc numbers come from the `counters` table (per business, per kind).
- Every create/update/delete writes an `audit_log` row via `logAudit()`.
- i18n: `src/lib/i18n.ts` dictionaries `en`/`bn`; locale in `hishab_locale` cookie.

## Offline (v0.5)
- `public/sw.js` (registered by `OfflineBar` in AppShell): pages + GET API network-first with saved copy offline
  (`hishab-pages-v1`, 250 max), `/_next/static` cache-first; RSC fetches fail offline so Next falls back to a full
  load served from cache; main screens warmed every 30 min; cache cleared on logout / business switch.
- Writes go through `post()` / `api()` → `sendJson()` (`src/lib/offline.ts`). Offline, only `op:"create"` on
  `/api/documents`, `/api/payments`, `/api/cashbook` (expense/income) is queued in IndexedDB (`hishab-offline/outbox`,
  tagged with business id); everything else returns OFFLINE_MSG. Callers handle `data.queued` (no id/number yet).
- v0.6: saving a page also saves every `/_next/static` file it mentions (`cacheAssets` in sw.js) — without that,
  saved pages opened offline but crashed ("Loading chunk failed"). Slow network: with a saved copy the SW waits
  only 4 s, then shows it and OfflineBar says "saved copy" (asks the SW via `stale?` message). `?new=1` falls back to
  the saved list page. Use `window.history.replaceState` (not `router.replace`) to drop query params — router
  calls reload the page when offline.
- Replays send `x-offline-key`; `withOfflineKey()` (`src/lib/offlineKey.ts`, table `offline_ops`) returns the stored
  reply for a repeated key, so an entry is never saved twice. Bump `VERSION` in sw.js when changing caching.

## Roles
Owner | Admin | Partner | Staff. Permissions map module → actions in
`business_members.permissions` (JSON). Owner/Admin see the audit log.

## Shipping (since v0.4.0 everything uses ONE online database)
Web → Vercel project `hishab` (https://hishab-six.vercel.app), deploys on every push to `main`;
functions in iad1 next to the Turso DB (US East) — keep them in the same region.
Android → Capacitor wrapper loads the site (`capacitor-wrapper/capacitor.config.json`), APK via the
"Build Android APK" workflow (release `apk-latest`). Windows → Electron window onto the site
(`WEB_URL` in `electron/main.js`, offline screen on load failure); the bundled local server is no longer started.

## Security rules (v0.3.0)
- Every write API checks `allowed(ctx, module, action)` (modules: parties, inventory, sales,
  purchase, expense, income, accounts, reports). Payment In → `sales`, Payment Out → `purchase`.
- Any id coming from the client (party/account/item/document) is checked with `belongs()`.
- Parties, items and accounts with transactions can't be deleted (409) — balances are derived,
  so deleting them would silently change the books.
- Staff: nobody can create/modify the Owner or themselves; Admins can't create/modify Admins.
- Restore whitelists columns (PRAGMA table_info), re-maps ids for cross-business backups, and
  snapshots current data to `<data>/backups/before-restore_*.json` first.
- "Today" is the Asia/Dhaka date (`todayIso()` / `TODAY()`), never `new Date().toISOString()`.

- Google login (v0.7, `src/lib/google.ts`, routes under `/api/auth/google/*`, button `GoogleButton`): shown only when
  `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` are set. Browser: state cookie → Google → callback. Android/Windows app:
  Google refuses embedded windows, so the app opens Google in the real browser (`handoff`), shows a 4-digit code, the
  browser page asks to confirm the same code, and the app `poll`s (secret, one use, 10 min, table `auth_handoffs`).
  Existing email → that account; new email → new user + empty business "<name>-এর ব্যবসা". Redirect URI to register:
  `https://hishab-six.vercel.app/api/auth/google/callback`.
- Forgot password (v0.3.1): `/forgot-password` → `/api/auth/forgot` writes an 8-digit one-time code to
  `<data>/PASSWORD-RESET-CODE.txt` (Electron reveals it in Explorer via IPC); `/api/auth/reset` checks it
  (15 min, 5 tries, in-memory, sha256) and signs the user out everywhere. Both routes and the Owner's
  "change password without the current one" (settings `op: account`) work ONLY for local requests
  (`isLocalRequest`: Host, x-forwarded-host and every x-forwarded-for entry must be loopback — Next fills those itself for direct local requests) — never on the web deploy.

## Speed / navigation (v0.6)
- `next.config.ts` `staleTimes.dynamic = 30`: re-opening a screen within 30 s is instant. Every successful
  `sendJson()` write bumps `getWriteSeq()`; AppShell refreshes a screen shown again (Back or link) if a save
  happened since it was last shown. Writes MUST go through `post()`/`api()`.
- NEVER call `router.refresh()` right after `router.push()` — the refresh cancels the navigation (v0.6.1 bug:
  "Add Item" stayed on the form and every press added the item again). The pushed page loads fresh anyway.
- After a successful save that navigates, keep the button disabled (don't `setBusy(false)` before `router.push`).
- `sendJson()` shares one request between identical calls in flight (double taps), and sends `x-offline-key` on
  every queueable create, reusing it if the save falls back to the outbox — a reply lost after the server saved
  can't make a second copy. `offline_ops` keys older than 30 days are pruned now and then.
- Cold start: `db.ts` skips the schema/migrations when `app_meta.schema` equals the hash of SCHEMA_SQL+MIGRATIONS+
  DATA_FIX_VERSION (bump DATA_FIX_VERSION when adding a data fix).
- `createDocument` inserts all lines in one multi-row INSERT and sets status directly (no extra round trips).
- Splash ≤0.75 s. Picker `autoFocus` is ignored on phones (no keyboard popping over the form).

## Mobile layout (v0.3.2)
- ≤800px: sidebar is an off-canvas drawer (`.hs-shell.drawer`, closed by default, closes on route change);
  the desktop "mini" preference is ignored on phones. Bottom quick bar `.hs-bnav` (Dashboard, Sales, +, Parties, Inventory).
  The "+" follows the section (`quickAdd()` in AppShell: purchase → new purchase bill, expense → `?new=1` …).
  The bar is hidden on screens with their own Save bar (`hideBottomBar()`: /documents/*, /pos, item add/edit).
- Android app v3 (`capacitor-wrapper/native/MainActivity.java`, copied in by the APK workflow; UA has `HishabAndroid/3`):
  Back asks the page `window.__hishabBack()` → "handled" | "exit" (AppShell: modal/menu → drawer → previous screen →
  exit only on Dashboard's 2nd press). `HishabNative.print(name)` opens Android's print / Save-as-PDF screen — WebView
  has no window.print(); AppShell swaps window.print for it, PrintBar calls it directly. Older APKs get an update banner.
- Android app v4: `HishabNative.saveFile(name, mime, base64)` → phone's Downloads (WebView can't download blob: links).
  ALL client downloads go through `saveBlob()` / `saveDataUrl()` in `src/lib/clientUtil.ts` — never a bare `<a download>`.
  APK is signed with the fixed key `capacitor-wrapper/native/hishab-release.keystore` (copied in as the debug keystore)
  and versionCode = workflow run number, so each new APK installs over the old one. Bump `APK_VERSION` (AppShell),
  `appendUserAgent` and `version()` together when the native side changes. APKs before v4 had random keys: one-time uninstall.
- Dropdown/MoreButton keep their menu on screen (flip side if it would open past an edge) — ⋮ near the left edge on
  phones used to open off-screen, hiding "Add money", "Edit investor" etc.
- Nothing may be wider than the phone: grid/flex children need `minmax(0,1fr)` / `min-width:0`, or the whole
  page zooms out. See "Phone fixes (v0.6)" at the end of globals.css.
- Invoice preview on phones: the A4/A5 paper keeps its real width and is shrunk with `--pv-zoom` (PrintBar).
- ≤640px: `.m-hide` hides secondary columns/buttons; document lists (`.dl-tbl`) and bill lines (`.de-tbl`)
  render as cards via CSS grid-template-areas — keep the `dl-*` / `de-*` cell classes when editing those tables.

## Desktop releases
Bump both package.json versions, push tag `vX.Y.Z` → installed apps auto-update (see DEPLOY.md).
