# Phase 17 · Your size at other brands: report

A shopper with a Body Scan now sees **their size at brands that aren't on FitVerse**, worked out from each brand's own published size chart. Each card shows the size, a second size when they're between two, how it will fit, and a link to the page the chart came from with the date it was copied.

Shoppers can also say what they wear at a brand ("M at Rangriti, a bit tight"). Those reports teach FitVerse whether that brand's clothes run small or large.

The charts are **copied by hand from each brand's own public size-chart page, exactly as printed**. Nothing is scraped, guessed or recalled from memory. Staff add more brands in the admin console.

No new packages or repositories.

## The honest headline: only 3 charts from 2 brands so far

I tried to read the size charts of **28 popular Indian and international brands** from their own websites. **Only three charts could be read in full:**

| Brand | Chart | Sizes | Page |
|---|---|---|---|
| Rangriti | Women's kurtas (body measurements, cm and inches) | S (32), M (34), L (36), XL (38), XXXL (42), 5XL (46) | [rangriti.com size guide](https://www.rangriti.com/on/demandware.store/Sites-Rangriti-Site/en_IN/Product-SizeGuide?pid=GRTL22178SS25WHT) |
| Marks & Spencer India | Women's tops (body, cm and inches) | 6 to 26 | [marksandspencer.in women's tops](https://www.marksandspencer.in/sizeguides/?cid=sizeguidewomens-tops) |
| Marks & Spencer India | Women's dresses (body, cm and inches) | 6 to 26 | [marksandspencer.in women's dresses](https://www.marksandspencer.in/sizeguides/?cid=sizeguidewomens-dresses) |

Two things were left out on purpose:
- **M&S sizes 28 and 30:** the page's cm and inch columns disagree there. For example, size 28's bust is printed as 132 cm, the same as size 26, but as 54¼ in.
- **M&S men's formal shirts:** the page prints 15 collar sizes under only 8 size labels, so which numbers belong to which size can't be read from it.

**Why the other 26 brands couldn't be read:**

| Reason | Brands |
|---|---|
| **The site refuses automated reading** (403/406). It was not retried and must not be worked around. | Max Fashion, The Souled Store, H&M, Zara |
| **The chart only appears in a pop-up drawn by JavaScript**, so a plain page read doesn't see it | Westside, Bewakoof, Snitch, Jaypore, Biba (the kurtas page mentions a "detailed size chart" but its link isn't in the page) |
| **Product pages were rate-limited** (429) before the chart could be reached | Fabindia, W for Woman, Aurelia, Libas, Vero Moda, Park Avenue |
| **No chart on any page that could be reached** (no size-guide link; `/size-guide` is 404 or the home page) | Allen Solly, Peter England, Van Heusen, Louis Philippe, Manyavar, Global Desi, Pantaloons, Levi's, Jockey |
| **The site didn't answer** (timed out twice) | Soch, Uniqlo |

So **the feature is built for any number of brands, but most brands must be copied by a person**. Open the brand's product page in a browser, press *Size guide*, and paste the table into the admin console. It takes about 3 minutes a chart. See *What's left for you*.

## What was built

| Feature | What it does |
|---|---|
| **Your size at other brands** (My sizes) | One card per brand chart. Each card shows:<ul><li>the size, in the brand's own labels ("M (34)", "12");</li><li>how it will fit: *Should fit well*, *Close fit*, *No size fits well*, or *Smaller than their smallest size* / *Bigger than their largest size*;</li><li>which parts will feel snug or loose;</li><li>a second size when the shopper is within 1.5 cm of the line between two;</li><li>a link to the brand's page and the date the chart was copied.</li></ul>Cards fold in with a 3D turn.<br>Without a Body Scan, the cards show the size range and a Body Scan banner. All six shopper languages. |
| **Women / Men / Everyone filter** | Raised pills with a sliding marker; the choice is remembered. |
| **Tell us your size there** | Pick the size you wear and how it fits (*A bit tight*, *Fits well*, *A bit loose*). It is saved to My sizes and can be changed or removed.<br>Reports from shoppers with a Body Scan teach the chart (below). Account deletion removes them. |
| **Size Translator** | Charts appear under *Brands' own size charts* in both brand lists. A translation to one says it came from that brand's published chart, with the link. Your saved sizes at these brands also feed the Size Translator. |
| **How a chart is read** | <ul><li>Every cell is read as printed: ranges ("81-84"), fractions ("30¾", "36 1/2"), "to", and unit marks.</li><li>Inches become cm, and a range counts as its middle.</li><li>Headings are understood in the ways brands write them: "Bust", "Best For Body Bust", "Chest (cm)", "Hips", "Across Shoulder", "Inside leg"….</li><li>**Body charts** ("to fit bust 86") get the garment's comfort allowance added, so they can be compared with how clothes fit.</li><li>**Garment charts** are used as they are, doubled first when the chart gives flat (half) widths.</li><li>When several sizes fit equally, the one the body sits nearest the middle of is chosen.</li></ul> |
| **Learning from shoppers** | Each night (the existing `fit learn` job) FitVerse compares what Body Scan shoppers say about a size with what the chart predicts. It changes the chart only when sure:<ul><li>at least 10 reports;</li><li>the 95% range excludes "no difference";</li><li>the difference is at least 0.75 cm.</li></ul>Changes go in 0.5 cm steps, at most 4 cm. A card then says "Adjusted from what shoppers told us". Editing a chart forgets what was learned. |
| **Admin → Brand size charts** (staff only, English) | <ul><li>**Add a chart:** brand, website, chart name, kind of garment, women/men/everyone, the page address (required) and the date copied.</li><li>**Paste the table** straight from the brand's page; it fills an editable grid. Choose *body* or *garment* and *inches* or *cm*.</li><li>**Live check:** problems block saving (wrong unit, sizes out of order, a size twice, an unreadable cell, a number left out, only one size). Warnings point at things worth a second look. A preview shows exactly what FitVerse read in cm, and columns it doesn't size by are listed (length, neck).</li><li>**Save** as draft or live. Every chart shows its learning status; Edit, Delete and *Learn now* are there too.</li><li>Every change is in the audit log.</li></ul> |
| **Commands** | `python manage.py charts seed` adds the three copied charts (running it twice adds nothing). `charts learn` runs learning. `fit learn` now learns these charts too. |

## Accuracy and precision (measured)

Figures come from `api/eval_phase17.py`, which runs on the real code and the three real charts ([eval-phase17.json](eval-phase17.json)).

**1. Copying.** Each chart was copied in cm, and the page's inch column was copied too, as a check.

| Chart | Numbers compared | Mean difference | Largest |
|---|---|---|---|
| Rangriti kurtas | 18 | 0.10 cm | 0.2 cm |
| M&S tops | 22 | 0.17 cm | 0.5 cm |
| M&S dresses | 33 | 0.18 cm | 0.5 cm |
| **All** | **73** | **0.16 cm** | **0.5 cm**: all within 0.5 cm, the rounding of a printed ¼ inch |

**2. Your size from the chart.** There were 1,800 simulated shoppers (600 per chart), each with a body the chart itself places in a given size. "Right" means the size the brand's own chart gives that body.

| | Rangriti | M&S tops | M&S dresses | All |
|---|---|---|---|---|
| Exact measurements → right size | 98.5% | 100% | 100% | **99.5%** |
| Body Scan (1.5 cm error) → right size first | 90.8% | 86.7% | 87.7% | **88.4%** |
| Body Scan → right size first **or offered as the second size** | 99.5% | 98.5% | 98.5% | **98.8%** |
| Body Scan → two sizes shown | 38.5% | 49.7% | 51.0% | 46.4% |
| **Within 1 cm of the line between two sizes (900 shoppers):** both sizes offered | 97.3% | 100% | 100% | **99.1%** |
| … and the nearer one first | 89.3% | 99.0% | 99.0% | 95.8% |

The M&S sizes are only 4–6 cm apart, so a 1.5 cm scan error moves about 1 in 8 bodies across a line. That's why a second size is offered so often. With the second size included, 98.8% of shoppers see their right size.

**3. Learning from shoppers' reports.** A chart's clothes really run small or large by a hidden amount, or not at all. Shoppers with a Body Scan report what they wear and how it fits; 25% wear the size next to the advised one, and personal taste varies ±1.5 cm. 300 runs per row.

| Real difference | Changed with 10 reports | 20 | 40 | 80 | When changed: right direction / within 1 cm |
|---|---|---|---|---|---|
| **None** (a true chart) | 0.7% | 0.7% | 1.3% | 1.3% | never more than 1 cm |
| ±1 cm | 6% | 15% | 38% | 73% | 100% / 95–100% at 20+ |
| ±2 cm | 30% | 67% | 97% | 100% | 99–100% / 99–100% |
| ±3 cm | 69% | 97% | 100% | 100% | 100% / 96–100% |

- **Precision:** a true chart is changed in at most 1.3% of runs, and then by under 1 cm. With 20 or more reports, every change went the right way.
- **Recall:** a difference of 2 cm or more is found by 40 reports in 96% or more of runs. A 1 cm difference needs about 80 reports. **Fewer than 10 reports never change anything.**

**4. Catching copying mistakes.** The three real charts were broken 5 times each in each way people break charts when copying. Then clean charts were checked for false alarms.

| Mistake | Caught |
|---|---|
| Wrong unit chosen (cm chart marked as inches, or the other way) | 100% |
| Two rows swapped | 100% |
| The same size twice | 100% |
| An extra digit (86 → 860) | 100% |
| A digit left out (86 → 8) | 100% |
| Words in a number cell | 100% |
| One size missing a measurement the others have | 100% (was 0% before the fix below) |
| Only one size copied | 100% |
| Two digits swapped (86 → 68) | 100% |
| **All 125 broken charts** | **100% caught** |
| **406 clean charts:** the 3 real ones, their inch copies and 400 made-up sensible ones | **0 false alarms, 0 warnings** |

**Honest limits:**
- **Three charts are not "every brand".** The engine, the admin console and learning are ready, but the brand list must be filled by staff copying charts.
- **A chart is the brand's promise, not the garment.** Body charts say who a size is *meant* for. Real kurtas of one size vary by cut and fabric, and that's what shoppers' reports correct over time. Until a chart has learned, the advice is only as good as the brand's own chart.
- **A two-digit swap in a middle row was caught here** because it broke the smallest-to-largest order. A swap that keeps the order (for example 89 → 98 on the last row) would pass the check. The preview in cm is there so a person compares it with the page.
- **The learning numbers are simulated.** Real shoppers may report differently; that is why learning is cautious.

## Bugs found by testing, all fixed

| # | Problem | Effect if launched | Fix |
|---|---|---|---|
| 1 | **Body charts leaned to the smaller size** (found by the unit tests: a body made for M&S size 8 got size 6) | On charts whose comfort allowance is wider than the step between sizes, shoppers would often have been told one size too small | When sizes tie, the one the body is nearest the middle of wins. This applies to published charts only, so the Fit Check advice on FitVerse shops is unchanged. |
| 2 | **A size missing one measurement was accepted** (found by the evaluation: 0 of 15 caught) | If staff left out one bust number, that size was quietly sized by waist alone | The chart is refused: "Size M has no chest measurement but the other sizes do". This now has a unit test. |
| 3 | **The public chart list wasn't on the reviewed list of routes that need no sign-in** (found by the security test) | None: it serves only the copied charts and their sources, with nothing personal. But the security test is there to make each such route a decision. | It is now on the reviewed list, with the reason. |
| 4 | **"M (34)" broke over two lines** in narrow cards (found in the Tamil screenshot) | Looked broken in three-column layouts | The size stays on one line; the fit label moves below it when there's no room. |
| 5 | **The Size Translator was wider than a phone screen** (found by the full browser regression, Phase 14 test) | The brand lists now include long names like "Marks & Spencer India · Women's dresses", and the dropdowns grew to fit them, so the product page scrolled sideways on phones | The dropdowns now shrink to their column and cut long names short |

## Tests

- **API (pytest):** 42 new Phase 17 tests, covering:
  - reading cells and headings;
  - the three copied charts read cleanly, and their cm and inch copies agree;
  - every copying mistake is caught;
  - flat garment widths are doubled;
  - a body chart gives the size it was made for, and *Smaller than their smallest size* / *Bigger than their largest size* outside it;
  - both sizes when between two;
  - My sizes with and without a Body Scan;
  - drafts hidden from shoppers;
  - shoppers' reports, and learning moving advice (14 "M is tight" reports → L (36));
  - editing a chart forgets learning;
  - the Size Translator both ways;
  - the admin flow and audit log, non-staff getting a 404, the seed adding nothing twice, and account deletion removing reports.

  **Full suite: 615 passed, 0 failed** (573 after Phase 16).
- **Browser (Playwright, real Chrome, desktop and phone):** all Phase 17 tests pass (3 passed, 1 desktop-only skipped on phone).
  - **A shopper:**
    - Before a Body Scan, they see the charts and a Body Scan banner.
    - With one, Rangriti shows **M (34) · Should fit well**, linked to rangriti.com and copied 21 Dec 2026. M&S dresses shows **12 · Close fit · Chest loose**.
    - *Men* shows "No brand charts here yet"; *Women* is remembered after a reload.
    - They say they wear **L (36), a bit tight** at Rangriti. It shows on the card and in My sizes, then they remove it.
    - Size Translator, standard M dress → M&S dresses: the answer links to M&S's published chart.
    - The whole page in Tamil, with nothing off the screen.
  - **Staff:**
    - They paste a chart in inches but leave the unit on cm: it is refused ("looks wrong") and *Save* is disabled.
    - Switching to inches: the preview shows 36 in as 91.4 cm, and *Length* is listed as not used.
    - They save it as a draft; a shopper doesn't see it.
    - They make it live; the shopper now gets **M**. The learning line reads "Learning starts at 10 Body Scan reports". Then they delete it.
- **Full browser regression** (all 26 spec files: desktop, phone, live camera, installable app; trace off), 33.5 minutes: **189 passed, 13 skipped by design, 3 failed**.
  - **Phase 14 Size Translator on a phone:** the page was 25 px wider than the screen. This was caused by this phase; it is bug 5 below and is fixed.
  - **Phase 1 measurements** and **Phase 8 tailor booking:** both timed out under the load of the full run. Neither touches anything changed here.
  - **Rerun after the fix:** the three tests pass on desktop and phone (6 of 6). The Phase 15, 16 and 17 tests, which also use the Size Translator, pass again (13 passed, 3 desktop-only skipped). The live camera ran at 36–41 frames a second.

Screenshots:
- `web/test-results/phase17-brand-sizes-desktop.png`
- `phase17-brand-sizes-mobile.png`
- `phase17-brand-sizes-ta-desktop.png`
- `phase17-reported-desktop.png`
- `phase17-admin-editor.png`

## Licences

No new packages or repositories. The size charts are facts published by the brands for shoppers. FitVerse shows each one with its source link and copy date, and uses it only to work out a shopper's size.

## Decisions to confirm

1. **Charts are copied by a person, not read automatically.** Most brands draw their chart with JavaScript or block automated reading. Sites that refuse automated reading (H&M, Zara, Max Fashion, The Souled Store) must never be read automatically.
2. **Body charts get the middle of the garment's comfort allowance added**, the same allowance the Fit Check uses for FitVerse shops.
3. **Learning needs at least 10 Body Scan reports** and moves a chart by at most 4 cm, as with size advice that learns (Phase 14).
4. **Brand charts carry no brand logos or styling.** The brand's name, the chart's name and a link to its page are all that's shown.
5. **Wording review** moves to Phase 18, as agreed.

## What's left for you

- **Fill the brand list.** A staff member opens each brand's product page in a normal browser, presses *Size guide*, and pastes the table into *Admin → Brand size charts → Add a chart*. That takes about 3 minutes a chart. Start with the brands your shoppers name most in *Tell us your size*.
- After deploying, run `python manage.py charts seed` once (see [go-live](go-live.md) §5f).
- Re-check charts every few months; brands change them.
