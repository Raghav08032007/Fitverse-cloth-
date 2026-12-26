# Phase 14 · Size advice learns: report

FitVerse's size advice now learns from each brand's real returns. If a brand's kurtas keep coming back "too tight" from shoppers who took the size FitVerse suggested, FitVerse works out how much smaller they really fit than the size chart says, and allows for it in every size check after that. The brand sees what was learned, with the evidence, and can turn it off.

Shoppers with no measurements get a new way in: the **Size Translator**. "I wear M at Brand A" gives their size here, and it gets better as shoppers save the sizes they wear.

No new packages or repositories.

## What was built

| Feature | What it does |
|---|---|
| **Learning from returns** | **Data:** every day, each brand's last 12 months of orders bought in the size FitVerse suggested, with what came back and why.<br>**Model:** a small statistical model of how far each shopper sits from the middle of a size, with Body Scan error. It turns "more too-small returns than usual" into "fits about N cm smaller than the chart". "Usual" is measured at other brands in the same category. Each order is judged against the advice its shopper actually saw, so a change doesn't undo itself.<br>**When advice changes:** only when the whole 95% range is on one side and the change is at least 0.75 cm. It moves in half-cm steps, at most 4 cm, and stays put while the evidence still agrees.<br>**Levels:** a brand's whole category (for example, all its kurtas), and a single product once it has 40+ items of its own.<br>**Lengths:** sleeves and inseam are learned the same way from "too short" and "too long" returns. |
| **Return reasons** | The returns API takes the shop's free-text reason (or a `fit` value), read in English and common Hinglish ("chhota hai", "bada hai", "dheela"), with negations ("not tight") understood.<br>WooCommerce sends the refund reason it already has. CSVs can add a `return_reason` column. Re-sending an order keeps the reason. |
| **Where the learning reaches** | Fit Check on product pages, QR Trial Tags, the widget pop-up, Fit Verified and Fit ID sizes on shop sites. Shoppers see a short note when advice allowed for something: *"Shoppers say this runs about 2 cm small, so we've allowed for it."* |
| **Brand Hub → Results → Size advice that learns** | Each finding on one −4 to +4 cm scale: the 95% range as a band, the estimate as a dot, and what's applied as a tick, plus the evidence ("30 came back too small, 1 too big").<br>Switches: learning on or off for the brand; *Allow for it* per finding; *Check now*; and a history of earlier changes. |
| **Size Translator** | Pick a brand you know (or standard sizes XS–3XL), the garment, your size there, and how it fits you (*fits well*, *a bit tight*, *a bit loose*). It answers in that product's sizes, or says "S, or M if you're between sizes".<br>**How it works:** through the body. Your size at brand A, read against A's own charts (with anything learned about A), gives the body that size suits. That body is then sized at brand B like a normal Fit Check.<br>**How it learns:** once shoppers have saved sizes in both brands, what they really wear is blended in (the chart counts as 4 shoppers), and the answer says "and 12 shoppers who wear both". Counts below 5 are never shown. |
| **Where shoppers find it** | On every product page and in the widget pop-up for anyone not signed in or without a Body Scan. The answer goes back to the shop page like a normal size check. |
| **My sizes** (`/studio/sizes`, Studio card) | Saved sizes as hang tags, with *Use my M at Akka* shortcuts on product pages, and the Translator for any brand. Deleted with the account. |
| **Daily command** | `python manage.py fit learn` (go-live 5e: the same cron job as the monthly email). |

## Accuracy and precision (measured)

Figures come from `api/eval_phase14.py`, a simulation using the real size engine, learning model and translator (output in [eval-phase14.json](eval-phase14.json); 35 seconds).

**Learning from returns.** The simulation setup:
- 72 brands sell kurtas. Half have a true chart; the rest fit 1–4 cm smaller or bigger than their chart says, a fact only the simulation knows.
- Shoppers are sized by Body Scan (1.5 cm error) against the chart plus whatever has been learned so far.
- Each shopper's real fit (true body against true garment, with a personal tolerance) decides whether they return it, and why.
- 6% return for other reasons, and 15% give no reason.
- Learning runs every month for 6 months. Then a fresh month of shoppers is sized with and without what was learned.

| Brand size (sized items a month) | True charts changed by mistake | Misstated charts found (≥ 2 cm off) | Right direction | Average error, misstated charts | Right size, misstated brands | Fit returns, misstated brands |
|---|---|---|---|---|---|---|
| Small (50) | **0 of 16**, ever | 5/8 (5/6) | 100% | 2.5 → 1.12 cm | 66% → **80%** | 7.2% → **4.5%** |
| Medium (150) | **0 of 16** | 7/8 (6/6) | 100% | 2.5 → 0.62 cm | 67% → **84%** | 7.0% → **4.2%** |
| Large (500) | **0 of 16** | 6/8 (6/6) | 100% | 2.5 → 0.62 cm | 68% → **85%** | 8.3% → **4.0%** |

**Across all brands:**
- Right size went from 80% to **84–86%**, and fit returns from 4.3–4.7% to **3.3–3.4%**.
- True charts lost nothing because they were never changed.
- Each brand's advice changed 0.3–0.7 times in 6 months, so it doesn't flap.
- The charts it misses are 1 cm off, where a change helps few shoppers. Every chart 2 cm or more off was found except one, at a small brand.

**Robustness** (shoppers return 30% or 80% of misfits instead of the 50% the model assumes):
- 0 of 32 true charts were changed.
- 11 of 12 charts misstated by 2 cm or more were found, all in the right direction.
- Right size for misstated brands went from 66–68% to **81–85%**.

**Honest limits:**
- **The ranges are narrower than they claim.** The "95%" range held the true value only 63–88% of the time. The model is simpler than real shoppers. To compensate, ranges are widened by 1.5× and changes under 0.75 cm are ignored. Without those two safeguards, 3 true charts were changed by 0.5–1 cm (found in this evaluation, then fixed).
- **It under-corrects** (a 4 cm error becomes 2.5–3.5 cm). That's the safe direction: advice moves toward the truth, never past it.
- **It's a simulation.** Real brands' first months should be watched: the *Size advice that learns* panel shows the evidence for each change.

**Return reasons:**
- 48 labelled phrases (English, Hinglish, negations, non-fit reasons): **48/48 read right**, precision and recall 1.00 for every class.
- I wrote these phrases while writing the reader, so expect lower accuracy on real reasons. A misread reason only shifts the counts slightly, and changes need many reasons agreeing.

**Size Translator.** Simulation setup:
- 10 brands with different grading and vanity sizing (sizes run up to about a size and a half big or small), some with charts that misstate the garment.
- 2,500 test shoppers.
- The size people say they wear is itself one size off 15% of the time, as in real life.

| Method | Exact size | Within one size |
|---|---|---|
| Assume the same label ("M is M everywhere") | 28.8% | 67.1% |
| **Translator, charts only** | **66.6%** | **97.4%** |
| **Translator + 2,500 shoppers' saved sizes** | **72.3%** | **98.2%** |
| Body Scan (for comparison: it measures you) | 81.5% | 100% |

The translator is 2.3–2.5× better than assuming the same label. Learning from shoppers' saved sizes adds 5.8 points; it mostly fixes brands whose charts misstate the garment. Body Scan stays the most exact, and the answer says so.

## Bugs found by testing, all fixed

| # | Problem | Effect if launched | Fix |
|---|---|---|---|
| 1 | **Learning changed true charts by 0.5–1 cm** (found by the evaluation, at large brands) | Small, pointless changes to good advice, and a note telling shoppers something that isn't true | Changes under 0.75 cm are ignored, and the model's ranges are widened for its known simplicity. Now 0 of 80 true charts are changed. |
| 2 | **Brands that ran small made running small look normal** (found when the browser test ran against a database full of earlier test brands) | "Usual" return rates are measured at other brands. If several brands in a category ran small, a new brand that ran small looked normal and was never helped. | Brands already known to fit off their charts are left out of "usual", and "usual" is kept within half to double the default. Test added (five brands that ran small, then a sixth is still found). |
| 3 | **"M is a bit tight on me" landed exactly between two sizes** (found by an API test) | The tie went to the smaller size, so a shopper who said "tight" got the same or a smaller size | Moves three-quarters of a size, not half |
| 4 | **Translator tags overflowed the answer card on phones** (found in the phone screenshot) | The size tags poked out past the card | Smaller tags on phones; long brand names wrap to 2 lines |

## Tests

- **API (pytest): 33 new Phase 14 tests**, covering:
  - return reasons;
  - brands that ran small don't hide another; "usual" stays plausible;
  - the model finding a shift and leaving true charts alone;
  - small samples and big jumps refused; no flapping;
  - a brand that runs small: a borderline shopper gets the bigger size and the note, then nothing once the brand turns it off (for the product or altogether);
  - orders after a change judged against the new advice;
  - CSV reasons; reasons kept on re-send;
  - other brands' products refused;
  - the daily command;
  - the translator (vanity sizing, "a bit tight", standard sizes, unknown sizes refused, opted-out brands hidden, learning from 6 shoppers);
  - the brand list shows only names, categories and size labels;
  - My sizes is private to each shopper and goes with the account.

  The security sweep lists the two new public routes (`/size-translator`, `/size-translator/brands`). **Full suite: 464 passed, 0 failed** (431 after Phase 13).
- **WooCommerce plugin: 61 checks passed** against the live dev site. New: a "Too tight" refund arrives as a "too small" return.
- **Browser (Playwright, real Chrome, desktop and phone), 4/4 passed** (run on its own; within the broader run below, the phone learning test is what found bug #2):
  - **Learning:** 120 sized orders with 30 "too tight" returns (English and Hinglish reasons). *Check now* shows "Fits about 3 cm smaller… Size advice now allows for it." with the scale and the evidence.
    - A borderline shopper gets **M instead of S**, with the note.
    - The brand turns *Allow for it* off: the shopper's page shows S and no note. Then it's turned back on.
    - 0 px sideways scroll, no console errors.
  - **Size Translator:** a visitor who isn't signed in, on a roomy brand's kurta, enters "M at Akka". The answer is **S**; with "a bit tight", **M**.
    - A signed-in shopper saves M at Akka in My sizes, translates to the roomy brand, and uses the saved size on a product page, then removes it.

- **Older browser tests touching changed pages** (product page and widget pop-up, Results tab, Studio, Tailor Desk: Phases 2, 8, 9 and 13 plus accounts), desktop and phone, trace recording off: **64 passed, 2 skipped by design**. The one failure in that run was Phase 14's own, bug #2 above, now fixed.

Screenshots: `web/test-results/phase14-learning-desktop.png`, `phase14-translator-desktop.png`, `phase14-translation-mobile.png`.

## Licences

No new packages or repositories.

## Decisions to confirm

1. **Learning is on for every brand by default**, with a switch to turn it off. Advice only changes with strong evidence, and the brand sees every change. Say if you'd rather brands opt in.
2. **Brands are listed in other brands' Size Translator by default** ("Brand you know: Akka Kurtas"). Only the name, garment kinds and size labels are shown, and each brand can opt out. Some brands may not want their name on a competitor's product page; the alternative is opt-in, which makes the Translator weaker at the start.
3. **Shoppers see the note** "Shoppers say this runs about 2 cm small". It's honest and builds trust, but it says something about the brand's garment. A brand can turn it off per product, which also stops the adjustment.
4. **At most 4 cm.** A garment more than 4 cm off its chart probably has a wrong chart. A later step could tell the brand to re-measure.
5. **Shopify brands won't see learning yet,** because the order export has no return reasons. They'd need to send returns through the API, or use the automatic Shopify app idea from the Phase 14 options.

## What's left for you

- Change the daily Render Cron Job command to `python manage.py results send && python manage.py fit learn` (go-live 5e).
- Tell API brands to send a reason with each return; WooCommerce brands need do nothing.
- Watch the first real brands' *Size advice that learns* panels for the first couple of months, since the accuracy figures above come from a simulation.
