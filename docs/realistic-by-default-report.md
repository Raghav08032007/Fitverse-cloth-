# Realistic by default (2026-12-25)

Goal: when a shopper opens a photo, the first thing they see is the photo-realistic AI picture, and the live
(drawn) view looks less like a board pasted on the body.

## What changed

1. **AI picture first.** In photo mode the AI picture starts by itself (signed-in shoppers) and is shown on the
   main stage with a **Realistic / Live** switch. Each garment's picture is kept for that photo, so going back to
   a garment shows its picture again without making it twice.
   - It only starts when the engine is up: a new check, `GET /trial/realistic/ready`, asks the engine's health
     (cached 20 s). With the engine off, the live view stays quietly, without an error. The button still
     explains why it can't start.
   - If the shopper moves to another garment while the photos are being prepared, nothing is sent, so the GPU
     isn't spent on a garment they left.
2. **Arm outline (SAM 2.1 tiny, Apache-2.0).** The body segmenter marks a shirt and the arm in its sleeve as one
   class, so a new top's body panel used to cover an arm hanging beside a turned body. Now, in photo mode, the
   server outlines each arm from the pose points: upper arm, elbow and forearm as "this", the middle of the torso
   as "not this". The body panel is cleared there and the sleeve is drawn over the arm.
   - **Safety rules (an arm that fails any of them is drawn as before):**
     - SAM's own score must be at least 0.6.
     - At least 85% of the outline must sit inside a capsule around shoulder → elbow → wrist.
     - The outline must cover at least 70% of the arm's own line.
     - Only the largest solid piece is kept, with holes filled.
   - **Never cleared:**
     - inside the shoulder–hip quad;
     - above the sleeve seam (0.12 torso below the shoulders);
     - a forearm or elbow that bends in across the body;
     - any arm when the body is turned more than 60° (side-on, the arm swings *in front*).
   - **Cost:** runs on the CPU, about 6–8 s per photo, once, using half the cores. It's asked 1.5 s after a
     garment is first drawn, never in the first frames. The photo stays in memory and isn't stored.
3. **Depth Anything V2 Small (Apache-2.0): tried, not shipped.**
   - Speed: 1.4–2.3 s per photo on the CPU.
   - What it gives: it separates the person from the background well. Inside the body it gives only rounded
     edges, which the live view already draws, and it doesn't separate a hanging arm from the torso.
   - Decision: no visible gain, so the 99 MB model was removed. Base and Large were never considered
     (non-commercial).
4. **Wording.** The Trial Room's "Everything runs on this device" was no longer true for uploaded photos. It now
   says (in all 6 languages) that the camera never leaves the device and uploaded and cloth photos are used in
   memory and not stored. The privacy policy's photo row already said this.
5. **Tests no longer read the local try-on key** (`TestConfig.TRYON_TOKEN = ""`). Two API tests had failed
   because the local `.env` now holds the cloud key.

## Numbers

### Fit test: 13 stock photos × 5 garments (65 pairs) plus the gate photo

| | Before | After |
|---|---|---|
| Stock pairs within limits | 65/65 | **65/65** |
| Worst off-centre (stock) | 0.048 | 0.048 |
| Mean off-centre (stock) | 0.0194 | 0.0195 |
| Worst spill (stock) | 0.162 | 0.162 |
| Torso covered (stock, minimum) | 1.000 | 1.000 |
| Photos where an arm outline was used | – | 8 of 14 (the other 6 failed the safety rules and draw as before) |

### Gate photo: two ways of measuring "off centre"

The test's measure compares the cloth's middle with the midpoint of the shoulder and hip joints. A second measure,
added this phase, compares it with the middle of the person's own outline across the torso rows, with the arms
left out. It is reported only when both arms are outlined.

| Gate photo | Joints, before | Joints, after | Outline, without cut | Outline, with cut |
|---|---|---|---|---|
| Tee | 0.105 | 0.128 ✗ | −0.035 | **−0.013** |
| Kurta | 0.126 ✗ | 0.145 ✗ | −0.015 | **0.004** |
| Dress | 0.069 | 0.102 | −0.071 | **−0.038** |
| Shirt | 0.104 | 0.127 ✗ | −0.036 | **−0.014** |
| Jacket | 0.075 | 0.099 | −0.066 | **−0.041** |

On this turned pose the joints' midpoint is not the middle of the visible body. Removing cloth from over the far
arm moves the cloth toward the real torso middle (outline measure, all five closer to 0), but away from the
joints' midpoint. The 0.12 limit was **not** changed. With the joints measure the gate photo now passes 2 of 5
(before: 4 of 5). With the outline measure it passes 5 of 5.

### Arm outline on the 14 test photos (server, same points as the app)

- **Kept:** 12 of 28 arms. Checked by eye, each was a clean shoulder-to-hand outline, sleeve included.
- **Skipped (wrong shapes):**
  - whole jackets, when the arms and body are one cloth;
  - crossed arms;
  - low-score masks.
- **Speed:** encoder 6–8 s, decoder 0.5–0.7 s per arm.

### Real AI picture through the automatic flow (gate photo, engine on the laptop's RTX 3050)

- Tee: started by itself, on the stage in 91 s.
- Kurta: started by itself, on the stage in 82 s, drawn over the trousers.
- The engine draws the kurta thigh-length, shorter than the live view.

## Tests run

- API: 793 passed before the last fixes. The 2 failures (local key) are fixed and those files pass (68), plus
  the new tests:
  - arm outline: 6;
  - engine check: 1;
  - security list: route added.
- Desktop: 27/27 (realism, turning, cloth physics, Trial Room fixes, phase 3, phase 26, phase 6). Phase 3 and
  realism were also run twice each: 20/20. A new test checks that with the engine off, nothing is sent and no
  error shows.
- Mobile: 20/20. Camera: 6/6. Motion benchmark: all pass.
- Build: clean (157 precache entries). oxlint: warnings only, all in older code.

## Still not right

- The gate photo's joints-based off-centre is over 0.12 for three garments (see above). The outline measure says
  the cloth is better centred than before.
- Where the old clothes have long sleeves, clearing the panel shows the old sleeve below the new short sleeve
  (seen on the coat and long-sleeve photos). The AI picture handles that; the live view can't paint a bare arm.
- The arm outline adds 6–8 s of CPU per photo. On a busy server it needs its own worker, or the GPU service.
- Modal (cloud GPU) still refuses GPU functions for this account ("add a payment method"), so the AI picture
  still runs on the laptop.
- Not done in this phase: garments from store pages via Lens, and licensed stock videos.

## Files

- New: `api/fitverse_api/arm_outline.py`, `api/tests/test_arm_outline.py`.
- API: `api/fitverse_api/measurements.py` (`POST /trial/arms`, `GET /trial/realistic/ready`),
  `api/fitverse_api/config.py`, `api/tests/test_measurements.py`, `api/tests/test_security.py`,
  `api/Dockerfile` (bakes in SAM 2.1 tiny).
- Web:
  - `web/src/lib/compositor.ts` (arm cut, outline measure);
  - `web/src/lib/garmentWarp.ts` (`Rig.yaw`);
  - `web/src/lib/api.ts`;
  - `web/src/pages/TrialRoom.tsx`;
  - `web/e2e/phase3.spec.ts`, `web/e2e/realism.spec.ts`, `web/e2e/phase28-fit.spec.ts` (waits for the arm
    outline).
- Docs: `README.md`, `docs/open-source-stack.md`.
