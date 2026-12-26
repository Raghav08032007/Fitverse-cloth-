# Phase 25: Place mode (core)

Goal: a shopper sees a product (sofa, TV, fridge, lamp, chest of drawers) in 3D at its real size, with doors, drawers, screens and lights that work. They can put it in their own room in AR, plan a whole room so products never overlap, and share that room. A brand uploads its own 3D files. FitVerse fixes the common file problems in the browser, measures the true size itself, and nothing goes live until the brand approves.

## What was built

| Part | Where |
|---|---|
| Place products per brand: real size in cm (width, depth, height), floor/wall placement, price, screen size, moving parts, info points, colours, specs. Draft until approved | `PlaceProduct` model, migrations `e25a7c3b9d41`, `f25b8d2e4a17` |
| The server reads every uploaded GLB itself (node transforms, accessor bounds, quantised data) and measures the true size. Within 2% on every side = **True size**. Over 5% off in shape = the brand must confirm. Over 25% off = refused (wrong units), as are files that are floating, off-centre, lying down or not a GLB | `api/fitverse_api/place.py` (`inspect_glb`, `check_model`) |
| Browser clean-up before upload (gltf-transform + meshoptimizer): merge duplicates, weld, prune, normals; stand Z-up models upright; scale to the size the brand typed (and say why: "centimetres → metres", "millimetres", "inches"); sit it on the floor, centred; keep the part tree so a handle moves with its door; write an uncompressed copy for phone AR, then compress | `web/src/lib/place/prepareModel.ts` |
| Brand Hub → **Place in rooms**: add a product, upload the model and a real photo, see the size check and what was fixed, set up moving parts (parts must name real nodes; doors and lids need a hinge side; drawers need a slide), review, confirm the shape if flagged, approve, unpublish. A new model or a size change sends it back to draft | `web/src/pages/brand/PlaceTab.tsx` |
| Product page `/place/<shop>/<sku>`: 3D viewer with size lines in cm, studio/room light, exploded parts, colour swatches (300 ms fade), info points, and working parts: doors and lids swing, drawers slide, sofas recline, TV screens play a moving picture that lights the room, lamps light up. Part buttons say what a tap will do and which one ("Open upper door", "Close drawer 2") | `PlaceViewer.tsx`, `lib/place/scene.ts`, `PlaceProductPage.tsx` |
| **See it in your room** (AR) with the size locked (Android: Scene Viewer, iPhone: Quick Look, WebXR where there is one). Wall items go on walls. On a computer it shows a QR code for the phone. Decoders are served by FitVerse, not public CDNs | `ARButton.tsx` (model-viewer), `web/public/place/` |
| **Room planner** `/room`: set the room size; add products; drag (products stop at walls and at each other, then slide along); turn (refused if it would overlap); wall items snap to the wall and TVs to 105 cm centre height; door and drawer swing areas on the floor turn red when blocked; TV size advice for the seat distance (30°–40° view), with 43"/55" outlines to compare; room light slider; total price; save and share a link (editing needs the private edit key); "Shop this room" sends the cart event to the shop | `RoomPlanner.tsx`, `lib/place/room.ts` (Rapier physics) |
| Public API: live products only; draft files only to the owning brand; rooms save without an account | `GET /place/<slug>`, `/place/<slug>/<sku>`, `/place/media/<name>`, `POST/GET/PUT /place/rooms` |

Problems found and fixed during testing:
- model-viewer couldn't open compressed models and would have fetched decoders from public CDNs. Decoders are now served locally, and an uncompressed AR copy is kept for Scene Viewer and Quick Look.
- Flattening the model would have detached handles from doors, so a wrapper node is used instead.
- Fridge part buttons both said "Open door" and never changed. They now name the door and flip to "Close".
- The model-upload limit (30 an hour) was too low for a brand loading a catalogue. It is now 120 an hour.
- The six new public routes were added to the reviewed list in the sign-in security test, with the reason for each.

## Tests and results

| Check | Result |
|---|---|
| Place API tests (`tests/test_place.py`): size required; true size measured; wrong units, lying down, floating and garbage refused; shape needs confirming; shoppers never see drafts; other brands can't touch them; parts must be real nodes; rooms save, share and need the edit key; the AR copy must be the same model | 9/9 |
| Full API suite | **730 passed** |
| Browser, desktop: brand uploads 5 real-world-style files (one in cm in a corner, one lying on its back), the browser fixes them, the server measures, the brand reviews and approves; a 6th product with the wrong depth is flagged, refused with the reason, then approved once the brand confirms the shape | Pass |
| Browser, desktop + mobile: shopper viewer: sizes, light, parts, screen on, lamp, colours, info points, AR (computer: QR; Android: Scene Viewer link checked) | 2/2 |
| Browser, desktop + mobile: room planner: walls, product-to-product stops, turn refusal, wall snap, door swing red/green, TV advice and compare, light, save, share, reopen, edit key, shop this room | 2/2 |
| Phase 24 browser tests (regression) | 2/2 |
| Type check | Clean |

## Accuracy and precision

| Measure | Result |
|---|---|
| **Scale accuracy**: server-measured size after browser clean-up vs the size the brand typed, 5 products × 3 sides (asserted in the test) | 15/15 within 2%; worst 0.0% (the test files are exact) |
| Wrong-units files caught (cm file treated as metres, i.e. 100× too big) | Fixed in the browser ("centimetres → metres"). Sent raw to the server, refused (`wrong_size`) |
| Shape check: TV typed 7 cm deep, file 6 cm (browser test); a second mismatch in the API test | Both flagged (≈14% and 10.4% off), approval refused with the reason until the brand confirms. The 5 matching products were not flagged: **0 false flags** |
| Lying-down file (fridge stored Z-up) | Stood up by the browser. Refused by the server if sent raw |
| **Collision precision**: sofa pushed into a wall holding a 6 cm deep TV | Stopped 5.6 cm (desktop) / 6.2 cm (mobile) from the wall: within ±0.4 cm of contact (colliders are 2 mm inside the product) |
| Overlaps after any drag or turn in the planner test | 0 |
| Door swing check: fridge in an open spot / pushed facing a wall | Clear / blocked: 2/2 correct |
| TV advice (seat 48 cm away) | 12"–16" (30°–40° view), 55" marked too big: matches the formula |
| Room total (5 products) | ₹1,22,478: exact |
| AR link (Android) | `resizable=false` (size locked), points at the uncompressed AR copy |

Speed (headless Chrome on this PC, RTX 3050):

| | Desktop | Mobile emulation |
|---|---|---|
| Product viewer: first view | 1.9 s | 2.4 s |
| Product viewer: frame rate | 121 fps | 121 fps |
| Room planner (5 products, shadows, lights): frame rate | 43.5 fps | 41 fps |
| Model file sizes after clean-up | 3–7 KB (24–252 triangles) | |

## Devices

| | Status |
|---|---|
| Desktop Chrome: 3D viewer, planner, AR QR | Tested |
| Android Chrome: viewer, planner, AR hand-off to Scene Viewer | Tested in emulation; the link was checked. Real AR placement **not tested** (no phone camera here) |
| iPhone Safari: Quick Look | Not tested (no iPhone). model-viewer builds the USDZ from the uncompressed AR copy |
| WebXR headsets | Not tested |

## Limits (honest)

- Real AR on a phone hasn't been tried. Please open a product page on an Android phone and an iPhone and press **See it in your room** before a live trial.
- The test models are simple shapes we generated, not real furniture scans. Real brand files will be bigger: there is no KTX2 texture compression or level-of-detail yet.
- Image-to-3D (TripoSR, approved) is not built yet: brands must upload a GLB.
- AR shows one product at a time. The whole room can only be planned in 3D, not placed in AR.
- Table-top items sit on the floor in the planner. There is no walkway width check, and no gravity drop.
- The planner frame rate (≈42 fps headless) is below 60. A real phone GPU may differ, and shadows can be turned down if needed.
