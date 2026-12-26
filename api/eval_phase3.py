"""Phase 3 evaluation: Realistic Try-On (Leffa on the local GPU) speed and quality.

For each person photo × garment × setting, a real try-on runs on the GPU service, then:
- time (s);
- garment colour fidelity: ΔE (CIE76, Lab) between the garment photo's average colour and the
  average colour of the region the model changed. Under ~10 is "same colour" to most eyes;
- person preservation: PSNR (dB) of the head band (top 15% of the frame) and the floor band
  (bottom 8%), which try-on must leave alone. Above ~30 dB is visually unchanged.

Run with the service up:  python eval_phase3.py <folder with person-*.jpg> [--quick]
"""

import io
import sys
import time
from pathlib import Path

import cv2
import numpy as np
import requests

sys.path.insert(0, str(Path(__file__).parent))
from fitverse_api.measure import garment as garment_mod  # noqa: E402

import os
URL = os.environ.get("TRYON_URL", "http://127.0.0.1:5200")  # 5201 = FASHN VTON


def resize_and_center(img, w=768, h=1024):
    """Same framing Leffa uses, so input and output line up pixel for pixel."""
    if img.ndim == 2:
        img = cv2.cvtColor(img, cv2.COLOR_GRAY2RGB)
    s = min(h / img.shape[0], w / img.shape[1])
    r = cv2.resize(img, (int(img.shape[1] * s), int(img.shape[0] * s)), interpolation=cv2.INTER_CUBIC)
    out = np.full((h, w, 3), 255, np.uint8)
    t, l = (h - r.shape[0]) // 2, (w - r.shape[1]) // 2
    out[t:t + r.shape[0], l:l + r.shape[1]] = r
    return out


def garment_photo(shape: str, color) -> tuple[bytes, np.ndarray]:
    """A product photo on white and its true average colour (RGB)."""
    polys = {
        "tee": [(146, 18), (254, 18), (330, 40), (394, 120), (340, 156), (306, 120), (306, 400), (94, 400), (94, 120), (60, 156), (6, 120), (70, 40)],
        "dress": [(136, 20), (264, 20), (300, 34), (336, 92), (304, 112), (290, 96), (286, 230), (380, 580), (20, 580), (114, 230), (110, 96), (96, 112), (64, 92), (100, 34)],
    }
    img = np.full((640, 420, 3), 255, np.uint8)
    pts = (np.array(polys[shape]) + [10, 20]).astype(np.int32)
    cv2.fillPoly(img, [pts], color[::-1])  # BGR
    return cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 95])[1].tobytes(), np.array(color, float)


def lab(rgb):
    return cv2.cvtColor(np.uint8([[np.clip(rgb, 0, 255)]]), cv2.COLOR_RGB2LAB)[0, 0].astype(float) * [100 / 255, 1, 1] - [0, 128, 128]


def psnr(a, b):
    mse = np.mean((a.astype(float) - b.astype(float)) ** 2)
    return 99.0 if mse == 0 else 10 * np.log10(255 ** 2 / mse)


def run(person_bytes, garment_bytes, category, steps, fast):
    t = time.time()
    r = requests.post(f"{URL}/tryon", files={"person": ("p.jpg", person_bytes), "garment": ("g.jpg", garment_bytes)},
                      data={"category": category, "steps": str(steps), "fast": "1" if fast else "0"}, timeout=900)
    r.raise_for_status()
    out = cv2.cvtColor(cv2.imdecode(np.frombuffer(r.content, np.uint8), cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB)
    return out, time.time() - t


def main():
    folder = Path(sys.argv[1])
    quick = "--quick" in sys.argv
    people = sorted(folder.glob("person-*.jpg"))[: 1 if quick else 2]
    garments = [("tee", (40, 150, 60), "upper_body"), ("dress", (200, 40, 40), "dresses")][: 1 if quick else 2]
    settings = ([("fast · 20 steps", 20, False), ("best · 30 steps", 30, False)] if ":5201" in URL
                else [("fast · 16 steps", 16, False), ("best · 30 steps", 30, False)])
    rows = []
    for person in people:
        pb = person.read_bytes()
        src = resize_and_center(cv2.cvtColor(cv2.imdecode(np.frombuffer(pb, np.uint8), cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB))
        for gname, color, cat in garments:
            gb, true_rgb = garment_photo(gname, color)
            for label, steps, fast in settings:
                out, secs = run(pb, gb, cat, steps, fast)
                if out.shape[:2] != src.shape[:2]:
                    # FASHN returns the whole photo at its own size (same proportions), not
                    # Leffa's 768x1024 letterbox: compare against the original at that size.
                    orig = cv2.cvtColor(cv2.imdecode(np.frombuffer(pb, np.uint8), cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB)
                    src = cv2.resize(orig, (out.shape[1], out.shape[0]), interpolation=cv2.INTER_AREA)
                diff = np.abs(out.astype(int) - src.astype(int)).sum(axis=2)
                changed = cv2.morphologyEx((diff > 60).astype(np.uint8), cv2.MORPH_OPEN, np.ones((7, 7), np.uint8)).astype(bool)
                de = float(np.linalg.norm(lab(out[changed].mean(axis=0)) - lab(true_rgb))) if changed.sum() > 500 else float("nan")
                head = psnr(out[: int(0.15 * 1024)], src[: int(0.15 * 1024)])
                floor = psnr(out[-int(0.08 * 1024):], src[-int(0.08 * 1024):])
                rows.append((person.name, gname, label, secs, de, head, floor))
                print(f"{person.name:<20} {gname:<6} {label:<16} {secs:6.1f}s  colour dE {de:5.1f}  head PSNR {head:5.1f} dB  floor PSNR {floor:5.1f} dB", flush=True)
                out_path = folder / f"out-{person.stem}-{gname}-{steps}.jpg"
                cv2.imwrite(str(out_path), cv2.cvtColor(out, cv2.COLOR_RGB2BGR))
    print("\nSummary by setting")
    for label, _, _ in settings:
        r = [x for x in rows if x[2] == label]
        print(f"  {label:<16} time {np.mean([x[3] for x in r]):6.1f}s   colour dE {np.nanmean([x[4] for x in r]):5.1f}   "
              f"head PSNR {np.mean([x[5] for x in r]):5.1f} dB   floor PSNR {np.mean([x[6] for x in r]):5.1f} dB")


if __name__ == "__main__":
    main()
