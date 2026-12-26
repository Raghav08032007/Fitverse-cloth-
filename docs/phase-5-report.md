# Phase 5 · Accessory Try-On: report

Date: 2026-12-03

## Features, end to end
| Feature | What works |
|---|---|
| **Accessories tab in the Trial Room** | Upload any accessory photo, paste a product link (FitVerse Lens), or tap a sample. Wear several at once (glasses + earrings + necklace + watch…); a new pair of earrings replaces the old pair. Size slider; choose the hand (watch, ring, bangles) and the nostril (nose pin) |
| **Auto type and parts** | FashionCLIP names the accessory: glasses, earrings, necklace, pendant, jewellery set, watch, ring, bangles, nose pin or maang tikka. When unsure (< 60%) the shopper picks from the top three. An earring pair is split into left and right; a jewellery set into its necklace and earrings |
| **Glasses** | The two lens centres go on the two eye centres, turning and tilting with the head. The frame sits 12 mm in front of the eyes, so it shifts as the head turns. Angled product photos are recognised and the shopper is asked for a front view |
| **Earrings** | Hang from the earlobes and **swing** as the head moves (a damped pendulum with real gravity at the face's scale). The far earring hides when the head turns. **Hair is drawn back over them** |
| **Necklace / pendant** | The chain's ends go on the sides of the neck, levelled with the shoulders. A pendant photographed without a chain gets one drawn in its own metal colour (gold or silver) |
| **Maang tikka, nose pin** | Tikka from the hair parting onto the forehead; nose pin on the nostril (left by default) |
| **Watch, bangles, ring** | Watch across the back of the wrist, the strap clipped to the wrist's width (the rest wraps round behind); bangles round the wrist; ring on the ring finger |
| **Frame Fit** | The iris (≈ 11.7 mm in adults) gives mm per pixel, so the face width at the temples gives a frame size: S (125–130 mm), M (131–138) or L (139–148) |

Everything is tracked in the browser (MediaPipe Face Landmarker and Hand Landmarker, Apache-2.0), and the trackers load only when something worn needs them. Accessory photos are cut out and not stored. The cut-out uses IS-Net (DIS, Apache-2.0 code; its weights were trained on the DIS5K dataset, whose own terms should be checked before launch, as with SCHP). IS-Net keeps thin chains, and pieces it drops beside the main item (a set's earrings) are recovered from the plain product-photo background.

## Accuracy and precision
**Accessory type**: 323 held-out Myntra product photos, never used for tuning. Prompts were tuned on 135 separate dev photos (`api/eval_accessory.py`).
| | Result |
|---|---|
| All photos | **90.4%** (dev 94.1%) |
| When the model is ≥ 80% sure (81% of photos) | **95.1% precision**; below that the shopper confirms |
| Per type | glasses 40/40, earrings 40/40, watches 40/40, necklaces 38/40, sets 25/26, rings 35/40, pendants 34/40, bangles 22/30, bracelets 18/27 |
Weak spot: bangles and bracelets photographed at an angle are taken for rings (15 of 57).

**Parts and anchors**: 10 held-out photos per type, drawn and checked by eye (`api/eval_anchors.py`), with the IS-Net cut-out now in use.
| Check | Result |
|---|---|
| Earring pairs split into left/right, hook at the top | 10/10 |
| Necklace chain ends at the two top corners | 10/10 |
| Watch dial centre and width | 10/10 |
| Jewellery set → necklace + two earrings | 6/10 (BiRefNet: 8/10, but see memory below) |
| Glasses photo is a front view (else the shopper is told) | 6/10 front; most Myntra sunglasses photos are angled shots, which the app detects and asks to replace |

**Placement on real photos**: compared with points marked by hand on public-domain portraits and a CC0 photo of hands wearing a real watch and ring (`web/e2e/phase5.spec.ts`).
| Placement | Error |
|---|---|
| Glasses: eye centres, 2 portraits | **3–6%** of the eye distance (≈ 2–4 mm) |
| Nose pin: nostril | 6–14% of the eye distance |
| Watch vs the real watch | 12% of hand width (≈ 1 cm) |
| Ring vs the real ring | 29% of hand width |
| Earring swing | swings on head movement, settles to straight down within 4 s |

## Cut-out model choice (measured)
A held-out run showed BiRefNet-lite using **11.6 GB of RAM** on CPU (it works at 1024×1024). Turning ONNX Runtime's memory pool off cut that to 0.5–6 GB but made each photo take 31–37 s instead of 7 s.

| Model | Peak RAM | Time | Necklaces (thin strands) | Garments, mean IoU (24 photos) |
|---|---|---|---|---|
| u2net | 1.0 GB | ~3 s | fills the middle in: unusable | 98.6% |
| **IS-Net (now used for accessories)** | **1.6 GB** | ~5–9 s | keeps separate strands and fine chains | 97.0% (one photo 70.8%) |
| BiRefNet-lite | 11.6 GB | ~7 s | best | **99.9%** |

So accessories use IS-Net, and garments keep u2net (Trial Room) and BiRefNet-lite (shop product photos and Lens). **Deployment note:** a server running BiRefNet needs 16 GB of RAM or a GPU.

## Tests
- API (`tests/test_accessory.py`, 10 tests): glasses lens centres, earring pair split, watch dial, sideways watch turned upright, necklace ends, jewellery set split, empty photo refused, endpoint (type, chosen type, upload header).
- Full regression: 186 API tests ran with no failures; 25 browser tests (Phase 5, Body Scan, Trial Room, turning, physics, camera, AI try-on) pass. One Body Scan test was timing-sensitive under load; it passes alone and now has a longer wait.
- Browser (`web/e2e/phase5.spec.ts`, 4 tests): placement against the hand-marked truth, watch and ring on the real ones, earring physics, and the whole Trial Room flow (samples, wearing two at once, taking one off, size slider, Frame Fit, uploading a photo through the real cut-out and type models).

## Limits
- **Frame Fit is not yet checked against real faces.** On the two portraits it gives 120 mm (size S), which is plausible for these faces but not proven. It needs a few people with known frame sizes.
- **Hands need to be clearly visible.** Hand tracking failed on the old portraits (small, clasped hands); it works on a clear modern photo and on a live camera.
- **The watch face always faces the camera**, even when the palm does.
- **Rings and bangles are drawn whole.** The part that should go behind the finger or wrist isn't hidden.
- **Earrings are scaled from face width.** The product photo has no ruler, so an earring's true size is unknown; the size slider corrects it.
- **Angled glasses photos (most shop photos) can't become front views.** The app asks for a front view; eyewear shops usually have one.
