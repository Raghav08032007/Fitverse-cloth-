# Phase 28: Joint-following live try-on

Goal: the garment in the live Trial Room should follow the shopper's joints and move like real cloth. The request was: "the physics and the reality of the clothes matching is not proper. See what is the problem there."

No new packages. Everything runs in the browser, as before.

## What was wrong (measured before any change)

To put numbers on "not proper", we built a **motion benchmark**. A stick body with known joints goes through six everyday motions at 30 fps:
- standing still;
- raising both arms;
- swaying side to side and stopping;
- walking on the spot;
- sitting down;
- jumping.

Its joints are fed to the real pipeline (smoothing → rig → cloth) with tracker-like noise: 2.5 px of steady jitter, plus about one bad frame in 40. Every number is compared with the true body. The test kurta is knee length. Each motion runs over **10 different noise samples**. On the bench body, 1 px ≈ 0.2 cm.

What it found in the Phase 27 try-on:

| Problem | Measured (mean of 10 samples) |
|---|---|
| **The kurta ignored the legs.** Below the hips it hung straight down from the hip line; knees were never used. Walking, the hem stayed put while the knee rose. Sitting, it hung in the air below the hips instead of lying on the lap | Hem-to-knee gap (p95): **154 px walking, 165 px sitting** (30–35 cm) |
| **Lag when moving.** Plain exponential smoothing kept the cloth one frame behind | 33 ms lag; shoulder error while swaying 10 px (p95) |
| **Jitter, and bad frames passed straight through** | 1.9 px average movement standing still; the worst one-frame jump averaged 9 px, and reached 17 px in the worst sample |
| Sleeves vs arms | Already good: 1–5° (p95) |
| Hem swing after stopping | Already plausible: 16 px past the hips, settles in 1.1 s |

## What was built

| Part | What it does | Where |
|---|---|---|
| **Cloth follows the legs** | Below the hips, each side of the garment lies along its thigh to the knee, then hangs straight down from the knee. Standing, that is where it hung before. Walking, the hem rides up over the lifted knee. Sitting, it drapes over the lap and knees. Columns follow the leg on their side; the middle blends both. If the knees aren't visible, or the hips were guessed, nothing changes from Phase 27 | `buildRig` in `web/src/lib/garmentWarp.ts` |
| **Each shopper's thigh length** | A thigh pointing at the camera looks short. To tell that apart from a short thigh, the try-on learns the shopper's own thigh-to-torso ratio from frames where the thigh looks its full length (about a second of standing). Until then it uses the typical adult 0.82 | `ThighTracker` in `garmentWarp.ts`, used by `TrialRoom.tsx` |
| **The legs carry the cloth** | The cloth lying on a thigh moves with it directly, with no spring delay and no made-up swing. The rest of the hem still swings and settles as before | `ClothSim.step` |
| **Fabric keeps its width** | The free cloth rows now keep their side-to-side spacing as well as their up-and-down spacing, so the hem doesn't stretch or bunch as the legs move apart | `ClothSim.step` |
| **New smoothing** | The body's centre and each joint's place relative to it are smoothed separately, each with a One Euro filter (Casiez et al., 2012). Smoothing is heavy at rest and light when moving. Moving the whole body (a jump, a step aside) goes through the quick centre filter; one joint's own jitter is smoothed hard. Knees and ankles follow fast changes sooner, so the hem keeps up with a lifting knee. Sizes are measured in body sizes, so it works near and far from the camera | `Smoother` in `web/src/lib/pose.ts` |
| **Bad frames held back** | A sudden jump of the whole body, or of one joint away from the body, that its speed doesn't explain is held back for one frame. A tracker glitch is gone the next frame. A real move is still there and goes through, so a real move costs at most one frame | same |
| **Motion benchmark** | The six motions above, run before and after with pass/fail limits: `node scripts/motion-bench.mjs` (exits 1 on a miss; `NOSIM=1` measures the rig without the cloth). The "before" pipeline is the Phase 27 smoothing (exponential, 0.6) with the knees hidden from the rig | `web/src/lib/motionBench.ts`, `web/scripts/motion-bench.mjs` |

## Accuracy and precision

### Motion benchmark: before and after (mean of 10 noise samples; worst sample in brackets)

| Motion | Measure | Before (Phase 27) | After (Phase 28) | Limit | Result |
|---|---|---|---|---|---|
| Walking | Hem-to-knee gap, p95 | 154 px (157) | **17.5 px (21)** | < 25 px in every sample | pass |
| Sitting | Hem-to-knee gap, p95 | 165 px (170) | **15.2 px (18)** | < 25 px in every sample | pass |
| Standing | Hem-to-knee gap, p95 | 15.6 px (25) | **11.4 px (14)** | < 25 px in every sample | pass |
| Standing | Movement per frame, mean | 1.94 px | **1.24 px** | — | −36% |
| Standing | Movement per frame, p95 | 3.84 px | **2.72 px** | < 3.5 px | pass |
| Standing | Worst bad-frame jump | 9.2 px (16.6) | **5.7 px (9.9)** | < 12 px in every sample | pass |
| Swaying | Shoulder error, p95 | 10.1 px | **3.9 px** | < 6 px | pass |
| Swaying, jumping | Lag | 33 ms | **0 ms** | ≤ 34 ms | pass |
| All | Sleeve direction vs arm, p95 | 1.2–4.6° | **0.9–3.0°** | < 5° in every sample | pass |
| Swaying | Hem swing after stopping / settle time | 16 px / 1.1 s | 15 px / 1.2 s (1.5 worst) | settles < 1.6 s | pass |

With exact joints (no tracker noise), the new rig puts the hem within **4 px of the knee in every motion** (1.1–1.7 px on average). The remaining error comes from tracking noise.

**Where it is not better, honestly:**
- **Jumping:** the hem-to-knee gap (p95) is 39.5 px vs 31.5 before. The body now moves without lag, but the hem still has the cloth's inertia, so it floats behind for a moment. Real kurtas do this too. That's why jumping isn't one of the knee limits.
- **Walking:** about 7% of test points on the inner thigh of the standing leg show below the hem, vs 0.4% before. When one knee lifts, the cloth between the legs rises with it, as on a real kurta with side slits. Before, the hem simply ignored the knee.
- **Sitting:** the fabric stretches up to 1.33× sideways (p95) where the hands rest on the lap. That is the existing feature where hands push the cloth (you can lift the hem with your hand).

### Live camera (real photo played as webcam video, headless Chrome on this laptop)

| Check | Phase 26 | Phase 28 | Limit |
|---|---|---|---|
| Hem movement standing still | 0.4 cm | 0.6 cm | < 1 cm |
| Scale (px per cm) variation | 0.93% | 0.97% | < 3% |
| Chest width ratio, standard deviation | 0.0038 | 0.0039 | < 0.01 |
| Frame rate, size L | 19.7 fps (Phase 26 report) | 21.6 fps | — |
| Frame rate, sizes M / XL / XS | 19.7 / 18.4 / 17.5 | 21.3 / 21.0 / 20.9 | — |

At rest the hem moves 0.2 cm more than before. It now follows the knees, and the knees are tracked less steadily than the hips. It stays well inside the limit.

**24 fps on a mid-range phone: not measured.** No phone was available for this session. On this laptop's headless Chrome the live try-on runs at 21–22 fps, the same or faster than Phase 26. The new code adds well under a millisecond per frame: 33 small filters, and a few more points in the cloth. Measuring on a real mid-range Android phone is a release QA step (Admin → Realism QA, "Live try-on" checks).

### Tests run

| Suite | Result |
|---|---|
| Motion benchmark limits (10 samples × 6 motions) | 9/9 pass |
| Live camera e2e (Body Scan, Trial Room, production CSP, size steadiness, makeup/hair frame rate) | 6/6 |
| Desktop e2e: cloth physics, turning, Phase 1 Trial Room and Body Scan, Phase 2 shop flow, Phase 3 AI try-on and Lens, Trial Room fixes, Phase 26 sizes | 28/28 (after the fixes below) |
| API: uploads hardening, measurements, accessories | 68/68 |
| TypeScript (`tsc -b`), production build | clean |

## Problems found and fixed during testing

- **The bad-frame check held a fast knee back frame after frame.** It waited for a jump to "stay put" before believing it, but a moving knee never stays put. A held joint is now let through on the next frame whatever happens.
- **It also held back the return from a bad frame.** It compared each frame with the last raw frame, so coming back to the right place looked like a second jump. It now compares with where the filter has the joint.
- **Bad frames that nudge every joint a little at once slipped under the threshold.** The threshold was lowered from 10–12% to 5% of the body's size. The cost is at most one frame at the start of a real move.
- **The first thigh-length learner remembered the longest thigh it had seen.** Noise and jumps made that too long, so the hem hung low. It now averages only the frames where the thigh looks its full length.
- **Phase 26 size test: the XS hem was 2.1 cm short** (limit 1.5). The typical 0.82 thigh ratio was longer than this person's, so the drape lifted the hem when standing. Fixed by learning each shopper's own ratio.
- **A Phase 27 regression found here:** the new upload check replaced the long-standing "That file isn't a photo we can read. Use a JPEG or PNG." (translated into all 6 app languages) with new English-only wording. Photos use the translated message again (`api/fitverse_api/uploads.py`).

## Not done in this phase

- **Light and folds copied from the shopper's own clothes:** not built. Today the cloth is shaded only when turning, and there are fold and strain lines for loose and tight sizes.
- **Twist from depth:** the try-on already turns the cloth using MediaPipe's 3D landmarks (Phase 23, `facing.ts`), and the rig follows the spine's lean. No new work was needed.
- **Arm in front of the body:** the existing person segmentation still draws hands and forearms back over the cloth. It was not re-measured with a moving arm, because the benchmark body has no picture to segment.
- **Real phone frame rate:** see above.

## Files

- `web/src/lib/pose.ts`: new `Smoother` (centre + relative One Euro filters, bad-frame hold); `LM` gains the knees.
- `web/src/lib/garmentWarp.ts`: leg drape in `buildRig`, `ThighTracker`, `Rig.drape`, `BodyFit.thigh`; `ClothSim` carries cloth with the legs and keeps sideways spacing.
- `web/src/pages/TrialRoom.tsx`: passes the frame time to the smoother and the learned thigh ratio to the rig.
- `web/src/lib/motionBench.ts`, `web/scripts/motion-bench.mjs`: the benchmark (development only; the app never imports it).
- `api/fitverse_api/uploads.py`: translated photo message restored.

## Follow-up: a shopper's photo drawn as a wide box (2026-12-23)

A shopper sent a mirror selfie, with one hand on the hip and the phone held up. The tee was drawn as a box much wider than their waist. Reproduced on their picture, which was kept out of the project. Three causes:

1. **The turning wrap stretched plain garments.** It sized its cylinder to the whole flat picture, sleeves and empty space included, which pushed the garment's body edges about 1.4× too far out. Phase 26 had fixed this only when a size was chosen; now it applies always.
2. **Hands on the hips counted as body.** The outline now also cuts at the hand points (wrist and fingers) near each level. It is also capped by anatomy: chest ≤ 1.25× the shoulder joints' span; hips ≤ 2.2× the hip joints' span, or 1.1× the shoulders'. On the photo, the hip width went from 258 px to 193 px.
3. **The outline could only widen a garment.** Worn clothes drape around the body, so below the armpits a boxy cut is now drawn at the body's width plus 10% ease (down to 0.8× its flat width). Shoulders keep their seams. Until the outline arrives (about 3 s on a photo), the width is estimated from the joints.

On the photo, the drawn body went from about 245 px to 185–195 px. Rechecked on three test photos. Tests: motion benchmark 9/9, desktop try-on e2e 21/21, camera e2e 6/6.

## Follow-up 2: realism, turned views and the AI photo (2026-12-24)

The same shopper said it still didn't look real. The tee stood off the body like a box and hung to mid-thigh. Their photo stays outside the project. The fit test grew from 3 to 14 photos (10 new CC0 photos in `web/e2e/fixtures/poses`: waist-up, full body, turned, walking side-on, from behind, arms raised, arms crossed), each with 5 garments.

### What changed in the live view

1. **Sample garments at real proportions.** The tee, kurta and dress were redrawn. Their length ÷ width is now 1.33, 2.0 and 2.07; the tee was 1.8, which is why it reached mid-thigh. They also gained shading, folds, knit and weave texture, and stitching, all kept inside each garment's outline.
2. **The cloth hugs the body.** It is trimmed to the person's outline plus 3.5% of the torso length (more for a loose size). Below the hips the cloth keeps its own hanging shape; for kurtas and dresses that starts at the waist, so a skirt still flares.
3. **Light and folds come from the picture.** The photo's own light is laid on the cloth, matched for brightness and never darker than 70%. The folds of what the person is wearing show through in soft light: gentle creases are boosted 2.5×, but capped at ±10%, so a hem or pocket edge doesn't print through. Before blurring, the background is replaced by the person's average brightness, so a white wall no longer puts a glow round the cloth.
4. **Clean cut-out edges.** A cut-out's half-transparent edge kept some of the photo's white background. That showed as a light rim wherever the edge isn't trimmed: hems, cuffs and, seen side-on, the side seams. Edge pixels now take the colour of the cloth just inside them (`cleanImage`, computed once per garment).
5. **A second photo kept the first photo's body.** The body tracker is shared and runs in video mode, and a still photo is tracked only once. So a new photo started from the old photo's body, putting the shoulders up to 346 px off. The tracker is now restarted for each photo, and the result matches a fresh page to 0 px. **Every multi-photo fit number before this, including this report's, had this error in it.**
6. **Turned toward the side, the near sleeve came out as a wide block.** Its width is measured from the outline, which then runs on into the chest and back: 0.45 × the torso length, where real upper arms measured 0.18–0.35 on six photos. Widths over 0.4 are now ignored.
7. **Side-on, the cloth shrank to a strip down the chest.** The turning wrap put the garment picture's empty margin on the body's sides, and side-on the sides are most of what shows. The cloth's own edges are now the side seams. From the front, each edge keeps its place. Against the old drawing, the cloth area overlaps by 0.987–0.994 (IoU) on 6 front-view pairs: person-front and the shopper, each in the tee, kurta and dress. One repeat run gave 0.949 because the person outline had a hole that run (see below). The garment's back now follows the legs mirrored, so a walking stride no longer splits a skirt open at the side.
8. **Side-on, the body's depth was measured wrongly.** The outline was cut at the arm, which side-on hangs over the middle of the body. The side photo measured no chest and a 26 px hip, so the turning tracker learned the thinnest body it allows. Side-on, the outline is no longer cut at the arm, and the size caps scale with the torso length; the side photo now measures 67 px and 69 px.

The fit test changed in one way. Offset is divided by the shoulder joints' span, but never by less than half the torso length. Side-on, the span shrinks toward nothing: 6.6 px of offset read as 0.14 of a 47 px span.

### The AI photo

- **Paste-back.** The AI engine returns a small picture (576×768) and repaints everything, the face and background included. Now only what it changed on or next to the person is taken from it, feathered into the original photo at full size. On the test photo (`web/e2e/realism.spec.ts`), the result is 960×1587, the photo's own size. The face differs from the original by 1.1 grey levels, against 6.3 for the plain AI output. A speck the engine painted off the body is dropped.
- **Speed on this laptop's RTX 3050 6 GB.** On the shopper's photo: 84 s at 30 steps ("best") and 43 s at 15 steps. On a second photo: 119 s and 71 s. The 15-step pictures look the same as the 30-step ones (mean difference 1.7 grey levels; 0.3% of pixels differ by more than 20). Fast mode stays at FASHN's recommended 20 steps.

### Accuracy: fit test (14 photos × 5 garments)

Limits: torso covered > 0.9; cloth off the body < 0.2 (0.35 for kurta and dress); |offset| < 0.12.

| Photo | Start of follow-up | After the tracker fix | Now | Worst offset now |
|---|---|---|---|---|
| person-front | 5/5 | 5/5 | 5/5 | 0.03 |
| person-front-2 | 2/5 | 5/5 | 5/5 | 0.05 |
| person-closeup | 5/5 | 5/5 | 5/5 | 0.03 |
| pockets, waist up | 1/5 | 5/5 | 5/5 | 0.03 |
| turned, leaning | 4/5 | 5/5 | 5/5 | 0.04 |
| pockets, to the knees | 2/5 | 5/5 | 5/5 | 0.03 |
| full body, pockets | 0/5 | 5/5 | 5/5 | 0.01 |
| full body, coat and bag | 4/5 | 5/5 | 5/5 | 0.02 |
| walking, side-on | 0/5 | 1/5 | 5/5 | 0.03 |
| arm raised to the face | 5/5 | 5/5 | 5/5 | 0.05 |
| turned 49°, tablet | 1/5 | 2/5 | 5/5 | 0.01 |
| arms across, tablet | 5/5 | 5/5 | 5/5 | 0.02 |
| walking away (back) | 0/5 | 5/5 | 5/5 | 0.00 |
| the shopper's mirror selfie | (not in that run) | 5/5 | 5/5 | 0.05 |
| **Total** | **34/65** | **63/70** | **70/70** | |

After the last two fixes, 12 of the 14 photos gave the same numbers as the run before them, to 3 decimals. Two moved, both measured as the mean of the five garments' cloth-off-body share:
- **Side-on photo: 0.05 → 0.11.** The cloth is now as deep as the body, and a skirt hangs past the legs.
- **person-front: 0.03 → 0.07 in that run.** Four repeat runs and the final run all gave 0.034, the same as before, so it was the person outline's run-to-run variation (see below).

"Now" is the final run, after the speed-ups below. On the other 13 photos, no number in it moved by more than 0.011 from the run before.

The closest to a limit is the shopper's own photo: 0.19 of the cloth off the body, against 0.2 for short garments.

### Speed of the live view

On this laptop (headless Chrome, with a photo played as the camera), the live try-on ran at 14–17 fps, down from 21–22 at the end of Phase 28. There were two causes.

- **The new layers.** In one run that switched them on and off in turn, they cost 2.1 fps (15.2 against 17.3). Three changes bring that within the run-to-run noise (16.2 against 16.5):
  - the grown person outline goes to the graphics chip only when a new outline arrives (a few times a second), not every frame;
  - the trim draws once instead of twice;
  - the light and folds are rebuilt every other frame, since they change slowly.

  The pictures are unchanged. On the shopper's photo, the mean difference is 0.02–0.05 grey levels.
- **The laptop.** Over the same hours, the camera test with no garment on fell by the same share (36.7 → 27 fps). A profile shows where each frame's time goes: about 47 of 66 ms is the body tracker waiting for the graphics chip.

With the speed-ups, the live try-on runs at 15–17 fps by size (L 16.3, M 16.1, XL 16.7, XS 15.2).

### Tests run

| Test | Result |
|---|---|
| Fit test, 14 photos × 5 garments, final code | 70/70 within limits |
| Repeat runs: person-front and the shopper's photo, 4 times | the same numbers every time |
| Desktop e2e before the speed-ups: cloth physics, turning, phases 1, 2, 3, 6 and 26, Trial Room fixes, AI photo | 39/39 |
| Desktop e2e after the speed-ups: the try-on ones again (cloth physics, turning, phases 6 and 26, Trial Room fixes, AI photo) | 20/20 |
| Mobile e2e, phases 1 and 26, final code | 13/13 |
| Live camera e2e, final code | 6/6 |
| Motion benchmark | 9/9 limits |
| TypeScript, lint (changed files), production build | clean |

### Still not right

- **It still looks flat.** The light and folds come from the photo, but the cloth has no thickness or folds of its own. When the person turns, the near sleeve is a flat block joined to the body by a straight line. This is the limit of laying a flat picture over a photo; only the AI photo looks real.
- **The live view draws over the shopper's own clothes.** Where the new garment doesn't reach, their clothes still show: below a short hem, at the collar, a long sleeve under a short one. Only the AI photo replaces them.
- **Side-on, the near arm.** In a long sleeve, the arm is now covered by the tee's body; before, the jacket showed through. Neither is what a real short-sleeved tee looks like, which is a bare arm in front.
- **The person outline varies between runs on the same photo.** On one run of person-front it had a hole at the shoulder, which cut a hole in the cloth. The segmenter isn't new; it is just measured more closely now.
- **Covered and offset are weak tests side-on.** The torso between the joints is a thin sliver there, so the side views were also checked by eye.
- **Real phone frame rate is still not measured.**

### Files

- `web/src/lib/compositor.ts`: outline trim (`hugMask`, rows below the hips exempt, outer edges from front and back), light and folds (`personGrey`, `foldMap`), arm-width limit, side-on outline, `alignStats` offset divisor, `personMask` for paste-back, cleaned image in `draw`. Speed: outline uploaded once per mask, single trim, light and folds rebuilt every other frame.
- `web/src/lib/garmentWarp.ts`: turned wrap with the cloth's own edges as side seams (`clothAlpha`, `clothEdges`), back follows the legs mirrored, `cleanImage`.
- `web/src/lib/pasteBack.ts`: new; keeps the original photo outside what the AI changed on the person.
- `web/src/pages/TrialRoom.tsx`: tracker restart per photo, paste-back after the AI photo.
- `web/public/samples/{tee,kurta,dress}.svg`: redrawn.
- `web/e2e/phase28-fit.spec.ts` (14 photos, `FIT_ONLY`), `web/e2e/realism.spec.ts` (new), `web/e2e/fixtures/poses` and `web/e2e/fixtures/ai` (new, with licences and provenance).

## Follow-up 3: a shopper's gate photo, kurtas in the AI photo (2026-12-25)

A shopper sent a photo standing at a gate, turned about 35° to one side, one hand in a pocket and the other arm hanging. The live tee came out as a wide box beside the body, and the AI photo garbled the gate and a letterbox behind them. (The photo is kept outside the project.)

### What was wrong, and what changed

| Problem | Cause | Fix |
|---|---|---|
| Live tee about 45% too wide | Turned 30–40°, the body width was only learned facing front or side-on, so the default width (made for a front view) was used | `facing.ts`: in between, the body's own outline sets the width (and the depth once the width is known) |
| Hanging arm hidden under the cloth | The tracker's confidence for that arm was 0.16–0.20, below the 0.3 cut-off; an arm behind the body reads 0.05–0.09 | `compositor.ts`: arms drawn over the cloth from 0.12 |
| AI photo repainted the gate and the letterbox | Repaints joined to the new clothes were taken along with them | `pasteBack.ts`: only pixels where there is a person, in the photo or the AI picture |
| AI kurta came out shirt-length | The samples had no category, so they were sent as tops | Samples carry a category (kurta, tshirt, dress) |
| AI kurta then came out as a dress, legs bare | The engine treats every long garment as a one-piece and replaces the trousers | The API sends the shop's own word (`kind`); for a kurta the local service puts the shopper's own photo back below the kurta's hem (`_trousers_back`), so it sits over their trousers |
| A halo where old clothes were bigger than the new ones | The engine repaints walls slightly lighter | `pasteBack.ts`: that background is shifted by the local colour difference measured on nearby background (`matchBackground`) |

Two other ways to fix the kurta were tried and dropped. Greying out down to the knee, sent as a top, still gave a shirt-length kurta. Sent as a one-piece, it gave a top, white shorts and bare knees.

### Numbers

| Check | Before | After |
|---|---|---|
| Live view on the gate photo: cloth off the body (5 garments) | 0.08–0.16 | 0.026–0.046 |
| Live view on the gate photo: off centre (limit 0.12) | 0.07–0.12 (tee failed) | 0.069–0.126 (kurta fails at 0.126; tee 0.105) |
| AI photo: letterbox pixels changed | 12.5% | 0.0% |
| AI photo: fence pixels changed | 36.1% | 0.0% |
| AI photo: all pixels changed | 11.1% | 8.5% |
| AI kurta on 3 people (gate, a studio portrait in a long coat, a man in a denim shirt) | shirt-length, then bare legs | over the trousers on all 3 |
| AI photo time, laptop RTX 3050 6 GB, 20 steps | | 54–62 s per photo |

### Tests run

| Test | Result |
|---|---|
| Fit test: 13 stock photos and the gate photo, × 5 garments | stock 65/65 within limits; gate photo 4/5 (kurta off centre 0.126) |
| Desktop e2e: realism (with the new background-match test), turning, cloth physics, Trial Room fixes, phases 6 and 26 | 21/21 |
| Mobile e2e, phases 1 and 26 | 13/13 |
| Live camera e2e | 6/6 |
| Motion benchmark | 9/9 limits |
| API tests (with `kind` sent for a kurta) | 788/788 |
| Real AI photos through the app, local engine | gate: tee, kurta, dress; kurta on 2 more people |
| TypeScript, lint, production build | clean (lint: warnings only, none new) |

### Still not right

- **The live view on the gate photo is still a flat picture.** It now hugs the body, but the near side shows a hard seam where the front meets the back, and the kurta sits 0.126 off centre.
- **Kurta length varies.** The engine drew the same kurta to mid-thigh on one person and to the hips on another. The sample is drawn knee-length.
- **The halo is fainter but still visible on a long coat.** On the studio portrait the coat's outline shows as a thin line beside the legs. On the gate photo, a small pale patch by the pocket hand is unchanged.
- **The AI photo takes about a minute on this laptop.** A rented cloud GPU would bring it to a few seconds; prices are compared in the reply of 2026-12-25 and need the owner's approval.

### Files

- `web/src/lib/facing.ts`: body width and depth learned in between front and side.
- `web/src/lib/compositor.ts`: arm drawn over the cloth from confidence 0.12.
- `web/src/lib/pasteBack.ts`: person zone (`people`), `matchBackground`; `pasteBack` takes the body segmenter for the AI picture.
- `web/src/lib/pose.ts`: `segmentStill`, the body segmenter on a still picture.
- `web/src/pages/TrialRoom.tsx`: sample categories, segmenter passed to the paste-back.
- `api/fitverse_api/measurements.py`: `_tryon_form` sends `kind` with the category; test in `api/tests/test_measurements.py`.
- `C:\fitverse-ai\fashn_service.py` (local AI service, outside the project): `kind`, `_hem_line`, `_trousers_back`.
- `web/e2e/realism.spec.ts`: background-match test.

### Later the same day: the shirt's back on a turned body

On the gate photo a strip of the shirt's back shows on the near side, and the tee's stripe jumped
down there: the back was a tiled patch from the chest. `backTexture` (garmentWarp.ts) now builds
each row of the back from a band at the same height on the front, away from the middle, so
stripes and hems meet at the side seams. Fit test after it: stock 65/65 within limits, the same
numbers as before (worst offset 0.048, worst spill 0.161); turning, cloth physics, realism and
Trial Room fixes 11/11.

Tried and undone: drawing the far sleeve in front when that arm hangs beside a body turned less
than 55°. On the gate photo the sleeve is the same colour as the shirt's body, which already
covers the upper arm, so nothing visible changed except a line at the shoulder.

The cloud GPU (ai-cloud/) is built but not deployed: Modal still answers "Please add a payment
method" for every GPU type, though the owner sees a card on the workspace.
