# Phase 21 report · Lens works on every store

**The problem:**
- Pasting an H&M product link in the Trial Room failed with "error (403)".
- H&M, Zara and other stores refuse requests that don't come from a person's browser, and FitVerse's server is not a browser.
- FitVerse doesn't disguise its server to get round that.

**The fix:** the picture now comes from the shopper's own browser, where the store already shows it.

## What's new

- **FitVerse Lens 1.1 (Chrome extension):**
  - Right-click the product picture, or anywhere on the product page, and choose *Try on in FitVerse*.
  - Your browser fetches the picture and hands it straight to a new Trial Room tab. FitVerse's server never visits the store.
  - On a product page, Lens finds the picture the way link previews do (`og:image`, `twitter:image`, else the biggest picture on screen), so it never picks icons.
  - If the store only serves pictures to its own pages, Lens tries a second time from inside the store page (the page's address and cookies go with it, as when the page loads its own pictures).
  - If the picture really can't be fetched, the Trial Room gets the address and explains.
- **Permissions stay small:**
  - At install: right-click menu, settings, and `activeTab`/`scripting` (the page you right-clicked, only when you do).
  - Fetching pictures from stores is an **optional** permission. The first right-click opens the Lens window showing the picture, with *Allow for this store* or *Allow on every store*. *Remove access* takes it back.
  - The only script Lens runs by itself is on FitVerse's own address, to hand the picture over.
- **The hand-over:**
  - The picture is kept in the browser for one minute, for that one Trial Room tab.
  - It is collected once (opening the same address again gets nothing), then cut out like an uploaded photo.
  - If Lens sends nothing, the Trial Room says so after 10 seconds.
- **Phones: Share → FitVerse.**
  - The installed app (browser menu → *Install app*) appears in the phone's Share menu.
  - A shared picture is kept on the phone for a moment (never uploaded by this step) and opens in the Trial Room.
  - A shared link (shopping apps share text with the address in it) opens the Trial Room with that link.
- **Lens page** updated (works on stores that block other websites; phone sharing). The extension zip is rebuilt at `web/public/fitverse-lens.zip`.

Also in this phase (reported while Phase 20 was finishing, details in the Phase 20 report):
- pasted links from refusing stores get clear steps;
- Ctrl+V or drag a picture into the Trial Room;
- the menu bar no longer lets the page show through;
- the camera message names the problem and retries.

## Accuracy and precision (`e2e/phase21-eval.spec.ts` → `docs/eval-phase21.json`)

**How it was tested:**
- The real extension, loaded into Chromium.
- 45 samples: 5 kinds of store × 8 kinds of product page, plus right-clicking the picture under each store kind.

**The 5 kinds of store:**
- serves everyone;
- refuses anything that isn't a person's browser (like H&M);
- serves pictures only to its own pages (Referer check);
- serves pictures only with a cookie its product page sets;
- picture missing (404).

**The 8 kinds of product page:**
- `og:image` absolute, relative, or `og:image:secure_url`;
- `twitter:image` only;
- the common mistake `name="og:image"`;
- no tags, one big picture among small icons;
- no tags, a lazy picture chosen from `srcset`;
- no picture at all.

| Measure | Result |
|---|---|
| Right outcome (picture sent / page address when there's no picture / explained when the picture is missing) | **45/45** |
| Product picture found (recall) | **32/32** |
| Never an icon instead (precision) | **32/32** (0 icons picked) |
| Picture landed in the Trial Room, cut out | **32/32** |
| Right name on it (the product title, or "From *store*") | **32/32** |

| Store kind | Lens 1.1 | FitVerse's server alone (pasted link) |
|---|---|---|
| Serves everyone | 8/8 | 8/8 |
| Refuses servers (like H&M) | **8/8** | 0/8 |
| Own pages only (Referer) | **8/8** | 0/8 |
| Needs the page's cookie | **8/8** | 0/8 |
| **All stores with a picture** | **32/32** | **8/32** |

**One expectation corrected:** on the two pages with no tags whose only picture failed to load, I first expected Lens to send the picture's address. The browser doesn't lay out a broken picture, so there is no picture to find, and Lens sends the page address instead, as for a page with no picture. The Trial Room explains either way.

**Bugs the measurement caught in my own test set-up:** the stand-in store first answered picture addresses with the product page (path order). Fixed before any result was counted.

## Tests

- `e2e/phase21.spec.ts`:
  - with the real extension (desktop): a store that refuses servers (403 to FitVerse's request, checked); right-click on the page lands *Mysore silk shirt* in the Trial Room, cut out (transparent corners); the address is used once and tidied away; reopening it gets nothing and says so; right-click on the picture works too; the Lens window shows the waiting picture and asks before fetching;
  - without the extension: the Trial Room says Lens sent nothing (desktop and phone);
  - Share → FitVerse on the production build (desktop and phone): the manifest declares the share target; a shared picture opens in the Trial Room and isn't kept; a shared link opens as a link.
- `e2e/phase3.spec.ts`: the extension's permissions are checked (nothing on other sites at install, store access optional, its own script only on FitVerse addresses).
- Phase 3, Phase 9 app, Trial Room fixes and Phase 21 tests pass on both devices.
- **Full browser regression:** 232 tests on desktop and mobile: 209 passed, 18 skipped, 5 failed. All 5 pass when rerun with only their own files (Phases 4, 7, 8, 13, 15 and the Trial Room checks: 42 passed, 5 skipped). The run took 1.4 hours on a loaded machine; the 4 failures were waits that ran out (3D view, tailor list, Results tile, a 4-minute limit), and the fifth was a test file being edited during the run.
- **Camera on this laptop (user report, 22 Dec):** checked with the real hardware and no test camera. Real Chrome and Chromium both list only a microphone and speakers, and `getUserMedia` fails with NotFoundError. Windows shows the Integrated Webcam as not present since 17 Dec, and camera access for apps is allowed. The cause is the computer, not FitVerse. The app now:
  - shows steps to get the camera back (camera key or cover, Windows camera settings, restart) in all six languages;
  - offers *Try the camera again*;
  - turns the camera on by itself once it appears (`devicechange`), with no reload.
  - New test passes 5/5 on each device; the Trial Room checks pass 50/50 over 5 repeats.

## Limits (honest)

- **Chrome's "Allow" prompt can't be clicked by an automated test.** The tests use a copy of the extension with store access granted up front; everything else is the shipped code. The Lens window that asks was tested for what it shows.
- **No real store was used in the measurement.** Stand-in stores copy the refusal rules seen on real stores (H&M's 403 to servers was confirmed once on 2026-12-22). A store could add rules no browser request can pass (a puzzle page, for example); then copy-and-paste still works.
- **Stores' terms:** Lens fetches one picture the shopper chose, from a page they are viewing, for their own try-on, the same as saving the picture. It reads nothing else.
- **Publishing:**
  - Lens is installed by hand ("Load unpacked") until it's published in the Chrome Web Store (go-live §5i).
  - The FitVerse address Lens hands pictures to is limited to fitverse.in and the local development addresses. A different domain needs a new Lens version.
- **Share → FitVerse** needs the app installed. It's an Android feature (Chrome, Edge, Samsung Internet); iPhones don't offer web apps in the Share menu, so they save the photo and upload it.
- **Tests used Playwright's Chromium build 1248** (already on this computer) instead of downloading the newer build this Playwright expects.

## Files

- **Extension:** `web/lens-extension/` (`manifest.json`, `background.js`, new `fitverse.js`, `options.html`, `options.js`), rebuilt `web/public/fitverse-lens.zip`.
- **Web:**
  - `pages/TrialRoom.tsx` (Lens hand-over, shared pictures, words in 6 languages);
  - `pages/LensPage.tsx`;
  - `vite.config.ts` (share target);
  - new `public/share-target-sw.js`.
- **Tests:** `e2e/phase21.spec.ts`, `e2e/phase21-eval.spec.ts`, `e2e/lens-helpers.ts`, `e2e/phase3.spec.ts`.
- **Docs:** go-live §5i, README.

No new packages.
