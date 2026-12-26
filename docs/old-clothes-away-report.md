# Old clothes away: phase report (2026-12-26)

**Goal (the shopper's words):** "the dress which I have wearing in the photo is also being visible, so it should cover everything."

In the Live Trial Room's photo mode, the new garment is drawn over the shopper's photo. Wherever their own clothes were wider, longer or had longer sleeves, those clothes showed around the new garment. This phase clears what peeks out and fills it in.

## What was built

| Part | What it does |
|---|---|
| `ai-cloud/old_clothes.py` (try-on engine) | Reads the photo's clothes with the SCHP parser already in the engine. It erases the old top/dress/scarf (plus skirt for a dress or kurta) wherever the new garment doesn't cover them, reaching a few pixels under the new garment's edge so no fringe is left. LaMa fills the cleared spots. Where an old sleeve or collar covered an arm or the neck, skin goes back: the shopper's own skin colour, rounded across, with the photo's light at that spot. |
| Engine `POST /clean` | Answers in ~3–4 s on the laptop GPU (median 7.3 s during the test run, with the test browser on the same laptop). While the GPU is making an AI picture, it runs on the processor instead (~10 s), so the AI picture is never held up. |
| API `POST /trial/clean` | Passes the photo, the garment's drawn shape, its category and the pose points to the engine, and returns its PNG patch. Open to visitors, 12 per minute. With the engine off it answers 503, and the Trial Room quietly keeps the photo as it is. Nothing is stored. |
| Trial Room | Asks once the garment has settled and the arm outline is in. The patch is laid over the photo under the cloth, kept per garment and size for that photo. |
| Cloud version (`fashn_modal.py`) | The same `/clean`, sharing `clean_bytes()`. Not deployed: Modal still refuses GPU deploys on this account. |

**New open-source part (approved):** LaMa (advimman/lama, Apache-2.0), big-lama weights as TorchScript from enesmsahin/simple-lama-inpainting (Apache-2.0), ~200 MB.

**Tried and dropped:**
- The ONNX LaMa took 15–30 s on the processor, and the GPU build of ONNX Runtime needs CUDA 13 while the laptop has 12.4.
- MediaPipe's clothes model can't tell a top from trousers.

The repos the user asked about (Cloth2Tex, ClothingGAN) were checked and not used. Cloth2Tex textures 3D avatar garments and is GPL-3.0. ClothingGAN's model and GPU code are research-only.

## Test: 14 photos × 5 garments, with the real engine

13 stock photos (CC0 / public domain) plus the shopper's own photo, kept outside the project. Garments: Indigo tee, Marigold kurta, Polka dress, a shirt photo, a sleeveless jacket photo. `web/e2e/old-clothes-eval.spec.ts` saved each final picture, and `ai-cloud/eval_old_clothes.py` scored it.

**Measure:** the SCHP parser reads the original photo and the final picture. Outside the new garment (grown 3 px), how much of the person is still the old clothes the garment should replace, as a share of the person's whole area? Trousers don't count: they stay by design.

| | Result |
|---|---|
| Pairs that got a clean result | **70 / 70** |
| Old clothes showing, average | **13.2% → 1.5%** of the person |
| Share of the peeking old clothes removed | **88.9%** |
| Pairs with under 1% left | **49 / 70** (median 0.4%) |
| Shopper's own photo, 5 garments | 1.0–1.8% → **0.0–0.1%** |

| Garment | Before | After | Pairs under 1% |
|---|---|---|---|
| Indigo tee | 17.4% | 0.7% | 11 / 14 |
| Shirt photo | 11.5% | 0.8% | 10 / 14 |
| Sleeveless jacket photo | 11.7% | 0.8% | 10 / 14 |
| Polka dress | 13.4% | 2.4% | 9 / 14 |
| Marigold kurta | 12.0% | 2.6% | 9 / 14 |

Raw numbers: `docs/eval-old-clothes.json`.

### Problems found during testing, and fixed

1. **Arms vanished.** Clearing long sleeves left the hands floating, because LaMa fills with background. Fixed: arm and neck tubes from the pose points get skin back.
2. **Legs vanished** below a short dress on a man in a long coat: the parser read his dark trousers as the coat. Fixed: under a dress or kurta, the legs below the hem are never cleared.
3. **A feedback loop took a dress's whole chest panel.** The cloth's body outline and light were read from the cleaned copy, so cleared spots stopped counting as body, and the cloth was trimmed to match. Fixed: light, outline and hands always come from the original photo; only the background shown is the cleaned one.

The first run (before fixes 2 and 3) scored higher (92.5% removed, 56/70 under 1%), but partly *because* of those bugs: trimmed garments and erased legs counted as "removed". The table above is the run after both fixes.

## Honest limits

- **4 pairs score "worse"** (0.7% → 3–8%), all on the photo with an arm raised across the face. Checked: at most 0.4% of those pixels changed. The parser reads her bare chest as clothing once a dress or top sits right below it, so this is a measuring error, not old clothes.
- **Long coats and kurtas over the legs stay** under a new dress or kurta (17–21% on one old studio photo): legs are protected first. Under a new *top* they are cleared, and the fill comes from the trousers around them.
- **The filled spots are a blur up close,** and painted arms are smooth and evenly coloured: fine at phone size, not photo-real. The AI picture is still the photo-real view; this makes the instant Live view honest while it's made.
- **Needs the try-on engine.** With the engine off, nothing changes (and no error shows). On the cloud API without a GPU it's off until a GPU engine is deployed.
- **A white stripe down a dark coat's shirt-front** shows through the new garment on one old photo. It's the hands-in-front layer reading a white shirt as skin, and it was there before this phase.

## Checks run

- API: full suite **801 passed** (includes `tests/test_clean.py`, 5 new tests, and the visitor-route security list).
- Production build passes. Mobile (Pixel 7): old-clothes + Trial Room fixes 7 / 7 passed.
- Web: `e2e/old-clothes.spec.ts`, with a fake engine: patch drawn under the cloth; engine off means no change and no error. Plus realism, phase3, phase1, trialroom-fixes and turning: **30 / 30 passed**, with the real engine on.
- Type check clean; oxlint warnings only, all pre-existing.
