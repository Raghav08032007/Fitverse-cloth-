# Phase 2 · Fit Check & Stores: report

Date: 2026-11-30

## Features, end to end
| Feature | What works |
|---|---|
| **Brand Hub** | A shop or brand creates its hub, then adds products with real garment measurements per size. Shop Scan turns a hanger photo into a background-free product image. CSV import adds and updates products and reports each bad row. Products can be hidden or deleted |
| **Fit Check** | Your body against each size of a product, with ease rules for 8 categories (shirt, T-shirt, kurta, kurti, blouse, dress, trousers, jeans) and slim/regular/relaxed cuts. Gives a recommended size, a 0–100 score with a green/amber/red verdict, a fit map per zone, and alteration advice ("a tailor can take in the waist by 2 cm") |
| **Product page** | `/p/<brand>/<sku>`: Fit Check, a size chart, "Try it on" (opens the Live Trial Room with the product loaded), and Fit Verified |
| **QR Trial Tag** | Printable A4 sheet of tags. A scan opens the product page on the shopper's own phone and counts as an in-shop visit |
| **Fit Verified** | A code (FV-XXXX-XXXX + QR) for green sizes that sit safely inside the fit ranges. Never issued for "check this" measurements. Brands check and redeem codes at their return desk, in Brand Hub or with a secret API key |
| **Website & keys** | `pk_` and `sk_` keys in test and live modes, stored as SHA-256 hashes and shown once. Live publishable keys only work on allowed domains (lookalike domains are refused). Usage is counted per key. A two-line `widget.js` adds "Find my size": a FitVerse pop-up sends the size back to the store page, but only to an allowed origin |
| **Insights** | Views (by link, QR or widget), Fit Checks, try-ons, QR scans, Fit Verified codes and returns. Per product: returns by size, the sizes FitVerse recommended, and return reasons |
| **Realistic Try-On (started early)** | Leffa (MIT) runs on this laptop's RTX 3050 as a local service. "Make it photo-realistic (AI)" in the Trial Room takes about 2–3 minutes per picture, and the photos are never stored |

## Test results
| Suite | Result |
|---|---|
| API (pytest) | 109 passed (includes 32 Phase 2 and 5 Realistic Try-On tests) |
| Browser, Phase 2 (owner and shopper in separate windows) | 3 / 3 passed: brand → product with photo and chart → QR tag → shopper scan → Fit Check → Fit Verified → Try it on → widget on a demo store gets the size back → return desk redeems the code → insights match |
| Realistic Try-On, real run | Real public-domain photo + shirt → photo-realistic result in 156 s at 30 steps (4.1 GB GPU memory) |

## Accuracy and precision (`api/eval_phase2.py`, 20,000 simulated shopper × product pairs)
Scan errors come from Phase 1: about 1 cm typical, with 10% of scans taken with arms against the body (about 5 cm).

| Measure | Result |
|---|---|
| Recommended size = true best size | **86.6%** (within one size: **99.7%**) |
| Generic chest-only S/M/L chart (today's baseline) | 47.2% |
| Precision per recommended size (XS…XXL) | 82.9%–93.7%, macro average **86.8%** |
| Fit Verified precision (item truly fits) | **90.3%**, issued on 8.7% of Fit Checks |
| Without the safety margin (any green size) | 80.0% precision, so about 1 in 5 verified orders would come back |

The 1 cm safety margin was chosen from a sweep (0, 0.5, 0.8, 1, 1.5 and 2 cm). It is the best balance of guarantee cost (about 10% exchanges on verified orders, against 25–30% typical returns in online fashion) and how often a shopper can get a code.

## Limits
- Garment ease ranges are sensible defaults per category. Each brand's real return data, from Insights, should tune them.
- Realistic Try-On takes 1–3 minutes on a 6 GB laptop GPU. A server GPU (for example an A10G) would take about 5–10 seconds.
- Simulated shoppers prove the logic. Real accuracy needs pilot brands' return data before and after FitVerse.
