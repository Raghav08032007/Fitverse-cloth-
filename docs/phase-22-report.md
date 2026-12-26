# Phase 22 report · WooCommerce orders

**The problem:** the WooCommerce plugin (1.1) already sent paid orders and refunds to FitVerse, but each change only once, as it happened. So:
- A message that failed while FitVerse was unreachable was lost for good. Refunds were never sent again.
- Refunds that name no items were dropped. That includes a full refund made by changing the order to *Refunded*, which is common.
- Deleted refunds, failed payments, orders moved to the bin, and edits after sending never reached FitVerse.
- Orders from before the plugin was set up never arrived.
- FitVerse counted the order-sending limit per internet address. Shops on the same shared hosting leave from one address, so one shop's busy minute could get another shop's orders refused.

**The fix:** plugin 1.2 sends the order's **whole current state** (each line's returns so far, and the reason) every time anything about it changes. FitVerse sets those totals rather than adding to them. Sending the same thing again, a retry, or a message arriving late can't double-count, and undoing a refund takes it away.

## What's new

- **WooCommerce plugin 1.2** (`web/public/plugins/fitverse-woocommerce.zip`):
  - **When it sends:** whenever an order changes (paid, completed, refunded, a refund deleted, edited, cancelled, failed, moved to the bin). It sends once per page load, after WooCommerce has finished saving, even though WooCommerce fires several hooks for one change. Unpaid orders (pending, on hold) aren't sent.
  - **Refunds:** the items each refund names, with its reason.
    - A refund by status (*Refunded*) counts every item as returned.
    - Money back that names no item counts as a return when the order has one item and at least half its price came back. Smaller amounts are shipping or goodwill.
    - With two or more items and no item named, nothing is guessed.
  - **Removed from FitVerse:** cancelled, failed and binned orders. A binned order restored later is sent fresh.
  - **Retries:** if FitVerse can't be reached, or says "too many", the order waits and is tried again after 1 minute, 5 minutes, 30 minutes, 2 hours, 6 hours, then 1 day. A retry reads the order as it is then. If FitVerse refuses the key (for example a revoked key), it stops retrying.
  - **Already sent:** an unchanged order is never sent twice; the plugin remembers a fingerprint of what FitVerse accepted.
  - **Past orders:** Settings → FitVerse → *Send the last 60 days of orders* sends them in pages of 50, oldest first, using WooCommerce's own scheduler, and shows progress. Pressing it again sends nothing new.
  - **Uninstall** also removes the past-orders progress and any waiting retries.
  - **Privacy unchanged:** still only order number, product, size, quantity, price, and now return totals and reasons. Never names, addresses, emails or phone numbers.
- **FitVerse API:**
  - `POST /api/v1/sales` accepts `returnsIncluded: true` with `returned` and `returnReason` per line (totals so far), and `state: "void"` to remove an order. The answer lists the fit read for each returned line.
  - Returns stored this way feed size learning. Insights hears about each new return once.
  - The fit reader understands reasons in English, Hinglish, Hindi, Tamil, Telugu, Kannada and Malayalam (for example "बहुत टाइट है", "ரொம்ப பெரிசு", "chhota hai").
  - Older plugins (order first, then each return on its own) still work unchanged.
- **Limits per shop:** order messages are now counted per shop key (600 a minute for orders, 120 for removals and returns), with a ceiling of 3,000 a minute per address so made-up keys can't get round it.
- **Brand Hub → Results → Add sales:** the WooCommerce card describes 1.2, names the past-orders button, and has a *Download plugin 1.2* button.
- **Shopify:** its import now uses the same return-setting code (no change in behaviour; its 33 tests pass).

## Accuracy and precision

**Setup:**
- One made-up shop history was sent through plugin 1.2 and through plugin 1.1's logic (kept unchanged in the eval script), each into its own brand on the live dev API.
- History: 100 orders from before set-up and 400 live orders, with 834 shop events:
  - 378 paid, 263 completed;
  - 84 refunds naming items, 17 full refunds by status, 6 money-only refunds of one item, 24 shipping refunds;
  - 8 refunds deleted, 18 cancelled, 14 moved to the bin, 22 failed payments.
- FitVerse was unreachable at 74 of those moments (10%).
- Return reasons came from 18 real-world phrasings in 7 languages, including blank.
- A second, differently random history (seed 7) was run as a check.

Files: `docs/eval-phase22.json` (seed 22) and `docs/eval-phase22-seed7.json`.

**All 500 orders (seed 22):**

| | Plugin 1.2 | Plugin 1.1 |
|---|---|---|
| Paid orders in FitVerse (recall) | **443 of 443 (100%)** | 334 of 443 (75.4%) |
| Orders in FitVerse that should be (precision) | **100%** | 95.2% (17 cancelled, failed or binned orders left in) |
| Returned items counted (recall) | **139 of 139 (100%)** | 64 of 139 (46.0%) |
| Returns counted that happened (precision) | **100%** | 87.7% (9 that didn't happen: refunds later deleted, or returns on orders later cancelled or binned) |
| Fit reason right, on returns both counted | **123 of 123** | 61 of 61 |
| Orders exactly right (items and returns) | **100%** | 65.4% |

**The two groups of orders:**

| | Plugin 1.2 | Plugin 1.1 |
|---|---|---|
| Orders from before set-up | 97 of 97 orders, 33 of 33 returns | 0 of 97, 0 of 33 |
| Live orders: order recall | 100% | 96.5% (12 missing; plugin 1.1 sends an order only when it is paid or completed, so a failed send is lost unless the next one works) |
| Live orders: returns recall | 100% | 60.4% |

**Second history (seed 7):** plugin 1.2 again 100% on every measure (112 fit reasons). Plugin 1.1 had order recall 77.2%, precision 97.2%, returns recall 52.7% and precision 88.5%.

**Other runs:**
- **Retries:** 53 were scheduled for the 74 outage moments; some outages hit orders whose next change got through anyway, so they needed none. All 53 went through once FitVerse was back.
- **Rate limit (found by this eval):** at full speed the first run had 456 order messages refused as "too many". Both plugins share one address in the test, as shops on shared hosting do. After the change to per-key limits, plus pacing like a real shop, there were 0.

**Tests:**
- **API:** 9 new tests (`api/tests/test_woocommerce_sync.py`):
  - repeats never double;
  - a second refund adds and a deleted one is undone;
  - returns are capped at what was bought;
  - the shop's own fit value wins;
  - 8 reasons in 6 languages are read exactly;
  - two lines of one size share returns;
  - void orders, including unknown ones;
  - input checks;
  - the old flow;
  - shops on one host each get their own allowance.
- **Plugin (real PHP 8.3 against the live API):** 81 of 81 checks pass, 27 of them new for 1.2:
  - one send per page;
  - fit read from "Too tight" and "chhota hai";
  - deleted refunds undone;
  - full, money-only and shipping refunds;
  - pending, on-hold and failed orders;
  - cancelled and binned orders;
  - the retry timetable and giving up after a day;
  - a refused key not retried;
  - 55 past orders over two pages, then nothing on a second press;
  - only a shop manager can start it;
  - uninstall.
- **Browser** (`web/e2e/phase22.spec.ts`, desktop and mobile): passes. Whole orders sent three times count one return; a deleted refund and a cancelled order disappear from Results; the card names the button; the zip downloads; nothing is wider than the screen.

- **Whole API suite:** 713 passed.
- **Affected browser tests** (Phases 9, 13, 20, 22 and the Trial Room checks, desktop and mobile): 31 passed, 1 skipped (desktop-only).

## Limits

- The money-only rule (one item, at least half its price back) is a judgement. The eval's made-up history follows the same rule, so 100% there shows the plugin applies the rule, not that the rule matches every shop's habits. Orders with two or more items refunded this way are left uncounted on purpose.
- (Phase 23 has since run the plugin in a real WordPress + WooCommerce shop and fixed 3 problems found there; see phase-23-report.md.) Here the plugin ran against WordPress and WooCommerce stand-ins, not a real WordPress site. The FitVerse side is real.
  - Hook names and the refund fields (`get_qty_refunded_for_item`, `_refunded_item_id`, `get_refunds`) follow WooCommerce's documented API.
  - The plugin should still be tried on one real shop before brands are told.
- In the eval, retries ran at the end, all at once. A real shop runs them on WooCommerce's timetable, so an order can be missing from Results for up to a day while FitVerse is down.
- Orders older than 60 days aren't sent by the button; a CSV import still covers them.
- WooCommerce has no separate "returns" record: a refund is the return. Exchanges handled outside WooCommerce aren't seen.
- PHP 7.4 (the plugin's minimum) wasn't run; the code was checked by hand for 7.4 features, and the syntax check and tests ran on PHP 8.3.

## Also fixed: the camera on this laptop (user report)

- **Report:** the camera wouldn't open in the Trial Room.
- **What was checked:** the real hardware, with no test camera, in real Chrome and in Chromium.
  - Both browsers list only a microphone and speakers, and refuse the camera with "no device found".
  - Windows shows the Integrated Webcam as not present since 17 Dec, and apps are allowed to use the camera.
  - So the cause is the computer, not FitVerse.
- **What the app does now:**
  - The message gives steps to get the camera back in all six languages: the camera key or cover, Windows Settings → Bluetooth & devices → Cameras, or a restart.
  - It has a *Try the camera again* button.
  - The camera turns on by itself the moment one appears, with no reload.
- **Tests:** the Trial Room checks pass 50 of 50 over 5 repeats on both devices.
