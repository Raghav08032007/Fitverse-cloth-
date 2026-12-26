# Store garments test: report (2026-12-26)

**What was tested:** garment pictures like the ones on a store's product page, added to the Live Trial Room the way a shopper adds them. That's the garment upload, which uses the same route as a pasted picture, Lens links and brand product photos. Each garment was then tried on photos of people.

**What it found:** most Indian stores show clothes on a model, and the Trial Room cut out the **whole model**, face, arms and legs included. That model was then drawn over the shopper: in 57 of 72 tries, a stranger's face ended up in the cloth. This is fixed in this phase (below).

**Not done:** the stock-video part (live camera). There are no suitable CC0 or public-domain videos to be had; see the end of this report.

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

## Stock videos (live camera): not done

The plan was to feed licensed stock videos into the live camera, the way the camera tests feed a still photo. Commons' search was down ("too busy") all session. Its video categories gave only 320×240 gym clips, 1950s newsreels, politicians and an inmate in shackles. None is fair or suitable. Videos under other licences (CC BY, CC BY-SA, the Pexels licence) need the owner's say-so first.

## Checks run

- **API:** full suite **812 passed**, including `tests/test_worn_garment.py` (11 new tests): engine answers, fallbacks, the person check and the off switch.
- **Browser:** Trial Room, paste and drop, Old clothes away, realism and phase 1: **28 / 28** on desktop. Mobile: 7 / 7. New `e2e/store-garments.spec.ts`: a model photo of a dress makes the AI picture ask for a dress (desktop + mobile).
- **Build:** type check and production build pass; lint shows only the 3 warnings that were already there.
- **The test itself:** `e2e/store-garments-eval.spec.ts` (`EVAL_STORE=1`) and `ai-cloud/eval_store_garments.py`.
