# Phase 12 · Win brands: report

Brands can now find FitVerse, try it, ask for a demo and sign themselves up without talking to anyone. Once in, a checklist walks them to their first real size check. Every brand also gets an invite link: the brand it brings in gets a longer trial, and the inviter gets a free month when that brand pays.

No new packages or repositories.

## What was built

| Feature | What it does |
|---|---|
| **For brands page** (`/for-brands`) | A 3D hero showing the widget on a product page, then the three steps to start. Further down:<br>**Try it as a shopper:** move the chest, waist and hip sliders and the suggested size changes live. It uses the real size engine on a sample kurta chart.<br>**Feature tiles and pricing:** prices are read live from the admin console, so they're never out of date.<br>**FAQ.**<br>**Book a demo.**<br>The menu now has a *For brands* link, and the home page's brand section points here. |
| **Book a demo** | Name, shop, work email, plus optional mobile, city, website, catalogue size, where they sell and a message. Each request is saved for staff and, if `SALES_EMAIL` is set, emailed to sales.<br>A hidden "bot trap" field catches form-filling bots. They get the same thank-you answer, so they can't learn to avoid it, but nothing is saved.<br>Limits: 5 requests an hour per visitor address, and 3 a day per email. Only successful bookings count toward the email limit, so typing mistakes don't use it up. |
| **Sign up as a brand** | *Start free* goes to a brand version of sign-up. That leads straight into the Brand Hub to name the shop, and the trial starts. |
| **Set-up checklist** (Brand Hub) | A progress ring and six steps, each worked out from real data rather than ticked by hand:<br>1. Add a product.<br>2. Every product has a size chart.<br>3. First size check.<br>4. A QR Trial Tag scanned or a website key made.<br>5. Billing details added.<br>6. A plan chosen.<br>Each step opens the right tab. The list can be hidden and brought back, and it updates as the brand works. |
| **Invite a brand** (Plan & billing) | An invite link with copy and WhatsApp share buttons, the brands that joined through it (and whether they pay), and the rewards earned. |
| **Invited brands** | Arriving on `/for-brands?ref=CODE` shows "*Shop* invited you: 30 days free". The code is carried through sign-up, and the new brand gets **30 days** of Growth instead of 14.<br>A brand can't invite itself, or another brand owned by the same person. A paused brand's link stops working. A wrong code just gives the normal trial, with no error. |
| **Reward** | Given once, when the invited brand's **first real payment** goes through. Setting up a card during the trial doesn't count.<br>**Inviter not paying** (trial, free, free time or cancelling): Growth free for 30 more days, added automatically. It starts after any free or already-paid time, so no day is lost.<br>**Inviter paying:** Razorpay keeps charging, so the reward is **one month refunded** (see Decisions below).<br>At most 12 rewards a year. The inviter gets a thank-you email either way. |
| **Admin console** | A new *Demos & referrals* tab:<br>**Demo requests:** newest first, with contact details, mark *contacted / won / lost*, and a note.<br>**Rewards:** refunds owed, each with *Mark refunded* behind a confirmation.<br>The health page gains *Winning brands* tiles: new demos, demos in the last 30 days, brands joined by invite, and refunds owed. A brand's panel shows who invited it and whom it brought in.<br>Every action is in the audit log. |
| **Old demo requests deleted** | As the Privacy Policy now says: 12 months after a request is closed, or 18 months after it was made if never closed. This runs whenever a request arrives or staff open the list. |

## Accuracy and precision (measured)

Figures come from `api/eval_phase12.py` (test database only; output saved in [eval-phase12.json](eval-phase12.json)) and the test suites.

| What | Test | Result |
|---|---|---|
| Bot trap | 400 demo requests: 300 people with varied Indian names, shops and phone formats, and 100 bots filling every field | **Precision 1.00, recall 1.00**: 100/100 bots dropped, 0/300 people dropped. Bots got the same answer. |
| Demo form checks | 15 valid inputs (`+91` and landline phones, `D'Souza`, `R&R`, a 600-character message) and 14 invalid (bad emails, letters in phone, 1-letter name, 601 characters, missing email) | **29/29 correct** (15 accepted, 14 refused) |
| Demo limits | 8 from one address; 5 from one email; 10 visitors sending a blank email | 5 allowed, then refused; 3 allowed, then refused; **blank emails never locked anyone out**, and the next real visitor got through |
| Invite codes | 200,000 generated | **0 duplicates** (0.02 expected by chance)<br>**0** containing easily confused characters (0/O, 1/I/L)<br>31-character alphabet, 39.6 bits<br>Character spread is even (χ² 41 on 30 df, within normal range)<br>A guess hits a real code 1 time in 85 million, even with 10,000 brands |
| Rewards | 18 journeys: 3 for each inviter state (trial, free, free time, cancelling, active, payment failed), each invited brand paying twice | **18/18 correct**: right kind (free time or refund), right end date, **exactly one reward after two payments**, 18 thank-you emails |
| | Same-owner invite, a brand that never pays, a wrong code, 5 paying brands against a cap of 3 | refused; no reward; normal 14-day trial; **3** rewards |
| Set-up checklist | 60 brands with random progress (none, some or all products sized, size checks, QR scans or keys, billing details, paid or trial plans): 360 steps against the known truth | **360/360 correct**, precision 1.00, recall 1.00, 60/60 brands exactly right |

## Bugs found by testing, all fixed

| # | Problem | Effect if launched | Fix |
|---|---|---|---|
| 1 | The per-email demo limit counted requests with a **blank email** under one shared key | After 3 empty submissions by anyone, anywhere, every visitor who pressed *Book my demo* with a field missing got "Too many attempts" for a day | Only successful bookings count toward the email limit. Blank emails are keyed by visitor. A test proves 10 visitors can't block an 11th. |
| 2 | The billing details form took its values once, from a possibly stale copy | Details saved in another tab, or by the checklist, showed as empty, and saving again could overwrite them | The form reloads whenever the saved details change |
| 3 | A referrer who was cancelling but had already paid to the end of the month got free time starting **today** | Part of the free month overlapped time they had already paid for | Free time starts after any paid, free or trial time |
| 4 | The checklist didn't update after work in another tab of the Brand Hub | A brand would see "0/6" after adding its first product | It refreshes when the tab changes |
| 5 | The new database migration had unnamed constraints and a rollback order MySQL refuses | Rolling back a deploy would stop halfway | Named constraints; foreign key dropped before its index. Up, down and up again run cleanly, with no drift. |
| 6 | The privacy promise to delete demo requests had nothing that did it | A broken promise in the Privacy Policy | Old requests are deleted automatically, with a test |

## Tests

- **API (pytest): 409 passed**, 0 failed (was 391 after Phase 11). This includes 18 new Phase 12 tests:
  - public plans;
  - demo saving, emailing, checks, bot trap and limits (including the blank-email bug);
  - the 30-day invite trial and paused codes;
  - free time and refund rewards, one per brand, and the yearly cap;
  - self-invites refused;
  - checklist progress;
  - staff demo and reward handling, staff-only access, and old demo requests deleted.

  The security sweep lists the three new public routes (`/plans`, `/demo-requests`, `/referrals/<code>`); every new admin route answers 404 to non-staff.
- **Browser (Playwright, real Chrome, desktop and phone):** Phase 12's tests pass on both, and twice in a row:
  - **For brands page:** invite banner, live demo (bigger measurements move the size up), prices, FAQ, form checks, then thanks. 0 px sideways scroll on phones.
  - **Invite journey:** an invite link leads through brand sign-up to the 30-day trial. The checklist ticks as products and billing are added, can be hidden and shown, and the billing form shows the saved details. The brand pays, and the inviter sees it as *Paying* with *Growth added to your plan*.
  - **Staff:** a demo marked *contacted* with a note; a refund owed, then *Mark refunded*; both in the audit log.
- **Full browser regression** (every phase, desktop, phone and live camera): it ran in 60 minutes with **170 passed, 9 skipped** (phone-only or desktop-only by design) and **2 failed**:
  - **Phase 8, tailor booking privacy:** passed twice when run on its own.
  - **Phase 9, Shopify Fit ID:** run on its own it failed once, waiting for the sign-in pop-up to close, then passed.

  Neither touches Phase 12 code. Both are timing flakes in long runs, like those noted in Phase 11; making these older tests sturdier is worth a small clean-up.

Screenshots: `web/test-results/phase12-for-brands-desktop.png`, `phase12-for-brands-mobile.png`, `phase12-brand-hub.png`, `phase12-admin-demos.png`.

## Licences

No new packages or repositories. The page uses what was already there (React, Motion, Tailwind, lucide icons, TanStack Query, Flask-Limiter, Pydantic).

## Decisions to confirm

1. **A paying inviter's free month is a refund staff make by hand.** Razorpay subscriptions can't skip a month or carry a credit, so the console lists "One month to refund". Staff refund the brand's last payment in Razorpay and press *Mark refunded*. The alternative is to pause the brand's subscription for a month through Razorpay's API, which is fiddlier and easy to get wrong. At 12 a year per brand at most, by hand seems right to start. Say if you'd rather automate it.
2. **Rewards need a real payment**, not a sign-up. This stops people from inventing fake shops to earn free months.
3. **30 days for invited brands and 30 days of reward** are settings (`REFERRED_TRIAL_DAYS`, `REFERRAL_REWARD_DAYS`) and can be changed without code.
4. **Demo requests are deleted 12 months after closing** (18 months if never closed). The Privacy Policy draft says so, along with a line on invite data. Your lawyer should confirm both.

## What's left for you

- Set `SALES_EMAIL` (and email sending) in Render if you want demo requests by email: [go-live.md](go-live.md) section 5c.
- Decide who answers demo requests within one working day; the page promises it.
- Check *Demos & referrals → Rewards* weekly for refunds owed.
