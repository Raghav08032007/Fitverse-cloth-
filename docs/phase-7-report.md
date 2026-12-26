# Phase 7 · Design Studio: report

Date: 2026-12-04

## Features, end to end
| Feature | What works |
|---|---|
| **Design Studio** (`/studio/designs`) | Start from a kurta, short kurti, blouse, shirt or A-line dress. Choose the neckline (round, V, boat, square, sweetheart, keyhole back), sleeve length and style (straight, puff, bell), fit (slim, regular, relaxed), shape (straight, fitted, A-line, flared), slits, fabric, colour, print (block, bandhani, ikat, paisley, polka dots, stripes, checks, floral; all drawn from code, no AI images) and a border colour. **Drag** the neckline, sleeve and hem handles on the drawing (arrow keys work too), and **drag a colour** onto the garment or its border. Flip between **Flat** and **3D**: the 3D view wraps the same drawing onto a display form you can turn |
| **Describe it** | Type a sentence such as "mustard yellow A-line kurti with bell sleeves and a maroon border" and press **Make it**. We show what we understood, then you adjust it. It's a rule parser, not an AI model, so it is fast and predictable |
| **Try Your Design** | **Try it on** opens the Trial Room with your design as a garment (front and back), just like a product photo. The same picture works for the realistic AI try-on |
| **Spec Sheet** (`/studio/designs/:id/spec`) | A printable A4 page with front and back drawings and every measurement a tailor needs (chest, waist, hip, hem, length, shoulder, sleeve, opening, armhole, neck depth, slits), in **Tamil and English**, made from **your latest measurements** with the ease for the fit you picked. It also gives fabric needed for 110 and 140 cm widths, including shrinkage. You can switch to standard size M. Measurements you haven't given are named and filled from size M |
| **Trend Board** (`/trends`) | Published designs, sorted by **Rising** (recent votes count more), **Top** or **New**, with garment filters. Vote, **Remix** (copies the design into your studio and credits the original), Try it on, or report it. Three reports hide a design until its owner edits it. Anyone can look; voting, remixing and reporting need an account. You can't vote for your own design. Only first names are shown |
| **Brand summary** (`GET /brand/trends`) | For brands: the most-voted garments, colours, necklines, prints and sleeve lengths from the last 30 days |

**No new packages were added.** The editor uses SVG handles over a Canvas 2D drawing, and the 3D view uses three.js, which was already installed. The full-size **paper pattern** (FreeSewing, MIT) is not built: installing it waits for your approval.

## Accuracy and precision

### Spec sheet maths (hand-calculated)
Four designs on three bodies were worked out by hand and checked against the server (`api/tests/test_designs.py`):
- a regular kurta;
- a flared sleeveless georgette dress;
- a blouse on the standard body;
- a relaxed A-line silk kurti with bell sleeves, with the hem between two body levels.

| Check | Result |
|---|---|
| Every measurement on the 4 hand-calculated sheets | **exact** (to 0.1 cm) |
| Fabric needed (110 / 140 cm) | **exact**, e.g. kurta 3.0 / 2.0 m; blouse 51.5 cm × 1.08 shrink + 0.25 m → 1.0 m |
| Lengths rise with the hem level and stay in body order | passes for every level on 3 bodies |
| Missing measurements | filled from size M and **named** on the sheet |

### The drawing matches the spec sheet
The browser draws the garment from its own copy of the maths. For 10 designs covering every template, sleeve, shape and fit, every drawn measurement was compared with the server's spec sheet (`web/e2e/phase7.spec.ts`).

| | Result |
|---|---|
| Measurements compared | **108 over 10 designs** |
| Agreeing within 0.1 cm | **108 / 108** |

### Try Your Design: the garment lands in the right place
In the Trial Room, a drawn design must be placed on the body exactly as an uploaded product photo would be. The 10 designs were drawn, saved as PNGs, and their neck, shoulder, armpit, waist and hem anchors were computed both by the server (Python, from the photo) and by the browser (TypeScript port).

| | Result |
|---|---|
| Largest anchor difference | **0.0000** of the garment box (identical on all 10) |

This is exact because the drawing has clean edges. A photographed garment has soft edges, and Phase 2 measured those separately.

### Describe it
Labelled phrases with the settings each one should produce. We tuned the parser on the dev set. The held-out set was written before tuning and checked once. One held-out miss ("mustard yellow" was read as a print colour) was fixed afterwards, so the second held-out figure is no longer blind.

| Set | Phrases fully right | Setting precision | Setting recall |
|---|---|---|---|
| Dev (40) | **40 / 40** | 100% | 100% |
| Held out (20), first run | **19 / 20** | 95.0% fully right | the one miss: print colour |
| Held out (20), after the fix | 20 / 20 | 100% | 100% |

**Caveat:** I wrote these phrases myself, so they follow the vocabulary the parser knows. Real users will write things it doesn't know, such as brand names, regional names for prints, or Tanglish. Words it doesn't recognise are ignored, and the result line ("We understood: …") shows what was taken, so nothing changes silently.

### Trend Board
| Check | Result |
|---|---|
| Top = most votes; Rising = votes halve in weight every 48 h (checked at 0, 48 and 96 h) | passes (tolerance 1e-4) |
| You can't vote for your own design; one vote per person | passes |
| Remix copies the design, credits the original, and is private until published | passes |
| Three reports hide a design; editing by the owner brings it back | passes |
| Two real browser users: publish → vote → reload keeps the vote → remix → report | passes (desktop and phone) |

### Tests
| Suite | Result |
|---|---|
| API (pytest) | **256 passed** (26 new for Phase 7) |
| Phase 7 browser tests | **8 passed**, 2 skipped by design (the two pure-calculation checks run once, on desktop) |
| Full browser regression (Phases 0–7) | **122 passed**, 5 skipped by design, **1 failed → fixed**: the Phase 6 phone test for "Hold for before" pressed the mouse at the button's off-screen position (on phones the button sits below the garment controls). The test now holds it with the keyboard, and it passes on desktop and phone. Final: 123 passed, 5 skipped, 0 failed |

## Limits, honestly
- **Tamil terms** on the spec sheet are my translations of tailoring words. A Tamil-speaking tailor should check them before launch.
- **Bicep and wrist** aren't measured by the Body Scan, so they are estimated from the chest (0.33 × chest + ease, 0.18 × chest + 4). The sheet marks them as estimates.
- **The 3D view** is the flat drawing wrapped on an oval form. It is good for seeing the colours and the back. It is not a cloth simulation, so drape and gathers are drawn rather than simulated.
- **The paper pattern** is not built yet; it needs FreeSewing (pending approval).
- **Prints** are procedural patterns, not photographs of real fabric.
- **Fixed after the report (Phase 6):** on phones, "Hold for before" was about 560 px below the photo. It is now also a button on the photo itself (phones only). The test holds it and checks the canvas pixels change and come back.
- Body Scan fix (from the start of this phase): when your height can't be estimated, a height field now appears, and typing it re-measures the same photos. It is tested on desktop and phone.
