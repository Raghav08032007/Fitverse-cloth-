"""Phase 1 (Body Scan & Live Trial Room) evaluation.

A. Measurement accuracy: 300 synthetic bodies with known measurements, with detector-like noise
   on landmarks and silhouette edges, and the height typed to the nearest cm.
B. Precision (repeatability): 40 bodies, each captured 8 times with fresh noise; the spread
   (standard deviation) of each measurement.
C. Photo quality gate: does the engine accept good captures and refuse bad ones (arms
   touching the body, feet cut off, a front photo given as the side photo)?
   Positive = accepted.
D. Cloth cut-out: 40 synthetic garment photos on varied backgrounds; pixel precision, recall
   and IoU of the cut-out against the true garment shape.
E. Real photos: body detection on public-domain full-length portraits (if present).

Synthetic bodies have elliptical cross-sections, so A and B test the pipeline's maths and
robustness, not how far real torsos differ from ellipses. Real accuracy needs people measured
with a tape (see docs/phase-1-report.md).
"""

import sys
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))

from fitverse_api.measure import garment, geometry, synthetic  # noqa: E402

KEYS = ["chest", "waist", "hip", "shoulder", "sleeve", "torso", "inseam", "outseam"]


def part_a(rng):
    errs = {k: [] for k in KEYS}
    failed = 0
    for _ in range(300):
        b = synthetic.random_body(rng)
        fm, fp, sm, sp, h = synthetic.render(b, rng, noise=True)
        try:
            r = geometry.measure(fm, fp, h, sm, sp)
        except geometry.MeasureError:
            failed += 1
            continue
        for k in KEYS:
            if k in r.values:
                errs[k].append(r.values[k] - b.truth[k])
    print("\nA. Measurement accuracy (300 synthetic bodies, noisy)")
    print(f"   bodies measured: {300 - failed}/300")
    print(f"   {'measurement':<12}{'mean abs err':>14}{'bias':>8}{'<=2 cm':>8}{'<=3 cm':>8}")
    for k in KEYS:
        e = np.array(errs[k])
        print(f"   {k:<12}{np.abs(e).mean():>11.2f} cm{e.mean():>+8.2f}{(np.abs(e) <= 2).mean():>8.0%}{(np.abs(e) <= 3).mean():>8.0%}")
    allerr = np.abs(np.concatenate([np.array(v) for v in errs.values()]))
    print(f"   ALL         {allerr.mean():>11.2f} cm{'':>8}{(allerr <= 2).mean():>8.0%}{(allerr <= 3).mean():>8.0%}")


def part_b(rng):
    sds = {k: [] for k in KEYS}
    for _ in range(40):
        b = synthetic.random_body(rng)
        vals = {k: [] for k in KEYS}
        for _ in range(8):
            fm, fp, sm, sp, h = synthetic.render(b, rng, noise=True)
            try:
                r = geometry.measure(fm, fp, h, sm, sp)
            except geometry.MeasureError:
                continue
            for k in KEYS:
                if k in r.values:
                    vals[k].append(r.values[k])
        for k in KEYS:
            if len(vals[k]) > 2:
                sds[k].append(np.std(vals[k]))
    print("\nB. Precision / repeatability (40 bodies x 8 captures)")
    print(f"   {'measurement':<12}{'typical spread (SD)':>22}")
    for k in KEYS:
        print(f"   {k:<12}{np.mean(sds[k]):>19.2f} cm")


def part_c(rng):
    """Positive = measured. Good captures and arms-against-body captures should be measured
    (the latter flagged "check this"); feet cut off and a front photo reused as the side photo
    must be refused. Also reports how accurate the arms-against-body measurements are."""
    rows, close_errs, close_flagged = [], [], 0
    for i in range(240):
        b = synthetic.random_body(rng)
        kind = i % 4
        if kind == 1:
            b.arm_angle = rng.uniform(1, 6)  # arms against the body
        fm, fp, sm, sp, h = synthetic.render(b, rng, noise=True)
        if kind == 2:  # feet cut off: body runs into the bottom edge, ankles not visible
            top, bottom = geometry.extent(fm)
            cut = int(bottom - 0.12 * (bottom - top))
            fm = fm[: cut + 1].copy()
            fm[-2:] = fm[-3]
            fp.lm[27:33, 2] = 0.1
        if kind == 3:
            sm, sp = fm, fp
        try:
            r = geometry.measure(fm, fp, h, sm, sp)
            accepted = True
            if kind == 1:
                close_flagged += any(r.confidence.get(k) == "low" for k in ("chest", "waist", "hip"))
                close_errs += [abs(r.values[k] - b.truth[k]) for k in ("chest", "waist", "hip")]
        except geometry.MeasureError:
            accepted = False
        rows.append((kind in (0, 1), accepted))
    tp = sum(1 for w, g in rows if w and g)
    tn = sum(1 for w, g in rows if not w and not g)
    fp_ = sum(1 for w, g in rows if not w and g)
    fn = sum(1 for w, g in rows if w and not g)
    print("\nC. Photo quality gate (240 captures: 60 good, 60 arms-against-body, 60 feet cut off, 60 wrong side photo)")
    print(f"   TP {tp}  TN {tn}  FP {fp_}  FN {fn}")
    print(f"   accuracy {(tp + tn) / len(rows):.1%}   precision {tp / max(1, tp + fp_):.1%}   recall {tp / max(1, tp + fn):.1%}")
    if close_errs:
        e = np.array(close_errs)
        print(f"   arms against body: flagged 'check this' {close_flagged}/60; chest/waist/hip mean abs err {e.mean():.2f} cm, <=3 cm {(e <= 3).mean():.0%}")


GARMENTS = {
    "tee": [(146, 18), (254, 18), (330, 40), (394, 120), (340, 156), (306, 120), (306, 400), (94, 400), (94, 120), (60, 156), (6, 120), (70, 40)],
    "kurta": [(150, 20), (250, 20), (318, 44), (392, 150), (352, 178), (306, 120), (304, 520), (96, 520), (94, 120), (48, 178), (8, 150), (82, 44)],
    "dress": [(136, 20), (264, 20), (300, 34), (336, 92), (304, 112), (290, 96), (286, 230), (380, 580), (20, 580), (114, 230), (110, 96), (96, 112), (64, 92), (100, 34)],
}


def garment_photo(rng, shape):
    H, W = 900, 760
    kind = rng.integers(0, 4)
    if kind == 0:
        bg = np.full((H, W, 3), rng.integers(200, 250), np.uint8)
    elif kind == 1:
        g = np.linspace(rng.integers(150, 230), rng.integers(200, 255), H).astype(np.uint8)
        bg = np.repeat(np.repeat(g[:, None, None], W, 1), 3, 2)
    elif kind == 2:  # wooden floor
        stripes = (np.sin(np.arange(W) / rng.uniform(6, 14)) * 18 + 150).astype(np.uint8)
        bg = np.dstack([np.tile(stripes, (H, 1)) * 0.6, np.tile(stripes, (H, 1)) * 0.8, np.tile(stripes, (H, 1))]).astype(np.uint8)
    else:  # dark bed sheet
        bg = (rng.normal(60, 12, (H, W, 3))).clip(0, 255).astype(np.uint8)
    pts = np.array(GARMENTS[shape], float)
    scale = rng.uniform(1.0, 1.35)
    pts = pts * scale
    pts += [rng.uniform(20, W - pts[:, 0].max() - 20), rng.uniform(20, H - pts[:, 1].max() - 20)]
    pts = pts.astype(np.int32)
    truth = np.zeros((H, W), np.uint8)
    cv2.fillPoly(truth, [pts], 1)
    shadow = cv2.GaussianBlur(np.roll(truth, (10, 8), (0, 1)).astype(np.float32), (31, 31), 10)
    img = (bg * (1 - 0.35 * shadow[..., None])).astype(np.uint8)
    color = rng.integers(20, 235, 3)
    cloth = np.full((H, W, 3), color, np.uint8)
    if rng.random() < 0.5:  # stripes or dots
        for y in range(0, H, int(rng.integers(18, 40))):
            cv2.line(cloth, (0, y), (W, y), tuple(int(c) for c in 255 - color), int(rng.integers(3, 8)))
    img[truth == 1] = cloth[truth == 1]
    return img, truth.astype(bool)


def part_d(rng):
    from PIL import Image
    ious, precs, recs = [], [], []
    shapes = list(GARMENTS)
    for i in range(40):
        img, truth = garment_photo(rng, shapes[i % 3])
        alpha = garment.cutout_alpha(Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGR2RGB)))
        pred = alpha > 127
        tp = (pred & truth).sum()
        precs.append(tp / max(1, pred.sum()))
        recs.append(tp / max(1, truth.sum()))
        ious.append(tp / max(1, (pred | truth).sum()))
    ious = np.array(ious)
    print("\nD. Cloth cut-out (40 garment photos, 4 background types)")
    print(f"   pixel precision {np.mean(precs):.1%}   recall {np.mean(recs):.1%}   mean IoU {ious.mean():.1%}   photos with IoU >= 90%: {(ious >= 0.9).mean():.0%}")


def part_e():
    from fitverse_api.measure import detector, height
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    if not folder or not folder.exists():
        print("\nE. Real photos: skipped (pass a folder of full-length photos)")
        return
    files = sorted(folder.glob("*.jpg"))
    found, measured, lines = 0, 0, []
    for f in files:
        img = detector.decode(f.read_bytes())
        try:
            mask, pose = detector.detect(img)
        except geometry.MeasureError as e:
            lines.append(f"{f.name}: {e.code}")
            continue
        found += 1
        try:
            est = height.estimate_height(img, mask, pose)
            hs = f"height est {est[0]:.0f} +/- {est[1]:.0f} cm"
        except geometry.MeasureError as e:
            est, hs = None, f"height: {e.code}"
        try:
            r = geometry.measure(mask, pose, est[0] if est else 175.0)
            measured += 1
            lines.append(f"{f.name}: measured (chest {r.values['chest']}, waist {r.values['waist']}); {hs}")
        except geometry.MeasureError as e:
            lines.append(f"{f.name}: person found, refused ({e.code}); {hs}")
    print(f"\nE. Real photos (public-domain portraits): person detected {found}/{len(files)}, measured {measured}/{found}")
    print("   (no tape truth for these people: this checks the pipeline runs on real photos, not accuracy)")
    for l in lines:
        print("   " + l)


if __name__ == "__main__":
    rng = np.random.default_rng(2026)
    part_a(rng)
    part_b(rng)
    part_c(rng)
    part_d(rng)
    part_e()
