# Phase 24: Real-shop trial kit

Goal: before a live trial, a brand (and whoever runs its WooCommerce site) can see whether the shop's orders really arrive in FitVerse, and can set it up without help.

## What was built

| Part | Where |
|---|---|
| FitVerse records each shop's order feed: messages, refusals and FitVerse's reason, last order, plugin version, site, key mode | `api/fitverse_api/shopfeed.py`, `ShopFeed` model, migration `d24f6a1c8e30` |
| `POST /api/v1/sales/ping`: "does FitVerse accept this secret key, and for which brand?" Changes nothing | `shopfeed.py` |
| `GET /api/v1/brand/shop-feeds`: status (arriving / checked / quiet / failing) and warnings (failing, old plugin, quiet 3+ days, test key) | `shopfeed.py` |
| Brand Hub → Results → **WooCommerce shop** card: 3 numbered steps before the shop has sent anything; then live status pill, last order, orders and returns in 7 days, plugin version, site, and warnings with actions (download the newest plugin, make a live key). Refreshes every 20 s | `web/src/pages/brand/ShopFeedCard.tsx` |
| Plugin 1.2.0 **Check connection** button on Settings → FitVerse, with plain results (connected to brand X; test key; newer plugin; key refused; FitVerse unreachable) | `plugins/woocommerce/fitverse-woocommerce/` (zip rebuilt in `web/public/plugins/`) |
| Public step-by-step guide a brand can send to its web developer: 5 steps, what is sent and when, and fixes for each problem message | `/guides/woocommerce` (`web/src/pages/WooGuide.tsx`) |

Fix found during testing: the database keeps times to the second, so a refusal in the same second as a success wasn't seen as newer. "Failing" now means the newest message was refused (cleared by the next one that goes through).

## Tests and results

| Check | Result |
|---|---|
| API feed tests (`tests/test_shopfeed.py`) | 8/8 |
| Full API suite | 721 passed |
| Plugin checks (`tests/run.php`, with Check connection) | 89/89 |
| Browser: card through none → checked → arriving → failing + old plugin + test key, guide link, guide public; desktop and mobile; no sideways scrolling | 4/4 |
| **Real shop** (WordPress + WooCommerce at :8099): press Check connection in the real admin | Green: "Connected: orders go to “Test Silks 935766” … This is a test key…", 1.0 s |
| Real shop → Brand Hub card after the check | "checked", plugin 1.2.0 "newest", test-key warning |
| Real shop: new order #514 (2 items), then a one-item refund "Too tight" | Card "Orders arriving", last order #514; orders 275 → 276, returns 121 → 122 |

## Accuracy and precision

The card's states were checked against what was actually sent, in 9 known situations (5 in the browser test, 3 from the real shop, plus the no-shop state):

| | Expected | Shown |
|---|---|---|
| Status (none / checked / arriving / failing) | 6 cases | 6 correct |
| Warnings shown (test key, old plugin, failing) | 5 true warnings | 5 shown, 0 false warnings |
| Last-order number, order and return counts after the real order | exact | exact (+1 order, +1 return) |

Status accuracy 100%; warning precision 100% (no false alarms), recall 100%. The sample is small: these are rule-based states, so the tests cover each rule rather than a statistical sample.

## Limits

- "Quiet" uses a fixed 3 days; a very small shop with no orders for 3 days will see it. The text says "if you had orders since".
- The guide and card are in English only (the shop admin side of WordPress is English too).
- The test brand owner's password in the dev database was set to a test value for the real-shop check.
