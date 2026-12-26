# Phase 11 · Run the business: report

FitVerse can now earn money from brands and be run day to day:
- Brands get a 14-day Growth trial, then pay monthly through Razorpay.
- Each payment produces a GST invoice that is emailed and can be printed.
- Plans decide which Brand Hub tools a brand can use.
- FitVerse staff have an admin console. It shows no shopper data, and every action is written to an audit log.

Live payments need Razorpay KYC, and your CA should confirm the GST settings first. Both steps are in [go-live.md](go-live.md), section 5b.

## What was built

| Feature | What it does |
|---|---|
| **Plans** | **Free:** 100 size checks a month.<br>**Starter:** ₹1,999 a month, 2,000 checks, website widget and keys, Fit ID.<br>**Growth:** ₹4,999 a month, 10,000 checks, plus insights, Size Report chart checks and plugins.<br>Prices exclude GST. Staff can edit them in the admin console, in whole rupees only. |
| **14-day trial** | Every new brand gets Growth free for 14 days. A brand can add payment during the trial; the first charge happens when the trial ends. |
| **Plan & billing tab** (Brand Hub) | An animated ring shows size checks used this month. It also has 3D tilting plan cards, a billing details form (legal name, GSTIN checked as you type, state, address), the invoice list, and a cancel option. |
| **Razorpay subscriptions** | Uses Razorpay's own secure payment page for cards, UPI AutoPay and net banking. Talks to Razorpay's API directly, with no new package.<br>FitVerse never sees card details, and no Razorpay script runs on the site, so the Content-Security-Policy is unchanged. |
| **Webhooks** | Every message from Razorpay is checked with HMAC-SHA256 against your secret and recorded once by its event id. Razorpay's retries are therefore harmless. |
| **Plan changes, failures, cancelling** | **Upgrade or downgrade:** takes effect at the next billing date.<br>**Failed payment:** the plan keeps working for 3 days while Razorpay retries, with a banner and a status shown.<br>**Cancel:** the plan runs to the end of the paid month; cancelling before any charge stops at once. |
| **GST invoices** | **Numbering:** `FV/26-27/00001`, with no gaps and no repeats, a new series each financial year (April to March, Indian time).<br>**Tax:** CGST+SGST for buyers in FitVerse's state, IGST for other states. Totals are worked out in paise, so they always add up.<br>**Contents:** seller and buyer details are copied onto each invoice, so later edits never change an issued one. Amount in words uses lakh and crore.<br>**Delivery:** emailed after each payment. The page prints cleanly or saves as a PDF, without the site's menus.<br>**No GSTIN set:** no GST is charged and the title is "Invoice". |
| **Limits** | Limits are soft: above the monthly limit, product pages and the widget keep working, so shoppers never see a broken page. The brand gets a banner and one email per month. |
| **Plan gates** | Making new keys, Fit ID connections, insights and chart reports depend on the plan. A locked tool shows "comes with the Starter/Growth plan" and a button to see plans. Keys and connections made earlier keep working. |
| **Paused brands** | Staff can pause a brand, giving a reason. Its product pages, widget and Fit ID stop until it is unpaused. The brand sees the reason. |
| **Account deletion** | A brand owner deleting their account first stops the Razorpay subscription. If Razorpay can't be reached, nothing is deleted and the owner is asked to try again. Invoices are kept and unlinked from the account, as tax law requires. |
| **Admin console** (`/admin`) | **Health & numbers:** recurring revenue, invoiced this month, paying and trial brands, failed payments, sign-ups, size checks, and live photo-job slots.<br>**Brands & billing:** search, extend a trial, give free time (credit), pause or unpause, invoices and Razorpay events.<br>**Plans:** prices, limits and the invoice list.<br>**Moderation:** reported designs, tailors and Creator Shop listings, each with hide and restore.<br>**Support lookup:** account facts only, plus "send password reset" and "sign out everywhere".<br>**Audit log** of everything above. |
| **Who is staff** | Granted only on the server: `python manage.py admin grant EMAIL` (also `revoke` and `list`). Everyone else gets a plain 404 from every admin route, as if the console didn't exist. |
| **Payment simulator** | Without Razorpay keys, development uses a stand-in payment page that sends the same signed webhooks. The server refuses it in production. |
| **Start-up check** | Production refuses to start in any of these cases:<br>• only one of the two Razorpay keys is set<br>• the webhook secret is missing<br>• a test key is used<br>• the GSTIN fails its checksum or doesn't match the state<br>• a GSTIN is set without the registered name and address |

## Accuracy and precision (measured)

All figures come from `api/eval_phase11.py` (test database only) and the test suites.

| What | Test | Result |
|---|---|---|
| GST maths | Every whole-rupee price from ₹1 to ₹1,00,000, same-state and other-state, against an independent Decimal reference (200,000 cases) | **100%** match |
| | Any amount in paise from 1 paisa to ₹2,000 (200,000 cases) | **100%** match |
| | Same total in every state for whole-rupee prices | **100%** (this is why prices are whole rupees) |
| GSTIN check | 20,000 valid GSTINs (random PAN, every state code) | **100%** accepted (recall 1.00) |
| | 20,000 one-character typos | **100%** caught |
| | 19,186 swaps of two neighbouring characters | **100%** caught (precision 1.00) |
| | A real, published GSTIN (27AAPFU0939F1ZV) | accepted |
| Invoice numbers | 10 runs × 16 payments at the same moment, with 28 rolled back | **0 duplicates, 0 gaps, 0 errors** |
| Webhook signatures | 300 real events, 300 with one flipped bit, 300 signed with a guessed secret | **100%** accepted, **100%** rejected, **100%** rejected |
| Webhook replays | 900 deliveries (each event sent 3 times, as Razorpay retries) | **exactly 300 invoices**, and **300/300 add up** (taxable + CGST + SGST + IGST = total) |
| Amount in words | 6 amounts from 1 paisa to ₹1 crore | **6/6** |
| Usage counting | 348 size checks inside the month, 240 noise events (outside the month or not size checks) | **348 counted** (exact) |
| Admin access | 15 admin routes, each tried signed out and as a normal user | **30/30** answered 404 |

## Bugs found by testing, all fixed

| # | Problem | Effect if launched | Fix |
|---|---|---|---|
| 1 | Two "first invoice of the year" payments at the same moment **deadlocked** in MySQL | One of them would fail with a database error, and the brand would get no invoice | The year's counter row is made in its own short transaction. The number is then taken with one locking `UPDATE … LAST_INSERT_ID(last+1)`. Proved with 16 at once × 10 runs. |
| 2 | A brand that set up payment during the trial dropped to Free between the trial ending and Razorpay's first-charge webhook | Its tools would be locked for minutes to hours on its first paid day | Payment set up means the chosen plan continues for the 3-day grace window |
| 3 | Admin actions ("extend trial", "pause") also logged a "viewed brand" entry each time | The audit log would show views that never happened | Actions reply without logging a view |
| 4 | `manage.py` built its own app, which pointed the test suite at the development database | Tests would have read real data (found when a test counted 791 users) | `manage.py` uses the app it is given. Nothing was written to the dev database. |
| 5 | MySQL `SUM` returns a decimal, so "invoiced this month" came out as text (`"199900"`) | The admin tile would show nothing, or the wrong figure | Converted to a whole number |
| 6 | The Alembic downgrade tried to drop indexes that foreign keys still needed, and stopped halfway (MySQL changes to tables can't be rolled back) | Rolling back a deploy would leave a broken database | Tables are dropped whole. Up, down and up again now run cleanly. |
| 7 | *From an earlier phase:* on phones the Brand Hub "Website & keys" tab was 741 px wide on a 412 px screen. The code box stretched its column. | The key-type buttons were covered and couldn't be tapped on a phone | Columns can shrink (`min-w-0`). Every Brand Hub tab was checked: 0 px overflow on mobile. |
| 8 | The Growth card's red button sat on a red card, and the plan status text was squeezed beside the ring on phones | Hard to see and hard to read | Ivory button face on the Growth card; on phones the status text moves below the ring |

## Tests

- **API (pytest):** **391 passed**, 0 failed (was 342 after Phase 10), including:
  - 34 billing tests: GST maths, GSTINs, invoice numbers under load, the paid journey, failures and grace, cancel, plan change, webhook signatures and replays, limits and email, gates, account deletion.
  - 9 admin tests.
  - Production start-up checks.
  - The security sweep: the webhook is the only new public route, and every admin route answers 404 to non-staff.
- **Browser (Playwright, real Chrome, desktop and phone):** the full suite ran in 59 minutes: **164 passed, 7 skipped** (phone-only or desktop-only by design), **4 failed**. The 4 were from earlier phases: Hair & makeup, Bulk Fitting, Fit ID sign-in and Creator Shop on a phone. **Each passed when run again on its own**, so they are timing flakes under a long run, not regressions. Phase 11's own 5 browser tests passed on desktop and phone. Phase 11 covers:
  - trial → billing details (a bad GSTIN is shown) → payment page → card set up → first charge → invoice opens and prints without the site's menus → another person gets "not found" → cancel
  - gated tools showing the plan they need after the trial
  - the admin console: numbers, find a brand, extend the trial, give free time, pause (the product page disappears and the brand sees the reason), unpause, support lookup, sign out everywhere, audit log

Screenshots: `web/test-results/phase11-billing.png`, `phase11-invoice.png`, `phase11-admin-health.png`, `phase11-admin-brand.png`.

## Licences

No new packages or repositories. Razorpay is called with `requests` (already used) and Python's own `hmac`. Invoices are an HTML page printed by the browser, so no PDF library was added.

## Decisions to confirm

1. **"Give credit" is free time on a plan, not money.** Razorpay subscriptions can't carry a money balance, so staff give, for example, "Growth free for 30 days". A refund of a payment already made is done in the Razorpay dashboard.
2. **Invoices are kept 8 years after a brand deletes its account** (GST: 72 months from the annual return's due date; income-tax books: 8 years). The Privacy Policy draft now says this; your lawyer should confirm the period.
3. **SAC code 998315** (hosting and IT infrastructure services) is a sensible default for software as a service, but confirm it with your CA. It is one setting (`SAC_CODE`).
4. **Prices apply to new subscriptions.** Razorpay keeps each subscription's amount, so a price change reaches existing brands only when they change plan.

## What's left for you

- Razorpay: KYC, switch on Subscriptions, live keys, and the webhook (go-live 5b).
- Your CA: GST registration status, SAC code, and the seller details.
- Run `python manage.py admin grant you@your-domain` once after deploying.
- Make a ₹1 test payment with your own card before announcing.
