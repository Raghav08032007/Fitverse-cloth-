# Two mobile problems fixed (2026-12-27)

The store garments phase left two browser tests failing on the phone layout (Pixel 7, in Chrome). Both failed the same way on the commit before, so they were older problems. Both turned out to be real shopper problems, not just test timing.

## 1. The AI picture sat at "Making it realistic… 0%"

**What the shopper saw:** after the AI picture came back from the engine, the screen stayed at 0% for 9 seconds or more, often longer than the test's 30-second wait on a busy phone.

**Cause:** the AI picture is pasted back over the shopper's own photo, so everything outside the new clothes stays sharp. That step needs the body outline of the AI picture. The model that draws the outline was only loaded the first time it was needed, after the picture arrived. That load took 7.5 of the 9.3 seconds.

**Fix:** the model is now loaded quietly while the photo is being tracked, for a signed-in shopper when the AI picture is available (`warmStillSegmenter` in `pose.ts`, called from the Trial Room). It is ready long before the engine finishes, which takes about a minute.

| Step after the AI picture arrives | Before | After |
|---|---|---|
| Body outline of the AI picture | 7.5 s | 0.1 s |
| Whole paste-back | 9.3 s | 1.6 s |

Tried and dropped: blurring the photo on a GPU canvas instead of a CPU canvas made the first step slower (1.2 s → 2.2 s), so it was undone.

## 2. Phase 26 sizes on the phone

This test had two separate problems.

### a. XS drawn 2.4–3.6% too narrow for the first seconds

**What the shopper saw:** on a front-facing photo, the Trial Room first said "Turned 14° to your left" and wrapped the cloth as if the person were turned, so a tight size looked narrower than the body. It corrected itself over several seconds.

**Cause:** the facing estimate compares the shoulder span with a learned "front-facing" span, which starts at a typical value and moves only 10% toward what it sees each frame. That suits a live camera. A photo shows the same evidence every frame, so the delay was pure lag, and a slower phone draws fewer frames per second.

**Fix:** on a still photo with the face clearly visible, the front-facing span is taken at once (`facing.ts`, `still` flag). The end result is the same as before; it just gets there on the first frame. The live camera is unchanged.

| XS chest on a front photo, 3 runs each | Before | After |
|---|---|---|
| Facing estimate when XS is measured | 12–15°, falling to ~1° over seconds | 0.0° from the first frame |
| XS chest width error | −2.4% to −3.6% at first (limit 2%) | 0.02% |

### b. "Service unavailable" errors from Old clothes away

**Cause:** every size the shopper clicked sent another Old clothes away request. While the GPU is busy with an AI picture, each one runs on the engine's processor and takes about 30 s, so they piled up. After 20 s in the queue the engine turns a request away as busy, and the browser logs a red error.

**Fix:** only one Old clothes away request at a time. When it finishes, the garment and size now on screen are asked for next, and finished ones stay cached for when the shopper comes back to that size.

## Checks run

- **The two tests that failed:**
  - On the phone, `phase26` and `realism` passed 15 / 15 (each test run 3 times), then 10 / 10 (twice more).
  - On desktop, `phase26` passed 6 / 6 (3 times).
- **Other tests:**
  - Phone: Old clothes away, Trial Room fixes, store garments and phase 1: 19 / 19.
  - Desktop: strict fit test (including turned photos), turning, realism, Old clothes away, Trial Room fixes, store garments, phase 1 and cloth physics: 26 / 26.
  - Camera: 5 / 6 once, with the size-steadiness test at 0.0118 against a 0.01 limit. It then passed 3 / 3 on this code and 3 / 3 on the previous commit. The camera path doesn't use any of these changes.
  - Motion bench: all limits pass.
- **Frame rate with the early model load:** 27–31 fps with it, 26–29 without (desktop, photo mode), so it costs nothing measurable.
- **Build:** passes. Lint: no errors; 74 warnings, the same as before.

**Test change:** the "size change eases in" check in `phase26` now gets up to 3 tries. Pasting the AI picture back holds the page for about 1–1.5 s. If that happens during the 300 ms ease, no in-between frame is drawn. That happened in 1 of 3 desktop runs. Without easing, every try would still fail.

**Still open:** that 1–1.5 s pause when the AI picture is pasted back. Moving the paste-back into a background worker would remove it.
