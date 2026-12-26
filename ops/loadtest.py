"""FitVerse load test: many visitors at once against a running API (no extra packages).

  python ops/loadtest.py --base http://localhost:10000 --users 10,25,50 --seconds 30

Each virtual visitor has its own IP (sent as X-Forwarded-For, which the API trusts behind
PROXY_HOPS=2), so the per-visitor rate limits behave as they would live. Run it against a
test deployment, never the live site: it creates accounts (deleted at the end).

The mix is what a real visit does: mostly reads (session, the shop's product page with your
size, trends, your measurements and wardrobe), some writes (saving measurements), and the
occasional heavy job (a wardrobe photo cut out and tagged) at --heavy share of visits.
"""

from __future__ import annotations

import argparse
import random
import secrets
import statistics
import threading
import time
from collections import defaultdict
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
PHOTO = (ROOT / "web" / "e2e" / "fixtures" / "garment-shirt.jpg").read_bytes()


class Visitor:
    def __init__(self, base: str, n: int):
        self.base = base.rstrip("/") + "/api/v1"
        self.s = requests.Session()
        self.ip = f"49.{36 + n // 250}.{n % 250}.{random.randint(2, 250)}"
        self.s.headers["X-Forwarded-For"] = f"{self.ip}, 76.76.21.9"     # visitor, then Vercel
        self.email = f"load-{secrets.token_hex(5)}@example.com"

    def call(self, method, path, **kw):
        r = self.s.request(method, self.base + path, timeout=120, **kw)
        if "Set-Cookie" in r.headers and "fv_session=" in r.headers["Set-Cookie"]:
            # the cookie is Secure; over plain http in a test it has to be sent by hand
            self.s.headers["Cookie"] = r.headers["Set-Cookie"].split(";")[0]
        return r

    def signup(self):
        return self.call("POST", "/auth/signup", json={"name": "Load Test", "email": self.email,
                                                       "password": "Saree2026", "acceptPrivacy": True})


def setup_shop(base: str) -> tuple[Visitor, str]:
    owner = Visitor(base, 9999)
    assert owner.signup().status_code == 201
    owner.call("POST", "/brand", json={"name": f"Load Shop {secrets.token_hex(3)}", "city": "Chennai"})
    sizes = [{"label": l, "chest": c, "waist": c - 6, "hip": c + 2, "shoulder": 40 + i, "sleeve": 58 + i}
             for i, (l, c) in enumerate([("S", 98), ("M", 104), ("L", 110)])]
    p = owner.call("POST", "/brand/products", json={"sku": "LOAD-1", "name": "Kurta", "category": "kurta",
                                                     "fitStyle": "regular", "priceInr": 999, "sizes": sizes}).json()
    brand = owner.call("GET", "/brand").json()
    slug = (brand.get("brand") or brand)["slug"]
    return owner, f"/p/{slug}/{p['product']['sku']}"


def run(base: str, users: int, seconds: int, heavy: float, product: str):
    stats: dict[str, list[float]] = defaultdict(list)
    errors: dict[str, int] = defaultdict(int)
    codes: dict[int, int] = defaultdict(int)
    made: list[Visitor] = []
    lock = threading.Lock()
    stop = time.time() + seconds

    def timed(v: Visitor, name: str, method: str, path: str, **kw):
        t = time.perf_counter()
        try:
            r = v.call(method, path, **kw)
            code = r.status_code
        except requests.RequestException:
            code = 599
        ms = (time.perf_counter() - t) * 1000
        with lock:
            stats[name].append(ms)
            codes[code] += 1
            if code >= 500 or code == 429:
                errors[name] += 1

    def visitor(n: int):
        v = Visitor(base, n)
        timed(v, "sign up", "POST", "/auth/signup", json={"name": "Load Test", "email": v.email,
                                                           "password": "Saree2026", "acceptPrivacy": True})
        with lock:
            made.append(v)
        timed(v, "save measurements", "PUT", "/measurements",
              json={"values": {"height": random.randint(150, 185), "chest": random.randint(84, 110),
                               "waist": random.randint(70, 100), "hip": random.randint(88, 112)}})
        while time.time() < stop:
            r = random.random()
            if r < heavy:
                timed(v, "wardrobe photo (heavy)", "POST", "/wardrobe/items", headers={"X-FitVerse": "1"},
                      files={"photo": ("g.jpg", PHOTO)})
            elif r < 0.30:
                timed(v, "product page + my size", "GET", product)
            elif r < 0.45:
                timed(v, "session", "GET", "/auth/session")
            elif r < 0.60:
                timed(v, "my measurements", "GET", "/measurements")
            elif r < 0.72:
                timed(v, "trends", "GET", "/trends")
            elif r < 0.84:
                timed(v, "my wardrobe", "GET", "/wardrobe/items")
            elif r < 0.92:
                timed(v, "my Fit ID", "GET", "/me/fitid")
            else:
                timed(v, "save measurements", "PUT", "/measurements",
                      json={"values": {"height": 165, "chest": random.randint(84, 110), "waist": 80, "hip": 98}})
            time.sleep(random.uniform(0.2, 1.0))       # a person reads the page before the next click

    t0 = time.time()
    threads = [threading.Thread(target=visitor, args=(i,)) for i in range(users)]
    for i, t in enumerate(threads):
        t.start()
        time.sleep(0.05)                              # ramp up
    for t in threads:
        t.join()
    took = time.time() - t0
    total = sum(len(v) for v in stats.values())
    all_ms = sorted(ms for v in stats.values() for ms in v)

    def pct(xs, p):
        return xs[min(len(xs) - 1, int(len(xs) * p))]
    print(f"\n=== {users} visitors at once, {seconds}s: {total} requests, {total / took:.1f} req/s, "
          f"errors (5xx/429) {sum(errors.values())} ({100 * sum(errors.values()) / max(total, 1):.2f}%) ===")
    print(f"all requests: p50 {pct(all_ms, .5):.0f} ms  p95 {pct(all_ms, .95):.0f} ms  p99 {pct(all_ms, .99):.0f} ms")
    print(f"{'request':26s} {'n':>5s} {'p50':>7s} {'p95':>7s} {'max':>7s} {'err':>4s}")
    for name in sorted(stats, key=lambda k: -len(stats[k])):
        xs = sorted(stats[name])
        print(f"{name:26s} {len(xs):5d} {statistics.median(xs):6.0f}ms {pct(xs, .95):6.0f}ms {xs[-1]:6.0f}ms {errors[name]:4d}")
    print("status codes:", dict(sorted(codes.items())))
    for v in made:                                    # tidy up: delete the test accounts
        try:
            v.call("DELETE", "/me", json={"password": "Saree2026"})
        except requests.RequestException:
            pass
    return {"users": users, "total": total, "rps": total / took, "p50": pct(all_ms, .5), "p95": pct(all_ms, .95),
            "p99": pct(all_ms, .99), "errors": sum(errors.values())}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base", default="http://localhost:10000")
    ap.add_argument("--users", default="10,25,50")
    ap.add_argument("--seconds", type=int, default=30)
    ap.add_argument("--heavy", type=float, default=0.02, help="share of clicks that upload a wardrobe photo")
    a = ap.parse_args()
    owner, product = setup_shop(a.base)
    try:
        rows = [run(a.base, int(u), a.seconds, a.heavy, product) for u in a.users.split(",")]
    finally:
        owner.call("DELETE", "/me", json={"password": "Saree2026"})
    print("\nSUMMARY  visitors  req/s   p50    p95    p99   errors")
    for r in rows:
        print(f"         {r['users']:8d} {r['rps']:6.1f} {r['p50']:5.0f}ms {r['p95']:5.0f}ms {r['p99']:5.0f}ms {r['errors']:6d}")


if __name__ == "__main__":
    main()
