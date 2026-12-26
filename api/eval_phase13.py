"""Phase 13 evaluation: brand results.

  1. "Returns avoided": does the 95% range hold the true difference 95% of the time, how often is a
     saving claimed when there is none, and how often is a real one found (by orders per side)?
  2. Size checks where no size fits: is the direction (bigger than the chart, smaller, a different
     shape) right?
  3. Shopify order exports: every line read right (product, size, quantity, price, checked size,
     returned, cancelled), across SKU styles, multi-line orders and messy rows?
  4. Shops sending the same orders again, edited or not: are the totals exact?
  5. Months in Indian time: events a minute either side of midnight land in the right month?
  6. The monthly email: the right brands, once?
Runs against the TEST database only.

    .venv\\Scripts\\python eval_phase13.py
"""

from __future__ import annotations

import io
import json
import random
import time
from datetime import datetime, timedelta

import numpy as np
from sqlalchemy import select, text

from fitverse_api import create_app
from fitverse_api import fit as fitlib
from fitverse_api.config import TestConfig
from fitverse_api.db import Base, SessionLocal, utcnow
from fitverse_api.extensions import limiter
from fitverse_api.models import Brand, Sale
from fitverse_api.results import compute, diff_range, month_bounds, month_of, previous_month, returns_avoided, send_monthly

random.seed(13)
rng = np.random.default_rng(13)
out: dict = {}

# 1. The "returns avoided" statistics (no database) -------------------------------------------
t = time.time()
TRIALS = 4000
cover = {}
for n in (30, 60, 120, 300, 1000):
    hits = 0
    for _ in range(TRIALS):
        p_u = rng.uniform(0.08, 0.35)
        p_s = max(0.0, p_u - rng.uniform(0, 0.15))
        k_u, k_s = rng.binomial(n, p_u), rng.binomial(n, p_s)
        _, lo, hi = diff_range(int(k_u), n, int(k_s), n)
        hits += lo <= p_u - p_s <= hi
    cover[n] = round(hits / TRIALS, 4)
false_claims, power = {}, {}
for n in (30, 60, 120, 300, 1000):
    fc = 0
    for _ in range(TRIALS):                             # no real difference: both 20%
        k_u, k_s = rng.binomial(n, 0.2), rng.binomial(n, 0.2)
        fc += returns_avoided(n, int(k_s), n, int(k_u), 150)["verdict"] == "fewer"
    false_claims[n] = round(fc / TRIALS, 4)
    for drop in (0.05, 0.10):                           # real drop from 20% to 15% or 10%
        found = 0
        for _ in range(TRIALS):
            k_u, k_s = rng.binomial(n, 0.2), rng.binomial(n, 0.2 - drop)
            found += returns_avoided(n, int(k_s), n, int(k_u), 150)["verdict"] == "fewer"
        power[f"{n} each, 20% to {round((0.2 - drop) * 100)}%"] = round(found / TRIALS, 3)
out["returns_avoided_stats"] = {"trials_per_cell": TRIALS, "range_holds_true_difference": cover,
                                "saving_claimed_when_none (should be <= 0.025)": false_claims,
                                "real_saving_found": power, "seconds": round(time.time() - t, 1)}

# 2. "No size fits": which way? ---------------------------------------------------------------
CHART = fitlib.standard_chart("kurta", "regular")      # XS..3XL garment measurements
SIZES = [(r["label"], {k: v for k, v in r.items() if k != "label"}) for r in CHART]
BODIES = {label: dict(zip(("chest", "waist", "hip", "shoulder", "sleeve", "inseam"), vals)) for label, *vals in fitlib.STANDARD_BODY_SIZES}
order = [b for b, *_ in fitlib.STANDARD_BODY_SIZES]
truth_pred = []
for _ in range(3000):
    kind = random.choice(["fits", "above", "below", "between"])
    if kind == "fits":
        body = {k: v + random.uniform(-1.2, 1.2) for k, v in BODIES[random.choice(order)].items()}
    elif kind == "above":
        g = random.uniform(10, 30)                      # well past 3XL everywhere that grows
        body = {k: v + (g if k in ("chest", "waist", "hip") else g / 6) for k, v in BODIES["3XL"].items()}
    elif kind == "below":
        g = random.uniform(10, 25)
        body = {k: v - (g if k in ("chest", "waist", "hip") else g / 6) for k, v in BODIES["XS"].items()}
    else:                                               # chest of a small size, waist and hips of a big one
        i = random.randint(0, 2)
        j = random.randint(i + 3, len(order) - 1)
        body = {**BODIES[order[i]], "waist": BODIES[order[j]]["waist"], "hip": BODIES[order[j]]["hip"]}
    body = {k: v for k, v in body.items() if k != "inseam"}
    best, fits = fitlib.recommend(body, SIZES, "kurta", "regular")
    o = fitlib.outcome(best, fits)
    pred = "fits" if o in ("green", "amber") else o.split(":")[1]
    truth_pred.append((kind, pred))
classes = ["fits", "above", "below", "between"]
per = {}
for c in classes:
    tp = sum(1 for tr, p in truth_pred if tr == c and p == c)
    fp = sum(1 for tr, p in truth_pred if tr != c and p == c)
    fn = sum(1 for tr, p in truth_pred if tr == c and p != c)
    per[c] = {"n": sum(1 for tr, _ in truth_pred if tr == c), "precision": round(tp / max(1, tp + fp), 4), "recall": round(tp / max(1, tp + fn), 4)}
confusion = {c: {p: sum(1 for tr, pp in truth_pred if tr == c and pp == p) for p in classes} for c in classes}
no_fit = [(tr, p) for tr, p in truth_pred if p != "fits"]
out["no_size_fits_direction"] = {"cases": len(truth_pred),
                                 "direction_right_when_no_size_fits": round(sum(tr == p for tr, p in no_fit) / max(1, len(no_fit)), 4),
                                 "no_fit_cases": len(no_fit),
                                 "shape_mismatch_judged_fits_with_a_note": round(confusion_between_fits := sum(1 for tr, p in truth_pred if tr == "between" and p == "fits") / max(1, sum(1 for tr, _ in truth_pred if tr == "between")), 4),
                                 "accuracy": round(sum(tr == p for tr, p in truth_pred) / len(truth_pred), 4),
                                 "by_class": per, "confusion (truth -> predicted)": confusion}

# --- the rest needs the test database ---
app = create_app(TestConfig)
engine = app.extensions["engine"]
assert "fitverse_test" in str(engine.url), "evaluation must run on the test database"
Base.metadata.drop_all(engine)
Base.metadata.create_all(engine)
limiter.enabled = False
c = app.test_client()


def owner(email, name):
    c.post("/api/v1/auth/logout")
    c.post("/api/v1/auth/signup", json={"name": f"{name} Owner", "email": email, "password": "Saree2026", "acceptPrivacy": True})
    r = c.post("/api/v1/brand", json={"name": name, "city": "Trichy"})
    assert r.status_code == 201, r.get_json()
    return r.get_json()["brand"]


LABELS = ["XS", "S", "M", "L", "XL", "XXL", "3XL", "28", "30", "32", "34", "36", "FREE"]


def product(sku, labels):
    sizes = [{"label": lab, "chest": 90 + 4 * i, "waist": 80 + 4 * i} for i, lab in enumerate(labels)]
    r = c.post("/api/v1/brand/products", json={"sku": sku, "name": f"Item {sku}", "category": "shirt", "fitStyle": "regular", "sizes": sizes})
    assert r.status_code == 201, r.get_json()


def upload(text_):
    return c.post("/api/v1/brand/sales/import", data={"file": (io.BytesIO(text_.encode()), "orders_export.csv")},
                  content_type="multipart/form-data", headers={"X-FitVerse": "1"})


# 3. Shopify exports --------------------------------------------------------------------------
owner("csv@eval.in", "CSV Eval")
catalogue = {}
for i in range(40):
    sku = random.choice([f"KUR-{i:03d}", f"SAR{i}", f"blouse.{i}", f"JN_{i}"])
    labels = random.choice([["S", "M", "L", "XL"], ["28", "30", "32", "34", "36"], ["XS", "S", "M", "L", "XL", "XXL", "3XL"]])
    product(sku, labels)
    catalogue[sku] = labels
HEAD = "Name,Email,Financial Status,Paid at,Fulfillment Status,Currency,Subtotal,Created at,Lineitem quantity,Lineitem name,Lineitem price,Lineitem sku,Billing Name,Note Attributes,Cancelled at"
rows, truth = [HEAD], {}
cancelled_truth, junk = set(), 0
start, _ = month_bounds(month_of(utcnow()))
for n in range(1, 601):
    ref = f"#{1000 + n}"
    status = random.choices(["paid", "refunded", "partially_refunded"], [0.85, 0.1, 0.05])[0]
    cancelled = random.random() < 0.04
    when = start + timedelta(days=random.randint(0, 9), hours=random.randint(0, 23), minutes=random.randint(0, 59))
    date = (when + timedelta(hours=5, minutes=30)).strftime("%Y-%m-%d %H:%M:%S +0530")
    lines = random.sample(list(catalogue), random.choice([1, 1, 1, 2, 3]))
    checked_skus = {s for s in lines if random.random() < 0.45}
    note = "_fitverse: " + ",".join(f"{s}:{random.choice(catalogue[s])}" for s in sorted(checked_skus)) if checked_skus else ""
    note_map = dict(p.rsplit(":", 1) for p in note[len("_fitverse: "):].split(",")) if note else {}
    for k, sku in enumerate(lines):
        size = random.choice(catalogue[sku])
        qty = random.choice([1, 1, 1, 2, 3])
        price = random.choice([499, 899.5, 1499, 2399, 12999])
        style = random.choice(["variant-dash", "variant-underscore", "base", "base-colour"])
        name = f"Item {sku} - {size}" if style != "base-colour" else f"Item {sku} - Indigo / {size}"
        line_sku = {"variant-dash": f"{sku}-{size}", "variant-underscore": f"{sku}_{size}"}.get(style, sku)
        price_cell = f'"{price:,.2f}"' if price >= 1000 and random.random() < 0.5 else f"{price:.2f}"
        first = k == 0
        rows.append(",".join([ref, "buyer@example.com" if first else "", status if first else "", "", "", "INR", "", date if first else "",
                              str(qty), f'"{name}"', price_cell, line_sku, '"Buyer Name"' if first else "", f'"{note}"' if first and note else "",
                              date if first and cancelled else ""]))
        truth[(ref, sku.upper(), size, k)] = {"qty": qty, "paise": round(price * 100) * qty, "checked": note_map.get(sku),
                                              "returned": qty if status == "refunded" else 0, "cancelled": cancelled}
    if cancelled:
        cancelled_truth.add(ref)
    if random.random() < 0.05:                          # a messy row the file sometimes has
        junk += 1
        rows.append(f"#J{n},,paid,,,INR,,{date},x,Gift card,abc,,,,")
t = time.time()
r = upload("\n".join(rows) + "\n")
imp = r.get_json()
with app.app_context():
    got = {}
    for s in SessionLocal.scalars(select(Sale)):
        got.setdefault((s.order_ref, s.sku.upper(), s.size_label), []).append(s)
    SessionLocal.remove()
exp_lines = [(k, v) for k, v in truth.items() if not v["cancelled"]]
right = fields_wrong = 0
wrong_examples = []
for (ref, sku, size, _), v in exp_lines:
    cands = got.get((ref, sku, size), [])
    ok = any(s.qty == v["qty"] and s.amount_paise == v["paise"] and s.checked_size == v["checked"] and s.returned_qty == v["returned"] for s in cands)
    right += ok
    if not ok:
        fields_wrong += 1
        if len(wrong_examples) < 5:
            wrong_examples.append({"order": ref, "sku": sku, "size": size, "expected": v,
                                   "got": [(s.qty, s.amount_paise, s.checked_size, s.returned_qty) for s in cands]})
extra = sum(len(v) for k, v in got.items()) - len(exp_lines)
out["shopify_export"] = {"orders": 600, "lines_expected": len(exp_lines), "lines_read_exactly": right,
                         "line_accuracy": round(right / len(exp_lines), 4), "extra_lines": extra,
                         "cancelled_orders_left_out": sum(1 for ref in cancelled_truth if not any(k[0] == ref for k in got)) / max(1, len(cancelled_truth)),
                         "junk_rows": junk, "junk_rows_reported": sum("Row" in s for s in imp["skipped"]) if junk <= 10 else f"{len(imp['skipped'])} (first 10 listed)",
                         "examples_wrong": wrong_examples, "seconds": round(time.time() - t, 1), "import_summary": {k: v for k, v in imp.items() if k != "skipped"}}

# 4. Orders sent again ---------------------------------------------------------------------------
owner("api@eval.in", "API Eval")
product("API-1", ["S", "M", "L"])
key = c.post("/api/v1/brand/keys", json={"kind": "sk", "mode": "test"}).get_json()["secret"]
H = {"Authorization": f"Bearer {key}"}
final = {}
returns_sent = 0
for n in range(300):
    ref = f"O{n}"
    for attempt in range(random.choice([1, 2, 3, 4])):  # retries and edits
        lines = [{"sku": "API-1", "size": random.choice("SML"), "qty": random.randint(1, 3), "price": 999} for _ in range(random.choice([1, 2]))]
        body = {"orderId": ref, "orderedAt": (start + timedelta(days=2)).isoformat() + "Z", "lines": lines,
                "checked": {"API-1": "M"} if n % 2 else None}
        assert c.post("/api/v1/sales", json=body, headers=H).status_code in (200, 201)
        final[ref] = lines
    if n % 5 == 0:                                      # a return, then the order is re-sent once more
        ln = final[ref][0]
        c.post("/api/v1/returns", json={"sku": "API-1", "size": ln["size"], "orderId": ref}, headers=H)
        returns_sent += 1
        assert c.post("/api/v1/sales", json={"orderId": ref, "lines": final[ref], "orderedAt": (start + timedelta(days=2)).isoformat() + "Z",
                                             "checked": {"API-1": "M"} if n % 2 else None}, headers=H).status_code == 200
with app.app_context():
    b = SessionLocal.scalar(select(Brand).where(Brand.name == "API Eval"))
    res = compute(b, month_of(utcnow()))
    kept_returns = SessionLocal.scalar(text("SELECT COALESCE(SUM(returned_qty),0) FROM sales WHERE brand_id=:b"), {"b": b.id})
    SessionLocal.remove()
exp_items = sum(ln["qty"] for ls in final.values() for ln in ls)
exp_sized = sum(ln["qty"] for ref, ls in final.items() if int(ref[1:]) % 2 for ln in ls)
out["orders_sent_again"] = {"orders": 300, "sends": "1 to 5 per order", "items_expected": exp_items, "items_counted": res["sales"]["items"],
                            "sized_expected": exp_sized, "sized_counted": res["sales"]["sizedItems"],
                            "orders_counted": res["sales"]["orders"], "returns_sent": returns_sent, "returns_kept_after_resend": int(kept_returns),
                            "exact": exp_items == res["sales"]["items"] and exp_sized == res["sales"]["sizedItems"] and res["sales"]["orders"] == 300
                            and int(kept_returns) == returns_sent}

# 5. Month edges in Indian time -------------------------------------------------------------------
edge_ok = edge_n = 0
for m in ["2026-01", "2026-03", "2026-04", "2026-12", "2027-02"]:
    s0, e0 = month_bounds(m)
    for d, want in ((s0 - timedelta(minutes=1), previous_month(m)), (s0, m), (s0 + timedelta(minutes=1), m), (e0 - timedelta(minutes=1), m)):
        edge_n += 1
        edge_ok += month_of(d) == want
out["month_edges"] = {"checks": edge_n, "right": edge_ok}

# 6. The monthly email ----------------------------------------------------------------------------
last = previous_month(month_of(utcnow()))
ls, le = month_bounds(last)
should = set()
app.extensions.setdefault("outbox", []).clear()
for i in range(50):
    name = f"Mail {i}"
    owner(f"mail{i}@eval.in", name)
    wants = random.random() > 0.2
    active = random.random() > 0.3
    paused = random.random() < 0.1
    if not wants:
        c.put("/api/v1/brand/results/settings", json={"monthlyEmail": False})
    with app.app_context():
        b = SessionLocal.scalar(select(Brand).where(Brand.name == name))
        b.created_at = ls - timedelta(days=3)
        if paused:
            b.paused_at = utcnow()
        if active:
            SessionLocal.execute(text("INSERT INTO store_events (brand_id, kind, created_at, detail) VALUES (:b, 'fit_check', :t, 'green')"),
                                 {"b": b.id, "t": ls + timedelta(days=random.randint(0, 25))})
        SessionLocal.commit()
        SessionLocal.remove()
    if wants and active and not paused:
        should.add(f"mail{i}@eval.in")
with app.app_context():
    first = send_monthly(last)
    second = send_monthly(last)
    SessionLocal.remove()
sent_to = {m["To"] for m in app.extensions["outbox"] if m["To"].startswith("mail")}
tp = len(sent_to & should)
out["monthly_email"] = {"brands": 50, "should_get_it": len(should), "got_it": len(sent_to), "precision": round(tp / max(1, len(sent_to)), 4),
                        "recall": round(tp / max(1, len(should)), 4), "second_run_sent": len(second["sent"]),
                        "emails_with_customer_details": sum(1 for m in app.extensions["outbox"] if "@" in m.get_content().replace(m["To"], ""))}

limiter.enabled = True
Base.metadata.drop_all(engine)
print(json.dumps(out, indent=2, default=str))
