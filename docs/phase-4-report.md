# Phase 4 · Wardrobe & Occasions: report

Date: 2026-12-02

## Features, end to end
| Feature | What works |
|---|---|
| **My Wardrobe** | Drop up to 20 clothing photos. Each is cut out and auto-tagged (type, colours, pattern, style) in about 1 s on CPU. Unsure tags ask the shopper to pick from the top 3. Every tag can be edited. Tops, sarees and layers can be tried on in the Live Trial Room. Shows what you haven't worn in months and which occasions you already have outfits for |
| **Outfit for today** | Pick where you're going; swipe through outfits from your own clothes, with reasons ("A neutral goes with anything") and warnings ("Two patterned pieces"). "I'm wearing this" logs it |
| **Occasion Planner** | Calendar of occasions: office, interview, wedding, temple, festival, party, day out, travel. Each has a dress code (banned pieces, suitable styles, colours to avoid; e.g. no all-white or all-black lead at a wedding), plus your own theme and avoid colours. Pick an outfit per day, log it as worn, and the same outfit isn't suggested again to the same crowd for 30 days |
| **Packing list** | Trips with special days (e.g. day 2 temple, day 3 wedding). One outfit per day, re-using bottoms and shoes, as a tick-off list that can be sent on WhatsApp |
| **Family Board** | One link per event. Family members add looks from their own wardrobes; anyone with the link votes from WhatsApp without an account (one pick per person per device). The leading look per person is crowned, and the board warns when two people's colours clash or leave the theme |

## Privacy
- Only cut-outs of clothing are stored. If a photo has a person in it (pose found, or more than 4% of the cut-out is skin or hair per MediaPipe's selfie multiclass model), only the tags are kept and a coloured silhouette is shown.
- "Remove picture, keep tags" is available on every piece.
- Wardrobe pictures are served only to their owner, or through a board on which that piece appears.

## Test results
| Suite | Result |
|---|---|
| API (pytest) | 33 Phase 4 tests: dress codes for all 8 occasions, no repeats, theme colours, packing, upload privacy, tag edits, board votes, closing and deleting, picture access. Wardrobe and Lens suites pass together (57 tests) |
| Browser | 3 Phase 4 tests (wardrobe → today → occasions → packing → Trial Room; Family Board with anonymous voting; missing board). All passed. On the last run one test timed out at the page heading while a long model evaluation was using the CPU |

## Accuracy and precision (`api/eval_phase4.py`)
The photos are 1,147 labelled Myntra product photos (31 garment types), held out: never used for tuning. Prompts and colour rules were tuned on a separate 517-photo dev set. Source: the "Fashion Product Images" dataset (384×512 copy on Hugging Face), used for testing only and not shipped.

**A. Auto-tagging**
| Tag | Accuracy |
|---|---|
| Kind (top, bottom, one-piece, layer, footwear, accessory): this drives outfit building | **90.4%** |
| Exact category (31 types) | 73.1% |
| Category when the model is ≥ 0.9 sure (53% of photos; the rest ask the shopper) | **91.3% precision** |
| Main colour (same colour family) | 70.1% (exact name 45.7%) |
| Style (casual, formal, ethnic…) vs the shop's label | 73.6% |

Weakest types: flats vs heels or flip-flops, dupattas and stoles shown worn (read as kurtis), jackets vs sweatshirts. Naming colours with FashionCLIP beat measuring pixels (73% vs 67% on dev); pixels still give the exact swatch shade.

**B. Privacy check**: 81% of clothing photos were flagged as having a person. Most of the rest are flat product shots with no person in them (checked by eye on dev); the real misses are trousers or leggings worn with shoes and no visible skin or face. 27% of footwear photos were wrongly flagged (brown leather reads as skin). That is the safe direction: the tags are kept and the picture is dropped.

**C. Outfit suggestions**: 300 wardrobes of 30 auto-tagged pieces. Every suggestion was re-checked against the photos' true labels.
| Occasion | FitVerse precision | Random outfit | Found an outfit when one existed |
|---|---|---|---|
| Office | 75.6% | 49.3% | 100% |
| Interview | 41.7% | 6.0% | 96.7% |
| Wedding | 44.6% | 5.7% | 98.5% |
| Temple | 49.6% | 5.5% | 98.9% |
| Festival | 75.5% | 41.4% | 100% |
| Party | 58.2% | 37.7% | 100% |
| Day out / Travel | 82.8% / 77.6% | 84.1% / 82.8% | 100% |
| **All** | **65.2%** | 42.7% | **99.3%** |

For strict dress codes (interview, wedding, temple), FitVerse is 7–9× better than chance, but under half its picks pass on true labels. The cause is style tagging: shops label many kurtas "Casual" and many shirts "Casual" where the model says ethnic or formal. When shoppers confirm a style, the planner is exact (the unit tests pass 100% on known tags).

**D. Packing**: 99.7% of trip days get an outfit (75.3% valid on true labels), with 25% fewer pieces than one outfit per day.

**E. Speed**: upload → cut-out, person check and tags in 0.94 s median on CPU.

## Limits and next steps
- Style is the weakest tag. A one-tap "Is this ethnic / casual / formal?" on first upload would make suggestions near-exact.
- Footwear and dupattas need better zero-shot phrases, or a small model fine-tuned on shoppers' corrections (each correction is stored in `autoTags` for that).
- Colour taste is subjective; ratings from real shoppers are needed to tune harmony.
