# Phase 23 report · Real WooCommerce test shop

**Why:** Phase 22's plugin 1.2 had only been tested against stand-ins for WordPress and WooCommerce. This phase ran it in a real shop.

**What was built:**
- A real WordPress 7.2 + WooCommerce 11.4.1 shop in Docker (`plugins/woocommerce/realshop`, port 8099).
  - It is test only: nothing ships with FitVerse.
  - You approved the downloads: the official WordPress image (GPL-2.0) and WooCommerce (GPL-3.0).
- The shop's set-up:
  - prices in rupees, cash on delivery;
  - three products with a Size attribute (S to XL), matching a FitVerse brand on the dev API;
  - FitVerse plugin 1.2 installed from the same folder as the download.
- A runner, `api/eval_phase23.py`. It does what a shop does through WooCommerce's own functions, as the admin screens do. Each step runs as its own PHP process, like one page load. Then it checks what FitVerse stored, and how many order messages each step sent.

## What the real shop found (fixed in plugin 1.2)

The stand-in tests couldn't catch any of these three:

1. **WooCommerce's own words taken as a reason.**
   - When staff set an order to *Refunded*, WooCommerce makes the refund itself, with the reason "Order fully refunded.".
   - The plugin sent that as the shopper's reason, and FitVerse filed it as "not about fit".
   - Now it counts as no reason given.
2. **A deleted refund still counted.**
   - Refunding an order's only item makes WooCommerce set the order to *Refunded*. Deleting that refund leaves the status as it was.
   - The plugin treated *Refunded* as "everything came back".
   - Now that rule applies only while the order still has a refund.
   - (While investigating I first suspected WooCommerce's refund cache. That turned out to be wrong: tested without any cache handling, the result is right, so no cache code was added.)
3. **An order restored from the bin wasn't sent again** (two causes):
   - WooCommerce announces a restore with its own event, which the plugin didn't listen to.
   - With orders stored as WordPress posts, WordPress saves the order again during the move to the bin, which puts back the plugin's "already sent" mark.
   - Now a restored order is always sent again.

Each has a new check in the plugin tests: 84 of 84 pass, up from 81.

The test shop itself needed two fixes:
- WooCommerce 11 alone peaks at about 125 MB, so the shop has 256 MB, as WooCommerce hosting normally gives. The FitVerse plugin adds 0.3 MB.
- The container answers on its own address, so WordPress's background jobs run as in a real shop.

## Accuracy and precision

Results: `docs/eval-phase23.json` (newer order storage, HPOS), `docs/eval-phase23-posts.json` (older post storage) and `docs/eval-phase23-batch-seed99.json`.

**21 shop scenarios: all right on both order storages.** "Messages" is how many order messages FitVerse received at each step.

| Scenario | FitVerse ends with | Messages |
|---|---|---|
| Paid, then completed | the order, sent once | 1, 0 |
| Refund naming an item, "Too tight" | 1 returned, too small | 1, 1 |
| Two refunds of one line, "bada hai" | 2 returned, too big | 1, 1, 1 |
| Refund deleted by staff | nothing returned | 1, 1, 1 |
| Status set to *Refunded* | all returned, no reason | 1, 1 |
| Full refund, "ரொம்ப பெரிசு" | returned, too big | 1, 1 |
| Money back, no item named, one item, "chhota hai" | returned, too small | 1, 1 |
| Shipping refunded | no return (nothing sent) | 1, 0 |
| Cancelled after paying | removed | 1, 1 |
| Moved to the bin | removed | 1, 1 |
| Moved to the bin, then restored | back again | 1, 1, 1 |
| Deleted for good | removed | 1, 1 |
| Pending, on hold, payment failed | never sent | 0 |
| Staff change a quantity after sending | new quantity | 1, 1 |
| FitVerse down when paid and refunded | right after the retry | 0 … 1 |
| FitVerse down when cancelled | removed after the retry | 1 … 1 |
| FitVerse down when binned | removed after the retry | 1 … 1 |
| Storefront checkout after a size check (real shop pages, cash on delivery, the widget's cookie) | the order, with the size the shopper checked (M) | 1 |
| *Send the last 60 days of orders* pressed on the real admin screen | 12 of 12 orders from before the key, with their returns; the cancelled one left out; "Done" shown after 5 seconds, with no forcing | — |

No step sent more than one message, even though WooCommerce fires several events per change.

**Random orders through the shop** (each with random events: refunds of every kind, deleted refunds, cancellations, bin moves, FitVerse down at random steps, then the waiting retries):

| | Batch 1 (seed 23) | Batch 2 (seed 99) |
|---|---|---|
| Orders | 60 | 60 |
| Steps with FitVerse down | 10 | 22 |
| Retries run | 8 | 14 |
| Orders: precision / recall | 100% / 100% | 100% / 100% |
| Returned items (real → in FitVerse) | 26 → 26 | 18 → 18 |
| Returns: precision / recall | 100% / 100% | 100% / 100% |
| Fit reason right | 22 of 22 | 15 of 15 |
| Orders exactly right | 100% | 100% |

**Phase 22 comparison rerun** with the fixed plugin: plugin 1.2 still has 100% on every measure; 1.1 is unchanged (orders recall 75.4%, returns recall 46.0%).

## Limits

- **One shop set-up:** WordPress 7.2, WooCommerce 11.4.1, PHP 8.3, the default theme, cash on delivery. Other payment gateways (Razorpay, PhonePe), page builders and older WooCommerce versions weren't tried. The plugin says it needs WooCommerce 8.0 or later.
- **The plugin's minimum, PHP 7.4, wasn't run.**
- **Most steps ran from the command line** with WooCommerce's own functions, the same calls the admin screens make; deleting a refund copies the admin's code exactly.
  - Real pages: the storefront checkout and the past-orders button.
- **Retries were run when due, on request**, instead of waiting 1 minute to 1 day. The past-orders job ran by itself.
- **FitVerse was "down"** by pointing the plugin at a closed port. A slow FitVerse (timeouts) wasn't tried; the plugin waits up to 8 seconds per message.
- **This is a stand-in for a real shop with real customers:** made-up orders, one laptop.

## How to run it

See `plugins/woocommerce/realshop/README.md`. Then run, from `api`:

```
FITVERSE_API_LOG=<API request log> .venv/Scripts/python eval_phase23.py
```

`docker compose down -v` removes the shop.
