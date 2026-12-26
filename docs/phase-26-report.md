# Phase 26: Size-aware live try-on

Goal: in the live Trial Room, S, M, L and XL should look different on the shopper, the way each size would really fit. Before this phase every size showed the same picture (a fixed +3% over the body outline, plus a by-hand "Fit" slider).

## What was built

| Part | Where |
|---|---|
| Each size's shape for this shopper. It comes from the server's fit check (ease per zone, with what the brand's returns taught already applied), the brand's size chart (length) and the shopper's saved measurements | `web/src/lib/sizeFit.ts` |
| **Widths:** at the chest, waist and hips the garment is drawn as wide as the shopper's own outline × garment ÷ body circumference. The waist is narrowed by the shopper's real waist. A size smaller than the body clings (it can't be drawn smaller than the body) | `garmentWarp.ts` (`buildRig`, size-aware path) |
| **Shoulders:** the seam sits where the size's shoulder width puts it, so a bigger size drops the seam down the arm | `garmentWarp.ts` |
| **Lengths:** the hem lands at the size's length below the shoulder, and the sleeve is the size's sleeve length. Centimetres on screen come from the live pose against Body Scan's torso length (measured between the same pose points). The arm path is used only when it agrees with the torso within 15%; height and shoulder width are fallbacks | `sizeFit.ts` (`pxPerCm`) |
| **Too tight:** strain wrinkles pulling in from the sides, and the hem rides up (0.5 cm per cm too tight, up to 6 cm). **Too loose:** soft vertical folds, and the hem sways more | `compositor.ts` (`drawFitMarks`), `ClothSim` |
| **Fit map:** greys the fabric, then colours each zone red (snug), green (just right) or blue (loose), keeping the fabric's light and shade, so it reads on any colour of garment | `compositor.ts` |
| **Compare two sizes:** a split view with a draggable divider (and a slider for keyboard use); the left is the chosen size, the right another | `TrialRoom.tsx`, second cloth `Compositor.simB` |
| **Trial Room panel:** size tiles with fit score, colour and a "Best for you" tag (the recommended size is pre-chosen; `?size=` also works). Shows the size's fit summary and tailor advice, plus Fit map and Compare buttons. Changing size eases in over 300 ms. Without measurements it says "Sign in…" or "Do a Body Scan…"; a product without a chart says so. The by-hand Fit and Length sliders stay for those cases and for pictures from other stores | `TrialRoom.tsx` |
| Words in English, Tamil, Hindi, Telugu, Kannada and Malayalam | `TrialRoom.tsx` |

No new packages and no server changes: the existing fit check (`POST /p/<brand>/<sku>/fit`) and measurements (`GET /measurements`) give everything.

Problems found and fixed during testing:
- **Chest width:** the cloth mesh had no row at chest level, so the chest width was a straight-line blend between rows: 2.35% off on XS. Rows are now placed exactly at the chest and waist levels.
- **Turning wrap:** the live view always uses the turn-aware wrap. Below the armpit a row also carries the photo's flat-lay sleeves, which pushed the shirt's sides out past the size's width. The wrap is now solved so the shirt's own sides land at the size's width.
- **Strain lines:** at first they ran evenly across the whole shirt like quilting. They are now short side wrinkles.
- **Fit map colours:** "just right" green was invisible on a green shirt. The fabric is now greyed first.
- **Folds and frame rate:** the folds used a blur filter every frame, and the camera test ran at 9 fps. Without the blur it runs at 19 fps.

## Tests and results

| Check | Result |
|---|---|
| Browser, desktop + phone: brand shirt with a 5-size chart (XS too tight to XL loose); a measured shopper in photo mode. Checks the recommended size is pre-chosen, every size's widths, hem and sleeve, the on-screen pixel width, strain, fit-map colours, the size change easing in, and compare | 2/2 |
| Browser, desktop + phone: signed out ("Sign in"), never measured ("Body Scan"), no size chart (says so; sliders stay) | 2/2 |
| Live camera (real photo played as webcam video): steadiness and frame rate | 1/1 |
| Older Trial Room, store and language browser tests (Phase 1, 2, 15, 16, turning, cloth physics, Trial Room fixes; live camera Phases 1, 6, 10) | 33/33 |
| Type check | Clean |

## Accuracy and precision

Shopper: chest 96, waist 84, shoulder 44, sleeve 60, torso 50 cm. Shirt chart XS → XL.

| Size | Chest: drawn ÷ body (want) | Waist: drawn ÷ body (want) | Hem cm (want) | Sleeve cm (want) | Seam drop |
|---|---|---|---|---|---|
| XS (6 cm too tight) | 1.009 (1.010, clings) | 0.999 (1.010) | 65.0 (65 = 68 − 3 ride-up) | 57.0 (57) | 0 |
| S | 1.021 (1.021) | 1.037 (1.048) | 70.0 (70) | 58.5 (58.5) | 0 |
| M (recommended) | 1.084 (1.083) | 1.107 (1.119) | 72.0 (72) | 60.5 (60.5) | 0.25 cm |
| L | 1.167 (1.167) | 1.225 (1.238) | 74.0 (74) | 62.0 (62) | 1.25 cm |
| XL | 1.271 (1.271) | 1.343 (1.357) | 76.0 (76) | 63.5 (63.5) | 2.25 cm |

- **Chest width:** within 0.3% of the size's true ratio (5/5 sizes, desktop and phone).
- **Waist width:** about 1.1% narrower than wanted on every size: a small, steady error, within the 2% limit.
- **What the shopper sees:** the width the shirt changes on screen matches the drawn width within 0.7% (S 229 vs 227 px, M 242 vs 241, XL 284 vs 283).
- **Ordering:** every bigger size is wider and longer on the shopper (5/5).
- **Fit map:** right colour on 3/3 (XS chest red, M green, XL blue). The patch's own colour leads by 137, 53 and 101 levels.
- **Hem and sleeve:** exact once the cm scale is known, by construction. So the real accuracy of lengths is the accuracy of the scale, below.
- **The cm scale on the test photo:** the torso cue gave 7.56 px/cm and the arm cue 5.96. The arm is 21% shorter on screen (the man's arms are bent), so it was correctly left out and the torso was used.

Steadiness on the live camera (60 samples, person standing still):

| | Spread |
|---|---|
| cm scale (px per cm) | 1.0% (coefficient of variation) |
| Hem position | ±0.76 cm on the body (1 sd) |
| Chest and waist ratio | ±0.004 (0.35%) |

Speed (headless Chrome on this busy laptop, live camera): 19.7 fps at M, 18.4 at XL (folds), 17.5 at XS (strain lines). The split compare draws the shirt twice.

## Limits (honest)

- **True cm accuracy:** this depends on Body Scan's torso length. It hasn't been checked against a real person measured with a tape: the test photos have no known measurements. Please try it with someone whose real measurements you know.
- **Still a 2D picture warp, not 3D cloth:** the size changes width, seam, lengths, wrinkles and folds. It does not simulate fabric stretch or drape in 3D.
- **One product photo:** the brand's photo is of one size, so for other sizes the print is stretched or shrunk with the garment.
- **Lengths:** a garment that ends above the hips (a crop top) keeps its photo length. Trousers and the lower body aren't size-aware yet: the Trial Room draws tops, kurtas and dresses.
- **Shirts:** they have no hip zone in the fit check, so the hem band takes the waist's fit-map colour.
- **Translations:** the Tamil, Hindi, Telugu, Kannada and Malayalam wording needs a native-speaker review.
- **Counting:** each product opened in the Trial Room by a measured shopper counts as one size check for the brand, which is what the shopper sees.
