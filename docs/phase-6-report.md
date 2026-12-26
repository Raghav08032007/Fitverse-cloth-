# Phase 6 · Complete Look (hair colour, makeup, styling): report

Date: 2026-12-03

## Features, end to end
| Feature | What works |
|---|---|
| **Colours That Suit You** (`/studio/style`) | Take a selfie (oval guide) or upload one. We estimate your skin tone on the 10-step **Monk Skin Tone scale** and show it on a 3D arc of all ten tones; you confirm or pick the closest. Three quick questions (veins, metal, sun) give your undertone. You get clothing colours to wear and to avoid, four lipsticks, hair colours and your jewellery metal, and you can drag any colour onto a cloth drape over your own photo. The selfie is read and thrown away; only the results are kept, and only if you save them |
| **Face Shape Tips** | Your face shape (oval, round, square, heart, long) from the face outline, with an outline that morphs from the textbook shape to your own measurements, and neckline, earring and glasses tips |
| **Hair & makeup tab** (Trial Room) | Live on the camera or a photo. Lipstick (matte, satin, gloss) keeps the lips' own texture; kajal; thin or winged eyeliner; eyeshadow with shimmer; blush; bindi; one intensity slider. Hair colour in ten shades, **All over**, **Highlights** (on the strands that already catch light) or **Ombré**, with a strength slider. **Hold for before** shows you without it |
| **Complete Look** (`/studio/looks`) | Pick an occasion and an outfit (from your wardrobe or its colours): we suggest lipstick, eyes, blush, bindi, jewellery metal and accessories that go with it, using your saved colours if you have them. **Try it on live** opens the Trial Room with all of it on |
| **Saved looks** | Save the whole look (clothes, accessories, hair colour, makeup, and a picture) from the Trial Room. Wear it again, compare two looks with a draggable divider, send one to a **Family Board** (family see the photo and vote without an account), delete just the photo, or delete the look |

Everything visual runs in the browser: MediaPipe Face Landmarker for makeup, and the MediaPipe selfie multiclass segmenter for hair (both Apache-2.0). Skin tone is read on the server from the selfie, which is not stored. **Not included:** changing a hairstyle (cut or length). Every model we found for that is licensed for non-commercial use only.

## Accuracy and precision

### Lipstick placement and colour
Lip outlines were traced by hand on 6–8× zoomed crops of three public-domain portraits: an open smile, closed lips, and full lips. The lipstick region drawn by the app was compared with them (`web/e2e/phase6.spec.ts`).

| Face | IoU with the traced lips | Spill outside the lips | Lips missed | Colour error ΔE (red / nude) |
|---|---|---|---|---|
| Smiling, teeth showing | 0.72 | 21% | 11% | 1.8 / 1.7 |
| Closed lips | 0.76 | 13% | 14% | 3.6 / 2.8 |
| Full lips | 0.87 | 7% | 7% | 1.3 / 1.3 |
| **Mean** | **0.78** | **14%** | **11%** | **2.1** |

Colour error is the CIELAB distance between the shade and the mean colour of the painted lips (matte, full intensity). Below about 2.3 is hard to see; below 5 reads as "the same lipstick".

### Hair colour
Points were marked by hand in solid hair, and in skin, lips, background and clothes, on a black-haired and a blonde portrait. Headscarf points were marked on two photos of women wearing a headscarf or dupatta.

| Check | Result |
|---|---|
| Hair points recoloured | black hair **7/8**, blonde **8/8** |
| Not-hair points left alone | **16/16** (no change at all) |
| Confident hair pixels recoloured | 99.5% (black), 95.4% (blonde) |
| Colour outside the hair mask | 0% |
| **Headscarf / dupatta points left alone** | **14/14** |
| Area recoloured on the headscarf photos | 6.7% and 0.3% of the face's area: the real hair showing at the forehead |
| GPU and CPU fallback agree | mean ΔE 0.8–1.6 across all three styles |

The one miss is hair right beside the cheek, where the segmenter is unsure (confidence 0.09). We chose the multiclass segmenter over MediaPipe's hair segmenter because the hair segmenter took all three headscarves for hair.

### Skin tone (Monk scale)
Labels are Monk tones judged by eye on CC0 photos. The tone bands were fitted on the 10 dev photos; the 16 held-out photos were labelled before the model was run on them (`api/eval_look.py tone`).

| | Exact | Within one step | Light / medium / deep |
|---|---|---|---|
| Dev (10) | 2/10 | 7/10 | 6/10 |
| **Held out (16)** | **2/16** | **11/16 (69%)** | **12/16 (75%)** |

This is why the app shows the estimate with its neighbours and asks you to confirm. One photo isn't enough to name an exact tone. All four big misses on the held-out set are exposure: two dark, moody photos read too deep (tone 3 read as 6 and 7), and a bright studio shot and a strongly lit deep-skinned face read too light. Light skin reads a step lighter (all four tone-2 faces read as tone 1). Black-and-white photos are refused.

**Lighting** (`eval_look.py light`): the same 10 faces with simulated light.

| Light | Same tone | Within one step |
|---|---|---|
| Warm bulb (~2900 K) | 6/10 | 9/10 |
| Cool tube light | 9/10 | 10/10 |
| 40% darker | 0/10 | 1/10: reads 2–3 tones deeper |
| 30% brighter | 1/10 | 6/10: reads 1–2 tones lighter |

The warm-cool correction from the whites of the eyes works. Exposure can't be corrected from one photo: we tested the eye whites as an exposure reference, and in normal photos they range from L 14 to 85 (eyelid shadow, squinting), so they overlap with dim photos. The app asks for daylight from a window and the user confirms the tone.

**Undertone** is asked, not measured. On the dev photos, skin hue did not separate warm from neutral at all.

**Face shape** (`eval_look.py shape`): the same shape in **24/28** variants (mirrored, rotated 8°, 70% size, JPEG quality 55). All four changes are on two faces whose jaw width sits on the round/square border.

### Speed
Measured on a laptop with Intel UHD integrated graphics, which is a demanding case.

| | Before tuning | Now |
|---|---|---|
| Live camera, nothing on | 26–38 fps | 31 fps |
| Live camera, makeup + hair colour | **7 fps** | **38 fps** (no face in this test video: see Limits) |
| Photo, nothing on | 23–37 fps | 121 fps |
| Photo, full makeup | 17 fps | 120 fps |
| Photo, full makeup + hair colour (highlights) | 11 fps | 71 fps |

What changed:
- **Segmenter in a worker.** The segmentation model takes ~100 ms per frame on this GPU and used to freeze the page every other frame. It now runs in a Web Worker on a 512-pixel copy of the frame, and waits 3× its own run time between frames so it never takes more than about a quarter of the GPU.
- **Hair follows the face between masks.** Each mask records where the face was, and the hair colour moves, scales and turns the mask to where the face is now.
- **Hair recolouring on the GPU** (WebGL2, full resolution, ~2 ms). It falls back to the CPU where WebGL2 is missing.
- **Eyes and eyeshadow drawn on small crops** instead of blurring the whole frame (45 ms → 1 ms).
- **Less tracking when it isn't needed.** A still photo is tracked once, and body tracking runs on every 4th frame when only makeup or hair colour is on.

The worker also helps the cloth try-on (Phase 3), which used the same model for hands in front of the body.

## Tests
- **API:** `tests/test_looks.py` (44 tests) covers analysis, the black-and-white refusal, the undertone quiz, colours, profile save and delete, suggestions, saved looks (JSON and multipart photo), photo delete, Family Board entries with a look, ownership checks, and account deletion removing look photos. Full API regression: **230 passed**.
- **Browser** (`web/e2e/phase6.spec.ts`, 9 tests, desktop and phone):
  - accuracy: lipstick against the traced lips; hair points; headscarves; GPU vs CPU;
  - photo-mode frame rate;
  - Colours That Suit You (selfie → tone → quiz → palette → drape → save → reload);
  - Complete Look (suggest → save → two looks with photos from the Trial Room → compare → Family Board seen by a signed-out relative → wear again → delete photo);
  - the Hair & makeup tab on a photo, including Hold for before.
- **Live camera** (`web/e2e/phase6-camera.spec.ts`): frame rate with makeup and hair on, against the plain Trial Room.
- **Full browser regression:** 118 tests (desktop, phone, live camera). First full run: 101 passed, 3 skipped, 14 failed. The run overlapped heavy API test runs on the same laptop: the phone account journeys missed 5-second waits, and the camera tests were slow. Rerun on a quiet machine: 13 of the 14 passed unchanged. The last one, the Phase 2 shop journey, waits for a product photo's sharp cut-out (BiRefNet on the CPU). That takes about 30 s warm and about 50 s the first time after the API starts, which went past the test's 60 s limit. With the limit raised to 150 s it passes. **Final: 115 passed, 3 skipped by design (a phone-only landing test on desktop; the frame-rate and Complete Look flows on the phone, which the Trial Room tab test covers), 0 failed.** Two related fixes: Vite now bundles `qrcode` and MediaPipe up front (a re-bundle mid-session had returned "504 Outdated Optimize Dep"), and it listens on 127.0.0.1 explicitly.

## Limits
- **Skin tone is an estimate.** It's within one step 69% of the time on held-out photos and is thrown off by dim or very bright light. The user always confirms it. The labels are one person's judgement by eye on small sets (10 + 16 photos), not colourimeter readings; a proper check needs measured skin from real users.
- **Light skin reads a step lighter**, consistently. The tone bands need refitting on more labelled photos, not on the held-out set.
- **Live makeup on a real face costs the face tracker** about 22–37 ms per frame on integrated graphics, so live makeup runs at about 18–20 fps there. The camera test video shows a full body whose face is too small to track, so its 38 fps doesn't include the face tracker. Dedicated graphics or a phone's GPU do better.
- **Hair masks can be a few frames old on slow GPUs.** Hair colour follows the face, but hands in front of the cloth (Phase 3) may lag by up to about half a second on such machines.
- **Lipstick spills more on open smiles** (21% outside the lips on the smiling face), mostly onto the teeth line.
- **No hairstyle changes** (cut or length), because no commercially licensed model exists.
- **Monk Skin Tone scale** by Ellis Monk (Google), CC BY 4.0: credited on the Style page and in `docs/open-source-stack.md`.
