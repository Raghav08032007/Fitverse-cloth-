"""Phase 9 (Fit ID Everywhere) evaluation.

A. India Size Report accuracy. Simulated groups of people with known bodies (so the truth is known),
   from 50 to 5,000 people, 300 monthly releases each, through the real report code
   (fitverse_api.sizereport.group). Reported: how often the group is shown, error in the share of
   each size (percentage points), whether the most common size is right, error of the typical
   (median) measurements, and of the head count.

B. Privacy attacks.
   1. Singling out with the public report: the attacker knows everyone in a group of 60 except
      whether one more person (the only 3XL) joined, and guesses from the 3XL share, over 2,000
      monthly releases. The best any attacker can do is e^eps / (1 + e^eps).
   2. Averaging with a brand's chart report: a brand makes charts that only the target fits and
      averages the noisy answers. Compared: the design before this phase's fix (fresh noise of
      scale 1 per product, as many products as it likes) and now (at most 20 charts a month,
      noise scale 10, chart ledger in the database).

C. Fit ID attack battery, against the real endpoints (test database): 15 things an attacker or a
   careless store might try. Each must be refused.

Run: .venv/Scripts/python eval_phase9.py   (uses the fitverse_test database, never the real one)
"""

import math
import sys
import time
from datetime import date, timedelta
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
sys.path.insert(0, str(Path(__file__).parent / "tests"))
from fitverse_api import create_app  # noqa: E402
from fitverse_api import sizereport as sr  # noqa: E402
from fitverse_api.config import TestConfig  # noqa: E402
from fitverse_api.db import Base, SessionLocal, utcnow  # noqa: E402
from fitverse_api.extensions import limiter  # noqa: E402
from fitverse_api.models import FitIdCode  # noqa: E402

rng = np.random.default_rng(2026)
ZONES = ("height", "chest", "waist", "hip")


def bodies(n):
    """Indian women's bodies, roughly as in the Phase 2 body model (cm)."""
    chest = rng.normal(89, 8, n)
    return [{"chest": float(c), "waist": float(c - 12 + w), "hip": float(c + 6 + h), "height": float(t)}
            for c, w, h, t in zip(chest, rng.normal(0, 4, n), rng.normal(0, 4, n), rng.normal(156, 6, n))]


def release_day(i):
    return date(2000 + i // 12, i % 12 + 1, 1)


# ------------------------------------------------------------------ A. accuracy

def eval_accuracy(releases=300):
    print("A. India Size Report accuracy (each row: 300 monthly releases of a simulated group)")
    print(f"   {'people':>6} | {'shown':>6} | {'share error (pts) mean / 95th':>30} | {'top size right':>14} | {'median error (cm) mean / 95th':>30} | {'head count error':>16}")
    rows = []
    for n in (50, 100, 200, 500, 1000, 5000):
        shown = 0
        share_err, top_ok, med_err, count_err = [], [], [], []
        for i in range(releases):
            bs = bodies(n)
            true = {s: 0 for s in sr.LABELS}
            for b in bs:
                true[sr.standard_size(b)] += 1
            g = sr.group(bs, f"women|eval{n}|{i}", release_day(i))
            if not g:
                continue
            shown += 1
            got = {x["size"]: x["share"] for x in g["sizes"]}
            share_err += [abs(got[s] - 100 * true[s] / n) for s in sr.LABELS]
            top_ok.append(max(got, key=got.get) == max(true, key=true.get))
            for z, v in g["median"].items():
                med_err.append(abs(v - float(np.median([b[z] for b in bs]))))
            count_err.append(abs(g["people"] - n))
        se, me = np.array(share_err), np.array(med_err)
        med = f"{me.mean():.2f} / {np.percentile(me, 95):.1f}" if len(me) else "not shown (< 200)"
        print(f"   {n:>6} | {shown / releases:>6.1%} | {se.mean():>14.2f} / {np.percentile(se, 95):>13.2f} | {np.mean(top_ok):>14.1%} | {med:>30} | {np.mean(count_err):>12.1f} ppl")
        rows.append((n, shown / releases, se.mean(), np.percentile(se, 95), np.mean(top_ok), me.mean() if len(me) else None))
    return rows


# ------------------------------------------------------------------ B. privacy attacks

def eval_singling_out(releases=2000):
    base = [{"chest": float(c), "waist": float(c) - 12, "hip": float(c) + 6} for c in rng.normal(88, 4, 60)]
    extra = {"chest": 117.0, "waist": 103.0, "hip": 123.0}         # the only 3XL
    right = 0
    for i in range(releases):
        is_in = i % 2 == 0
        g = sr.group(base + ([extra] if is_in else []), f"women|attack|{i}", release_day(i))
        three = next(x["share"] for x in g["sizes"] if x["size"] == "3XL") if g else 0
        right += (three > 100 * 0.5 / len(base)) == is_in
    bound = math.e / (1 + math.e)
    print(f"\nB1. Singling out one person from the public report ({releases} monthly releases, group of 60)")
    print(f"    attacker right {right / releases:.1%} of the time; best possible with eps 1: {bound:.1%}; without noise: 100%")
    return right / releases, bound


def eval_brand_averaging(trials=4000):
    """The target is in the data or not (a count of 1 or 0 people fit a chart made just for them).
    The brand averages the noisy answers of all the charts it can ask about."""
    def attack(charts, scale):
        right = 0
        for t in range(trials):
            is_in = t % 2 == 0
            answers = (1 if is_in else 0) + rng.laplace(0, scale, charts)
            right += (answers.mean() > 0.5) == is_in
        return right / trials
    before = attack(200, 1.0)                                         # 200 products, fresh noise each
    after = attack(sr.BRAND_CHARTS, sr.BRAND_CHARTS / sr.BRAND_EPSILON)
    bound = math.exp(sr.BRAND_EPSILON) / (1 + math.exp(sr.BRAND_EPSILON))
    print("\nB2. A brand averaging its chart report to find one person")
    print(f"    before the fix (200 products, noise scale 1 each): attacker right {before:.1%}")
    print(f"    now ({sr.BRAND_CHARTS} charts a month, noise scale {sr.BRAND_CHARTS / sr.BRAND_EPSILON:.0f}): attacker right {after:.1%}"
          f"; best possible with eps {sr.BRAND_EPSILON:.0f}: {bound:.1%}")
    return before, after, bound


# ------------------------------------------------------------------ C. Fit ID attack battery

def eval_fitid(client):
    from test_fitid import SHIRT, WEB_CB, allow, auth_query, bearer, brand_with_client, connect, exchange, pkce, shopper

    results = []

    def check(name, refused):
        results.append((name, bool(refused)))

    c, _ = brand_with_client(client)                                 # size + profile allowed
    cb, _ = brand_with_client(client, email="b@example.com", brand="Other Brand")
    srv, secret = brand_with_client(client, email="s@example.com", brand="Server Shop", kind="server", origins=[],
                                    redirectUris=["https://shop.example.com/cb"])
    shopper(client)

    v, ch = pkce()
    _, q = allow(client, auth_query(c, ch))
    ok = exchange(client, c, q["code"], v)
    check("a code used twice", exchange(client, c, q["code"], v).status_code == 400 and ok.status_code == 200)
    v, ch = pkce()
    _, q = allow(client, auth_query(c, ch))
    check("a code with the wrong verifier", exchange(client, c, q["code"], pkce()[0]).status_code == 400)
    check("asking without PKCE", client.post(f"/api/v1/oauth/authorize?{auth_query(c, None, code_challenge_method=None)}", json={"allow": True}).status_code >= 400)
    check("PKCE 'plain' (no hashing)", client.post(f"/api/v1/oauth/authorize?{auth_query(c, 'x' * 50, code_challenge_method='plain')}", json={"allow": True}).status_code >= 400)
    check("an unregistered return address", client.post(f"/api/v1/oauth/authorize?{auth_query(c, pkce()[1], redirect='https://evil.example/cb')}", json={"allow": True}).status_code >= 400)
    r = client.post(f"/api/v1/oauth/authorize?{auth_query(c, pkce()[1], scope='size measurements')}", json={"allow": True})
    check("asking for measurements the store wasn't allowed", r.status_code >= 400 or "measurements" not in (r.get_json() or {}).get("redirect", ""))

    v, ch = pkce()
    _, q = allow(client, auth_query(c, ch))
    check("another store redeeming this store's code", exchange(client, cb, q["code"], v).status_code in (400, 401))
    v, ch = pkce()
    _, q = allow(client, auth_query(c, ch))
    SessionLocal.query(FitIdCode).update({FitIdCode.expires_at: utcnow() - timedelta(seconds=1)})
    SessionLocal.commit()
    check("an expired code (2 minutes)", exchange(client, c, q["code"], v).status_code == 400)

    t = connect(client, c, scope="size")
    me = client.get("/api/v1/fitid/me", headers=bearer(t)).get_json()
    sizes = client.get("/api/v1/fitid/sizes?sku=OX-1", headers=bearer(t)).get_json()
    check("a size-only token reading measurements", "measurements" not in me and "chest" not in str(sizes))
    client.post("/api/v1/auth/logout")
    # the other brand's product, read with this store's token
    from test_designs import login
    login(client, "b@example.com")
    client.post("/api/v1/brand/products", json={**SHIRT, "sku": "OTHER-1"})
    client.post("/api/v1/auth/logout")
    login(client, "asha@example.com")
    check("reading another brand's products", "OTHER-1" not in client.get("/api/v1/fitid/sizes?sku=OTHER-1", headers=bearer(t)).get_json()["sizes"])
    tb = connect(client, cb)
    check("two stores linking the same shopper (IDs differ)",
          client.get("/api/v1/fitid/me", headers=bearer(t)).get_json()["fitId"] != client.get("/api/v1/fitid/me", headers=bearer(tb)).get_json()["fitId"])

    t1 = connect(client, c)
    r2 = client.post("/api/v1/oauth/token", data={"grant_type": "refresh_token", "refresh_token": t1["refresh_token"], "client_id": c["clientId"]}).get_json()
    client.post("/api/v1/oauth/token", data={"grant_type": "refresh_token", "refresh_token": t1["refresh_token"], "client_id": c["clientId"]})
    check("a stolen refresh token used after the real one (all tokens cut)", client.get("/api/v1/fitid/sizes?sku=OX-1", headers=bearer(r2)).status_code == 401)

    t2 = connect(client, c)
    cid = next(s["id"] for s in client.get("/api/v1/me/fitid").get_json()["stores"] if s["brand"] == "Loom House")
    client.delete(f"/api/v1/me/fitid/{cid}")
    check("a store using a token after the shopper took access back", client.get("/api/v1/fitid/sizes?sku=OX-1", headers=bearer(t2)).status_code == 401)

    v, ch = pkce()
    _, q = allow(client, auth_query(srv, ch, redirect="https://shop.example.com/cb"))
    check("a server store without its secret", exchange(client, srv, q["code"], v, redirect="https://shop.example.com/cb").status_code == 401)
    v, ch = pkce()
    _, q = allow(client, auth_query(srv, ch, redirect="https://shop.example.com/cb"))
    check("a server store with a wrong secret", exchange(client, srv, q["code"], v, redirect="https://shop.example.com/cb", secret="fvcs_wrong").status_code == 401)

    t3 = connect(client, cb)
    client.post("/api/v1/auth/logout")
    login(client, "b@example.com")
    for cl in client.get("/api/v1/brand/fitid").get_json()["clients"]:
        client.delete(f"/api/v1/brand/fitid/{cl['id']}")
    check("tokens of a connection the brand switched off", client.get("/api/v1/fitid/sizes?sku=OTHER-1", headers=bearer(t3)).status_code == 401)

    print(f"\nC. Fit ID attack battery: {sum(r for _, r in results)} of {len(results)} refused")
    for name, r in results:
        print(f"    {'refused' if r else 'NOT REFUSED'}  {name}")
    return results


def main():
    t0 = time.time()
    app = create_app(TestConfig)
    engine = app.extensions["engine"]
    assert "fitverse_test" in str(engine.url), "the evaluation must never run against the real database"
    limiter.enabled = False
    with app.app_context():
        eval_accuracy()
        eval_singling_out()
        eval_brand_averaging()
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    try:
        with app.test_client() as client:
            eval_fitid(client)
    finally:
        SessionLocal.remove()
        Base.metadata.drop_all(engine)
    print(f"\n({time.time() - t0:.0f} s)")


if __name__ == "__main__":
    main()
