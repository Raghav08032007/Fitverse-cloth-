# Phase 15 · Tamil and Hindi: report

The shopper side of FitVerse now works in **English, தமிழ் and हिन्दी**, with a three-way switch in the menu, on Settings and in a shop's size pop-up. A shopper whose phone is set to Tamil or Hindi gets that language from their first visit. Brand Hub stays in English, as agreed.

No new packages or repositories. The language system is about 150 lines of our own code, and Tamil and Hindi text uses the fonts already on the phone or computer.

## What was built

| Feature | What it does |
|---|---|
| **Language switch** | **EN · த · हि** in the menu bar (inside the menu on phones), a full switch on Settings, and a small one at the top of a shop's size pop-up. A raised marigold pill slides to the chosen language. |
| **Which language you get** | The shopper's own choice first (kept on this device and on their account), then the shop's language (`?lang=` from the widget; this doesn't count as the shopper's choice), then the phone's or browser's language, then English.<br>Signing in on a new phone brings back the language saved on the account. |
| **Translated screens** | Sign up, sign in, password reset, Studio (all 23 cards), Body Scan (every instruction, check and hint), voice guide, Trial Room, My Measurements, product page and pop-up, Fit Check results, Size Translator, My sizes, Fit ID consent and My Fit ID (with the India Size Report opt-in), Settings, menu and footer.<br>**Total: 637 pieces of text, all in both languages.** |
| **Server text** | Fit sentences ("மார்பில் இறுக்கம்", "कमर पर ढीला"), tailor advice, "shoppers say this runs small" notes, Body Scan notes with measurement names, error messages including field errors, and the password-reset email (in the account's language). The API reads an `X-FitVerse-Lang` header and marks its answers `Vary` by language. |
| **Return reasons in Tamil and Hindi** | Size advice that learns (Phase 14) now also reads reasons such as "ரொம்ப இறுக்கமா இருக்கு", "छोटा है" and Tanglish such as "tight-a irukku", with negations such as "टाइट नहीं है". |
| **Shop widget** | Follows the shop page's `<html lang>`, or `data-lang="ta"` on the script tag. Its size badge reads "உங்கள் சைஸ்: M" or "आपका साइज़: M", and the pop-up opens in the same language. `FitVerse.setLanguage("hi")` changes it later. The WooCommerce plugin needs no change, because WordPress already sets `<html lang>`. |
| **Names and passwords in any script** | Sign-up accepts names such as "மீனா சுந்தரம்" or "श्रीया" (including joining characters). The password rule "a letter and a number" counts Tamil and Hindi letters too. |
| **Voice guide** | Speaks Tamil or Hindi when the phone has a voice for it. Otherwise it speaks the English instruction rather than staying silent. |
| **Type** | Tamil and Hindi get taller line spacing, no letter-spacing on headings, and the phone's own Tamil and Devanagari fonts (Noto, Nirmala UI, Tamil Sangam). |

Feature names are written the way people say them: பாடி ஸ்கேன் / बॉडी स्कैन (Body Scan), ஃபிட் செக் / फ़िट चेक (Fit Check), ஃபிட் வெரிஃபைடு / फ़िट वेरिफ़ाइड (Fit Verified), சைஸ் மாற்றி / साइज़ कन्वर्टर (Size Translator).

## Accuracy and precision (measured)

Figures come from `api/eval_phase15.py` (output in [eval-phase15.json](eval-phase15.json)). It reads every dictionary straight from the web source and calls the server's language code directly.

| What was checked | Result |
|---|---|
| **Web text:** 23 dictionaries, 637 pieces of English | **100% translated** into Tamil and Hindi. 0 missing or extra keys, 0 lost `{placeholders}` or `<tags>`, 0 left in the wrong script. One placeholder is left out on purpose: the Tamil studio button says "என் ஸ்டுடியோ" without the name, to fit the menu bar. |
| **Server messages a shopper can see** (on this phase's screens) | **44 of 44 translated** (87 catalog entries). Each translation keeps the same numbers and uses the Tamil or Hindi feature names. |
| Server messages left in English, on purpose | Brand Hub 30, Wardrobe and Looks pages 39 (not in this phase), developer-only 5 |
| **Fit sentences:** every zone and status, pairs of zones, every tailor step, learned notes | **264 of 264** read fully in Tamil or Hindi, with no English words or unfilled blanks |
| **Body Scan notes:** every note type, with 1–3 measurement names and different heights | **116 of 116** translated, with names and numbers carried over |
| **Return reasons** in Tamil, Hindi, Tanglish and Hinglish (42 labelled phrases) | **42/42 read right**. Precision and recall for fit reasons: 1.00 |
| English and Hinglish reasons from Phase 14 (20 phrases) | 20/20, unchanged |

**Honest limits:**
- **I wrote the 42 reasons myself, while writing the patterns that read them.** Expect lower accuracy on real shoppers' reasons, especially spelling variants. As in Phase 14, a misread reason only nudges the counts slightly.
- **The translations are mine, not a native speaker's.** They use the everyday mixed style people speak in (சைஸ், ஹிப், ट्राई-ऑन) rather than formal language. A Tamil and a Hindi speaker should read the main screens before launch.
- **Measured text is the same in every language.** Only the words around it change, so size accuracy is exactly as in earlier phases.

## Bugs found by testing, all fixed

| # | Problem | Effect if launched | Fix |
|---|---|---|---|
| 1 | **Password-reset email always in English** (found by an API test) | The Tamil and Hindi email text existed but was never used | Sent in the account's language, or English if the shopper never chose one |
| 2 | **Tamil desktop menu broke words in half** ("FitVers / e", "லென் / ஸ்"; found in a screenshot) | An unreadable header on every page | The Tamil wrapping rule now breaks a word only when it can't fit on a line. Menu words stay on one line, and the shorter forms people use go in the bar (டிரெண்டுகள், டெய்லர்கள்). Tamil and Hindi show the full bar from 1280 px wide, with the menu button below that. A new test checks every language at 1024, 1280, 1366, 1440 and 1920 px. |
| 3 | **English menu overflowed at 1024 px** once the language switch was added (found by the same test) | The bar ran off the right edge on small laptops | Tighter spacing below 1280 px |
| 4 | **A long email address ran off the phone screen** on Settings (found in a screenshot; English too) | It pushed the menu button out of view | The email wraps |
| 5 | **My Fit ID was still English** (found by the browser test's "is this page really in Tamil?" check) | One Studio page in English | Translated, including region names and size-chart labels sent by the server |
| 6 | **English feature names inside Tamil and Hindi server messages**, and **8 try-on and Fit ID messages not translated** (found by the evaluation) | "Body Scan" in the middle of a Tamil sentence; English errors on translated screens | Fixed; the evaluation now checks for both |
| 7 | **A shop's language could have overwritten the shopper's account language** (found while designing the account setting) | A Tamil shop's pop-up would have switched the shopper's whole account to Tamil | The account language stays blank until the shopper chooses one. A shop's language never counts as a choice. |
| 8 | **Studio still showed Design Studio, Tailors and Bulk Fitting as "Coming next"** (found while translating) | Live features advertised as coming soon | Removed; they're normal cards |

## Tests

- **API (pytest): 49 new Phase 15 tests**, covering:
  - picking the language: header, then browser, then English;
  - errors and field errors in Tamil and Hindi, with error codes unchanged;
  - `Vary` header;
  - every catalog entry: both scripts, same numbers, no English feature names;
  - fit sentences, tailor advice and learned notes, with English unchanged;
  - the product Fit Check in Tamil, with advice identical to English;
  - Fit Verified and "do a Body Scan first" errors in Hindi;
  - 6 Body Scan note types;
  - 17 Tamil, Hindi and Tanglish return reasons;
  - signing up with or without a language, and a bad language refused;
  - changing the language without changing the name;
  - 5 Tamil and Hindi names;
  - 4 passwords;
  - the reset email following the account, not the browser.

  **Full suite: 513 passed, 0 failed** (464 after Phase 14).
- **WooCommerce plugin: 61 of 61 checks passed** against the live dev site.
- **Browser (Playwright, real Chrome), 5 of 5 Phase 15 tests passed**, desktop and phone:
  - **A phone set to Tamil:** sign-up is in Tamil from the start, with a Tamil name and a password in Tamil letters. The account saves Tamil.
    - Studio, Body Scan, My Measurements, My sizes and My Fit ID are each checked for Tamil text, no sideways scrolling, and no text running off the screen.
    - Settings → हिन्दी changes the page, the account, and the page after a reload. The switch's pill lands exactly behind हिन्दी.
    - A server error comes back in Hindi.
    - The menu switch goes back to English.
  - **A shop's pop-up:** an English shopper opens a Hindi shop's pop-up. Fit Check and the fit sentence are in Hindi, and the shopper's account stays unset.
    - The shopper then picks Tamil. The product page, the Size Translator answer and the account all follow.
  - **The widget on a Tamil shop page:** the pop-up opens with `lang=ta`, and the badge reads "உங்கள் சைஸ்: M". `setLanguage("hi")` changes it to "आपका साइज़: M".
  - **Menu bar:** fits in all three languages at five desktop widths.
- **Full browser regression** (all 24 spec files: desktop, phone, live camera, installable app; trace recording off): **183 passed, 11 skipped by design, 1 failed then passed.**
  - The failure was the production camera test's frame-rate check: 4.2 frames a second against a minimum of 5, 35 minutes into the run on a busy laptop. The same thing happened in Phase 10.
  - With the preview rebuilt from current code, both camera tests pass on their own (26–39 frames a second with makeup and hair colour on).

Screenshots: `web/test-results/phase15-studio-ta-mobile.png`, `phase15-popup-hi-mobile.png`, `phase15-settings-hi-mobile.png`, `phase15-scan-ta-desktop.png`, `phase15-nav-ta.png`, `phase15-nav-hi.png`.

## Licences

No new packages or repositories.

## Decisions to confirm

1. **Feature names are transliterated** (பாடி ஸ்கேன், फ़िट चेक), not translated into pure Tamil or Hindi. That matches how people talk and how the brands' own staff will say them.
2. **Privacy Policy and Terms stay in English only**, with an "(in English)" note. A legal translation should come from your lawyer, because the English text is the binding one.
3. **The shopper's choice beats the shop's language.** A shopper who picked Tamil sees Tamil even on a Hindi shop's pop-up. A shopper who never picked sees the shop's language.
4. **The phone's own fonts are used.** Every Android phone, iPhone and Windows PC sold in India has Tamil and Devanagari fonts. Bundling Noto Sans Tamil and Devanagari (SIL Open Font License) would make every device look identical, but needs your approval as a new asset.
5. **The voice guide falls back to English** when a phone has no Tamil or Hindi voice. Most Android phones have both; some laptops don't.
6. **Shorter Tamil menu words in the top bar** (டிரெண்டுகள் for Trend Board, டெய்லர்கள் for Tailors), and "என் ஸ்டுடியோ" (my studio) instead of the shopper's name.

## What's left for you

- Have a Tamil speaker and a Hindi speaker read the main screens (sign-up, Body Scan, the product pop-up, Size Translator) before launch.
- Tell brands with Tamil or Hindi shop sites that the widget follows their page's language automatically. They can also add `data-lang="ta"` to the script tag.
