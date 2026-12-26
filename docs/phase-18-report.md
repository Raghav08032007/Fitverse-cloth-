# Phase 18 · Wording review mode: report

People who speak Tamil, Hindi, Telugu, Kannada, Malayalam or English well can now **improve FitVerse's wording from inside the app**. A reviewer turns on review mode, taps any text, and suggests better wording with a note. Staff approve it, edit it first, or say why it wasn't used. **Approved wording replaces the built-in text for everyone with no new release**, and staff can undo it at any time.

No new packages or repositories.

## What was built

| Feature | What it does |
|---|---|
| **Reviewers** | Any FitVerse account can be made a reviewer for one or more languages. Staff do this in **Admin → Wording → Reviewers**, or on the server with `python manage.py reviewer grant someone@example.com --lang ta,hi` (`revoke` and `list` too). Both are in the audit log. Shoppers who aren't reviewers never see the review tools. |
| **Review mode** (reviewers only, all 6 languages) | A raised button at the bottom left turns it on and off. The tools offer two modes:<ul><li>**Tap text:** tapping anything (headings, buttons, pills, labels, hints, placeholders) opens that line instead of doing what the button does.</li><li>**Use the app:** the app works as normal, so you can get to any screen.</li></ul>A hover outline shows what will open. Review mode is remembered between visits. |
| **Text on this page** | A searchable list of every line on the screen, including text you can't tap: screen-reader hints, the page title, placeholders. |
| **The suggestion sheet** | It shows:<ul><li>the English;</li><li>the wording now;</li><li>a box for your wording and a note box.</li></ul>Live checks run as you type: every `{blank}` kept, the bold marks kept, not empty, not too long, not the same as now. Sending is blocked until they pass, with the reason in your language. A new suggestion for the same line replaces your earlier one that's still waiting. |
| **See my suggestions on the page** | A switch that shows your own waiting suggestions in place, so you can judge them where they're used. Only you see them. |
| **My suggestions** | Each suggestion shows whether it is waiting, approved, approved with changes or not used. When it wasn't used, it shows staff's reason. You can withdraw a waiting one. |
| **Language guard** | If the app is in a language you don't review, the tools offer to switch to one you do. The server refuses suggestions in other languages too. |
| **Admin → Wording** (staff, English) | <ul><li>**Waiting:** suggestions per language, with counts. Each card shows the English, the wording now, the suggestion (editable), the note, the reviewer and the page. Staff **Approve**, **Approve with my edit** or **Don't use** with a reason. Edits are checked by the same rules.</li><li>**Approved** and **Not used** lists.</li><li>**Live wording:** everything that currently replaces built-in text, with **Undo** to go back to the built-in wording.</li><li>**Reviewers:** add, change or remove reviewers and their languages.</li></ul>Every decision is in the audit log. |
| **How approved wording reaches people** | <ul><li>The app fetches the live wording for its language on each page load (browsers keep it for up to a minute) and every 10 minutes in an open tab.</li><li>It is kept on the device, so it works offline.</li><li>No release or code change is needed.</li></ul> |
| **Old approvals detach themselves** | Each line is identified by its key and its English text. If a developer rewrites the English, approved wording for the old English stops applying, so an outdated translation never sits under new meaning. |

### How tapping works (for developers)

Only in review mode, each translated line carries a few invisible characters (U+2061–U+2064) that number it. Tapping finds the character under the finger and reads the number. Characters Indic scripts need (ZWJ/ZWNJ) are never used. Shoppers and reviewers with review mode off get plain text. The review tools' own words are never numbered.

## Accuracy and precision (measured)

From `api/eval_phase18.py` → [docs/eval-phase18.json](eval-phase18.json), and the browser tests in `web/e2e/phase18.spec.ts`.

### 1. Every line has one id, and web and server agree

| | Result |
|---|---|
| Word lists read from the app | 25 |
| English lines (non-empty) | 711 (63 with `{blanks}`, 16 with bold marks) |
| Web id = server id | **711 / 711 (100%)** |
| Different lines sharing an id | **0** |

### 2. The wording checks: catching mistakes without false alarms

**False alarms** were measured by checking the app's own 3,555 real translations (711 lines × 5 languages) as if they were suggestions.

| | Result |
|---|---|
| False alarms with the plain English rule | 4 of 3,555 (0.11%) |
| False alarms as actually used | **0** |

All 4 are the menu's "{name}'s studio", which is deliberately translated as "My studio" in Tamil, Telugu, Kannada and Malayalam. The check also accepts the blanks of the built-in translation, so a reviewer can keep those choices.

**Broken suggestions** were made from real lines, **8,514 in all**.

| Kind of mistake | Tried | Caught (web) | Caught (server) |
|---|---|---|---|
| A `{blank}` added | 3,360 | 100% | 100% |
| A bold mark added | 3,280 | 100% | 100% |
| A `{blank}` left out | 291 | 100% | 100% |
| A `{blank}` translated ("{size}" → "{அளவு}") | 291 | 100% | 100% |
| A `{blank}` doubled | 291 | 100% | 100% |
| A `{blank}` misspelt | 291 | 100% | 100% |
| A bold mark left out | 80 | 100% | 100% |
| A bold mark changed | 80 | 100% | 100% |
| Bold marks turned round (closed before opened) | 80 | 100% | 100% |
| **Web and server disagreeing** | | **0** | |

Moving a bold phrase to another place in the sentence is allowed: Tamil and Hindi often reorder phrases.

### 3. Tapping opens the right line

Every visible line was tapped at the middle of its text in a real browser, on 7 pages (Studio, My sizes, Measurements, Settings, Fit ID, Tailors, Trends) in Tamil, Malayalam and English.

| | Desktop (1440 px) | Phone (390 px) |
|---|---|---|
| Lines tapped | 1,159 | 620 |
| Right line opened | **1,159 (100%)** | **620 (100%)** |

**"Text on this page" covered all lines on the screen: 2,068 of 2,068.** That includes the screen-reader text that can't be tapped.

The first run scored 99.5%. The 6 misses were a screen-reader-only hint, which nobody can tap and which the list does show, so the test now leaves out invisible text.

### 4. End to end in a browser (desktop and phone)

- **Reviewer:**
  - turn review mode on, and check headings still read normally (the marks are invisible);
  - tap a heading: sending is blocked until the wording differs from now; suggest and send;
  - find a line with blanks in "Text on this page";
  - try wording that drops `{date}` (blocked, with the reason in Tamil); fix it and send;
  - preview both in place;
  - check My suggestions shows both waiting;
  - tap the "Everyone" pill: the editor opens and the page doesn't change;
  - check "Use the app" makes the pill work again;
  - check review mode is still on after a reload;
  - check the language guard offers Tamil when the app is in English;
  - no console errors.

  Withdrawing a suggestion is covered by the API tests, not the browser test.
- **Staff:**
  - tap and suggest twice as a reviewer;
  - in Admin → Wording, check that an edit adding a blank is refused;
  - **approve with an edit**;
  - **a visitor who isn't a reviewer sees the new wording**, other languages unchanged, and no review tools;
  - reject the other suggestion with a reason;
  - check the reviewer sees "approved" and "not used" with the reason;
  - **undo**, and check the visitor gets the built-in wording back;
  - make the visitor a Malayalam reviewer from the console, and check review mode appears for them.
- **New phone check:** 10 shopper pages × 6 languages at 360 px, the narrowest common phone. **No page is wider than the screen.**

## Bugs found and fixed

1. **Fit ID page wider than a phone in Malayalam.** The heading's single long word ("ചെയ്യുന്നിടത്തെല്ലാം") couldn't wrap at 48 px, which stretched the page to 548 px. The phone then zoomed out and buttons ended up under other content. Fixed:
   - the heading is smaller on phones;
   - every heading on the site now breaks an overlong word instead of overflowing.

   The new 360 px check above guards against this.
2. **Two hold-to-confirm buttons shared one hint id** (`hold-hint`), so screen readers could read the wrong hint. Each button now has its own.
3. **The review tools' own words were numbered for review**, so the tools themselves could be tapped as text. They are now left out.
4. **The checks first required bold phrases in the English order.** That would have wrongly blocked natural Tamil and Hindi word order; they now require the same marks, properly paired, in any order.
5. **"{name}'s studio" false alarms.** Fixed by also accepting the built-in translation's blanks (above).
6. **A reviewer could have dropped a blank** by leaning on their own earlier suggestion. The server now uses only the built-in text for that allowance. A unit test caught this.
7. **The language pills on the staff reviewer form had no keyboard focus ring.** Added.
8. **The eval printed its results but didn't save them.** It now writes `docs/eval-phase18.json`, and tap results are kept in `web/eval-results/`, which Playwright doesn't clear.

## Tests

- **API:** about 30 new tests in `tests/test_wording.py`. They cover:
  - the rules and the ids;
  - messages in Tamil;
  - only the page path is stored;
  - a new suggestion replaces the reviewer's waiting one;
  - approve / edit / reject / undo, with the audit log;
  - reviewers set in the console and by command;
  - non-staff get 404;
  - deleting an account keeps the suggestion but removes the person.

  The public wording route was added to the security test's reviewed list. **Full API suite: 645 passed** (615 after Phase 17).
- **Browser:** `e2e/phase18.spec.ts`, 4 tests (the staff test runs on desktop, the phone-width test on phones). All pass on desktop and phone.
- **Full browser regression:** 194 passed, 15 skipped, 4 failed. The failures were:
  - Phase 6 hair & makeup;
  - Phase 7 Design Studio, desktop and phone;
  - Phase 8 tailor booking.

  The full API suite was running at the same time. Rerun alone, all 4 pass (6 of 6 runs across desktop and phone), so they were timing failures under load, not Phase 18 changes.

## Limits (be aware)

- **Sentences the server writes aren't reviewable here.** That includes fit sentences, emails and some error messages. They come from the API's own translations (`api/fitverse_api/i18n.py` and `lang_*.py`) and still need a code change.
- **Admin and Brand Hub are English only,** so they have nothing to review.
- **Approval trusts the built-in translation the reviewer's app sent** for the "kept the translator's blanks" allowance. A tampered request could use that to drop a blank, but only staff can approve, and staff see the result first.
- **Rewriting an English line detaches its approved wording** (by design, above). The Live list still shows the old approval; undo it to tidy up.
- **Numbers, dates and brand names** come from formatting code, not word lists, so they can't be reviewed.

## What's left for you

1. **Name reviewers.** For each language, someone fluent:
   - Admin → Wording → Reviewers, or
   - `python manage.py reviewer grant email --lang ta`.
2. **Check Admin → Wording now and then.** Waiting counts show per language.
3. The database change (two new tables, one new account column) applies with the usual `flask db upgrade` at deploy.
