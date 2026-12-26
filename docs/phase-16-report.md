# Phase 16 · Telugu, Kannada and Malayalam: report

The shopper side of FitVerse now works in six languages: **English, தமிழ், हिन्दी, తెలుగు, ಕನ್ನಡ and മലയാളം**. A shopper whose phone is set to Telugu, Kannada or Malayalam gets that language from their first visit. Brand Hub stays in English, as before.

No new packages or repositories. The three languages plug into the Phase 15 language system, and the text uses the fonts already on the phone or computer.

## What was built

| Feature | What it does |
|---|---|
| **Six-language switch** | Six names no longer fit in the menu bar, so the menu bar now has a small **language menu**: a globe and the current language's letter. It opens a list of the six languages, each written in its own script with the English name beside it. The list works by mouse, touch and keyboard (arrows, Home/End, Enter, Escape), and clicking outside closes it.<br>Settings and the phone menu keep the full switch: six raised pills that wrap onto two rows on a phone, with the marigold pill sliding to the chosen one. The shop's size pop-up uses the small menu. |
| **Every shopper screen in three more languages** | Sign up, sign in, password reset, Studio, Body Scan (every instruction, check and hint), voice guide, Trial Room, My Measurements, product page and pop-up, Fit Check, Size Translator, My sizes, Fit ID and My Fit ID, Settings, menu and footer.<br>**637 pieces of text, each in Telugu, Kannada and Malayalam.** If a line is missing in any language, the web app refuses to build. |
| **Server text** | Fit sentences ("ఛాతీ దగ్గర బిగుతు", "ಎದೆಯಲ್ಲಿ ಬಿಗಿ", "നെഞ്ചിൽ ഇറുക്കം"), tailor advice, "shoppers say this runs small" notes, Body Scan notes with measurement names, every error a shopper can see, and the password-reset email, in the account's language. |
| **Return reasons in the three languages** | Size advice that learns (Phase 14) now also reads reasons such as "చాలా బిగుతుగా ఉంది", "ತುಂಬಾ ಸಡಿಲವಾಗಿದೆ", "നീളം കുറവാണ്", and the same written in English letters ("tight-ga undi", "loose aagide", "irukkam aanu").<br>These languages put "not" after the word, and the reader handles that, so "బిగుతుగా లేదు, రంగు పోయింది" (not tight, the colour faded) is not counted as a fit problem. |
| **Shop widget** | Follows a Telugu, Kannada or Malayalam shop page (`<html lang="te">` etc.) or `data-lang="kn"`. The badge reads "మీ సైజు: M", "ನಿಮ್ಮ ಸೈಜ್: M" or "നിങ്ങളുടെ സൈസ്: M". `FitVerse.setLanguage("ml")` changes it later; an unknown language is ignored. The WooCommerce plugin needs no change. |
| **Type** | Taller line spacing for the three scripts, and long Malayalam words may break rather than run off a phone screen. |

Feature names are written the way people say them, as in Phase 15: బాడీ స్కాన్ / ಬಾಡಿ ಸ್ಕ್ಯಾನ್ / ബോഡി സ്കാൻ (Body Scan), and ఫిట్ చెక్ / ಫಿಟ್ ಚೆಕ್ / ഫിറ്റ് ചെക്ക് (Fit Check).

## Accuracy and precision (measured)

Figures come from `api/eval_phase16.py` (output in [eval-phase16.json](eval-phase16.json)).

| What was checked | Telugu | Kannada | Malayalam |
|---|---|---|---|
| **Web text:** 23 dictionaries, 637 pieces of English | 100% | 100% | 100% |
| Missing or extra keys, lost `{placeholders}` or `<tags>` | 0 | 0 | 0 |
| Letters from the wrong script (for example a Kannada letter in Telugu; the two look alike) | 0 | 0 | 0 |
| Length compared with English (affects layout) | 1.08× | 1.09× | 1.21× |
| **Server messages a shopper can see** | 44 of 44 | 44 of 44 | 44 of 44 |
| All 87 catalog entries: same numbers and feature names | 87 of 87 | 87 of 87 | 87 of 87 |
| Password-reset email | ✓ | ✓ | ✓ |
| Widget badge | ✓ | ✓ | ✓ |

| Sentences and reasons | Result |
|---|---|
| **Fit sentences:** every zone and status, pairs of zones, every tailor step, learned notes | **396 of 396** read fully in the language, with no English words or unfilled blanks |
| **Body Scan notes:** every note type, with 1–3 measurement names and different heights | **174 of 174** |
| **Return reasons in Telugu, Kannada and Malayalam scripts** (46 labelled phrases) | **46/46 read right**. Precision and recall for fit reasons: 1.00 |
| The same languages in English letters (23 phrases) | 23/23 |
| Tamil and Hindi reasons from Phase 15 (42) | 42/42, unchanged |
| English and Hinglish reasons from Phase 14 (20) | 20/20, unchanged |

**Honest limits:**
- **I wrote the 69 new reasons myself, while writing the patterns that read them.** Real shoppers will spell things in ways I haven't seen, so expect lower accuracy. A misread reason only nudges the counts slightly.
- **The translations are mine, not a native speaker's.** They use everyday mixed language (సైజు, ಟೈಟ್, ലൂസ്) rather than formal words. A Telugu, a Kannada and a Malayalam speaker should read the main screens before launch.
- **Measurements and sizes are the same in every language.** Only the words around them change.

## Bugs found by testing, all fixed

| # | Problem | Effect if launched | Fix |
|---|---|---|---|
| 1 | **The Malayalam pattern for "tight" also matched the Tamil "irukku" (is)** (found by the Phase 15 reason set) | Tamil reasons such as "loose-a irukku" would have been counted as "too small" | The Malayalam pattern now needs "irukki-", which Tamil never uses |
| 2 | **Telugu and Kannada Body Scan notes: the verb didn't agree with several measurements** (found while checking the notes) | Like "your chest, waist has changed" | Reworded to "a change in your {list} measurements", which reads right for one or several |
| 3 | **Three gaps in the reason reader** (found by the labelled reasons) | Some reasons read wrongly or missed | The fixes:<ul><li>Borrowed words ("టైట్", "ലൂസ്") change their ending when a suffix is added, so the patterns now match both forms.</li><li>"Not" can come one small word later, or stand on its own ("బిగుతుగా లేదు", "tight-ga ledu").</li><li>Malayalam in English letters needed the stem "kurav" (less).</li></ul>"Not tight, colour faded" is now correctly not a fit problem. |

The language menu in place of a row of six was a design choice made before building, not a fix. A new test checks the menu bar in all six languages at 1024, 1280, 1366, 1440 and 1920 px for wrapping, overlap and overflow.

## Tests

- **API (pytest):** 60 new Phase 16 tests, covering:
  - language picking for te, kn and ml;
  - errors and field errors in each language, with codes unchanged;
  - every catalog entry, and no letters from a neighbouring script;
  - fit summaries, tailor advice and learned notes;
  - the product Fit Check in each language, with advice identical to English;
  - Body Scan notes;
  - return reasons and negations, with the Tamil "irukku" case;
  - sign-up and language change;
  - names in all three scripts;
  - the reset email in each language.

  **Full suite: 573 passed, 0 failed** (513 after Phase 15).
- **Browser (Playwright, real Chrome), all Phase 15 and 16 tests passed, desktop and phone** (10 passed, 2 desktop-only skipped on phone):
  - **A phone set to Telugu:** sign-up is in Telugu from the start (Telugu name, password in Telugu letters), and the account saves Telugu.
    - Studio, Body Scan, My Measurements, My sizes, My Fit ID and Trial Room are each checked for Telugu text, no sideways scrolling, and no text off the screen.
    - **Settings → ಕನ್ನಡ:** the page and account change, and the pill lands behind ಕನ್ನಡ. The six pills wrap on a phone, arrow keys move through them, and the choice survives a reload.
    - **The menu → മലയാളം:** every page is checked again in Malayalam, the longest of the three. A server error comes back in Malayalam.
  - **A Kannada shop's pop-up:** Fit Check and the fit sentence are in Kannada, and the shopper's account stays unset.
    - The product page switches to Malayalam from the menu bar.
    - The Size Translator answers in Telugu.
  - **The widget on a Malayalam shop page:** the badge reads "നിങ്ങളുടെ സൈസ്: M".
    - The pop-up follows the shopper's own Telugu choice over the shop's Malayalam, as agreed in Phase 15. With no choice of their own, it opens in Malayalam.
    - `setLanguage` switches to Telugu and then Kannada; an unknown code is ignored.
  - **Menu bar and language menu:** the menu bar fits in all six languages at five desktop widths. The language menu works by keyboard (arrow opens it on the current language, Home, arrows, Enter picks, Escape closes and returns focus) and closes on an outside click.
  - The Phase 15 tests were updated for the language menu and still pass.
- **Full browser regression** (all 25 spec files: desktop, phone, live camera, installable app; trace recording off): **189 passed, 12 skipped by design, 0 failed** in 30 minutes. The live camera ran at 26–42 frames a second.

Screenshots: `web/test-results/phase16-nav-ml.png`, `phase16-language-menu.png`, `phase16-settings-kn-mobile.png`, `phase16-studio-ml-mobile.png`, `phase16-join-te-mobile.png`, `phase16-popup-kn-mobile.png`, `phase16-widget-desktop.png`.

## Licences

No new packages or repositories.

## Decisions to confirm

1. **A language menu in the menu bar instead of a row of six.** Settings and the phone menu still show all six at once.
2. **The Phase 15 choices carry over:**
   - transliterated feature names;
   - Privacy Policy and Terms in English only;
   - the shopper's choice beats the shop's language;
   - the phone's own fonts;
   - the voice guide falls back to English when the phone has no voice for the language. Telugu and Malayalam voices are less common on laptops than Tamil and Hindi.

## What's left for you

- Have a Telugu, a Kannada and a Malayalam speaker read the main screens (sign-up, Body Scan, the product pop-up, Size Translator) before launch. The Tamil and Hindi review from Phase 15 is still open too.
- Tell brands with Telugu, Kannada or Malayalam shop sites that the widget follows their page's language automatically.
