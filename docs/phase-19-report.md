# Phase 19 · Server sentences reviewers can improve: report

Phase 18 let reviewers improve the app's own text. **Phase 19 adds everything the server writes**: error messages, fit sentences ("Snug at the chest", "A tailor can let out the waist by 2 cm"), the "runs small" note, Body Scan notes, the words that fill those sentences, and the reset-password email. Reviewers tap them on screen like any other text, or find them in a new list. Staff approve them in the same place. **Approved wording reaches shoppers at once, with no release**, and can be undone.

No new packages or repositories.

## What was built

| Feature | What it does |
|---|---|
| **Server sentences catalog** | All 142 lines the server translates for shoppers, each in all 6 languages:<ul><li>93 messages;</li><li>17 fit-sentence parts;</li><li>12 words that fill those parts;</li><li>12 measurement names;</li><li>6 Body Scan notes;</li><li>the reset email's subject and body.</li></ul>Each line is identified the same way as the app's own lines (its key and its English), so approvals share one table, one queue and one undo. |
| **English fit sentences are reviewable too** | They used to be assembled in code. They now come from the same parts as the other five languages, and read exactly as before. |
| **Tap a server sentence** | In review mode the app asks the server to mark its sentences. The server marks them only for reviewers of that language: invisible characters with their own numbering, never mixed up with the app's. An error message, a fit sentence or a scan note on screen opens in the editor when tapped. It also shows in "Text on this page". Switching review mode off fetches plain text again. |
| **Messages & emails** (new button in the review tools) | Every server sentence in your language, by kind: messages, fit sentences, words in fit sentences, measurement names, Body Scan notes, emails. There's a search box. This covers text that rarely or never shows on screen, such as uncommon errors and the reset email. |
| **About this line** | For server lines, the editor explains each blank in plain words: for example, "{at} is where it fits, such as 'at the chest'" or "{link} is the reset link". Emails get a tall box that keeps the line breaks. |
| **Safer checks for server lines** | The server uses its **own** built-in text to decide which blanks may be left out, not what the app sent. A tampered request can't drop a blank such as `{link}`. Lines that aren't the server's are refused. |
| **Approval is instant** | Approving or undoing reloads the server's wording at once in that server process. Other server processes reload within a minute. If approved wording somehow can't be filled in, the built-in sentence is used, so a shopper never sees a broken sentence. |
| **Admin → Wording** | Server suggestions carry a "Server sentence: message / fit sentence / email…" label. Emails show with their line breaks. |

**Never marked:** emails (marks would end up in someone's inbox) and words that fill a blank. A tap on "Snug at the chest" opens the sentence; the word "chest" is in the list.

## Accuracy and precision (measured)

From `api/eval_phase19.py` → [docs/eval-phase19.json](eval-phase19.json), run on the real code and translations.

### 1. Every server line has one id, and web and server agree

| | Result |
|---|---|
| Server lines | 142 (840 line–language pairs) |
| Web id = server id | **142 / 142 (100%)** |
| Different lines sharing an id | **0** |

### 2. Nothing changes until staff approve

Every sentence the old code could produce was compared with the new code:
- fit summaries for every combination of up to 3 zones;
- every one- and two-step tailor fix;
- every "runs small/big/short/long" note;
- every message, and the reset email.

All 6 languages were covered.

| | Result |
|---|---|
| Sentences compared | 2,730 |
| Identical | **2,730 (100%)** |

The unit tests make the same comparison over 2,892 sentences.

### 3. The checks

| | Result |
|---|---|
| False alarms on the server's 840 real translations | **0** |
| Broken suggestions tried (the same 9 kinds of mistake as Phase 18) | 2,196 |
| Caught by the app | **100%** |
| Caught by the server | **100%** |
| App and server disagreeing | **0** |

### 4. Approved wording reaches shoppers

Every line in every language was given approved wording at once, each with a unique tag. Then every sentence the server can produce was built, to see whether each tag appeared.

| | Result |
|---|---|
| Line–language pairs | 840 |
| Seen in what shoppers get | **840 (100%)** |

This includes words that fill blanks, which must show up inside their sentence.

### 5. Marks name the right line and add nothing else

Review mode was on for all 6 languages across 1,956 server sentences.

| | Result |
|---|---|
| Marked pieces | 3,912 |
| Each names the line whose text follows it | **3,912 (100%)** |
| Text without the marks = what shoppers see | **1,956 / 1,956 (100%)** |
| Sentences with no mark at all | 0 |
| Emails with marks | **0** |

### 6. End to end in a browser (desktop and phone)

- **Reviewer, Tamil:**
  - Settings → delete account with a wrong password: the server's "தவறான கடவுச்சொல்." appears, carrying review marks;
  - check it in "Text on this page";
  - tap it: the editor shows the English "Wrong password.";
  - suggest new wording with a note;
  - open **Messages & emails**: 17 fit sentences are listed;
  - open the reset email: "About this line" explains `{link}`;
  - remove `{link}`: blocked; fix it and send.
- **Staff:**
  - the card is labelled "Server sentence: message";
  - the email suggestion waits in the queue;
  - approve the message.
- **A shopper who isn't a reviewer:**
  - right away gets the new wording, without marks;
  - after staff **undo**, gets the built-in message back.
- **Review off:** the server sends plain text again.

## Bugs found and fixed

1. **On phones the open review tools covered most of the page.** A reviewer who chose *Tap text* had to fold the tools by hand before they could tap anything; the phone test caught it. On small screens the tools now fold away by themselves when *Tap text* is chosen. The test also scrolls a button clear of the dock before holding it, as a person would.
2. **The eval first scored 13% of marks as wrong.** English sentences start with a capital ("Snug…") while the line reads "snug {at}", and the seam note keeps its leading space. The marks were right; the measurement was fixed.

## Tests

- **API:** 19 new tests in `tests/test_serverwords.py` (one runs once per language). They cover:
  - the catalog and its ids;
  - nothing changes (2,892 sentences);
  - an approved message reaches shoppers in that language only, and undo restores it;
  - spacing kept;
  - broken wording falls back;
  - email and scan notes;
  - marks only for reviewers, only in their language;
  - blank-filling words and emails never marked;
  - the list is reviewer-only;
  - server suggestions are checked against the server's own text;
  - the reset email uses approved wording and has no marks.

  The test fixtures now clear cached server wording with the tables. **Full API suite: 664 passed** (645 after Phase 18).
- **Browser:** `e2e/phase19.spec.ts`, 2 tests, all passing on desktop and phone. The Phase 18 tests pass again too (tap accuracy still 620 of 620 on phones and 1,159 of 1,159 on desktop).
- **Full browser regression:** 199 passed, 15 skipped, 3 failed. The failures were:
  - Phase 9 offline app, desktop;
  - Phase 7 Design Studio, phone;
  - Phase 9 Fit ID, phone.

  Rerun alone, all 3 pass (6 of 6 runs across desktop and phone), so they were timing failures in the long run, not Phase 19 changes. Design Studio also failed this way after Phase 18.

## Limits (be aware)

- **Brand Hub and admin text is English only**, as before, so it isn't in the list.
- **Other servers pick up an approval within a minute** (the server that handled the approval does so at once). With one server, as now, it is immediate.
- **Grammar rules in code stay in code.** For example, the Tamil, Kannada and Malayalam "both … and" endings, and the commas and full stops that join parts. Reviewers can change the parts, not these rules.
- **The reset email's subject and body are reviewed as a whole.** Line breaks are kept as typed.

## What's left for you

Nothing new. Reviewers named in Phase 18 now see **Messages & emails** in their review tools, and their server suggestions arrive in **Admin → Wording** like the others. No database change and no settings.
