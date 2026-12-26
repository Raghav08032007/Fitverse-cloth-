# Phase 20 report · Shopify connection

**What it does:** a brand on Shopify presses **Connect Shopify** in *Brand Hub → Results*, types its shop address and approves FitVerse in Shopify. From then on, orders, refunds, returns (with their reasons) and cancellations arrive by themselves. **Bring in the last 60 days** reads past orders. Size learning (Phase 14) and "returns avoided" (Phase 13) fill in without anyone exporting a CSV.

## How it works

- **Connecting** uses Shopify's standard approval:
  - FitVerse sends the owner to `https://{shop}/admin/oauth/authorize` with `read_orders,read_returns` and a signed, 15-minute `state`.
  - Shopify sends them back with a code. FitVerse checks Shopify's signature, the time (within 10 minutes) and the `state`, then swaps the code for an **expiring** access token plus a refresh token.
  - Both tokens are stored encrypted, and the access token is refreshed 5 minutes before it expires.
  - One shop belongs to one brand.
- **Webhooks:**
  - The topics are listed in `shopify.app.toml`: `orders/create`, `orders/updated`, `orders/cancelled`, `refunds/create`, `returns/approve|close|cancel|decline` and `app/uninstalled`.
  - Each must carry Shopify's signature, checked against the app secret (and the old one while it is being rotated).
  - A repeat with the same webhook id is ignored.
  - For any order, refund or return event, FitVerse re-reads **the whole order** through the GraphQL Admin API (version 2026-10) and stores what Shopify says now. So repeats, late messages and messages out of order can't count anything twice.
  - If Shopify can't be reached, FitVerse answers 503 so Shopify tries again.
- **Returns:**
  - Per item, the number returned is the larger of the refunded quantity and the accepted-return quantity, never their sum.
  - Declined, cancelled and only-requested returns don't count.
  - Fit direction comes from the reason: `SIZE_TOO_SMALL`/`SIZE_TOO_LARGE`, the shop's own reasons (`too-tight`, `too-loose`, `too-short`, …), and then the note ("romba tight", "bahut loose").
- **Privacy:**
  - The query asks for no customer, email, phone or address fields. Return notes are read for fit words and not stored.
  - Shopify's three privacy webhooks are handled:
    - `customers/data_request`: nothing to hand over;
    - `customers/redact`: the order ids are forgotten;
    - `shop/redact`: the shop's sales and connection are deleted.
  - `app/uninstalled` drops the tokens at once.
- **Development:**
  - Without Shopify keys, a built-in pretend Shopify gives the same approval step, tokens, GraphQL answers and signed webhooks.
  - The Brand Hub card then shows "Pretend shop" buttons (order with or without a size check, refund, return too small, too big or colour, cancel).
  - The pretend Shopify is never on in production. There, the card stays hidden until `SHOPIFY_API_KEY` and `SHOPIFY_API_SECRET` are set, and the server won't start with only one of them.

## Accuracy and precision (`eval_phase20.py` → `docs/eval-phase20.json`)

**The test data:**
- One pretend shop with 300 random orders:
  - 1–3 items each, 15% of items not on FitVerse;
  - half the shoppers checked a size, and 20% of those bought a different size;
  - variant SKUs like `KUR-A-M` or bare SKUs;
  - 6% of orders older than 60 days.
- 218 later changes:
  - partial refunds;
  - returns with 28 kinds of reason, some declined or cancelled;
  - cancellations.

The expected sales were worked out by the eval itself, not by FitVerse's code.

| Way in | Lines expected | Found (recall) | Nothing extra (precision) | Quantity | Size-check flag | Returned quantity | Fit reason | Counted twice |
|---|---|---|---|---|---|---|---|---|
| Live webhooks (with 83 same-id and 51 new-id repeats) | 428 | 100% | 100% | 428/428 | 188/188 sized lines | 428/428 | 58/58 | 0 |
| Late, shuffled webhooks (77 + 48 repeats) | 428 | 100% | 100% | 428/428 | 188/188 | 428/428 | 58/58 | 0 |
| Bring in the last 60 days (276 orders, 12 pages) | 394 | 100% | 100% | 394/394 | 174/174 | 394/394 | 55/55 | 0 |
| Shopify CSV export (before Phase 20) | 428 | 100% | 100% | 428/428 | 428/428 | **355/428** | **0/58** | 0 |

- **The three ways in agree:**
  - live vs late and shuffled: 428/428 lines identical;
  - live vs last 60 days: 394/394 identical (the 24 older orders were rightly left out);
  - live vs CSV, for items, sizes and the size-check flag: 428/428.
  - Running the 60-day import a second time changed nothing.
- **What the connection adds over CSV:** a CSV export has no per-item refunds and no return reasons. It gets returned quantities right on 83% of lines and fit reasons on none. The connection gets 100% of both.
- **Repeats:** all 160 same-id repeats were ignored. New-id repeats changed nothing (the order is re-read, not added).
- **Forged or altered webhooks:** 480 sent, 8 kinds × 60 real messages:
  - wrong secret;
  - body changed after signing;
  - one byte flipped;
  - a space added;
  - no signature;
  - another message's signature;
  - hex instead of base64;
  - empty.

  All 480 were refused (401), and sales were unchanged. Real webhooks refused: **0 of 1,295**.
- **Return reasons → fit:** 28 hand-labelled reasons, **28/28 right**. All 17 fit reasons were found, and no colour, defect or "changed my mind" return was called a fit problem.
- **Privacy:**
  - identity fields asked for: none;
  - after `shop/redact`, the shop's 431 sales dropped to 0, and the other brands' sales were untouched;
  - after `app/uninstalled`, a new order was ignored ("shop not connected").

**A bug the eval found and fixed:**
- The webhook address had a per-address limit of 1,200 a minute.
- Every connected shop's webhooks come from Shopify's own servers, so all brands would have shared that one limit, and a big sale could have got real orders refused.
- The limit is removed. The signature check runs first and turns forged messages away before any database work.

## Tests

- **API:** `tests/test_shopify.py`, 33 tests:
  - connecting through approval, and the shop address checks (7 cases);
  - forged, tampered, stale and replayed callbacks;
  - one shop per brand;
  - token refresh;
  - an order with its size check;
  - refund plus return counted once with its reason;
  - 12 reason cases;
  - declined returns;
  - cancellation;
  - signed webhooks and repeats;
  - shops that aren't connected;
  - the 60-day import in pages of 25, run twice;
  - uninstall and the privacy webhooks;
  - disconnect keeps sales;
  - owners only.

  Also: two new production start-up cases, and the two Shopify addresses added to the reviewed list of routes that need no sign-in.
- **Full API suite:** 699 passed. Then 5 more link-import tests (below), which pass.
- **Browser:** `e2e/phase20.spec.ts` passes on desktop and phone. It covers:
  - wrong address caught;
  - Connect → pretend Shopify's install page (both permissions shown) → back, connected, with the result shown once;
  - orders with and without a size check (tile shows 50%);
  - refund, return too small, cancel;
  - Bring in the last 60 days ("2 orders … 1 cancelled one left out");
  - a forged webhook refused;
  - disconnect keeps the sales;
  - no sideways overflow on a phone;
  - no console errors.
- The phone project skipped `phase20.spec.ts` because its skip rule for `phase2` also matched `phase20`. The rule now names `phase2.spec` and `phase3.spec` exactly; nothing else changed.
- **Browser regression** (214 tests, desktop and phone, 38 minutes): 196 passed, 15 skipped (camera-only tests), 3 failed.
  - **Phase 13 and Phase 14 on phone:** real failures caused by the new Shopify card.
    - The shop address box kept a text box's built-in width of about 20 characters, so on a 390 px phone the Results page was 11 px too wide.
    - Fixed (`w-0` on the input). The Phase 20 test now checks the width *before* scrolling to the card, the case my first version missed.
    - After the fix, Phases 13, 14 and 20 pass 9/9 on both devices.
  - **Phase 4 (desktop):** failed because I was editing the Trial Room while it ran (the fixes below). Rerun alone it passes, and Phases 1, 3, 4 and the new Trial Room test pass 41/41 on both devices.

## Also fixed: Trial Room problems you reported during this phase

- **"That website answered with an error (403)" for an H&M link.**
  - H&M (like Zara and others) refuses requests that don't come from a person's browser. FitVerse doesn't disguise itself to get round that.
  - Now the server names the case (`store_blocked` for 401/403/429). The Trial Room explains in all six languages: copy the product picture on the store page (right-click → Copy image) and press Ctrl+V. On a phone, save it and upload it.
  - Pasting a picture anywhere on the Trial Room, or dropping one on the upload box, now adds it as a cloth.
  - The Lens extension link is hidden for such stores: it sends FitVerse the picture's address, which the store may refuse too.
  - Checked once against the real H&M page: the new message appears.
- **The page showed through the menu bar.** On dark pages (Trial Room, Lens, home) the bar stayed clear until 70% of a screen had been scrolled. It now turns dark glass as soon as the page moves.
- **"We couldn't open a camera" for every problem.**
  - A camera that refuses the size request is now retried with plain settings.
  - The message now says which problem it is:
    - no camera found;
    - camera busy in another app (Zoom, Teams, Meet) or switched off in Windows privacy settings, with a **Try the camera again** button;
    - permission off.
- **Tests:**
  - `e2e/trialroom-fixes.spec.ts`: 8/8 on desktop and phone. It covers the store-blocked steps, paste, drop, normal text paste in the link box, the three camera messages, the camera retry, and the menu bar on Trial Room and Lens.
  - `test_lens.py`: 5 new cases (403, 401, 429 named; 404 and 500 still "error"), with the request still saying it is FitVerse.

## Limits (honest)

- **No real Shopify store was tested.** That needs your Shopify Partner account (go-live §5h). Everything follows Shopify's documentation, and the pretend Shopify answers in the documented shapes. Before brands use it, connect a Shopify development store and run the "Try it" steps.
- **The callback signature format** (sorted `key=value` joined with `&`, hex HMAC-SHA256) follows standard practice and Shopify's libraries. The docs page I read didn't spell out the join, so it is the first thing to confirm with a real store.
- **Each webhook triggers one GraphQL read** inside Shopify's 5-second window. That's normally well under a second. If Shopify is slow, FitVerse answers 503 and Shopify retries (up to 8 times).
- **Orders older than 60 days** need Shopify's `read_all_orders`, which Shopify grants only on request. FitVerse doesn't ask for it. Brands can still upload an older CSV export.
- **Installing from the Shopify App Store** (not from Brand Hub) lands the owner on Brand Hub → Results, where they press Connect. A one-click App Store install would need a Shopify-managed install flow, left for later.
- **Removing the app in Shopify** stops access at once. The sales already brought in stay (they hold no customer details) until Shopify's `shop/redact`, 48 hours later.

## Files

- **API:**
  - `fitverse_api/shopify.py` (new);
  - `models.py` (`ShopifyConnection`, `ShopifyOrder`, `ShopifyEvent`);
  - migration `c20a5e9b4d17`;
  - `config.py` (`SHOPIFY_*`);
  - `__init__.py` (blueprint, start-up check);
  - `eval_phase20.py`;
  - tests (`test_shopify.py`, `test_security.py`, `test_launch.py`).
- **Web:**
  - `pages/brand/ShopifyCard.tsx` (new);
  - `pages/DevShopify.tsx` (new);
  - `ResultsTab.tsx`;
  - `App.tsx`;
  - `lib/api.ts`;
  - `e2e/phase20.spec.ts`;
  - `playwright.config.ts`.
- **Trial Room fixes:** `api/fitverse_api/lens.py`, `tests/test_lens.py`, `web/src/pages/TrialRoom.tsx`, `web/src/lib/useCamera.ts`, `web/src/components/Nav.tsx`, `web/e2e/trialroom-fixes.spec.ts`.
- **Shopify app:** `plugins/shopify/fitverse-shopify/shopify.app.toml` (scopes, redirect, webhooks, privacy webhooks) and its README.
- **Docs:** go-live §5h and settings rows, README.

No new packages: `requests` and `cryptography` were already approved.
