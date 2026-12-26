# Phase 9 · Fit ID Everywhere: report

Date: 2026-12-05

## Features, end to end
| Feature | What works |
|---|---|
| **Fit ID consent** (`/fitid/authorize`) | A shop asks: "Allow Loom House to see your size?" The page says exactly what the shop gets, and what it never gets ("Not your measurements"). The shopper taps **Allow** or **Not now**. If they aren't signed in, they sign in on the way and come back to the same request. Saying yes once is remembered, so later visits don't ask again. Built on OAuth 2.0 with PKCE (Authlib) |
| **Sizes on every product** | After one yes, the shop's "Find my size" buttons show **Your size: M** on every product, with no pop-up. The shop receives only sizes for **its own** products, never the measurements (unless the shopper also allowed "measurements", and the brand was allowed to ask). Each shop gets a different ID for the same shopper, so shops can't match customers with each other |
| **My Fit ID** (`/studio/fit-id`) | The shopper's Fit ID card, the shops that can see their size, and **Who saw my data**: every read, with the products and the time. **Take back access** cuts a shop off at once, even with saved tokens |
| **Brand Hub → Fit ID & plugins** | Brands create **connections**: *website* (the widget, Shopify) or *server* (WooCommerce, their own backend; it gets a secret shown once). They choose what they may ask for, see how many shoppers are connected, and can switch a connection off. Copy-ready widget code with `data-fitid`, and both plugin downloads |
| **WooCommerce plugin** (`fitverse-woocommerce.zip`, GPL-2.0-or-later) | Settings → FitVerse: address, publishable key, Fit ID connection and secret. Adds **Find my size** to every product with a SKU. A signed-in customer clicks **See my size on every product**, says yes on FitVerse, and comes back to the same product with **Your size: M** shown by the shop's server. It can also show under each product in shop pages, with one call per page. **My Account** shows the connection with **Disconnect**. Tokens are kept on the shop's server, **encrypted** (AES-256-GCM with a key from the site's salts), never in the browser. Deleting a customer or uninstalling removes everything |
| **Shopify theme app extension** (`fitverse-shopify.zip`) | **App embed** (loads the widget once, with the key and optional Fit ID) and a **Find my size** block for product pages, with button text, colours, roundness and matching by SKU or handle, all set in the theme editor |
| **Installable app** | Manifest, icons (including a maskable one), and a service worker. Installs from Chrome on Android and desktop and opens at My Studio, with shortcuts to My Measurements and My Fit ID. **My Measurements opens with no connection.** The camera models are cached after the first scan. The offline copy of your measurements is **deleted when you sign out or delete your account**. Shops' pages, the widget and the API are never answered by the app shell |
| **India Size Report** (`/size-report`) | How the bodies of people who opted in spread across XS–3XL, for women's and men's sizes, All India and by region, as bars with values, a hover tooltip and a **table view**. Groups of about 200+ also show the typical height, chest, waist and hips. **Opt-in only**, from My Fit ID (region, women's or men's sizes, age band optional); leave any time |
| **Where your size charts miss** (Brand Hub → Insights) | For each product: the share of people in the report who get a good fit in some size, and how many are bigger than the biggest size or smaller than the smallest |

**Packages added: only the ones you approved.** vite-plugin-pwa 2.0.0 and workbox-window 7.4.1 (MIT), Authlib 1.9.11 (BSD-3-Clause), and Shopify CLI 5.2.1 (MIT; used through `npx` to check the extension, nothing from it ships). Capacitor is approved but not added: it needs Android Studio (see Limits). Test-only tool: the official `php:8.3-cli` Docker image runs the plugin's checks; it isn't part of anything shipped.

## Privacy, checked
| Rule | How it's checked | Result |
|---|---|---|
| A shop gets only what the shopper allowed, and only for the brand's own products. A size-only token never returns measurements | API tests, attack battery, browser test (reads the shop's storage) | passes |
| Taking access back cuts the shop off at once, even with saved tokens. The widget then forgets them | API, browser (desktop and phone), WooCommerce checks | passes |
| A shop disconnecting ends the shopper's yes, so My Fit ID shows it as disconnected and connecting again asks again | API test and WooCommerce checks (**fixed in this phase**, see below) | passes |
| Shops can't link one shopper across shops (a different ID per shop) | API test, attack battery | passes |
| **Size Report:** only people who opted in are counted; leaving removes them from the next report | API tests, browser test | passes |
| **Size Report:** no one can be picked out: every figure is noisy (differential privacy), groups are shown only when their noisy head count reaches about 50, and the noise is fixed for the month, so asking again can't average it away | `eval_phase9.py` part B, API tests | passes (numbers below) |
| **Brand chart report:** a brand can't average its way to one person (fixed monthly budget, see below) | `eval_phase9.py` B2, API test | passes |
| The offline copy of measurements on the phone is deleted on sign-out | browser test on the production build | passes |

## Accuracy and precision

### India Size Report (`eval_phase9.py`, part A), a simulation
Simulated groups (so the truth is known) of 50 to 5,000 people, 300 monthly releases each, through the real report code.

| People in the group | Shown | Share of each size: error, mean / 95th % | Most common size right | Typical measurement: error, mean / 95th % | Head count error |
|---|---|---|---|---|---|
| 50 | 59 % of months (on purpose: see below) | 1.6 / 4.9 points | 86 % | not shown | 1.8 people |
| 100 | 100 % | 0.9 / 2.8 points | 90 % | not shown | 1.3 |
| 200 | 100 % | 0.5 / 1.4 points | 91 % | **0.7 / 1.7 cm** | 1.3 |
| 500 | 100 % | 0.2 / 0.6 points | 98 % | 0.3 / 0.8 cm | 1.1 |
| 1,000 | 100 % | 0.1 / 0.3 points | 99 % | 0.2 / 0.6 cm | 1.7 |
| 5,000 | 100 % | 0.03 / 0.08 points | 100 % | 0.1 / 0.3 cm | 1.6 |

- A group right at 50 people shows in some months and not others. That's intended: whether a group shows is decided on the noisy count, so a group appearing doesn't reveal that one more person joined.
- "Most common size right" misses only when two sizes are nearly tied (for example S at 29 % and M at 28 %).
- Typical measurements are shown only from about 200 people, where they are within 1 cm on average.

### Privacy attacks (`eval_phase9.py`, part B)
| Attack | Before | Now | Best possible (theory) |
|---|---|---|---|
| **Single out one person from the public report.** The attacker knows everyone in a group of 60 except whether one more person (the only 3XL) joined. 2,000 monthly releases | 100 % without noise | **68.8 %** right (a coin toss is 50 %) | 73.1 % (ε = 1) |
| **A brand averages its chart report.** It makes charts that only the target fits and averages the noisy answers | **100 % right: a real hole**, found while writing this evaluation | **54.4 %** right | 88.1 % (ε = 2) |

**Fixed in this phase (found by this evaluation):**
- **The brand chart report could be averaged away.** Each product had fresh noise, so a brand with 200 products, or one that deleted and re-added them, could find out whether one person was in the report. Now:
  - each brand has a **monthly budget of 20 distinct size charts**, kept in the database (`size_report_charts`), so deleting and re-adding products doesn't reset it;
  - products with the same chart share one answer;
  - the noise is 10× larger;
  - a brand report needs about 200 people.

  The whole brand report now costs any one person at most ε = 2 per brand per month.
- **Whether a group was shown depended on the true head count.** It is now decided on the noisy count, and the head count shown is taken from the noisy size counts, so it costs no extra privacy.

**Privacy budget, stated plainly.**
- A person is in two public groups (their region, and All India). Each group releases one size histogram and four measurement histograms with ε = 1 each, so one monthly report costs at most **ε = 10 per person**, plus at most **ε = 2 per brand** that runs the chart report.
- Over 12 months the costs add up.
- This is a strong guarantee for the sizes (each one is ε = 1). It is a modest guarantee for the whole yearly series; that is normal for published statistics, but worth knowing.

### Fit ID attack battery (`eval_phase9.py`, part C): 16 of 16 refused
Run against the real endpoints. Each of these is refused:
- **Codes:** a code used twice; a code with the wrong verifier; another store redeeming this store's code; an expired code.
- **The consent request:** asking without PKCE; PKCE "plain"; an unregistered return address; asking for measurements the store wasn't allowed.
- **What a token can read:** a size-only token reading measurements; reading another brand's products.
- **Linking shoppers:** two stores linking the same shopper.
- **Stolen or withdrawn access:** a stolen refresh token used after the real one (this cuts all tokens); a token used after the shopper took access back; tokens of a connection the brand switched off.
- **Server stores:** a server store without its secret, or with a wrong secret.

### Plugins
| Check | Result |
|---|---|
| **WooCommerce plugin against the live dev site** (`plugins/woocommerce/tests/run.php`). Real PHP 8.3 and real OAuth calls; WordPress's own functions are small stand-ins | **46 of 46 pass**. Covers: PKCE (RFC 7636 example), settings (secret encrypted, blank keeps it, http refused except on localhost); the product page before connecting, signed out and signed in; connect → FitVerse consent → callback → back on the same product; tokens encrypted and the one-time verifier deleted; **Your size** on the product page and in shop lists (one call for 3 products, nothing for another brand's SKU); automatic refresh when the hour runs out, and a reused refresh token cutting the connection; the shopper taking access back on FitVerse; Disconnect in My Account (revoked on FitVerse); "Not now"; a forged state; replaying the callback; another customer using someone's code; a wrong secret; a return address on another site; deleting a customer; uninstall |
| **Shopify extension**, Shopify Theme Check (CLI 5.2.1, theme-app-extension rules) | **0 offences** in 4 files |
| **Shopify extension in a browser.** The page the two blocks render, on a stand-in shop on another origin, with Fit ID | passes on desktop and phone: Allow → **Your size** on the button |

### Tests
| Suite | Result |
|---|---|
| API (pytest) | **317 passed** (26 new for Phase 9: 17 Fit ID, 9 Size Report) |
| Phase 9 browser tests (`phase9.spec.ts`, `phase9-app.spec.ts`) | **18 passed** (desktop and phone): Fit ID on another-origin shop → sizes on every product → token but no measurements in the shop's storage → reload without asking → access log → brand count → take back; consent with sign-in on the way, "Not now", a broken request; the Size Report page (bars, tooltip, table, medians only for big groups); opting in and out; chart gaps in Brand Hub and the "not enough people" state; both plugin downloads are real zips; the Shopify blocks with Fit ID; installable app (manifest, icons, service worker) and **My Measurements offline**, then sign-out deleting the offline copy |
| Full browser regression (Phases 0–9) | **147 passed**, 6 skipped by design, **5 failed** (23-minute run). Four were the Phase 9 Size Report tests, whose wording and budget rules I changed while the run was going (the privacy fixes above). The fifth was the first sign-up test, which timed out while the dev server was still warming up. After the fixes, a re-run of the accounts and Phase 9 tests passed **48 of 48** (desktop and phone). TypeScript is clean |

**Also fixed while testing:**
- **Brand Hub's Fit ID tab on a phone.** The code snippet made the page wider than the screen, and the field labels sat on top of the example text. Both are fixed; a check of every Brand Hub tab and every Phase 9 page at phone width finds no sideways scrolling.
- **The app icon's rings were too thick** at large sizes; redrawn to match the favicon.
- **"About 230 people" in All India next to 240 in the South** looked wrong. Head counts now round to the nearest 10 instead of down.

## Limits, honestly
- **Shopify needs your Partner account to publish.** The extension is built and checked, but `shopify app config link` and `shopify app deploy` must be run from your own Shopify Partner account. It hasn't been run inside a real Shopify store: the browser test uses the HTML the blocks render.
- **WooCommerce hasn't been run inside a real WordPress.** The plugin's own code runs for real against the live FitVerse site, but WordPress and WooCommerce functions are stand-ins. A full WordPress + WooCommerce run in Docker is the next step if you want it (both GPL, test only).
- **Website (widget) connections keep the token in the shop's browser storage** (localStorage on the shop's site). It can only read sizes for that brand's products, lasts an hour, and the shopper can take it back. A script injected into the shop's site could read it, which is why WooCommerce uses the server flow.
- **Android app (Capacitor):** approved but not added, because it needs Android Studio on this machine. The installable app already works on Android through Chrome.
- **The installable app's offline mode covers My Measurements** (and the app shell). The Trial Room, AI try-on and other pages need a connection.
- **The tests turn off one Chrome check.** Chrome's Local Network Access check blocks another site from loading `127.0.0.1`, so the browser tests use a launch flag. A real shop loads FitVerse from a public address, where this doesn't apply.
- **Set `WEB_ORIGIN` in production** to FitVerse's public https address. The consent page's return address (`/fitid/done`) is built from it.
- **Brands could pool budgets.** Several brand accounts acting together each get their own monthly budget. Signing up a brand is rate-limited, but there's no brand verification in v1.
- **The report shows the dev seed** until real people opt in. `seed_size_report.py` adds 300 synthetic people (emails `@seed.fitverse.test`); `--clear` removes them, and it must never run in production.
