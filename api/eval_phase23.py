"""Phase 23: the FitVerse WooCommerce plugin in a real WordPress + WooCommerce shop (Docker, see
plugins/woocommerce/realshop). Each scenario does what a shop does, through WooCommerce itself
(each step its own PHP process, like a page load), then checks what FitVerse stored, and how many
order messages each step sent. Writes docs/eval-phase23.json.

    cd plugins/woocommerce/realshop && docker compose up -d      (shop set up as in its README)
    cd api && .venv/Scripts/python eval_phase23.py
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import time
from pathlib import Path

import requests
from sqlalchemy import select

from fitverse_api import create_app
from fitverse_api.db import SessionLocal
from fitverse_api.models import Brand, Sale

ROOT = Path(__file__).resolve().parent.parent
SHOP_DIR = ROOT / "plugins/woocommerce/realshop"
BRAND = json.loads((SHOP_DIR / "fitverse-brand.local.json").read_text())
API_LOG = Path(os.environ.get("FITVERSE_API_LOG", ""))
SHOP = "http://localhost:8099"
OUT = ROOT / "docs/eval-phase23.json"
ENV = {**os.environ, "MSYS_NO_PATHCONV": "1"}


def step(*args: str) -> str:
    r = subprocess.run(["docker", "compose", "exec", "-T", "cli", "wp", "eval-file", "/scripts/step.php", *args],
                       cwd=SHOP_DIR, capture_output=True, text=True, encoding="utf-8", env=ENV, timeout=180)
    out = "\n".join(line for line in (r.stdout + r.stderr).splitlines() if "sendmail" not in line).strip()
    if r.returncode != 0 or out.startswith("error") or "Fatal" in out:
        raise RuntimeError(f"step {args}: {out}")
    return out


def sends() -> int:
    """Order messages FitVerse has received so far (from its request log)."""
    if not API_LOG.is_file():
        return -1
    return sum(1 for line in API_LOG.read_text(encoding="utf-8", errors="ignore").splitlines() if '"POST /api/v1/sales ' in line)


def stored(ref: str) -> list[tuple] | None:
    with app.app_context():
        b = SessionLocal.scalar(select(Brand).where(Brand.name == BRAND["brand"]))
        rows = [(s.sku, s.size_label, s.qty, s.returned_qty, s.return_fit, s.checked_size)
                for s in SessionLocal.scalars(select(Sale).where(Sale.brand_id == b.id, Sale.order_ref == ref).order_by(Sale.line))]
        SessionLocal.remove()
    return rows or None


DEAD = "http://localhost:9"
LIVE = "http://localhost:5180"
results: list[dict] = []


def scenario(name: str, steps: list[tuple], expect, max_sends: list[int] | None = None):
    """steps: tuples of step.php arguments; "$id" is the order made by the first step."""
    oid, per_step = None, []
    try:
        for st in steps:
            st = tuple(oid if a == "$id" else a for a in st)
            before = sends()
            out = step(*st)
            time.sleep(0.3)                                   # let FitVerse's log line land
            per_step.append(sends() - before)
            if st[0] == "create":
                oid = out.strip().splitlines()[-1]
        got = stored(oid)
        ok = got == expect
        sends_ok = max_sends is None or all(a <= b for a, b in zip(per_step, max_sends))
        results.append({"scenario": name, "order": oid, "ok": ok and sends_ok, "stored": got, "expected": expect,
                        "messages per step": per_step, **({"messages allowed": max_sends} if max_sends else {})})
    except Exception as e:                                  # noqa: BLE001
        results.append({"scenario": name, "order": oid, "ok": False, "error": str(e)[:400]})
    r = results[-1]
    print(("PASS " if r["ok"] else "FAIL ") + name + ("" if r["ok"] else f"  got {r.get('stored')} want {r.get('expected')} {r.get('error', '')} {r.get('messages per step')}"))


K, T, S = "KAN-KURTA", "KAN-TOP", "KAN-SHIRT"


def row(sku, size, qty, ret=0, fit=None, checked=None):
    return (sku, size, qty, ret, fit, checked)


def run_scenarios():
    scenario("paid, then completed: sent once", [("create", "processing", f"{K}-M:1,{T}-L:2"), ("status", "$id", "completed")],
             [row(K, "M", 1), row(T, "L", 2)], [1, 0])
    scenario("refund naming an item, reason 'Too tight'", [("create", "processing", f"{K}-M:1,{T}-L:2"), ("refund", "$id", "0:1", "auto", "Too", "tight")],
             [row(K, "M", 1, 1, "small"), row(T, "L", 2)], [1, 1])
    scenario("two refunds of one line, reason in Hinglish", [("create", "completed", f"{T}-S:2"), ("refund", "$id", "0:1", "auto", "bada", "hai"),
                                                             ("refund", "$id", "0:1", "auto", "bada", "hai")],
             [row(T, "S", 2, 2, "large")])
    scenario("refund deleted by staff", [("create", "processing", f"{S}-XL:1"), ("refund", "$id", "0:1", "auto", "Too", "tight"), ("delrefund", "$id")],
             [row(S, "XL", 1)])
    scenario("status set to Refunded (WooCommerce makes the refund)", [("create", "processing", f"{K}-L:1,{S}-M:1"), ("status", "$id", "refunded")],
             [row(K, "L", 1, 1), row(S, "M", 1, 1)])
    scenario("full refund with a Tamil reason", [("create", "processing", f"{K}-S:1"), ("refund", "$id", "0:1", "auto", "ரொம்ப", "பெரிசு")],
             [row(K, "S", 1, 1, "large")])
    scenario("money back, no item named, one item", [("create", "processing", f"{T}-M:1"), ("refund", "$id", "none", "999", "chhota", "hai")],
             [row(T, "M", 1, 1, "small")])
    scenario("shipping refunded: not a return", [("create", "processing", f"{T}-M:1"), ("refund", "$id", "none", "50", "late", "delivery")],
             [row(T, "M", 1)])
    scenario("cancelled after paying", [("create", "processing", f"{K}-M:1"), ("status", "$id", "cancelled")], None)
    scenario("moved to the bin", [("create", "processing", f"{K}-M:1"), ("trash", "$id")], None)
    scenario("moved to the bin, then restored", [("create", "processing", f"{K}-XL:1"), ("trash", "$id"), ("untrash", "$id")], [row(K, "XL", 1)])
    scenario("deleted for good", [("create", "completed", f"{S}-S:1"), ("delete", "$id")], None)
    scenario("never paid: pending", [("create", "pending", f"{S}-S:1")], None, [0])
    scenario("never paid: on hold", [("create", "on-hold", f"{S}-S:1")], None, [0])
    scenario("payment failed", [("create", "failed", f"{S}-S:1")], None, [0])
    scenario("staff change a quantity after sending", [("create", "processing", f"{T}-XL:1"), ("qty", "$id", "0", "3")], [row(T, "XL", 3)])
    scenario("FitVerse down when paid and refunded, back later", [("fitverse", DEAD), ("create", "processing", f"{K}-M:1"),
                                                                  ("refund", "$id", "0:1", "auto", "too", "small"), ("fitverse", LIVE), ("due",)],
             [row(K, "M", 1, 1, "small")])
    scenario("FitVerse down when cancelled, back later", [("create", "processing", f"{S}-L:1"), ("fitverse", DEAD), ("status", "$id", "cancelled"),
                                                          ("fitverse", LIVE), ("due",)], None)
    scenario("FitVerse down when binned, back later", [("create", "processing", f"{S}-L:1"), ("fitverse", DEAD), ("trash", "$id"),
                                                       ("fitverse", LIVE), ("due",)], None)


def checkout_with_size_check() -> dict:
    """A shopper on the storefront: checks their size (the widget's fv_sized cookie), buys by cash on delivery."""
    s = requests.Session()
    cart = s.get(f"{SHOP}/wp-json/wc/store/v1/cart", timeout=60)
    nonce = cart.headers.get("Nonce") or cart.headers.get("X-WC-Store-API-Nonce")
    # the variation's id, from the public Store API
    prods = s.get(f"{SHOP}/wp-json/wc/store/v1/products", params={"search": "KAN-KURTA"}, timeout=60).json()
    parent = next(p for p in prods if p["sku"] == K)
    vid = next(v["id"] for v in parent["variations"] if any(a["value"].lower() == "m" for a in v["attributes"]))
    h = {"Nonce": nonce}
    r = s.post(f"{SHOP}/wp-json/wc/store/v1/cart/add-item", json={"id": vid, "quantity": 1}, headers=h, timeout=60)
    assert r.ok, r.text[:300]
    s.cookies.set("fv_sized", f"{K}:M")
    addr = {"first_name": "Meena", "last_name": "R", "address_1": "12 Car Street", "city": "Kanchipuram", "state": "TN",
            "postcode": "631501", "country": "IN", "email": "meena@shop.test", "phone": "9876543210"}
    before = sends()
    r = s.post(f"{SHOP}/wp-json/wc/store/v1/checkout", json={"billing_address": addr, "shipping_address": {k: v for k, v in addr.items() if k not in ("email",)},
                                                            "payment_method": "cod"}, headers=h, timeout=120)
    time.sleep(1)
    if not r.ok:
        return {"scenario": "storefront checkout after a size check", "ok": False, "error": r.text[:400]}
    oid = str(r.json()["order_id"])
    got = stored(oid)
    want = [row(K, "M", 1, 0, None, "M")]
    return {"scenario": "storefront checkout after a size check", "order": oid, "ok": got == want, "stored": got, "expected": want,
            "status": r.json().get("status"), "messages": sends() - before}


def past_orders() -> dict:
    """Orders from before the plugin had a key, then the admin presses "Send the last 60 days of orders"."""
    keep = subprocess.run(["docker", "compose", "exec", "-T", "cli", "wp", "option", "get", "fitverse_settings", "--format=json"],
                          cwd=SHOP_DIR, capture_output=True, text=True, env=ENV).stdout
    settings = json.loads(keep)
    off = {**settings, "sales_key": ""}
    subprocess.run(["docker", "compose", "exec", "-T", "cli", "wp", "option", "update", "fitverse_settings", json.dumps(off), "--format=json"],
                   cwd=SHOP_DIR, capture_output=True, text=True, env=ENV, check=True)
    made, want = [], {}
    for i in range(12):
        sku = [f"{K}-S", f"{T}-M", f"{S}-L"][i % 3]
        oid = step("create", "completed" if i % 2 else "processing", f"{sku}:1")
        if i % 4 == 0:
            step("refund", oid, "0:1", "auto", "too", "loose")
        made.append(oid)
        base, size = sku.rsplit("-", 1)
        want[oid] = [row(base, size, 1, 1 if i % 4 == 0 else 0, "large" if i % 4 == 0 else None)]
    cancelled = step("create", "processing", f"{K}-M:1")
    step("status", cancelled, "cancelled")
    subprocess.run(["docker", "compose", "exec", "-T", "cli", "wp", "option", "update", "fitverse_settings", keep.strip(), "--format=json"],
                   cwd=SHOP_DIR, capture_output=True, text=True, env=ENV, check=True)
    nothing_yet = all(stored(o) is None for o in made)
    # the shop admin, through the real admin screens
    s = requests.Session()
    s.post(f"{SHOP}/wp-login.php", data={"log": "shopadmin", "pwd": "shop-admin-test-only", "wp-submit": "Log In", "testcookie": "1"},
           cookies={"wordpress_test_cookie": "WP Cookie check"}, timeout=60, allow_redirects=True)
    page = s.get(f"{SHOP}/wp-admin/options-general.php?page=fitverse", timeout=60).text
    m = re.findall(r'<input type="hidden" name="action" value="fitverse_backfill" />\s*<input type="hidden" id="_wpnonce" name="_wpnonce" value="([0-9a-f]+)"', page)
    if not m:
        return {"scenario": "past orders: Send the last 60 days", "ok": False, "error": "button not on the settings page"}
    r = s.post(f"{SHOP}/wp-admin/admin-post.php", data={"action": "fitverse_backfill", "_wpnonce": m[0], "_wp_http_referer": "/wp-admin/options-general.php?page=fitverse"},
               timeout=120, allow_redirects=False)
    queued = r.status_code in (301, 302)
    # Nothing forced: WooCommerce's Action Scheduler runs the pages by itself, as visits come in.
    waited, progress = 0, None
    while waited < 240:
        requests.get(f"{SHOP}/", timeout=60)
        after = s.get(f"{SHOP}/wp-admin/options-general.php?page=fitverse", timeout=60).text
        progress = re.search(r'data-fitverse="backfill-progress">(.*?)</p>', after, re.S)
        if progress and progress.group(1).strip().startswith("Done"):
            break
        time.sleep(5)
        waited += 5
    got = {o: stored(o) for o in made}
    return {"scenario": "past orders: Send the last 60 days (admin screen)", "ok": nothing_yet and queued and got == want and stored(cancelled) is None,
            "nothing before pressing": nothing_yet, "button worked": queued, "orders right": sum(got[o] == want[o] for o in made),
            "orders": len(made), "cancelled one left out": stored(cancelled) is None,
            "progress shown": progress.group(1).strip() if progress else None, "seconds until done": waited}


def random_batch(n: int = 60, seed: int = 23) -> dict:
    """n orders with random shop events, FitVerse down at about 1 step in 10; then retries run. Scored
    like Phase 22: orders and returned items, precision and recall, fit reasons."""
    import random
    rnd = random.Random(seed)
    reasons = [("Too tight", "small"), ("chhota hai", "small"), ("बहुत टाइट है", "small"), ("too big", "large"), ("ரொம்ப பெரிசு", "large"),
               ("ದೊಡ್ಡದು", "large"), ("sleeves too long", "long"), ("colour faded", "other"), ("", None)]
    variants = [f"{p}-{z}" for p in (K, T, S) for z in ("S", "M", "L", "XL")]
    truth: dict[str, dict] = {}
    downs = 0

    def maybe(*args):
        nonlocal downs
        out = rnd.random() < 0.10
        if out:
            downs += 1
            step("fitverse", DEAD)
        try:
            return step(*args)
        finally:
            if out:
                step("fitverse", LIVE)

    for i in range(n):
        lines = [(rnd.choice(variants), 1 if rnd.random() < 0.85 else 2) for _ in range(1 if rnd.random() < 0.65 else 2)]
        merged: dict[str, int] = {}
        for v, q in lines:
            merged[v] = merged.get(v, 0) + q
        lines = list(merged.items())
        if rnd.random() < 0.05:
            oid = maybe("create", "failed", ",".join(f"{v}:{q}" for v, q in lines))
            truth[oid] = {"paid": False}
            continue
        oid = maybe("create", "processing", ",".join(f"{v}:{q}" for v, q in lines)).splitlines()[-1]
        t = [[v.rsplit("-", 1)[0], v.rsplit("-", 1)[1], q, 0, None] for v, q in lines]
        if rnd.random() < 0.6:
            maybe("status", oid, "completed")
        refunded_status = False
        if rnd.random() < 0.35:
            text, fit = rnd.choice(reasons)
            roll = rnd.random()
            if roll < 0.6:
                k = rnd.randrange(len(t))
                q = rnd.randint(1, t[k][2])
                maybe("refund", oid, f"{k}:{q}", "auto", *(text.split() or [""]))
                t[k][3] += q
                t[k][4] = fit
                refunded_status = all(x[3] == x[2] for x in t)
                if rnd.random() < 0.15:
                    maybe("delrefund", oid)
                    t[k][3] -= q
                    t[k][4] = None
            elif roll < 0.75:
                maybe("status", oid, "refunded")
                refunded_status = True
                for x in t:
                    x[3], x[4] = x[2], None                       # WooCommerce's own words: no reason
            elif roll < 0.88 and len(t) == 1 and t[0][2] == 1:
                maybe("refund", oid, "none", {K: "1499", T: "999", S: "1199"}[t[0][0]], *(text.split() or [""]))
                t[0][3], t[0][4] = 1, fit
                refunded_status = True
            else:
                maybe("refund", oid, "none", "50", "shipping")
        paid = True
        if not refunded_status and rnd.random() < 0.05:
            maybe("status", oid, "cancelled")
            paid = False
        elif rnd.random() < 0.04:
            maybe("trash", oid)
            paid = False
        truth[oid] = {"paid": paid, "lines": t}
    retries = step("due")
    retries2 = step("due")                                     # anything a retry itself scheduled
    have = {o for o in truth if stored(o)}
    paid = {o for o, t in truth.items() if t["paid"]}
    tp = tsum = gsum = fit_n = fit_ok = exact = 0
    for o in paid | have:
        want = {(x[0], x[1]): (x[2], x[3], x[4] if x[3] else None) for x in truth[o].get("lines", [])} if o in paid else {}
        got = {(r[0], r[1]): (r[2], r[3], r[4]) for r in (stored(o) or [])}
        for k in set(want) | set(got):
            a, b = want.get(k, (0, 0, None)), got.get(k, (0, 0, None))
            tp += min(a[1], b[1]); tsum += a[1]; gsum += b[1]
            if a[1] and b[1]:
                fit_n += 1; fit_ok += a[2] == b[2]
        exact += want == got
    pct = lambda a, b: round(100 * a / b, 1) if b else None  # noqa: E731
    out = {"scenario": f"{n} random orders through the shop (seed {seed})", "orders": n, "steps with FitVerse down": downs,
           "retries run": int(retries or 0) + int(retries2 or 0),
           "orders: precision %": pct(len(paid & have), len(have)), "orders: recall %": pct(len(paid & have), len(paid)),
           "returned items, really": tsum, "returned items, in FitVerse": gsum,
           "returns: precision %": pct(tp, gsum), "returns: recall %": pct(tp, tsum),
           "fit reason right": f"{fit_ok} of {fit_n}", "orders exactly right %": pct(exact, len(paid | have))}
    out["ok"] = out["orders exactly right %"] == 100.0
    return out


if __name__ == "__main__":
    app = create_app()
    t0 = time.time()
    run_scenarios()
    for extra in (checkout_with_size_check, past_orders, random_batch):
        try:
            r = extra()
        except Exception as e:                              # noqa: BLE001
            r = {"scenario": extra.__name__, "ok": False, "error": str(e)[:400]}
        results.append(r)
        print(("PASS " if r["ok"] else "FAIL ") + r["scenario"] + ("" if r["ok"] else f"  {r}"))
    versions = subprocess.run(["docker", "compose", "exec", "-T", "cli", "wp", "plugin", "list", "--fields=name,version", "--format=json"],
                              cwd=SHOP_DIR, capture_output=True, text=True, env=ENV).stdout
    core = subprocess.run(["docker", "compose", "exec", "-T", "cli", "wp", "core", "version"], cwd=SHOP_DIR, capture_output=True, text=True, env=ENV).stdout.strip()
    hpos = subprocess.run(["docker", "compose", "exec", "-T", "cli", "wp", "option", "get", "woocommerce_custom_orders_table_enabled"],
                          cwd=SHOP_DIR, capture_output=True, text=True, env=ENV).stdout.strip()
    passed = sum(r["ok"] for r in results)
    report = {"shop": {"wordpress": core, "plugins": json.loads(versions or "[]"), "order storage": "HPOS" if hpos == "yes" else "posts"},
              "passed": passed, "scenarios": len(results), "seconds": round(time.time() - t0), "results": results}
    OUT.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\n{passed} of {len(results)} scenarios right")
