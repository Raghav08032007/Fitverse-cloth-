# Phase 13 · Brand results: report

Every brand now has a **Results** tab and a monthly email that show what FitVerse did for it: how many size checks shoppers ran, how many orders came from shoppers who checked their size, how many returns that likely saved, and which sizes shoppers wanted that the brand doesn't make.

No new packages or repositories.

## What was built

| Feature | What it does |
|---|---|
| **Results tab** (Brand Hub) | One month at a time (Indian calendar months), with a month picker and a "This month, so far" badge. It shows:<br>**Tiles** (3D, counting up), each with the change from last month: size checks, how often a size was found, the share of orders that were sized, and returns avoided.<br>**Returns card:** the return rate for sized and unsized items as two bars on one scale, plus a plain verdict (*fewer returns*, *too early to tell*, *no clear difference*, *more returns*) and the money saved at the brand's own cost per return.<br>**Size-check outcomes:** fits, fits with a note, and no size fits.<br>**Sizes missing:** products where shoppers needed a size *bigger than the largest*, *smaller than the smallest* or *between two sizes*, with counts.<br>**6-month trend** with a table view.<br>**Add more sales:** upload, plus a Print button. |
| **Returns avoided** | (unsized return rate − sized return rate) × sized items, with a 95% range (Newcombe's method). Only shown when there are **30 or more items on each side**. It is only called a saving when the **whole range is above zero**, and always with the caveat that this is a comparison, not a controlled test. Money saved = returns avoided × the brand's cost per return (₹150 unless the brand changes it, ₹0–5,000). |
| **Monthly email** | On the first run of each month, every active brand with activity gets last month's figures, once. Paused brands, brands that turned it off (a switch on the Results tab) and quiet brands are skipped. `python manage.py results send` (daily cron); `--dry-run` shows who would get it. |
| **Sales in** | Lines carry order number, date, product code, size, quantity, price, returns and whether that size was checked. **No customer details.** All three ways need the brand's secret key or owner login:<br>**API:** `POST /api/v1/sales`. Sending an order again replaces it and keeps its returns; cancelling deletes it. `POST /api/v1/returns` now takes `orderId` and links the return to the sale.<br>**WooCommerce plugin 1.1.0:** sends paid orders, refunds and cancellations by itself.<br>**CSV upload:** a Shopify order export (refunds and cancellations understood) or a simple CSV. Importing the same file twice doesn't double anything. Bad rows are listed by row number. |
| **Which orders were sized** | When a shopper gets a size, the widget remembers the product and size for 30 days in the browser and the first-party cookie `fv_sized`. On Shopify it also sets the cart attribute `_fitverse`, which lands on the order. The WooCommerce plugin reads the cookie at checkout. Shops can read `FitVerse.sizedItems()`. |
| **Which way no size fits** | A size check where nothing fits now records *above the largest*, *below the smallest* or *between sizes*, which feeds "Sizes missing". |

## Accuracy and precision (measured)

Figures come from `api/eval_phase13.py` (test database only; output in [eval-phase13.json](eval-phase13.json)).

| What | Test | Result |
|---|---|---|
| 95% range for returns avoided | 4,000 simulated months per size, 30 to 1,000 items each side | The range holds the true difference **94.7–95.6%** of the time (target 95%) |
| False savings | Same, with no real difference between sized and unsized | A saving is claimed **2.0–2.9%** of the time (target ≤ 2.5%, within simulation noise) |
| Finding a real saving | Return rate 20% unsized, 15% or 10% sized | 30 items each side: 7% / 17%. 120: 18% / 58%. 300: 37% / **93%**. 1,000: **85%** / 100%.<br>In short, small shops will mostly see *too early to tell* for a few months. That's honest, not a fault. |
| Statistics against published values | Wilson 81/263; Newcombe 56/70 vs 48/80 | Match to 4 decimals |
| Which way no size fits | 3,000 bodies against size charts | When no size fits, the direction is **right 100%** (1,958/1,958). *Above* and *below*: precision and recall 1.00.<br>Bodies a different shape from the chart are *between sizes* only 62% of the time; the other 38% the existing size engine calls *fits with a note*. Those shoppers still get a size, so they don't show up in "Sizes missing". |
| Shopify export | 600 orders, 938 lines, variant SKUs, refunds, 23 cancelled orders, 25 junk rows | **938/938 lines exactly right**, 0 extra, all cancelled orders left out, junk rows reported |
| Orders sent again | 300 orders sent 1–5 times each, 60 returns in between | Items 890/890, sized 457/457, orders 300/300, **returns kept 60/60** |
| Month edges (India time) | 20 orders around midnight on the 1st | **20/20** in the right month |
| Monthly email | 50 brands (paused, opted out, quiet, active) | **Precision 1.00, recall 1.00** (24/24); a second run sent **0**; **0** emails with customer details |

## Bugs found by testing, all fixed

| # | Problem | Effect if launched | Fix |
|---|---|---|---|
| 1 | **Returns lost when an order was sent again** if it had the same product and size on two lines | The brand's return rate, and so "returns avoided", would quietly drift | Returns are totalled per product and size and shared back out. Test added; the eval now shows 60/60. |
| 2 | **WooCommerce plugin removed `-` from keys** (since Phase 9) | Keys containing `-` stopped working with no warning | Keys are kept as typed; test added |
| 3 | CSV returns weren't saved (database not flushed before reading) | The *returned* column was ignored | Fixed; test added |
| 4 | The new migration's rollback dropped indexes MySQL needs | Rolling back would stop halfway | Drops the table whole. Up, down, up runs cleanly with no drift. |
| 5 | **Phase 8 tailor-booking test flake:** an older order-page refresh could overwrite a newer one | A tailor might briefly see an order's old status | Only the latest refresh is used |
| 6 | **Tailor Desk: a new shop could vanish right after "Open my shop"** (found by re-running the Phase 8 phone tests) | If the first page load was slow, its "no shop yet" reply arrived after the save and showed the empty form again. The shop was saved, but the tailor would think it wasn't and might fill it in twice. | A slow first load never overwrites a shop just saved |
| 7 | **Phase 9 Shopify Fit ID test flake:** the wait for the sign-in pop-up to close was too short | Test only | Longer wait, with a clear message if it fails |

## Tests

- **API (pytest): 431 passed**, 0 failed (409 after Phase 12, plus 22 Phase 13 tests):
  - outcome directions;
  - sales by API (new, replaced, cancelled; returns linked; a return survives resending with duplicate lines);
  - key checks (missing, wrong and publishable keys refused; brands isolated);
  - Shopify and simple CSVs (₹ prices, refunds, junk rows, no doubling);
  - India-time months; published statistics values; verdicts;
  - the results page (rates, returns avoided, money saved, cost change, trend, sizes missing);
  - the monthly email (sent once, only the right brands).
- **WooCommerce plugin:** 60 checks passed against the live dev site (was 46). New: orders, refunds and cancellations reach Results.
- **Browser (Playwright, real Chrome, desktop and phone):**
  - **Shopper to results:** a shop page with the widget, a size from the pop-up, the remembered size and cookie checked, sales and a return sent with the secret key. Then the Results tab: tiles, verdict, outcomes, *2 shoppers needed bigger than L*, a Shopify CSV upload, the trend table, cost per return, the email switch. 0 px sideways scroll on phones.
  - **A clear saving** (desktop): 60 orders give *12 returns avoided, ₹1,800 saved*.
  - **Phase 13, 8 and 9 run twice each** (60 runs): **53 passed, 4 skipped** (phone-only or desktop-only by design), 3 failed, all Phase 8 phone tests:
    - **Shopify Fit ID** (the old flake) passed **4/4**. All Phase 13 and Phase 9 tests passed.
    - **"A tailor opens a shop"** failed once. That was a real bug (#6 above), now fixed, and it passed afterwards.
    - **Two failures were timeouts.** The computer was badly overloaded at the time: single taps took 10–15 s. A re-run on its own passed the tailor booking and tailor desk tests, then stalled when the computer slept.
    - **Follow-up run of the Phase 8 phone tests:**
      - Tailor booking, tailor desk and Bulk Fitting passed (Maker Network is desktop-only).
      - Creator Shop and the Fit Check-to-tailor booking timed out again while the trace recorder was running on a busy machine.
      - Re-run without trace recording, both **passed in 2.1 minutes**.
    - **All six Phase 8 phone tests now pass.** The remaining timeouts come from trace recording on a loaded machine, not the app.

Screenshots: `web/test-results/phase13-results-desktop.png`, `phase13-results-mobile.png`.

## Licences

No new packages or repositories.

## Decisions to confirm

1. **Returns avoided compares sized and unsized shoppers, not a controlled test.** Shoppers who check their size may differ in other ways, so the page and email say so. A true test (hiding the button from a random half) is possible later if a brand asks.
2. **30 items each side before any figure is shown**, and a saving only when the whole 95% range is above zero. That's cautious: a small shop may wait a few months. It protects FitVerse from claiming savings that aren't there.
3. **₹150 per return** as the default cost (courier both ways plus handling). Each brand can change it.
4. **Shopify sales come in by CSV for now.** Automatic order sending needs a Shopify app with order access, which means app review and a privacy listing. It's worth doing once a few Shopify brands are live.
5. **The `fv_sized` cookie** sits on the shop's own site and holds product codes and sizes only. The Privacy Policy draft says so. Shops may need to mention it in their own cookie notice, and your lawyer should confirm.

## What's left for you

- Add the daily Render Cron Job: [go-live.md](go-live.md) section 5d.
- Give WooCommerce brands plugin 1.1.0 (`web/public/plugins/fitverse-woocommerce.zip`), and show Shopify brands the CSV steps (Shopify plugin README; zip rebuilt).
