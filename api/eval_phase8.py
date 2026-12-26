"""Phase 8 (Tailor & Maker Network) evaluation.

A. Nearby search (Tailor Connect). 3,000 tailors are put in the test database around six Indian
   cities, and 600 searches are run through the real endpoint (GET /api/v1/tailors) at random
   points with radii from 1 to 50 km. The ground truth is a brute-force check of every tailor with
   an independent formula (spherical law of cosines). Reported: precision and recall of the set of
   tailors returned, whether the order is nearest first, and how far the distances shown are from
   the true distance on the WGS-84 ellipsoid (Vincenty), the shape of the Earth GPS uses.

B. Bulk Fitting sizes. A simulation, so the true answer is known (same body model as Phase 2):
   20,000 people in groups of 40, each group with either the FitVerse standard chart or a random
   supplier chart. "True size" = the engine's pick with the true body. Three ways of getting
   measurements are compared:
     - Body Scan (saved measurements): ~1 cm error, 10 % of scans with arms against the body
       (~5 cm on chest/waist/hip), from the Phase 1 results.
     - Tape at home (typed into the link): 2 cm error, and 15 % measure over clothes (+3 cm).
       These figures are assumptions, not measured; they are stated so they can be checked.
     - Baseline: a chest-only S/M/L chart, the way groups are often sized today.
   Reported: exact size, within one size, and pieces in the wrong size per 40-person order.

Run: .venv/Scripts/python eval_phase8.py   (uses the fitverse_test database, never the real one)
"""

import math
import sys
import time
from collections import Counter
from pathlib import Path

import numpy as np
from sqlalchemy import select

sys.path.insert(0, str(Path(__file__).parent))
from fitverse_api import create_app, fit  # noqa: E402
from fitverse_api.config import TestConfig  # noqa: E402
from fitverse_api.db import Base, SessionLocal  # noqa: E402
from fitverse_api.extensions import limiter  # noqa: E402
from fitverse_api.models import Tailor, User  # noqa: E402
from fitverse_api.db import utcnow  # noqa: E402

rng = np.random.default_rng(2026)
DEBUG = '--debug' in sys.argv
R = 6371.0088
CITIES = {"Tiruchirappalli": (10.7905, 78.7047), "Chennai": (13.0827, 80.2707), "Delhi": (28.6139, 77.2090),
          "Mumbai": (19.0760, 72.8777), "Guwahati": (26.1445, 91.7362), "Srinagar": (34.0837, 74.7973)}


# ------------------------------------------------------------------ A. nearby search

def cosines_km(lat1, lng1, lat2, lng2):
    """Spherical law of cosines: a different formula from the server's haversine, same sphere."""
    p1, p2, dl = math.radians(lat1), math.radians(lat2), math.radians(lng2 - lng1)
    c = math.sin(p1) * math.sin(p2) + math.cos(p1) * math.cos(p2) * math.cos(dl)
    return R * math.acos(max(-1.0, min(1.0, c)))


def vincenty_km(lat1, lng1, lat2, lng2):
    """Distance on the WGS-84 ellipsoid (Vincenty's inverse formula)."""
    a, f = 6378137.0, 1 / 298.257223563
    b = a * (1 - f)
    L = math.radians(lng2 - lng1)
    U1, U2 = math.atan((1 - f) * math.tan(math.radians(lat1))), math.atan((1 - f) * math.tan(math.radians(lat2)))
    sU1, cU1, sU2, cU2 = math.sin(U1), math.cos(U1), math.sin(U2), math.cos(U2)
    lam = L
    for _ in range(200):
        sl, cl = math.sin(lam), math.cos(lam)
        ss = math.hypot(cU2 * sl, cU1 * sU2 - sU1 * cU2 * cl)
        if ss == 0:
            return 0.0
        cs = sU1 * sU2 + cU1 * cU2 * cl
        sig = math.atan2(ss, cs)
        sa = cU1 * cU2 * sl / ss
        c2a = 1 - sa * sa
        c2sm = cs - 2 * sU1 * sU2 / c2a if c2a else 0.0
        C = f / 16 * c2a * (4 + f * (4 - 3 * c2a))
        prev, lam = lam, L + (1 - C) * f * sa * (sig + C * ss * (c2sm + C * cs * (-1 + 2 * c2sm * c2sm)))
        if abs(lam - prev) < 1e-12:
            break
    u2 = c2a * (a * a - b * b) / (b * b)
    A = 1 + u2 / 16384 * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)))
    B = u2 / 1024 * (256 + u2 * (-128 + u2 * (74 - 47 * u2)))
    ds = B * ss * (c2sm + B / 4 * (cs * (-1 + 2 * c2sm * c2sm) - B / 6 * c2sm * (-3 + 4 * ss * ss) * (-3 + 4 * c2sm * c2sm)))
    return b * A * (sig - ds) / 1000


def offset(lat, lng, km, bearing):
    d, th, p1, l1 = km / R, math.radians(bearing), math.radians(lat), math.radians(lng)
    p2 = math.asin(math.sin(p1) * math.cos(d) + math.cos(p1) * math.sin(d) * math.cos(th))
    l2 = l1 + math.atan2(math.sin(th) * math.sin(d) * math.cos(p1), math.cos(d) - math.sin(p1) * math.sin(p2))
    return math.degrees(p2), math.degrees(l2)


def seed_tailors(n=3000):
    now = utcnow()
    users = [User(email=f"t{i}@eval.example", name=f"Tailor {i}", password_hash="x", privacy_accepted_at=now) for i in range(n)]
    SessionLocal.add_all(users)
    SessionLocal.flush()
    cities = list(CITIES.values())
    rows = []
    for i, u in enumerate(users):
        c = cities[i % len(cities)]
        # most tailors within ~15 km of the centre, some out to 80 km
        km = abs(rng.normal(0, 8)) if rng.random() < 0.85 else rng.uniform(15, 80)
        lat, lng = offset(c[0], c[1], km, rng.uniform(0, 360))
        svc = {s: 100 for s in rng.choice(["alteration", "blouse", "kurta", "kurti", "shirt", "dress", "fall_pico"], size=rng.integers(1, 4), replace=False)}
        rows.append(Tailor(owner_id=u.id, name=f"Tailor {i}", slug=f"eval-{i}", phone="9843012345", address="1, Main Road", area="Area",
                           city="City", pincode="600001", lat=lat, lng=lng, services=svc, languages=["ta"], accepting=True,
                           women_run=bool(rng.random() < 0.3), home_visit=bool(rng.random() < 0.4)))
    SessionLocal.add_all(rows)
    SessionLocal.commit()
    SessionLocal.remove()   # read positions back as the server will see them
    return [(t.slug, t.lat, t.lng, t.services, t.women_run) for t in SessionLocal.scalars(select(Tailor))]


def eval_search(client, tailors, queries=600):
    tp = fp = fn = 0
    order_ok = 0
    capped = 0
    errs_cos, errs_ell = [], []
    pos_of = {s: (tl, tg) for s, tl, tg, _, _ in tailors}
    radii = [1, 2, 5, 10, 25, 50]
    cities = list(CITIES.values())
    t0 = time.perf_counter()
    for q in range(queries):
        c = cities[q % len(cities)]
        lat, lng = offset(c[0], c[1], abs(rng.normal(0, 10)), rng.uniform(0, 360))
        radius = radii[q % len(radii)]
        service = rng.choice([None, "blouse", "alteration"]) if q % 3 == 0 else None
        women = q % 5 == 0
        url = f"/api/v1/tailors?lat={lat}&lng={lng}&radius={radius}" + (f"&service={service}" if service else "") + ("&women=1" if women else "")
        got = client.get(url).get_json()["tailors"]
        truth = sorted(((cosines_km(lat, lng, tl, tg), s) for s, tl, tg, sv, w in tailors
                        if (not service or service in sv) and (not women or w)), key=lambda x: x[0])
        truth = [x for x in truth if x[0] <= radius]
        if len(truth) > 50:
            capped += 1
        want = {s for _, s in truth[:50]}
        have = [t["slug"] for t in got]
        tp += len(want & set(have))
        fp += len(set(have) - want)
        fn += len(want - set(have))
        if want != set(have) and DEBUG:
            d = {s: x for x, s in truth}
            print("  mismatch r=%s n=%d extra=%s missed=%s 50th=%.6f" % (radius, len(truth), [(s, round(cosines_km(lat, lng, *pos_of[s]), 6)) for s in set(have) - want],
                  [(s, round(d[s], 6)) for s in want - set(have)], truth[min(49, len(truth) - 1)][0]))
        dists = [t["distanceKm"] for t in got]
        order_ok += dists == sorted(dists)
        pos = {s: (tl, tg) for s, tl, tg, _, _ in tailors}
        for t in got:
            tl, tg = pos[t["slug"]]
            true_cos, true_ell = cosines_km(lat, lng, tl, tg), vincenty_km(lat, lng, tl, tg)
            errs_cos.append(abs(t["distanceKm"] - true_cos))
            errs_ell.append((abs(t["distanceKm"] - true_ell), abs(true_cos - true_ell), true_ell))
    ms = (time.perf_counter() - t0) / queries * 1000
    precision, recall = tp / max(1, tp + fp), tp / max(1, tp + fn)
    print(f"A. Nearby search: {len(tailors):,} tailors, {queries} searches (radius 1–50 km, filters on 1 in 3), {ms:.1f} ms each")
    print(f"   precision {precision:.4f}  recall {recall:.4f}  ({tp:,} found, {fp} extra, {fn} missed; {capped} searches hit the 50 cap)")
    print(f"   nearest first in {order_ok}/{queries} searches")
    print(f"   distance shown vs the same sphere: largest gap {max(errs_cos) * 1000:.1f} m (the API rounds to 0.1 km)")
    e = np.array(errs_ell)
    shown, sphere, true = e[:, 0] * 1000, e[:, 1] * 1000, e[:, 2]
    print(f"   distance shown vs WGS-84 ellipsoid (true ground distance): mean {shown.mean():.0f} m, 95th pct {np.percentile(shown, 95):.0f} m, "
          f"worst {shown.max():.0f} m")
    print(f"   of which the sphere itself (before rounding): mean {sphere.mean():.1f} m, worst {sphere.max():.1f} m "
          f"= {(sphere / 1000 / np.maximum(true, 1e-9)).max() * 100:.2f} % of the distance at most")
    return precision, recall


# ------------------------------------------------------------------ B. Bulk Fitting sizes

LABELS = ["XS", "S", "M", "L", "XL", "XXL"]


def body():
    chest = rng.normal(94, 9)
    return {"chest": chest, "waist": chest - rng.uniform(6, 20), "hip": chest + rng.normal(3, 5),
            "shoulder": 41 + (chest - 96) * 0.18 + rng.normal(0, 1.5), "sleeve": rng.normal(59, 2.5), "inseam": rng.normal(77, 4)}


def supplier_chart(category):
    lo, hi = fit.CATEGORIES[category].get("chest", (4, 12))
    wl, wh = fit.CATEGORIES[category].get("waist", (4, 14))
    base, step = 96 + (lo + hi) / 2 + rng.normal(0, 3), rng.uniform(5, 6)
    return [(label, {"chest": base + (i - 2) * step, "waist": base - 13 + (wl + wh) / 2 - (lo + hi) / 2 + (i - 2) * step,
                     "hip": base + 3 + (i - 2) * step}) for i, label in enumerate(LABELS)]


def standard(category):
    return [(r["label"], {k: v for k, v in r.items() if k != "label"}) for r in fit.standard_chart(category)]


def scan(true):
    arms = rng.random() < 0.10
    return {k: v + rng.normal(0, 5.0 if arms and k in ("chest", "waist", "hip") else 2.5 if k == "inseam" else 1.0) for k, v in true.items()}


def tape(true):
    over = 3.0 if rng.random() < 0.15 else 0.0
    return {k: v + rng.normal(0, 2.0) + (over if k in ("chest", "waist", "hip") else 0) for k, v in true.items()}


def chest_only(true, chart):
    """Baseline: pick the size whose chest is closest to body chest + 10 cm (a common rule of thumb)."""
    return min(chart, key=lambda s: abs(s[1]["chest"] - (true["chest"] + 10)))[0]


def needed(category):
    keys = ["chest", "waist"] + (["hip"] if category in ("kurta", "kurti", "dress") else [])
    return keys


def eval_bulk(people=20_000, group=40):
    cats = ["shirt", "kurta", "kurti", "blouse"]
    methods = ("Body Scan", "Tape at home", "Chest-only chart")
    exact = Counter(); near = Counter(); wrong_pieces = {m: [] for m in methods}
    by_chart = {"standard": Counter(), "supplier": Counter()}; by_chart_n = Counter()
    for gi in range(people // group):
        cat = cats[gi % len(cats)]
        kind = "standard" if gi % 2 == 0 else "supplier"
        chart = standard(cat) if kind == "standard" else supplier_chart(cat)
        order = [lab for lab, _ in chart]
        keys = needed(cat)
        counts = {m: Counter() for m in methods}; truth_counts = Counter()
        for _ in range(group):
            t = body()
            pick = lambda b: fit.recommend({k: b[k] for k in keys}, chart, cat)[0].label  # noqa: E731
            truth = pick(t)
            truth_counts[truth] += 1
            got = {"Body Scan": pick(scan(t)), "Tape at home": pick(tape(t)), "Chest-only chart": chest_only(t, chart)}
            for m, g in got.items():
                exact[m] += g == truth
                near[m] += abs(order.index(g) - order.index(truth)) <= 1
                counts[m][g] += 1
            by_chart[kind]["Tape at home"] += got["Tape at home"] == truth
            by_chart_n[kind] += 1
        for m in methods:
            # pieces that would be in the wrong size if the organiser orders by these totals
            wrong_pieces[m].append(sum(abs(counts[m][s] - truth_counts[s]) for s in order) / 2)
    n = (people // group) * group
    print(f"\nB. Bulk Fitting: {n:,} people in {n // group} groups of {group} (shirt, kurta, kurti, blouse; standard and supplier charts)")
    print(f"   {'method':<18}{'exact size':>12}{'within one':>12}{'wrong pieces per 40':>22}")
    for m in methods:
        w = np.array(wrong_pieces[m])
        print(f"   {m:<18}{exact[m] / n:>12.1%}{near[m] / n:>12.1%}{w.mean():>14.1f} (p90 {np.percentile(w, 90):.0f})")
    for k in by_chart:
        print(f"   tape at home, {k} chart: exact {by_chart[k]['Tape at home'] / by_chart_n[k]:.1%}")
    return exact, n


def main():
    app = create_app(TestConfig)
    engine = app.extensions["engine"]
    assert "fitverse_test" in str(engine.url), "the evaluation must never run against the real database"
    limiter.enabled = False
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    try:
        with app.app_context():
            tailors = seed_tailors()
        with app.test_client() as client:
            eval_search(client, tailors)
    finally:
        SessionLocal.remove()
        Base.metadata.drop_all(engine)
    eval_bulk()


if __name__ == "__main__":
    main()
