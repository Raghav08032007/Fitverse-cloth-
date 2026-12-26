# Phase 8 · Tailor & Maker Network: report

Date: 2026-12-04

## Features, end to end
| Feature | What works |
|---|---|
| **Tailor Connect** (`/tailors`) | Find tailors near you with **Use my location**, or type a pincode. Results show on a **map** and as a list, nearest first, with the distance. Filters: service (alterations; blouse, kurta, kurti, shirt or dress stitching; saree fall & pico), **Run by women**, **Home visits**, and a radius of 2–50 km. Each tailor's page shows prices, languages, ratings and reviews, and has a booking form. You can book stitching of **your own design** from the Design Studio (or a published Trend Board design), or book an alteration |
| **Order tracking** (`/studio/orders`) | Each order gets a code (FV-XXXXXX) and a timeline: Requested → Accepted (tailor sets the price and ready-by date) → Cutting & stitching → Trial → Ready → Delivered (also Declined / Cancelled). It also has messages both ways, the spec sheet from your design made to your measurements, a history of every step, and a star rating with a review after delivery |
| **Tailor Desk** (`/studio/tailor`) | A tailor opens a shop by **dropping a pin on the map** or tapping "I'm at the shop", then sets services with starting prices, languages, turnaround, home visits and "Run by women". The desk shows new, in-progress and finished orders with counts, and has a "Taking orders" switch |
| **Book a tailor from Fit Check** | When a product's Fit Check says "A tailor can take in the waist by 2 cm", a **Book a tailor near you** link opens Tailor Connect. The garment and the alteration are already filled in. The spec sheet also has **Get it stitched** |
| **Bulk Fitting** (`/studio/bulk`) | A school, hospital or office makes **one link and a QR code**. Each person opens it on their phone without an account, types chest and waist (and hips for kurtas), or uses their saved Body Scan, and gets their size. The organiser sees **totals per size** as bars, everyone's size and fit, and downloads a **CSV for the supplier**. The size chart can be FitVerse's standard chart, the supplier's own chart, or a Brand Hub product's chart. The organiser can close the link |
| **Creator Shop** (`/shop`) | A designer puts a price on a published design. A buyer asks for it, the designer replies with how to pay (e.g. a UPI ID), the buyer pays them **directly**, and the designer marks it paid. A copy then appears in the buyer's studio, ready to stitch at their size. **No payment gateway** and no FitVerse cut (as agreed). A listed design can't be remixed for free, and a bought copy can't be published or resold |
| **Maker Network** (`/brand/maker`) | A brand sees the most-voted Trend Board designs and asks to produce one, giving pieces per size and an offer. The designer accepts or declines on `/studio/requests`. On acceptance, the brand gets the designer's email and **graded spec sheets for every size** (XS–XXL, graded from FitVerse's standard size M) |

**Packages added: exactly the two you approved.** Leaflet 1.9.4 (BSD-2-Clause) is used directly, not react-leaflet, whose Hippocratic licence adds conditions. The India pincode directory comes from data.gov.in under GODL-India, with credit shown on the Tailors page. FreeSewing was not added.

## Privacy, checked
| Rule | How it's checked | Result |
|---|---|---|
| Search results and public profiles never show the phone number or street address; the map position is rounded to about 100 m | API tests, and the browser test reads the search JSON | passes |
| The customer sees the tailor's phone number and shop address only once the tailor accepts. The tailor sees only the customer's first name | API test over an order's whole life, and the browser test (desktop and phone) | passes |
| Measurements are shared **only if the customer ticks the box**. The tailor sees them only from Accepted to Ready. They are **deleted from the order** when it is delivered, declined or cancelled | Checked at every status, through the API and on the page | passes |
| Someone who isn't the customer or the tailor gets "not found" for an order | API and browser | passes |
| Bulk Fitting: the organiser sees measurements only for people who ticked "Share my measurements". The CSV leaves those columns empty, and text that a spreadsheet would run as a formula is defused | API test and browser test (reads the CSV) | passes |
| A brand gets the designer's email only after the designer accepts | browser test checks the page before and after | passes |
| Deleting your account deletes your orders | API test | passes |

## Accuracy and precision

### Nearby search (`eval_phase8.py`, part A)
3,000 tailors were placed in the test database around Tiruchirappalli, Chennai, Delhi, Mumbai, Guwahati and Srinagar, from 6° to 34° N. Then **600 searches** went through the real endpoint at random points:
- radius 1–50 km;
- service or "Run by women" filters on some searches;
- 320 of the searches had more than 50 tailors in range, so they tested the 50-result cap.

The ground truth checks every tailor by brute force with a **different formula** (spherical law of cosines). The true ground distance comes from the **WGS-84 ellipsoid** (Vincenty), the shape GPS uses.

| | Result |
|---|---|
| Precision (tailors returned that should be) | **1.0000** (18,735 / 18,735) |
| Recall (tailors in range that were returned) | **1.0000** (0 missed) |
| Nearest first | **600 / 600** searches |
| Distance shown vs the true ground distance | mean **26 m**, 95th percentile 53 m, worst 108 m |
| Of which the round-Earth formula itself | mean 6.9 m, at most 0.53 % of the distance |
| Speed | about 25 ms a search, including the database query |

**A bug this found, fixed:** the first run gave precision 0.9994 and recall 0.9993 (12 extra and 13 missed out of 18,735). The positions were stored as MySQL `FLOAT`, which is read back with only about 6 significant figures, so 78.70473 became 78.7047, about 10 m off. That was enough to move a tailor across the edge of the radius or past the 50th place. Positions are now `DOUBLE`, through migration `e1b4c7d2a903`. A new test stores a position to 7 decimals and checks that a radius 0.5 m past the tailor finds them and 0.5 m short doesn't.

The distance shown is rounded to 0.1 km, which accounts for most of the 26 m.

### Bulk Fitting sizes (`eval_phase8.py`, part B), a simulation
This is a **simulation, not real people**, so the true answer is known. It uses the same body model as Phase 2:
- **20,000 people in 500 groups of 40**;
- shirts, kurtas, kurtis and blouses;
- half the groups on FitVerse's standard chart and half on a random supplier chart.

"True size" is the engine's pick with the true body.

| How measurements are given | Exact size | Within one size | Pieces in the wrong size per 40-person order |
|---|---|---|---|
| **Saved Body Scan** (~1 cm error; 10 % of scans with arms against the body, ~5 cm) | **87.4 %** | 99.8 % | **2.8** (90th percentile 5) |
| **Tape at home**, typed into the link (2 cm error; 15 % over clothes, +3 cm) | **77.4 %** | 99.9 % | **3.9** (90th percentile 6) |
| Baseline: chest-only chart (chest + 10 cm, nearest size) | 58.8 % | 95.5 % | 6.9 (90th percentile 13) |

- **What it means:** an organiser who orders from FitVerse's totals gets about **4 pieces in the wrong size per 40** from tape measurements, and about 3 from Body Scans. The chest-only way gets about 7, and as many as 13 in a bad group. Within one size is ~100 %, so the misses are one size off, usually fixable by a tailor.
- **Standard vs supplier chart:** results were the same (77.1 % vs 77.6 % exact with tape).
- **The tape-at-home error is my assumption**, not a measurement. Real self-measurement may be worse, especially for children measured by parents. The Body Scan figures come from Phase 1. **A real pilot with one class, measured by a tailor, is the honest next check.**

### Grading (Maker Network)
- **Standard bodies** are graded 5 cm a size at chest, waist and hip. Shoulder moves 1.2 cm a size, neck 1 cm, and sleeve and torso length 0.5 cm.
- **Each standard body** sits in the middle of its size's fit range for every garment type. A test checks this: it puts each body through Fit Check against its own standard chart and gets "good fit" in the right size, 7 sizes × 8 garment types.
- **The grading is FitVerse's own rule**, not an industry standard such as an ASTM chart. Brands are told to check it against their own chart before cutting.

### Tests
| Suite | Result |
|---|---|
| API (pytest) | **291 passed** (35 new for Phase 8: 19 tailors and orders, 5 Maker Network and Creator Shop, 11 Bulk Fitting) |
| Phase 8 browser tests (`web/e2e/phase8.spec.ts`) | **11 passed**, 1 skipped by design (Maker Network is a desk task, so it runs on desktop only). Covers: search with real geolocation and the "Run by women" filter → booking → privacy before and after accepting → messages → delivered (measurements wiped) → rating on the profile; opening a shop with the map pin; Bulk Fitting with 3 people on phones, totals, CSV and closing; Creator Shop sell → pay → copy; Maker Network ask → accept → graded sheets; Fit Check alteration → tailor booking with the work filled in |
| Full browser regression (Phases 0–8) | **131 passed**, 6 skipped by design, **3 failed**. Two were timing flakes under the 22-minute run (Phase 4 wardrobe photo upload, Phase 6 GPU hair-colour check) and both pass when re-run. **One was a real bug, now fixed:** adding "Tailors" made the phone menu taller than a phone screen, and the panel couldn't scroll, so the last links couldn't be tapped. The menu now scrolls, and the landing tests pass on desktop and phone (17 passed, 1 skipped). After the fix: TypeScript clean, API 291 passed, Phase 8 browser tests 11 passed |

**Fixed while testing:**
- **Bulk Fitting entries overwrote each other.** A signed-in organiser typing in 5 students ended up with 1, because entries were matched by account. They are now matched by reference (roll number), and another account can't take over someone's reference.
- **Typed names could be wiped (Bulk Fitting).** A late second page load reset the name a person had typed. Stale answers are now ignored.
- **The phone menu didn't scroll** once it had more links than fit on the screen.
- **Rate limits were per IP address.** Opening a shop and booking were limited per IP, and many people in India share one mobile IP. They are now limited per account.

## Limits, honestly
- **Pincode search needs data.** The importer is ready (`api/import_pincodes.py`), but the public data.gov.in sample key is rate-limited. Pincode search works once you put your own free key in `.env` as `DATA_GOV_IN_KEY` and run `python import_pincodes.py --api`. Until then, a pincode search lists tailors who gave that pincode, without distances, and "Use my location" works fully.
- **Map tiles:** `tile.openstreetmap.org` is for development only. Before launch, switch to a tile provider with a commercial plan or host your own tiles. It's one URL in `TailorMap.tsx`.
- **No payments in v1** (as agreed). FitVerse doesn't hold money, so it can't refund or settle disputes. The Creator Shop and tailor prices are arranged between people. A payment gateway (with escrow for tailors) is the natural v2.
- **Bulk Fitting without an account:** anyone who knows the link and someone's roll number can overwrite that person's entry. That's acceptable for a class-teacher workflow, but a code per person would close it if needed.
- **Grading** is FitVerse's rule (see above), and graded sheets for XS and XXL are extrapolated from M.
- **Tailor reviews** come only from completed FitVerse orders, so there are no fake reviews, but new tailors start with none. A tailor's identity isn't verified (no KYC) in v1.
- **Messages** refresh every 15 seconds rather than instantly, and nothing is sent by SMS or WhatsApp yet.
