# Store garments test: report (2026-12-26)

**What was tested:** garment pictures like the ones on a store's product page, added to the Live Trial Room the way a shopper adds them. That's the garment upload, which uses the same route as a pasted picture, Lens links and brand product photos. Each garment was then tried on photos of people.

**What it found:** most Indian stores show clothes on a model, and the Trial Room cut out the **whole model**, face, arms and legs included. That model was then drawn over the shopper: in 57 of 72 tries, a stranger's face ended up in the cloth. This is fixed in this phase (below).

**Live camera:** tested with six CC BY videos once that licence was approved. That test found the cloth tearing open on a moving person, now fixed (section 3).

## 1. Cut-out: 24 store-style pictures

All 24 pictures are CC0 (Wikimedia Commons, rawpixel, Flickr). The 9 from Commons were re-checked on Commons itself. They include:
- garment-only pictures: a kurta on a dress form, a hoodie on a hanger, a tee laid flat, a ghost-mannequin denim jacket;
- garments worn by models: a polo, tees, a hoodie, a saree, a red dress, a sweater dress;
- pictures no store would use: sketches, a logo close-up, a collage, clothes racks, a painting, a model lying down, a jacket held in the hands.

| | Before | After |
|---|---|---|
| Garment-only pictures (8) | cut out cleanly | unchanged |
| Model photos (11) | **whole person, face included** | **only the top or dress**; hair and hands that covered it filled in |
| Time per picture | 0.5–0.9 s | garment-only unchanged; model photos 1.6–1.8 s |

### How it works

When a garment picture shows a person, the try-on engine's clothing parser keeps only the top, or the whole dress or saree. LaMa then fills the spots the model's hair, hands or arms covered. This is `ai-cloud/worn_garment.py`, served at `POST /garment`. The Trial Room is also told it's a full-length garment, so the AI picture asks for a dress, not a top.

The step needs **real skin or hair in the picture, or legs clearly in view**. The pose finder alone "sees" people on a dress form and in a printed tee, which would wreck those garments.

| Picture type | Skin share | Knees and ankles (pose finder's confidence) |
|---|---|---|
| Garment-only pictures | 0.0–0.1% | 0–0.26 |
| Model photos | 18–67% | n/a (skin is enough) |
| Model in opaque tights, face out of frame | 0.1% | 0.6–0.99 |

**With the engine off,** a rougher version runs in the API. It uses MediaPipe's selfie model's "clothes" class, cut at the hips for a top. Faces are gone here too, but spots where hands covered the garment stay open, and a thin strip of jeans can show under a short top. The setting `GARMENT_FROM_MODEL=0` turns the whole step off.

**No new packages.** It uses only parts already approved: the SCHP parser in the engine, LaMa, and MediaPipe in the API.

## 2. Try-on: 12 store garments × 9 people (108 pairs, real engine)

- **Garments:** 4 garment-only pictures and 8 model photos.
- **People:** 8 test photos plus the shopper's own photo, which is kept outside the project.
- **Comparison run:** the 8 model-photo garments were also run with the new step switched off, on the same 9 people (72 pairs), to show the change.

**Measures,** from the clothing parser reading each final picture inside the drawn cloth:
- **Looks like clothing:** share read as top, dress, skirt or scarf.
- **Someone else:** share read as face, hair or bare skin where the shopper's own photo had none.

| Model photos (72 pairs) | Step off | **Step on** |
|---|---|---|
| Drawn cloth that looks like clothing | 67% | **96%** |
| Drawn cloth that is someone else's face or skin | 13.9% | **1.1%** |
| Pairs with a face in the cloth | 57 | **8**, all checked by eye: no face; see limits |
| Pairs with over 5% someone else | 47 | **6** (all the pink hoodie) |
| Cloth falling off the body (spill) | 9.7% | **5.6%** |

**All 108 pairs:** 95% looks like clothing. Old clothes away answered all 108 (104 cleaned, 4 had nothing to clear). On average, 2.7% of the person still shows old clothes.

| Garment | Step off: clothing \| someone \| face pairs | Step on: clothing | someone | face pairs | spill | old clothes left |
|---|---|---|---|---|---|---|
| denim-jacket-ghost | – | 97% | 0.1% | 0 | 5.2% | 2.0% |
| hoodie-on-hanger | – | 96% | 0.6% | 1 | 7.1% | 0.9% |
| kurta-on-dress-form | – | 90% | 1.6% | 7 | 10.4% | 1.8% |
| tee-flat-on-black | – | 96% | 0.7% | 1 | 4.8% | 1.7% |
| model-black-tee | 81% \| 4.8% \| 9 | 97% | 0.0% | 0 | 5.2% | 1.1% |
| model-blue-tee | 79% \| 8.5% \| 7 | 98% | 0.0% | 0 | 5.3% | 1.0% |
| model-pink-hoodie | 57% \| 16.6% \| 8 | 87% | 7.4% | 7 | 6.0% | 1.7% |
| model-polo | 61% \| 5.5% \| 9 | 97% | 0.1% | 0 | 5.9% | 0.2% |
| model-red-dress | 39% \| 47.9% \| 8 | 95% | 0.2% | 0 | 6.5% | 9.1% |
| model-saree | 64% \| 19.4% \| 8 | 97% | 1.0% | 1 | 5.1% | 7.1% |
| model-striped-tee | 80% \| 5.8% \| 8 | 98% | 0.2% | 0 | 4.9% | 4.9% |
| model-sweater-dress-no-face | 77% \| 2.4% \| 0 | 97% | 0.1% | 0 | 5.9% | 1.3% |

Picture: `docs/store-garments-before-after.jpg` shows the same test photos with the step off (top) and on (bottom). With it off, the red-dress model's face sits over the shopper's face. Raw numbers: `docs/eval-store-garments.json` (step on) and `docs/eval-store-garments-before.json` (step off).

### Problems found during testing, and fixed

1. **The whole model was drawn on the shopper.** Fixed by garment-from-model-photo, described above.
2. **A printed tee and a dress form were taken for people.** The pose finder sees people in the print and on the form, and the tee got cut to pieces. Fixed: the step now needs skin, or legs in view.
3. **A model in tights with no face in view was missed,** so her legs and boots were drawn on the shopper. Fixed by also counting knees and ankles clearly in view.
4. **Fill too eager.** At first, the fill painted over a model's hair above a strapless neckline, and copied skin colour from the hands it replaced. Fixed: it only fills hair or hands with garment on both sides, and blanks the rest of the model before filling.

## Honest limits

- **A garment can only be as long as the store's picture shows it.** The red dress and saree photos are cropped at the thigh, so both are drawn hip-length. That's also why more old clothes show below them (7–9%).
- **A model's raised arm takes the sleeve with it.** The pink hoodie is drawn as a short-sleeved box. Its pale pink also reads as skin to the parser, which is behind 7 of the 8 "face" pairs and its 7.4% "someone else". I checked all of these by eye: no face is in them. The other "face" pairs (the kurta's embroidered panel 7 times, the hanger hoodie, the flat tee and the saree once each) are also measuring errors.
- **Pictures that don't work:** a model lying down, a garment held out in the hands, collages, racks of clothes, back views. Each gives a broken or partial garment. A store's main product photo is rarely like this.
- **Engine off:** the rough version leaves hand-shaped holes, sometimes a strip of jeans, and wrecks the ghost-mannequin jacket (which the engine handles well).
- **The parser picks the garment.** A jacket worn over a shirt comes out as one top with the shirt; a dupatta worn with a kurta stays out unless it reads as part of a dress.

## 3. Live camera with real videos (CC BY, approved 2026-12-26)

**How:** six CC BY videos from Wikimedia Commons were each fed to Chrome as its webcam, so the whole live pipeline ran on moving people: camera → body tracking in the browser → garment on the body. Each video was tried with 3 garments: the Indigo tee sample, the hoodie-on-hanger store picture and the blue-tee model photo. Each garment ran for 12 seconds, sampled about once a second.

**Measures:**
- **Holes:** share of the torso (between the shoulder and hip points) with no cloth on it.
- **Torn samples:** samples with over 10% holes.
- **Spill:** share of the cloth off the body.
- **Jitter:** how far the cloth's middle moves against the shoulders between samples, in shoulder widths.

`e2e/camera-video-eval.spec.ts` (`EVAL_VIDEO=<folder>`) runs it. The videos aren't kept in the project.

**Found: the new cloth tore open on a moving person.** On the dancer in a dark brown shirt, the body segmenter calls the shirt "background" for many frames. The live view trims the cloth to the person's outline, so the cloth was cut away there and the old shirt showed through in big holes (36–57% of the torso; in 62–80% of samples for the two tees).

**Fixed:** when the segmenter has lost part of the torso (under 85% of the area between the shoulder and hip points marked as person), that torso and a thin line along each upper arm are kept anyway (`compositor.ts`, `hugMask` / `torsoLost`). A mask that holds the torso is left alone.

**The measure was fixed too.** Spill (cloth off the body) trusted the same segmenter, so cloth that correctly covered a lost torso counted as "off the body". The torso between the shoulder and hip points now always counts as body in `alignStats`. A new **holes** measure (torso with no cloth) doesn't use the segmenter at all.

**Bonus: the white stripe is gone.** On the still photo of a man in a white shirt-front (`person-front-2`), the segmenter calls the shirt-front background. Before the fix, a white stripe of the old shirt showed down the middle of every garment. This is the artefact noted in the Old clothes away report, and the trim was its real cause. With the fix the chest is covered, and that photo's tee spill reads 3.5% under the corrected measure. Under the old measure it read 20.5%, just over the strict test's 20% limit.

| Video (what it tests) | Tracked | Holes, fix off → on | Torn samples, off → on | Jitter (on) |
|---|---|---|---|---|
| Dancer, full body, dark shirt | 100% | tee 43% → **0.2%**, blue tee 36% → **0.1%**, hoodie 57% → 23% | tee 80% → **0%**, blue tee 63% → **0%** | 0.04–0.11 |
| Jumping jacks, full body, arms up and down | 100% | tees 0.5% → 0.1–0.6%; hoodie 5% → 0.4% | hoodie 14% → 0%; tees 0% | 0.11–0.21 |
| Cardio workout, full body, side views, on-screen text | 100% | tees 0–1% → 0%; hoodie 18% → 18% | tees 0% | 0.02–0.03 |
| Salem interview (Indian woman, chest-up, dupatta) | 100% | 0% → 0% | 0% | 0.003–0.007 |
| Rugby interview (man, chest-up, outdoors at dusk) | 100% | 0% → 0% | 0% | 0.002–0.005 |
| Man walking past, far, side-on, dark hooded coat | **18–22%** | too few samples to judge | – | 0.18–0.86 |

Jitter is the median move of the cloth's middle between samples, in shoulder widths.

**What the numbers mean:**
- **The hoodie's 18–23% holes are its own shape,** not tearing: the hanger photo's body is narrower than the person's torso. I checked the frames by eye.
- **Spill with the fix on:** dancer 12–16%, workouts 8–23%, interviews 5–12%. These aren't compared with fix off, because the fix-off run used the old spill measure.
- **Interviews hold steady** (jitter under 1% of a shoulder width). **Fast workouts move 2–21% of a shoulder width** between samples, partly because the cloth trails fast arm swings.
- **Limit:** a small, side-on person in dark clothes is tracked only about 20% of the time, so the cloth comes and goes. The Trial Room needs the shopper facing the camera and reasonably close.

**Video credits (all CC BY, Wikimedia Commons; cut to 8–15 s and scaled down for the test):**

| Video | Title | Creator | Licence |
|---|---|---|---|
| Dancer | "Man playing Dance Dance revolution" | PkGam | CC BY 3.0 |
| Jumping jacks | "The 6-Minute Sweat Workout. Jumping Jacks" | Chad Holder / Experience Life magazine | CC BY 3.0 |
| Salem interview | "Earthen products Salem Interview 01" | Saravanankanna1 | CC BY 4.0 |
| Rugby interview | "Interview with Caboolture rugby union Wilson Enoka 2021-06-12" | Patrick Gillett | CC BY 4.0 |
| Cardio workout | "5minute Fat Burning Cardio Workout" | 심으뜸의 마이너스 라이프 | CC BY 3.0 |
| Walking man | "Bagrati-Cathedral2026september-cross-ans-walking-man" | Vitaly Zdanevich | CC BY 4.0 |

## Checks run

- **API:** full suite **812 passed**, including `tests/test_worn_garment.py` (11 new tests): engine answers, fallbacks, the person check and the off switch.
- **Browser:** Trial Room, paste and drop, Old clothes away, realism and phase 1: **28 / 28** on desktop. Mobile: 7 / 7. New `e2e/store-garments.spec.ts`: a model photo of a dress makes the AI picture ask for a dress (desktop + mobile).
- **Build:** type check and production build pass. Lint: no errors; 74 warnings, the same count as before this work, none in the changed files.
- **After the live-camera fix:** strict fit test (`phase28-fit`, 14 photos × 5 garments) passes. Camera project 6 / 6. Desktop Trial Room, realism, turning, Old clothes away, store garments, phase 1, cloth physics and size-aware try-on: 27 / 27. Mobile: 10 / 12. The 2 mobile failures (`phase26` XS chest width 3–5% off against a 2% limit; `realism` AI photo stuck at 0%) fail the same way on the previous commit, so they come from before this change and are still open.
- **The test itself:** `e2e/store-garments-eval.spec.ts` (`EVAL_STORE=1`) and `ai-cloud/eval_store_garments.py`.
