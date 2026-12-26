# Phase 1 · Body Scan & Live Trial Room: report

Date: 2026-11-30

## Features, end to end
| Feature | What works |
|---|---|
| **Body Scan** | Live camera coach (head-to-feet, distance, centre, upright, facing, arms, hold still), voice guide, 3-2-1 auto capture of front and side; or upload two photos |
| **Height (optional)** | Typed, or estimated from the photo using iris size and pupil distance (about ±11 cm; typing it is more accurate) |
| **Measurement engine** | Height scale + body outline + pose: chest, waist, hips (ellipse circumference), shoulder, sleeve, torso, inseam, outseam. Arms against the body are cut off along the arm line and flagged "check this" instead of refusing |
| **Your sizes** | Shirt / T-shirt, kurta, jeans / trousers (men's) and top, blouse, pants (women's), general Indian sizing |
| **My Measurements** | View, type in, edit (history kept), delete all; confidence badges |
| **Live Trial Room** | Upload a cloth photo (background removed) or a sample, then live camera or your photo. The cloth is pinned to shoulders and hips, sleeves follow the arms, and the cloth widens to the body's real outline. It picks up real room light and folds, has soft edges and contact shadow, shows hands, face and hair in front, and has cloth physics (gravity, sway, hands push the hem). Fit and length sliders; save photo |
| **Privacy** | Photos stay in memory only (proved by a test that fails if the server ever writes an upload to disk); the camera is processed on the device |

## Test results
| Suite | Result |
|---|---|
| API (pytest) | 72 / 72 passed |
| Browser (Playwright: desktop, phone, real-photo fake camera) | 69 passed, 1 skipped (phone-only test on desktop), 0 failed |

## Accuracy and precision (`api/eval_phase1.py`, `web/e2e/*`)
**A. Measurements, 300 synthetic bodies with detector-like noise.** Mean absolute error ALL 0.98 cm; 92% within 2 cm, 96% within 3 cm.
chest 0.78 · waist 1.03 · hips 1.00 · shoulder 0.99 · sleeve 0.64 · torso 0.67 · outseam 0.44 · inseam 2.29 cm (inseam is the weakest).

**B. Precision (repeatability), 40 bodies × 8 captures, typical spread (SD).** Chest 0.83 · waist 0.83 · hips 0.86 · shoulder 1.02 · sleeve 0.66 · torso 0.72 · outseam 0.46 · inseam 2.85 cm.

**C. Photo quality gate, 240 captures.** Accuracy 100%, precision 100%, recall 100%. Arms pressed against the body: still measured, but less accurately (5.6 cm mean error), which is why those values are flagged "check this".

**D. Cloth cut-out, 40 garment photos on 4 background types.** Pixel precision 98.7%, recall 99.9%, mean IoU 98.6%; 100% of photos above 90% IoU.

**E. Capture checks, 250 labelled poses.** Accuracy 100%, precision 100%.

**F. Cloth physics.** A hand at the hem pushes the cloth a full hand-radius away (24 px of a 220 px torso); the cloth settles back to within 0.001 px once the hand leaves; gravity sag stays under 15% of the torso.

**G. Real photos (public-domain portraits, no tape truth).** A person was detected in 3 of 4 and measured in 3 of 3; heights estimated at 172, 190 and 195 cm (±11–13).

## What is still not proven
- **Real-world measurement accuracy.** A, B and C use synthetic bodies, which proves the maths and robustness, not how close real torsos are to ellipses. That needs 20–30 people measured with a tape; `CAL` in `geometry.py` gets fitted from those results.
- **Photo-realism.** The live Trial Room is a 2D cloth that follows the body with light, physics and occlusion. It's a big step up, but not a generative-AI photo. True photo-realism needs Leffa (still photos, on this GPU) or a paid real-time API (live video).
