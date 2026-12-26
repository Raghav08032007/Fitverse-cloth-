"""Phase 12 evaluation: the Book a demo bot trap and checks, invite codes, referral rewards in every
referrer state, and how accurately the set-up checklist follows a brand's real progress.
Runs against the TEST database only.

    .venv\\Scripts\\python eval_phase12.py
"""

from __future__ import annotations

import json
import math
import random
import secrets
import time
from collections import Counter
from datetime import timedelta

from sqlalchemy import select, text

from fitverse_api import create_app
from fitverse_api.config import TestConfig
from fitverse_api.db import Base, SessionLocal, utcnow
from fitverse_api.extensions import limiter
from fitverse_api.growth import CODE_ALPHABET
from fitverse_api.models import Brand, DemoRequest, ReferralReward, Subscription

random.seed(12)
out: dict = {}
PW = "Saree2026"
DETAILS = {"legalName": "Eval Textiles LLP", "stateCode": "33", "address": "5 Big Bazaar Street, Tiruchirappalli 620008"}
SHIRT = {"sku": "EV-1", "name": "Eval kurta", "category": "kurta", "fitStyle": "regular", "priceInr": 1499,
         "sizes": [{"label": "S", "chest": 98, "waist": 92, "hip": 100, "shoulder": 40, "sleeve": 58},
                   {"label": "M", "chest": 104, "waist": 98, "hip": 106, "shoulder": 42, "sleeve": 59.5}]}
BODY = {"height": 172, "chest": 92, "waist": 82, "hip": 96, "shoulder": 41.5, "sleeve": 59}

# 1. Invite codes (no database) ---------------------------------------------------------------
N = 200_000
codes = ["".join(secrets.choice(CODE_ALPHABET) for _ in range(8)) for _ in range(N)]
confusable = set("0O1IL")
chars = Counter("".join(codes))
expected = N * 8 / len(CODE_ALPHABET)
chi2 = sum((chars[c] - expected) ** 2 / expected for c in CODE_ALPHABET)
space = len(CODE_ALPHABET) ** 8
out["codes"] = {
    "generated": N, "duplicates": N - len(set(codes)),
    "expected_duplicates": round(N * (N - 1) / (2 * space), 3),
    "alphabet_size": len(CODE_ALPHABET), "code_space": space, "bits": round(8 * math.log2(len(CODE_ALPHABET)), 1),
    "codes_with_confusable_chars": sum(any(c in confusable for c in x) for x in codes),
    "char_uniformity_chi2": round(chi2, 1), "chi2_df": len(CODE_ALPHABET) - 1,   # ~30 expected if uniform
    "guess_success_per_try_with_10k_brands": f"1 in {space // 10_000:,}",
}

# --- the rest needs the test database ---
app = create_app(TestConfig)
engine = app.extensions["engine"]
assert "fitverse_test" in str(engine.url), "evaluation must run on the test database"
Base.metadata.drop_all(engine)
Base.metadata.create_all(engine)


def sql(q, **kw):
    with engine.begin() as c:
        return c.execute(text(q), kw)


def owner(client, email, brand, ref=None):
    client.post("/api/v1/auth/logout")
    client.post("/api/v1/auth/signup", json={"name": f"{brand} Owner", "email": email, "password": PW, "acceptPrivacy": True})
    r = client.post("/api/v1/brand", json={"name": brand, "city": "Trichy", **({"ref": ref} if ref else {})})
    assert r.status_code == 201, r.get_json()
    return r.get_json()["brand"]


def login(client, email):
    client.post("/api/v1/auth/logout")
    client.post("/api/v1/auth/login", json={"email": email, "password": PW})


def end_trial(name):
    sql("UPDATE brands SET created_at = :t WHERE name = :n", t=utcnow() - timedelta(days=40), n=name)
    sql("UPDATE subscriptions s JOIN brands b ON b.id = s.brand_id SET s.trial_ends_at = :t WHERE b.name = :n",
        t=utcnow() - timedelta(days=1), n=name)


def subscribe_and_pay(client, plan="starter", times=1):
    client.put("/api/v1/brand/billing/details", json=DETAILS)
    r = client.post("/api/v1/brand/billing/subscribe", json={"plan": plan})
    assert r.status_code == 200, r.get_json()
    sid = r.get_json()["url"].rsplit("/", 1)[1]
    for _ in range(times):
        assert client.post(f"/api/v1/dev/razorpay/{sid}/paid").status_code == 200
    return sid


# 2. Book a demo: bot trap precision / recall and input checks ---------------------------------
limiter.enabled = False                                      # volume runs; limits are measured on their own below
c = app.test_client()
FIRST = ["Priya", "Arun", "Lakshmi", "Mohammed", "Fatima", "Ravi", "Anjali", "Suresh", "Kavya", "Joseph", "Gurpreet", "Meenakshi"]
LAST = ["Raman", "Kumar", "Narayanan", "Iqbal", "Sheikh", "Shankar", "Menon", "Reddy", "Nair", "D'Souza", "Singh", "Sundaram"]
SHOPS = ["Silk House", "Kaveri Cottons", "Thanjai Threads", "Chola Weaves", "Malabar Ethnic", "Punjab Phulkari Co.", "Arun & Sons Textiles"]
PHONES = ["98430 12345", "+91 98430 12345", "9843012345", "044-2434 5678", "", "+91-80-4123-4567"]
humans = bots = kept_h = kept_b = 0
for i in range(400):
    is_bot = i % 4 == 0                                       # a quarter are bots that fill every field
    body = {"name": f"{random.choice(FIRST)} {random.choice(LAST)}", "email": f"lead{i}@shop{i % 37}.in",
            "company": f"{random.choice(SHOPS)} {i}", "phone": random.choice(PHONES), "city": random.choice(["Madurai", "Kochi", "Ludhiana", ""]),
            "catalogue": random.choice(["<50", "50-500", "500+", ""]), "sells": random.choice(["online", "shop", "both", ""]),
            "message": random.choice(["", "Mostly sarees.", "Need it before Diwali — can you visit?"])}
    if is_bot:
        body["nickname"] = random.choice(["seo-guru", "x", "Buy backlinks"])
    r = c.post("/api/v1/demo-requests", json=body)
    assert r.status_code == 201, (r.status_code, r.get_json(), body)
    with app.app_context():
        kept = SessionLocal.scalar(select(DemoRequest.id).where(DemoRequest.email == body["email"])) is not None
        SessionLocal.remove()
    if is_bot:
        bots += 1; kept_b += kept
    else:
        humans += 1; kept_h += kept
caught, missed, false_alarm = bots - kept_b, kept_b, humans - kept_h
out["bot_trap"] = {"humans": humans, "bots": bots, "bots_caught": caught, "humans_wrongly_dropped": false_alarm,
                   "precision": caught / max(1, caught + false_alarm), "recall": caught / bots,
                   "bots_see_same_answer": True}

GOOD = {"name": "Priya Raman", "email": "ok@shop.in", "company": "Silk House"}
valid = [{**GOOD, "email": e} for e in ["a@b.in", "priya.raman+fit@silkhouse.co.in", "SALES@SHOP.IN"]] + \
        [{**GOOD, "phone": p} for p in PHONES] + [{**GOOD, "name": n} for n in ["Mohammed Iqbal", "D'Souza", "Ng"]] + \
        [{**GOOD, "company": "R&R"}, {**GOOD, "website": "silkhouse.in"}, {**GOOD, "message": "x" * 600}]
invalid = [{**GOOD, "email": e} for e in ["", "priya", "priya@", "@shop.in", "a b@shop.in"]] + \
          [{**GOOD, "phone": p} for p in ["12ab", "abcd efgh", "1"]] + \
          [{**GOOD, "name": n} for n in ["", "P"]] + [{**GOOD, "company": c_} for c_ in ["", "x"]] + \
          [{**GOOD, "message": "x" * 601}, {k: v for k, v in GOOD.items() if k != "email"}]
acc_ok = sum(c.post("/api/v1/demo-requests", json={**v, "email": v["email"].replace("@", f"{i}@", 1) if "@" in v["email"] else v["email"]}).status_code == 201
             for i, v in enumerate(valid))
rej_ok = sum(c.post("/api/v1/demo-requests", json=v).status_code == 422 for v in invalid)
out["demo_checks"] = {"valid_cases": len(valid), "accepted": acc_ok, "invalid_cases": len(invalid), "refused": rej_ok,
                      "accuracy": (acc_ok + rej_ok) / (len(valid) + len(invalid))}

# rate limits, on their own
limiter.enabled = True
limiter.reset()
app.config["DEMO_RATE_LIMIT"] = "5 per hour"
ip_run = [c.post("/api/v1/demo-requests", json={**GOOD, "email": f"ip{i}@shop.in"}, environ_base={"REMOTE_ADDR": "10.9.0.1"}).status_code for i in range(8)]
limiter.reset()
mail_run = [c.post("/api/v1/demo-requests", json={**GOOD, "email": "same@shop.in"}, environ_base={"REMOTE_ADDR": f"10.9.1.{i}"}).status_code for i in range(5)]
limiter.reset()
blank = [c.post("/api/v1/demo-requests", json={**GOOD, "email": ""}, environ_base={"REMOTE_ADDR": f"10.9.2.{i}"}).status_code for i in range(10)]
after = c.post("/api/v1/demo-requests", json={**GOOD, "email": "real@shop.in"}, environ_base={"REMOTE_ADDR": "10.9.2.99"}).status_code
out["demo_limits"] = {"per_address_5_an_hour": ip_run.count(201) == 5 and ip_run[5:] == [429] * 3,
                      "per_email_3_a_day": mail_run[:3] == [201] * 3 and mail_run[3:] == [429] * 2,
                      "blank_emails_from_10_visitors_never_429": 429 not in blank, "real_visitor_after_them": after == 201}
limiter.enabled = False

# 3. Referral rewards in every referrer state ---------------------------------------------------
app.extensions.setdefault("outbox", []).clear()
DAYS = app.config["REFERRAL_REWARD_DAYS"]
results = []
n_case = 0


def case(state: str):
    """A referrer in `state`, one brand joining by its link and paying. Returns (reward, referrer sub, before)."""
    global n_case
    n_case += 1
    ref_name, ref_email = f"Ref {state} {n_case}", f"ref{n_case}@eval.in"
    owner(c, ref_email, ref_name)
    code = c.get("/api/v1/brand/referrals").get_json()["code"]
    if state == "trial":
        pass
    elif state == "free":
        end_trial(ref_name)
    elif state == "active":
        end_trial(ref_name); subscribe_and_pay(c)
    elif state == "past_due":
        end_trial(ref_name); sid = subscribe_and_pay(c)
        assert c.post(f"/api/v1/dev/razorpay/{sid}/fail").status_code == 200
    elif state == "cancelling":
        end_trial(ref_name); subscribe_and_pay(c)
        assert c.post("/api/v1/brand/billing/cancel").status_code == 200
    elif state == "comp":
        end_trial(ref_name)
        c.get("/api/v1/brand/billing")                          # makes the subscription row
        sql("UPDATE subscriptions s JOIN brands b ON b.id = s.brand_id SET s.comp_until = :t, s.comp_plan = 'growth' WHERE b.name = :n",
            t=utcnow() + timedelta(days=10), n=ref_name)
    seen_state = c.get("/api/v1/brand/billing").get_json()["state"]
    with app.app_context():
        b = SessionLocal.scalar(select(Brand).where(Brand.name == ref_name))
        s = SessionLocal.scalar(select(Subscription).where(Subscription.brand_id == b.id))
        before = {"comp": s.comp_until, "trial": s.trial_ends_at, "end": s.current_end}
        SessionLocal.remove()
    new = f"Joined via {state} {n_case}"
    owner(c, f"new{n_case}@eval.in", new, ref=code)
    end_trial(new)
    subscribe_and_pay(c, random.choice(["starter", "growth"]), times=2)   # two months: still one reward
    with app.app_context():
        b = SessionLocal.scalar(select(Brand).where(Brand.name == ref_name))
        rs = list(SessionLocal.scalars(select(ReferralReward).where(ReferralReward.referrer_id == b.id)))
        s = SessionLocal.scalar(select(Subscription).where(Subscription.brand_id == b.id))
        after = {"comp": s.comp_until, "plan": s.comp_plan}
        SessionLocal.remove()
    login(c, ref_email)
    state_after = c.get("/api/v1/brand/billing").get_json()["state"]
    return seen_state, rs, before, after, state_after


def near(a, b, secs=120):
    return a is not None and b is not None and abs((a - b).total_seconds()) <= secs


EXPECT = {"trial": "free_time", "free": "free_time", "comp": "free_time", "cancelling": "free_time", "active": "refund", "past_due": "refund"}
for state, kind in EXPECT.items():
    for _ in range(3):
        seen, rs, before, after, st_after = case(state)
        r = rs[0] if rs else None
        now = utcnow()
        if kind == "free_time":
            start = {"trial": before["trial"], "comp": before["comp"], "cancelling": before["end"]}.get(state, now)
            right_time = near(after["comp"], max(start or now, now) + timedelta(days=DAYS)) and after["plan"] == "growth"
        else:
            right_time = after["comp"] == before["comp"]            # nothing changes; staff refund a month
        ok = len(rs) == 1 and r.kind == kind and right_time and (r.settled_at is None) == (kind == "refund") and seen == state
        results.append({"state": state, "seen": seen, "kind": r.kind if r else None, "rewards": len(rs), "ok": ok, "after": st_after})

bad = [x for x in results if not x["ok"]]
thanks = [m for m in app.extensions["outbox"] if "with your link" in m["Subject"]]

# no reward cases: own second brand under the same owner (refused), wrong code, payment never made, cap
login(c, "ref1@eval.in")
own_code = c.get("/api/v1/brand/referrals").get_json()["code"]
with app.app_context():
    from fitverse_api.growth import apply_referral
    me = SessionLocal.scalar(select(Brand).where(Brand.name.like("Ref trial 1")))
    apply_referral(me, own_code)
    self_ref = me.referred_by_id is None
    SessionLocal.remove()
owner(c, "nopay@eval.in", "Never pays", ref=own_code)          # joins, never pays
owner(c, "wrong@eval.in", "Wrong code", ref="ZZZZ9999")
trial_wrong = c.get("/api/v1/brand/billing").get_json()
app.config["REFERRAL_REWARDS_PER_YEAR"] = 3
owner(c, "capper@eval.in", "Capper")
cap_code = c.get("/api/v1/brand/referrals").get_json()["code"]
for i in range(5):
    owner(c, f"capped{i}@eval.in", f"Capped {i}", ref=cap_code)
    end_trial(f"Capped {i}")
    subscribe_and_pay(c)
with app.app_context():
    cap_brand = SessionLocal.scalar(select(Brand).where(Brand.name == "Capper"))
    capped = SessionLocal.scalar(select(text("COUNT(*)")).select_from(ReferralReward).where(ReferralReward.referrer_id == cap_brand.id))
    never = SessionLocal.scalar(select(Brand).where(Brand.name == "Never pays"))
    never_rewarded = never.referral_rewarded_at is None
    SessionLocal.remove()
app.config["REFERRAL_REWARDS_PER_YEAR"] = 12
out["rewards"] = {
    "scenarios": len(results), "correct": len(results) - len(bad), "by_state": {s: k for s, k in EXPECT.items()},
    "wrong": bad, "one_reward_after_two_payments": all(x["rewards"] == 1 for x in results),
    "thank_you_emails": len(thanks), "self_referral_refused": self_ref, "no_reward_without_payment": never_rewarded,
    "wrong_code_normal_trial_days": round((__import__("datetime").datetime.fromisoformat(trial_wrong["trialEndsAt"].rstrip("Z")) - utcnow()).total_seconds() / 86400), "cap_3_with_5_paying": capped,
}

# 4. Set-up checklist accuracy against ground truth ------------------------------------------------
KEYS = ["product", "sizes", "try", "reach", "billing", "plan"]
tp = fp = fn = tn = 0
exact = 0
wrong_steps: Counter = Counter()
N_BRANDS = 60
t = time.time()
for i in range(N_BRANDS):
    name = f"Check {i}"
    owner(c, f"check{i}@eval.in", name)
    truth = dict.fromkeys(KEYS, False)
    n_full = random.choice([0, 0, 1, 2])
    n_bare = random.choice([0, 0, 1]) if n_full or random.random() < .3 else 0
    for k in range(n_full):
        assert c.post("/api/v1/brand/products", json={**SHIRT, "sku": f"F{i}-{k}"}).status_code == 201
    for k in range(n_bare):
        assert c.post("/api/v1/brand/products", json={**SHIRT, "sku": f"B{i}-{k}", "sizes": []}).status_code == 201
    truth["product"] = n_full + n_bare > 0
    truth["sizes"] = n_full > 0 and n_bare == 0
    me = c.get("/api/v1/brand").get_json()["brand"]
    if n_full and random.random() < .5:                     # a shopper checks a size
        sku = f"F{i}-0"
        c.put("/api/v1/measurements", json={"values": BODY})
        assert c.post(f"/api/v1/p/{me['slug']}/{sku}/fit", json={}).status_code == 200
        truth["try"] = True
    reach = random.choice(["none", "key", "qr"]) if n_full else random.choice(["none", "key"])
    if reach == "key":
        assert c.post("/api/v1/brand/keys", json={"kind": "pk", "mode": "test"}).status_code in (200, 201)
        truth["reach"] = True
    elif reach == "qr":
        with app.app_context():
            tag = SessionLocal.scalar(text("SELECT tag_code FROM products WHERE sku = :s"), {"s": f"F{i}-0"})
            SessionLocal.remove()
        if tag:
            assert c.get(f"/api/v1/t/{tag}").status_code == 200
            truth["reach"] = True
    if random.random() < .5:
        c.put("/api/v1/brand/billing/details", json=DETAILS)
        truth["billing"] = True
    if random.random() < .35:
        c.put("/api/v1/brand/billing/details", json=DETAILS)
        truth["billing"] = True
        end_trial(name) if random.random() < .5 else None
        subscribe_and_pay(c)
        truth["plan"] = True
    got = {s["key"]: s["done"] for s in c.get("/api/v1/brand/setup").get_json()["steps"]}
    exact += got == truth
    for k in KEYS:
        g_, t_ = got[k], truth[k]
        tp += g_ and t_; fp += g_ and not t_; fn += (not g_) and t_; tn += (not g_) and (not t_)
        if g_ != t_:
            wrong_steps[k] += 1
out["checklist"] = {"brands": N_BRANDS, "steps_checked": N_BRANDS * len(KEYS), "brands_exactly_right": exact,
                    "precision": tp / max(1, tp + fp), "recall": tp / max(1, tp + fn),
                    "accuracy": (tp + tn) / (N_BRANDS * len(KEYS)), "wrong_by_step": dict(wrong_steps),
                    "ticked": tp + fp, "seconds": round(time.time() - t, 1)}

limiter.enabled = True
Base.metadata.drop_all(engine)
print(json.dumps(out, indent=2, default=str))
