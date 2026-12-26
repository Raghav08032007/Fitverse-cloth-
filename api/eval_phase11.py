"""Phase 11 evaluation: GST maths, GSTIN checking, invoice numbering under load, webhook safety,
usage counting and admin access. Runs against the TEST database only.

    .venv\\Scripts\\python eval_phase11.py
"""

from __future__ import annotations

import json
import random
import string
import sys
import threading
import time
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal

from fitverse_api import create_app, gst
from fitverse_api import razorpay as rzp
from fitverse_api.config import TestConfig
from fitverse_api.db import Base, SessionLocal, utcnow

random.seed(11)
out: dict = {}


def ref_split(paise: int, rate: int, same: bool) -> tuple[int, int, int, int]:
    """Reference with Decimal arithmetic (independent of gst.py's float path)."""
    q = Decimal(1)
    if same:
        half = (Decimal(paise) * Decimal(rate) / Decimal(200)).quantize(q, ROUND_HALF_UP)
        return int(half), int(half), 0, paise + 2 * int(half)
    igst = (Decimal(paise) * Decimal(rate) / Decimal(100)).quantize(q, ROUND_HALF_UP)
    return 0, 0, int(igst), paise + int(igst)


# 1. GST arithmetic --------------------------------------------------------------------------
t = time.time()
cases = ok = same_total = 0
for rupees in range(1, 100_001):                        # every whole-rupee price up to ₹1,00,000
    p = rupees * 100
    a, b = gst.split(p, 18, "33", "33"), gst.split(p, 18, "33", "27")
    ra, rb = ref_split(p, 18, True), ref_split(p, 18, False)
    cases += 2
    ok += (a["cgst"], a["sgst"], a["igst"], a["total"]) == ra
    ok += (b["cgst"], b["sgst"], b["igst"], b["total"]) == rb
    same_total += a["total"] == b["total"] == gst.with_gst(p, 18)
odd = sum(1 for p in range(1, 200_001) if (gst.split(p, 18, "33", "33")["cgst"], gst.split(p, 18, "33", "33")["total"])
          == (ref_split(p, 18, True)[0], ref_split(p, 18, True)[3]))
out["gst"] = {"whole_rupee_cases": cases, "match_decimal_reference": ok / cases,
              "same_total_every_state": same_total / 100_000,
              "any_paise_amount_cases": 200_000, "any_paise_match": odd / 200_000, "seconds": round(time.time() - t, 1)}

# 2. GSTIN checking: precision and recall ----------------------------------------------------
ALNUM = string.digits + string.ascii_uppercase
states = list(gst.STATES)


def make_valid() -> str:
    pan = "".join(random.choices(string.ascii_uppercase, k=5)) + "".join(random.choices(string.digits, k=4)) + random.choice(string.ascii_uppercase)
    first14 = random.choice(states) + pan + random.choice("123456789") + "Z"
    return first14 + gst.gstin_checksum(first14)


valid = [make_valid() for _ in range(20_000)]
real = ["27AAPFU0939F1ZV"]                       # a published, verified GSTIN
bad_sub, bad_swap = [], []
for g in valid:
    i = random.randrange(15)
    c = random.choice([x for x in ALNUM if x != g[i]])
    bad_sub.append(g[:i] + c + g[i + 1:])
    j = random.randrange(14)
    if g[j] != g[j + 1]:
        bad_swap.append(g[:j] + g[j + 1] + g[j] + g[j + 2:])
accepted_valid = sum(gst.check_gstin(g) is None for g in valid)
real_ok = sum(gst.check_gstin(g) is None for g in real)
caught_sub = sum(gst.check_gstin(g) is not None for g in bad_sub)
caught_swap = sum(gst.check_gstin(g) is not None for g in bad_swap)
tp, fp = accepted_valid, (len(bad_sub) - caught_sub) + (len(bad_swap) - caught_swap)
out["gstin"] = {"valid_generated": len(valid), "accepted": accepted_valid / len(valid),
                "real_published_accepted": f"{real_ok}/{len(real)}",
                "one_character_typos": len(bad_sub), "typos_caught": caught_sub / len(bad_sub),
                "neighbour_swaps": len(bad_swap), "swaps_caught": caught_swap / len(bad_swap),
                "precision_of_accept": tp / (tp + fp), "recall_of_accept": accepted_valid / len(valid)}

# 3. Words and money formatting --------------------------------------------------------------
from fitverse_api.billing import rupees_in_words  # noqa: E402

words_cases = {235882: "Rupees two thousand three hundred fifty-eight and eighty-two paise only",
               589882: "Rupees five thousand eight hundred ninety-eight and eighty-two paise only",
               10000000: "Rupees one lakh only", 1000000000: "Rupees one crore only",
               199900: "Rupees one thousand nine hundred ninety-nine only", 1: "Rupees zero and one paise only"}
out["words"] = {"cases": len(words_cases), "correct": sum(rupees_in_words(k) == v for k, v in words_cases.items())}

# --- the rest needs the test database ---
app = create_app(TestConfig)
engine = app.extensions["engine"]
assert "fitverse_test" in str(engine.url), "evaluation must run on the test database"
Base.metadata.drop_all(engine)
Base.metadata.create_all(engine)

# 4. Invoice numbers under load --------------------------------------------------------------
runs, threads_per_run, dups, gaps, errors, rolled = 10, 16, 0, 0, 0, 0
for run in range(runs):
    at = datetime(2030 + run, 6, 1)                     # a fresh financial year each run
    got, errs = [], []

    def take(rollback: bool, at=at, got=got, errs=errs):
        with app.app_context():
            try:
                n = gst.next_invoice_number(at)
                time.sleep(random.random() * 0.01)
                if rollback:
                    SessionLocal.rollback()
                else:
                    SessionLocal.commit()
                    got.append(int(n.rsplit("/", 1)[1]))
            except Exception as e:  # noqa: BLE001
                errs.append(repr(e))
            finally:
                SessionLocal.remove()
    rb = {random.randrange(threads_per_run) for _ in range(3)}
    rolled += len(rb)
    ts = [threading.Thread(target=take, args=(i in rb,)) for i in range(threads_per_run)]
    [x.start() for x in ts]
    [x.join() for x in ts]
    errors += len(errs)
    dups += len(got) - len(set(got))
    gaps += (max(got) - len(got)) if got else 0
out["invoice_numbers"] = {"runs": runs, "payments_at_once": threads_per_run, "rolled_back": rolled,
                          "duplicates": dups, "gaps": gaps, "errors": errors}

# 5. Webhook: signatures and replays, through the real endpoint ------------------------------
from fitverse_api.extensions import limiter  # noqa: E402
limiter.enabled = False                       # 1,500 requests in seconds: measure the checks, not the rate limit
client = app.test_client()
client.post("/api/v1/auth/signup", json={"name": "Eval Owner", "email": "eval@example.com", "password": "Saree2026", "acceptPrivacy": True})
client.post("/api/v1/brand", json={"name": "Eval Brand"})
client.put("/api/v1/brand/billing/details", json={"legalName": "Eval Pvt Ltd", "stateCode": "33", "address": "1 Main Road, Trichy"})
with engine.begin() as c:
    from sqlalchemy import text
    c.execute(text("UPDATE subscriptions SET trial_ends_at = :t"), {"t": utcnow() - timedelta(days=1)})
    c.execute(text("UPDATE brands SET created_at = :t"), {"t": utcnow() - timedelta(days=20)})
sid = client.post("/api/v1/brand/billing/subscribe", json={"plan": "starter"}).get_json()["url"].rsplit("/", 1)[1]
accepted = rejected_tampered = rejected_wrong = 0
N = 300
for i in range(N):
    body, eid = rzp.Simulator.webhook_for(sid, "paid")
    sig = rzp.sign(body, rzp.SIM_WEBHOOK_SECRET)
    h = lambda s, e=eid: {"X-Razorpay-Signature": s, "X-Razorpay-Event-Id": e}  # noqa: E731
    flipped = bytearray(body)
    k = random.randrange(len(flipped))
    flipped[k] = flipped[k] ^ 0x01
    rejected_tampered += client.post("/api/v1/billing/razorpay/webhook", data=bytes(flipped), headers=h(sig), content_type="application/json").status_code == 400
    rejected_wrong += client.post("/api/v1/billing/razorpay/webhook", data=body, headers=h(rzp.sign(body, "guess" + str(i))), content_type="application/json").status_code == 400
    accepted += client.post("/api/v1/billing/razorpay/webhook", data=body, headers=h(sig), content_type="application/json").status_code == 200
    for _ in range(2):                                   # Razorpay retries the same event
        client.post("/api/v1/billing/razorpay/webhook", data=body, headers=h(sig), content_type="application/json")
invoices = len(client.get("/api/v1/brand/billing").get_json()["invoices"])
out["webhook"] = {"events": N, "valid_accepted": accepted / N, "tampered_rejected": rejected_tampered / N,
                  "wrong_secret_rejected": rejected_wrong / N, "deliveries_incl_retries": N * 3,
                  "invoices_issued": invoices, "expected_invoices": min(N, 36)}       # list shows the latest 36

with app.app_context():
    from sqlalchemy import func, select

    from fitverse_api.models import Invoice
    n_inv = SessionLocal.scalar(select(func.count()).select_from(Invoice))
    totals_ok = SessionLocal.scalar(select(func.count()).select_from(Invoice).where(
        Invoice.total_paise == Invoice.taxable_paise + Invoice.cgst_paise + Invoice.sgst_paise + Invoice.igst_paise))
    SessionLocal.remove()
out["webhook"]["invoices_in_db"] = n_inv
out["webhook"]["invoices_that_add_up"] = f"{totals_ok}/{n_inv}"

# 6. Usage counting: size checks counted exactly, in the right period -------------------------
with app.app_context():
    from fitverse_api import billing
    from fitverse_api.models import Brand, StoreEvent
    b = SessionLocal.scalar(select(Brand))
    now = utcnow()
    start, end, _ = billing.usage_period(billing.subscription(b), {"state": "free"}, now)
    inside = random.randint(150, 400)
    for i in range(inside):
        SessionLocal.add(StoreEvent(brand_id=b.id, kind="fit_check", created_at=start + (end - start) * random.random()))
    for i in range(120):                                  # outside the period, or not a size check
        SessionLocal.add(StoreEvent(brand_id=b.id, kind="fit_check", created_at=start - timedelta(minutes=random.randint(1, 50000))))
        SessionLocal.add(StoreEvent(brand_id=b.id, kind="view", created_at=start + (end - start) * random.random()))
    SessionLocal.commit()
    counted = billing.size_checks(b.id, start, end)
    SessionLocal.remove()
out["usage"] = {"size_checks_in_period": inside, "counted": counted, "noise_events_ignored": 240}

# 7. Admin access ------------------------------------------------------------------------------
import re  # noqa: E402
routes = [(m, re.sub(r"<int:\w+>", "1", r.rule).replace("<code>", "free").replace("<kind>", "tailor"))
          for r in app.url_map.iter_rules() if r.rule.startswith("/api/v1/admin") for m in r.methods - {"HEAD", "OPTIONS"}]
anon = app.test_client()
hidden = sum(anon.open(u, method=m, json={} if m != "GET" else None).status_code == 404 for m, u in routes)
hidden += sum(client.open(u, method=m, json={} if m != "GET" else None).status_code == 404 for m, u in routes)
out["admin"] = {"routes": len(routes), "checks": 2 * len(routes), "answered_404_to_non_staff": hidden}

Base.metadata.drop_all(engine)
print(json.dumps(out, indent=2))
sys.exit(0)
