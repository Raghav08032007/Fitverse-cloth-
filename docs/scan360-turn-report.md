# 360° Body Scan & turn-aware Trial Room: report

Date: 2026-12-02. Asked for: accurate body measurements from the camera, and cloth that stays right when you turn.

## 1. 360° Body Scan
**What it does.** Type your height, hold your arms out to the sides at shoulder height, and turn slowly all the way round. The phone follows your turn and keeps a frame every 30° (12 frames, with a progress ring). The server reads your outline width at every level from the neck to below the hips, in every frame. For each level, π × the average width over the turn is what a tape reads (Cauchy's formula for the convex outline, which a tape follows). Chest is the fullest level in the chest band, waist the narrowest, hip the fullest, neck the narrowest under the chin. Lengths (shoulder, sleeve, inseam and so on) come from the frames nearest front-on and side-on. Frames stay in memory and are dropped after measuring.

**Why the old scan was off.** The 2-photo scan treated the chest, waist and hips as ellipses through the front width and side depth. Real torsos are squarer, so it read short every time.

**Measured on 200 realistic 3D bodies** (Anny, random adult shapes; `api/eval_scan360.py`). Each scan sees noisy outlines (width ±1.5%, scale ±0.5%), and the 360° scan's turn angles are off by ±10°. Truth = the convex tape length of the body.

| | 2 photos, before | 2 photos, calibrated (new) | **360°, 12 frames** |
|---|---|---|---|
| Chest: mean error / within 2 cm | 6.5 cm / 3% | 1.6 cm / 66% | **1.2 cm / 84%** |
| Waist | 4.9 cm / 16% | 1.9 cm / 66% | **1.2 cm / 82%** |
| Hip | 3.9 cm / 14% | 1.6 cm / 75% | **1.3 cm / 74%** |
| Neck | 1.5 cm / 72% | 1.4 cm / 80% | **0.3 cm / 99.5%** |

The calibration factors (chest ×1.081, waist ×1.067, hip ×1.046, neck ×1.028) were fitted on 100 bodies and tested on the other 100. They now apply to the quick 2-photo scan as well.

**Height matters most.** Every measurement scales with height. An estimated height (±10 cm) adds up to ±6% to everything, so the scan now says so and asks you to type it.

**Your 3D body.** My Measurements → "Show my 3D body". An Anny body (NAVER, Apache-2.0 code and CC0 assets) is shaped to your height, chest, waist and hip in about 20 s on CPU, and shown on a turntable you can drag. It's made from the numbers only. Only Anny's default topology is used; its optional SMPL-X topology is non-commercial and not installed. Service: `C:\fitverse-ai\anny_service.py` on port 5202 (`start-anny.bat`). In tests it matched requested measurements within 1–2 cm, except one unusual shape (hip 6.6 cm off). The 3D body is for viewing; your numbers come from the scan.

## 2. Turn-aware Trial Room
**What changed.** The cloth used to be a flat sheet pinned between your two shoulder points, so it collapsed when you turned. Now each row of the garment wraps an elliptical torso (your chest and hip width and depth, learned during the session) turned to the angle you face:
- **Turn angle:** from how much your shoulders narrow on screen against your torso length, which shoulder is nearer (MediaPipe 3D landmarks) or where your nose sits, and whether your face is visible (front or back). An indicator shows "Turned 40° to your left", "Back view" and so on.
- **Wrapping:** fabric is spread by arc length round the body, so prints sit naturally on the front and curve away at the sides. Fabric facing away from the camera isn't drawn.
- **Back:** when you turn around you see the garment's back, either a back photo ("Add a photo of the back") or plain fabric taken from the garment itself.
- **Light:** each strip of fabric is shaded by how squarely it faces the camera.
- **Sleeves:** the near sleeve goes in front of the body and the far one behind.
- **Hands:** with your back turned, hands aren't drawn over the cloth (they're behind you); hair still is.

**Measured** (`web/e2e/turning.spec.ts`):
| Check | Result |
|---|---|
| Cloth width vs the body's true outline at 45°, 90°, 135° | within 8% |
| Side-on width / front width | 0.73 (= body depth / width) |
| Back view | only the back panel is drawn (8/8 strips), front 0/8 |
| Near sleeve in front at ±90°, both behind at 180° | correct |
| Turn tracker over a full 360° turn (simulated) | 8° median error, 12° at the 90th percentile |

## Tests
- API: `tests/test_scan360.py`. Covers turn maths (ellipse, squarer torso, noise and one bad frame, coverage gaps), the full frame pipeline on rendered bodies seen from 12 angles (chest, waist and hip within 2 cm of the true tape), a half turn refused, and the endpoint (saves, needs an angle per frame, needs sign-in). The existing measurement tests still pass with calibration. Full-suite result: see below.
- Browser: 17 passed. Covers Body Scan coaching from the live test camera, the new 360° step (waits for arms out), turning geometry, cloth physics, Body Scan, Trial Room and capture checks.

## Limits
- **Not yet checked on real people.** These numbers come from realistic 3D bodies; a tape-measured check on real people is the next step (send your own tape numbers to compare).
- **The tracker uses heuristics.** MediaPipe sometimes mixes up left and right on back views, and a fast turn can skip a 30° step (the scan waits for it).
- **Not a cloth simulation.** The live cloth is a 2.5D wrap, not 3D cloth: it turns correctly but doesn't drape in 3D. Photo-real pictures from any side still come from the AI photo (FASHN).
- **Loose clothes are measured too.** The 360° scan measures what it sees, so wear fitted clothes; loose clothes add to every measurement.
