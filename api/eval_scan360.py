"""360 Body Scan vs the 2-photo scan, on realistic 3D bodies (Anny, Apache-2.0 + CC0).

Run with the Anny environment:
  C:\\fitverse-ai\\venv-anny\\Scripts\\python eval_scan360.py [bodies]

For each random adult body:
  truth   tape length at each level = perimeter of the convex outline of the torso cross-section
          (what a tape reads: it bridges hollows). Chest = fullest level in the chest band, waist =
          narrowest in the waist band, hip = fullest in the hip band, neck = narrowest in the neck
          band (bands relative to the shoulder and hip joints, as in measure/geometry.py).
  old     2-photo scan: front width + side depth → ellipse perimeter (Ramanujan).
  new     360 scan: outline widths from K frames as the person turns → π × mean width.
Both see the same noisy widths: outline width ±1.5% (segmentation), scale ±0.5% per frame (head
and feet detection), and the 360 scan's turn angles are estimated with ±10° error.
Arms are left out (the scan asks for arms out to the sides, above the chest band).
"""

import sys
import time
from pathlib import Path

import numpy as np
import torch
from scipy.spatial import ConvexHull

import importlib.util  # noqa: E402

# Load the maths module by file, so this runs without the API's own dependencies.
_spec = importlib.util.spec_from_file_location("turn360", Path(__file__).parent / "fitverse_api" / "measure" / "turn360.py")
_t360 = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_t360)
coverage_gap, tape_length = _t360.coverage_gap, _t360.tape_length

import anny  # noqa: E402

N = int(sys.argv[1]) if len(sys.argv) > 1 else 200
rng = np.random.default_rng(42)
torch.manual_seed(0)


def ramanujan(w, d):
    a, b = w / 2, d / 2
    return np.pi * (3 * (a + b) - np.sqrt((3 * a + b) * (a + 3 * b)))


def main():
    t0 = time.time()
    m = anny.create_fullbody_model()
    labels = m.bone_labels
    arm_bones = [i for i, l in enumerate(labels) if any(k in l for k in ("upperarm", "lowerarm", "wrist", "finger", "metacarpal", "hand"))]
    wts = m.vertex_bone_weights.numpy()
    idx = m.vertex_bone_indices.numpy()
    arm_w = np.zeros(len(wts))
    for b in arm_bones:
        arm_w += (wts * (idx == b)).sum(1)
    torso_v = arm_w < 0.3
    i_sh = [labels.index("upperarm01.L"), labels.index("upperarm01.R")]
    i_hp = [labels.index("upperleg01.L"), labels.index("upperleg01.R")]
    print(f"Anny loaded in {time.time() - t0:.0f} s; {torso_v.sum()} of {len(torso_v)} vertices kept (arms removed)")

    rows = {"chest": (0.25, 0.45, "max"), "waist": (0.50, 0.90, "min"), "hip": (0.85, 1.30, "max"), "neck": (-0.45, -0.12, "min")}
    errs = {k: {"old": [], "new8": [], "new12": [], "new12_clean": []} for k in rows}
    pairs = {k: [] for k in rows}
    batch = 25
    done = 0
    while done < N:
        B = min(batch, N - done)
        ph = {
            "gender": torch.tensor(rng.uniform(0, 1, B)), "age": torch.tensor(rng.uniform(0.45, 0.85, B)),
            "muscle": torch.tensor(rng.uniform(0.2, 0.8, B)), "weight": torch.tensor(rng.uniform(0.1, 0.9, B)),
            "height": torch.tensor(rng.uniform(0.3, 0.7, B)), "proportions": torch.tensor(rng.uniform(0.3, 0.7, B)),
        }
        with torch.no_grad():
            out = m(phenotype_kwargs=ph)
        V = out["vertices"].numpy() * 100.0          # cm; z is up
        heads = out["rest_bone_heads"].numpy() * 100.0
        for bi in range(B):
            v = V[bi][torso_v]
            sh_z = heads[bi, i_sh, 2].mean()
            hp_z = heads[bi, i_hp, 2].mean()
            L = sh_z - hp_z
            truth, old, new8, new12, clean = {}, {}, {}, {}, {}
            for name, (t0_, t1_, pick) in rows.items():
                cands = []
                for t in np.arange(t0_, t1_ + 1e-9, 0.025):
                    z = sh_z - t * L
                    sl = v[np.abs(v[:, 2] - z) < 0.6][:, :2]
                    if len(sl) < 12:
                        continue
                    hull = ConvexHull(sl)
                    true_p = hull.area  # in 2D, "area" is the perimeter
                    # widths seen from angle θ (camera looks along +y, image x = x·cosθ - y·sinθ)
                    def widths(ths, noise=True):
                        proj = sl[:, 0][None, :] * np.cos(ths)[:, None] - sl[:, 1][None, :] * np.sin(ths)[:, None]
                        w = proj.max(1) - proj.min(1)
                        if noise:
                            w = w * (1 + rng.normal(0, 0.015, len(ths))) * (1 + rng.normal(0, 0.005, len(ths)))
                        return w
                    w0, w90 = widths(np.array([0.0, np.pi / 2]))
                    old_p = ramanujan(w0, w90)
                    res = {}
                    for K in (8, 12):
                        th = np.arange(K) * 2 * np.pi / K + rng.uniform(0, 2 * np.pi)
                        est = th + np.radians(rng.normal(0, 10, K))   # turn angle as estimated
                        res[K] = tape_length(est, widths(th))
                    th = np.arange(12) * 2 * np.pi / 12
                    res["clean"] = tape_length(th, widths(th, noise=False))
                    cands.append((true_p, old_p, res[8], res[12], res["clean"]))
                if not cands:
                    continue
                arr = np.array(cands)
                # each method picks its own level (fullest / narrowest), like a person with a tape
                f = np.argmax if pick == "max" else np.argmin
                truth[name] = arr[f(arr[:, 0]), 0]
                for j, key in ((1, "old"), (2, "new8"), (3, "new12"), (4, "new12_clean")):
                    errs[name][key].append(arr[f(arr[:, j]), j] - truth[name])
                pairs[name].append((arr[f(arr[:, 1]), 1], truth[name]))
        done += B
        print(f"  {done}/{N} bodies", flush=True)

    print(f"\n{N} bodies. Error = estimate - tape truth (cm). MAE | within 2 cm | mean bias")
    for name in rows:
        print(f"  {name}")
        for key, label in (("old", "2 photos (front + side)"), ("new8", "360, 8 frames"), ("new12", "360, 12 frames"),
                           ("new12_clean", "360, 12 frames, no noise")):
            e = np.array(errs[name][key])
            print(f"    {label:<28} {np.mean(np.abs(e)):5.2f} | {np.mean(np.abs(e) < 2):6.1%} | {np.mean(e):+5.2f}")
    calibrate(pairs)


def calibrate(pairs):
    """2-photo scan calibration: fit truth/estimate on the first half of the bodies, test on the rest."""
    print()
    print("2-photo scan with a calibration factor (fit on half the bodies, tested on the other half)")
    out = {}
    for name, pr in pairs.items():
        pr = np.array(pr)
        h = len(pr) // 2
        k = float(np.median(pr[:h, 1] / pr[:h, 0]))
        e = pr[h:, 0] * k - pr[h:, 1]
        out[name] = round(k, 3)
        print(f"  {name:<6} factor {k:.3f}: MAE {np.mean(np.abs(e)):.2f} cm, within 2 cm {np.mean(np.abs(e) < 2):.1%}, bias {np.mean(e):+.2f}")
    print("  CAL =", out)


if __name__ == "__main__":
    main()
