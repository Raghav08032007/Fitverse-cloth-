"""Phase 20 · Shopify connection: accuracy and precision.

Writes docs/eval-phase20.json. A pretend Shopify shop (same GraphQL answers and signed webhooks as
the real one, per Shopify's documentation) gets a few hundred random orders with refunds, returns
and cancellations. The expected sales are worked out here, independently of FitVerse's code, and
compared with what FitVerse stored, for each way of bringing orders in:

 1. Live webhooks: each change is followed by its webhook, with Shopify-style repeats.
 2. Late, shuffled webhooks: all changes first, then every webhook in random order (Shopify does not
    promise order), again with repeats.
 3. "Bring in the last 60 days" only.
 4. The Shopify CSV export of the same orders (what brands did before Phase 20).
Then: return reasons → fit direction against a hand-labelled list, forged or altered webhooks
rejected, real ones never rejected, and the privacy webhooks.
"""

from __future__ import annotations

import copy
import csv
import io
import json
import random
import sys
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from sqlalchemy import select

from fitverse_api import create_app
from fitverse_api import shopify as S
from fitverse_api.config import TestConfig
from fitverse_api.db import Base, SessionLocal
from fitverse_api.models import Brand, Sale

ROOT = Path(__file__).resolve().parent.parent
rng = random.Random(20)

PRODUCTS = [
    {"sku": "KUR-A", "name": "Ajrakh kurta", "category": "kurta", "fitStyle": "regular", "priceInr": 1599,
     "sizes": [{"label": l, "chest": c, "waist": c - 6, "hip": c + 2, "shoulder": 38 + i * 2, "sleeve": 57 + i} for i, (l, c) in enumerate([("S", 98), ("M", 104), ("L", 110), ("XL", 116)])]},
    {"sku": "SHI-B", "name": "Linen shirt", "category": "shirt", "fitStyle": "regular", "priceInr": 1299,
     "sizes": [{"label": l, "chest": c, "waist": c - 8, "hip": c, "shoulder": 42 + i * 2, "sleeve": 60 + i} for i, (l, c) in enumerate([("38", 100), ("40", 106), ("42", 112)])]},
    {"sku": "KUR-C", "name": "Chanderi kurta", "category": "kurta", "fitStyle": "regular", "priceInr": 2199,
     "sizes": [{"label": l, "chest": c, "waist": c - 6, "hip": c + 2, "shoulder": 38 + i * 2, "sleeve": 57 + i} for i, (l, c) in enumerate([("S", 98), ("M", 104), ("L", 110)])]},
]
OTHER_ITEMS = [("SCARF-9", "Silk scarf", "FREE"), ("BAG-2", "Jute bag", "ONE")]       # sold by the shop, not on FitVerse

# Return reasons as shops really send them, with the answer a person would give.
REASONS: list[tuple[dict, str | None]] = [
    ({"returnReason": "SIZE_TOO_SMALL"}, "small"),
    ({"returnReason": "SIZE_TOO_LARGE"}, "large"),
    ({"returnReasonDefinition": {"handle": "size-too-small", "name": "Size too small"}}, "small"),
    ({"returnReasonDefinition": {"handle": "size-too-large", "name": "Size too large"}}, "large"),
    ({"returnReasonDefinition": {"handle": "too-tight", "name": "Too tight"}}, "small"),
    ({"returnReasonDefinition": {"handle": "too-loose", "name": "Too loose"}}, "large"),
    ({"returnReasonDefinition": {"handle": "too-short", "name": "Too short"}}, "short"),
    ({"returnReasonDefinition": {"handle": "too-long", "name": "Too long"}}, "long"),
    ({"returnReasonDefinition": {"handle": "runs-small-2", "name": "Runs small"}}, "small"),
    ({"returnReason": "OTHER", "returnReasonNote": "very tight on the shoulders"}, "small"),
    ({"returnReason": "OTHER", "returnReasonNote": "too tight at chest"}, "small"),
    ({"returnReason": "OTHER", "customerNote": "it was loose everywhere"}, "large"),
    ({"returnReason": "OTHER", "customerNote": "too big for me"}, "large"),
    ({"returnReason": "OTHER", "returnReasonNote": "sleeves too short"}, "short"),
    ({"returnReason": "OTHER", "returnReasonNote": "kurta length too long"}, "long"),
    ({"returnReason": "OTHER", "customerNote": "romba tight ah irukku"}, "small"),
    ({"returnReason": "OTHER", "customerNote": "bahut loose hai"}, "large"),
    ({"returnReason": "COLOR"}, "other"),
    ({"returnReason": "STYLE"}, "other"),
    ({"returnReason": "DEFECTIVE"}, "other"),
    ({"returnReason": "WRONG_ITEM"}, "other"),
    ({"returnReason": "NOT_AS_DESCRIBED"}, "other"),
    ({"returnReason": "UNWANTED"}, "other"),
    ({"returnReasonDefinition": {"handle": "color", "name": "Colour not as expected"}}, "other"),
    ({"returnReasonDefinition": {"handle": "defective", "name": "Damaged or defective"}}, "other"),
    ({"returnReason": "OTHER", "customerNote": "changed my mind"}, "other"),
    ({"returnReason": "UNKNOWN"}, None),
    ({}, None),
]


def connect(app, email: str, brand_name: str, shop: str):
    c = app.test_client()
    c.post("/api/v1/auth/signup", json={"name": "Owner", "email": email, "password": "Saree2026", "acceptPrivacy": True})
    c.post("/api/v1/brand", json={"name": brand_name, "city": "Bhuj"})
    for p in PRODUCTS:
        assert c.post("/api/v1/brand/products", json=p).status_code == 201
    r = c.post("/api/v1/brand/shopify/connect", json={"shop": shop}).get_json()
    params = {k: v[0] for k, v in parse_qs(urlparse(r["url"]).query).items()}
    nxt = urlparse(c.get("/api/v1/dev/shopify/approve", query_string=params).get_json()["next"])
    loc = c.get(nxt.path, query_string=nxt.query).headers["Location"]
    assert "shopify=connected" in loc, loc
    return c


class World:
    """Random orders and what happens to them, with the expected FitVerse sales worked out here."""

    def __init__(self, shop: str, n_orders: int):
        self.shop, self.n = shop, n_orders
        self.truth: dict[str, dict] = {}         # order name -> {cancelled, old, lines:[{sku,size,qty,checked,refunded,returned,fit}]}
        self.events: list[tuple[str, dict]] = []  # (topic, payload) in the order things happened
        self.reason_uses = Counter()

    def make_order(self):
        now = datetime.now(timezone.utc)
        old = rng.random() < 0.06
        at = now - timedelta(days=rng.randint(61, 90) if old else rng.randint(0, 58), hours=rng.randint(0, 23))
        lines, checked, used = [], {}, set()
        for _ in range(rng.choice([1, 1, 1, 2, 2, 3])):
            if rng.random() < 0.15:
                sku, title, size = rng.choice(OTHER_ITEMS)
                if (sku, size) in used:
                    continue
                used.add((sku, size))
                lines.append({"sku": sku, "title": title, "size": size, "qty": 1, "price": 499, "fv": None})
                continue
            p = rng.choice(PRODUCTS)
            size = rng.choice(p["sizes"])["label"]
            if (p["sku"], size) in used:
                continue
            used.add((p["sku"], size))
            style = rng.random()
            variant_sku = f"{p['sku']}-{size}" if style < 0.7 else p["sku"]            # Shopify variant SKU, or the bare product SKU
            lines.append({"sku": variant_sku, "title": p["name"], "size": size, "qty": rng.choice([1, 1, 1, 2, 3]), "price": p["priceInr"], "fv": p["sku"]})
            if rng.random() < 0.5 and p["sku"] not in checked:
                # the shopper checked their size; usually they buy it, sometimes one up or down
                labels = [s["label"] for s in p["sizes"]]
                i = labels.index(size)
                checked[p["sku"]] = size if rng.random() < 0.8 else labels[max(0, min(len(labels) - 1, i + rng.choice([-1, 1])))]
        if not lines:
            return None
        o = S.Simulator.place_order(self.shop, lines, checked or None, at=at)
        oid = S.gid_number(o["id"])
        self.truth[o["name"]] = {"oid": oid, "old": old, "cancelled": False, "lines": [
            {"sku": ln["fv"] or ln["sku"], "size": ln["size"], "qty": ln["qty"], "checked": checked.get(ln["fv"]) if ln["fv"] else None,
             "matched": ln["fv"] is not None, "refunded": 0, "returned": 0, "fit": None} for ln in lines]}
        self.events.append(("orders/create", {"id": oid, "name": o["name"]}))
        return o["name"]

    def change(self, name: str):
        t = self.truth[name]
        i = rng.randrange(len(t["lines"]))
        ln = t["lines"][i]
        r = rng.random()
        if r < 0.35:                                               # money back for some of the line
            q = rng.randint(1, ln["qty"])
            self.events.append(("refunds/create", S.Simulator.refund(self.shop, t["oid"], i, q)))
            ln["refunded"] += q
        elif r < 0.85:                                             # a return with a reason (sometimes declined)
            item, expect = rng.choice(REASONS)
            self.reason_uses[json.dumps(item, sort_keys=True)] += 1
            status = rng.choices(["OPEN", "CLOSED", "DECLINED", "CANCELED"], [5, 3, 1, 1])[0]
            q = rng.randint(1, ln["qty"])
            d = item.get("returnReasonDefinition") or {}
            payload = S.Simulator.make_return(self.shop, t["oid"], i, q, reason=item.get("returnReason", "UNKNOWN") if item else "UNKNOWN",
                                              handle=d.get("handle"), name=d.get("name"), note=item.get("returnReasonNote", ""), status=status)
            if item.get("customerNote"):
                S.Simulator.shop(self.shop)["orders"][t["oid"]]["returns"]["nodes"][-1]["returnLineItems"]["nodes"][0]["customerNote"] = item["customerNote"]
            if not item.get("returnReason") and item:
                S.Simulator.shop(self.shop)["orders"][t["oid"]]["returns"]["nodes"][-1]["returnLineItems"]["nodes"][0]["returnReason"] = None
            topic = {"OPEN": "returns/approve", "CLOSED": "returns/close", "DECLINED": "returns/decline", "CANCELED": "returns/cancel"}[status]
            self.events.append((topic, payload))
            if status in ("OPEN", "CLOSED"):
                ln["returned"] += q
                if expect and ln["fit"] in (None, "other"):
                    ln["fit"] = expect
        else:
            self.events.append(("orders/cancelled", S.Simulator.cancel(self.shop, t["oid"])))
            t["cancelled"] = True

    def expected(self, include_old: bool) -> dict:
        """(order, sku, size) -> (qty, checked, returned, fit) for the orders FitVerse should hold."""
        out = {}
        for name, t in self.truth.items():
            if t["cancelled"] or (t["old"] and not include_old):
                continue
            for ln in t["lines"]:
                back = min(ln["qty"], max(ln["refunded"], ln["returned"]))
                out[(name, ln["sku"], ln["size"])] = (ln["qty"], ln["checked"], back, ln["fit"] if back else None, ln["matched"])
        return out


def stored(brand_id: int) -> dict:
    rows = SessionLocal.scalars(select(Sale).where(Sale.brand_id == brand_id)).all()
    out = {}
    for s in rows:
        key = (s.order_ref, s.sku, s.size_label)
        if key in out:
            out[key + ("dup",)] = True
        out[key] = (s.qty, s.checked_size, s.returned_qty, s.return_fit, s.product_id is not None)
    SessionLocal.remove()
    return out


def compare(expect: dict, got: dict) -> dict:
    keys_e, keys_g = set(expect), {k for k in got if len(k) == 3}
    both = keys_e & keys_g
    f = {"qty": 0, "checked": 1, "returned": 2, "fit": 3, "matched": 4}
    right = {k: sum(expect[x][i] == got[x][i] for x in both) for k, i in f.items()}
    sized = [x for x in both if expect[x][1]]
    returned = [x for x in both if expect[x][2]]
    with_fit = [x for x in both if expect[x][3]]
    over = sum(max(0, got[x][2] - expect[x][2]) for x in both)
    return {
        "expectedLines": len(expect), "storedLines": len(keys_g), "linesFound": len(both),
        "recall": round(len(both) / len(expect), 4) if expect else None,
        "precision": round(len(both) / len(keys_g), 4) if keys_g else None,
        "extraLines": sorted(map(list, keys_g - keys_e))[:5], "missingLines": sorted(map(list, keys_e - keys_g))[:5],
        "duplicateRows": sum(1 for k in got if len(k) == 4),
        "quantityRight": f"{right['qty']}/{len(both)}", "matchedToProductRight": f"{right['matched']}/{len(both)}",
        "sizedFlagRight": f"{right['checked']}/{len(both)}", "sizedLines": len(sized),
        "sizedLinesRight": f"{sum(expect[x][1] == got[x][1] for x in sized)}/{len(sized)}",
        "returnedQtyRight": f"{right['returned']}/{len(both)}", "linesWithReturns": len(returned),
        "returnsCountedTwice": sum(1 for x in both if got[x][2] > expect[x][2]), "extraReturnedItems": over,
        "returnsMissed": sum(1 for x in both if got[x][2] < expect[x][2]),
        "fitRight": f"{right['fit']}/{len(both)}", "linesWithFitReason": len(with_fit),
        "fitReasonRight": f"{sum(expect[x][3] == got[x][3] for x in with_fit)}/{len(with_fit)}",
    }


def deliver(client, shop: str, events: list[tuple[str, dict]], repeat_same=0.15, repeat_new=0.08):
    """Send webhooks like Shopify: signed, sometimes repeated with the same id, sometimes re-sent with a new one."""
    counts = Counter()
    for topic, payload in events:
        body, headers = S.Simulator.webhook(shop, topic, payload)
        sends = [headers]
        if rng.random() < repeat_same:
            sends.append(headers)
        if rng.random() < repeat_new:
            body2, h2 = S.Simulator.webhook(shop, topic, payload)
            sends.append(h2)
        for n, h in enumerate(sends):
            r = client.post("/api/v1/shopify/webhooks", data=body, headers=h, content_type="application/json")
            counts["sent"] += 1
            counts[f"status {r.status_code}"] += 1
            res = r.get_json()["result"]
            if n and h is headers:
                counts["repeatsSameId"] += 1
                counts["repeatsSameIdIgnored"] += res == "already handled"
            elif n:
                counts["repeatsNewId"] += 1
    return dict(counts)


def tampering(client, shop: str, events: list[tuple[str, dict]]) -> dict:
    """Forged and altered webhooks must all get 401 and change nothing."""
    kinds = Counter()
    accepted = 0
    for topic, payload in events:
        body, h = S.Simulator.webhook(shop, topic, payload)
        variants = {
            "wrong secret": (body, {**h, "X-Shopify-Hmac-Sha256": S.body_hmac(body, "not-the-app-secret")}),
            "body changed after signing": (body.replace(b'"id": ', b'"id": 1', 1), h),
            "one byte flipped": (bytes([body[0] ^ 1]) + body[1:], h),
            "space added": (body + b" ", h),
            "no signature": (body, {k: v for k, v in h.items() if k != "X-Shopify-Hmac-Sha256"}),
            "signature of another message": (body, {**h, "X-Shopify-Hmac-Sha256": S.body_hmac(b'{"id": 1}', S.SIM_SECRET)}),
            "signature in hex, not base64": (body, {**h, "X-Shopify-Hmac-Sha256": __import__("hmac").new(S.SIM_SECRET.encode(), body, "sha256").hexdigest()}),
            "empty signature": (body, {**h, "X-Shopify-Hmac-Sha256": ""}),
        }
        for kind, (b, hh) in variants.items():
            r = client.post("/api/v1/shopify/webhooks", data=b, headers=hh, content_type="application/json")
            kinds[kind] += 1
            accepted += r.status_code != 401
    return {"forged": sum(kinds.values()), "kinds": dict(kinds), "accepted": accepted}


def csv_export(world: World) -> str:
    """The same orders as Shopify's Orders → Export CSV (one row per line item)."""
    f = io.StringIO()
    w = csv.writer(f)
    w.writerow(["Name", "Financial Status", "Created at", "Lineitem quantity", "Lineitem name", "Lineitem price", "Lineitem sku",
                "Note Attributes", "Cancelled at"])
    for o in S.Simulator.shop(world.shop)["orders"].values():
        note = "\n".join(f"{a['key']}: {a['value']}" for a in o["customAttributes"])
        refunded = Counter()
        for rf in o["refunds"]:
            for x in rf["refundLineItems"]["nodes"]:
                refunded[x["lineItem"]["id"]] += x["quantity"]
        items = o["lineItems"]["nodes"]
        status = ("refunded" if all(refunded[li["id"]] >= li["quantity"] for li in items)
                  else "partially_refunded" if refunded else "paid")       # Shopify's Financial Status column
        for n, li in enumerate(items):
            w.writerow([o["name"], status, o["createdAt"].replace("T", " ").replace("Z", " +0000"), li["quantity"], li["name"],
                        li["originalUnitPriceSet"]["shopMoney"]["amount"], li["sku"], note if n == 0 else "", o["cancelledAt"] or ""])
    return f.getvalue()


def main() -> None:
    app = create_app(TestConfig)
    engine = app.extensions["engine"]
    assert "fitverse_test" in str(engine.url)
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    S.Simulator.shops.clear()
    out: dict = {"seed": 20}
    try:
        with app.app_context():
            # 1. live: each change followed by its webhook
            live = connect(app, "live@example.com", "Ajrakh Live", "ajrakh-live")
            w1 = World("ajrakh-live.myshopify.com", 300)
            sent = Counter()
            names = []
            for _ in range(w1.n):
                name = w1.make_order()
                if name:
                    names.append(name)
                for _ in range(rng.choice([0, 0, 1, 1, 2])):
                    if names:
                        w1.change(rng.choice(names))
                for k, v in deliver(live, w1.shop, w1.events).items():
                    sent[k] += v
                w1.events_done = getattr(w1, "events_done", []) + w1.events
                w1.events = []
            b1 = SessionLocal.scalar(select(Brand.id).where(Brand.name == "Ajrakh Live"))
            out["liveWebhooks"] = {"orders": len(w1.truth), "events": len(w1.events_done), "delivery": dict(sent),
                                   **compare(w1.expected(include_old=True), stored(b1))}

            # 2. the same shop history, delivered late and shuffled
            late = connect(app, "late@example.com", "Ajrakh Late", "ajrakh-late")
            S.Simulator.shops["ajrakh-late.myshopify.com"] = copy.deepcopy(S.Simulator.shops[w1.shop])
            shuffled = list(w1.events_done)
            rng.shuffle(shuffled)
            b2 = SessionLocal.scalar(select(Brand.id).where(Brand.name == "Ajrakh Late"))
            d2 = deliver(late, "ajrakh-late.myshopify.com", shuffled)
            out["lateShuffledWebhooks"] = {"events": len(shuffled), "delivery": d2, **compare(w1.expected(include_old=True), stored(b2))}

            # 3. "Bring in the last 60 days" only
            back = connect(app, "back@example.com", "Ajrakh Backfill", "ajrakh-back")
            S.Simulator.shops["ajrakh-back.myshopify.com"] = copy.deepcopy(S.Simulator.shops[w1.shop])
            r = back.post("/api/v1/brand/shopify/sync").get_json()["result"]
            b3 = SessionLocal.scalar(select(Brand.id).where(Brand.name == "Ajrakh Backfill"))
            exp3 = w1.expected(include_old=False)
            out["last60Days"] = {"ordersRead": r["orders"], "pages": -(-r["orders"] // 25), "complete": r["complete"],
                                 "olderThan60DaysLeftOut": sum(1 for t in w1.truth.values() if t["old"]),
                                 **compare(exp3, stored(b3))}
            first = stored(b3)
            again = back.post("/api/v1/brand/shopify/sync").get_json()["result"]
            out["last60Days"]["secondRunChangesNothing"] = stored(b3) == first
            out["last60Days"]["secondRunOrdersRead"] = again["orders"]

            # 4. the Shopify CSV export of the same orders (before Phase 20)
            cs = app.test_client()
            cs.post("/api/v1/auth/signup", json={"name": "Owner", "email": "csv@example.com", "password": "Saree2026", "acceptPrivacy": True})
            cs.post("/api/v1/brand", json={"name": "Ajrakh CSV", "city": "Bhuj"})
            for p in PRODUCTS:
                cs.post("/api/v1/brand/products", json=p)
            text = csv_export(w1)
            rr = cs.post("/api/v1/brand/sales/import", data={"file": (io.BytesIO(text.encode()), "orders_export.csv")},
                         content_type="multipart/form-data", headers={"X-FitVerse": "1"}).get_json()
            b4 = SessionLocal.scalar(select(Brand.id).where(Brand.name == "Ajrakh CSV"))
            got4 = stored(b4)
            exp_all = w1.expected(include_old=True)
            c4 = compare(exp_all, got4)
            out["csvExport"] = {"format": rr.get("format"), "linesFound": c4["linesFound"], "expectedLines": c4["expectedLines"],
                                "precision": c4["precision"], "recall": c4["recall"], "quantityRight": c4["quantityRight"],
                                "sizedFlagRight": c4["sizedFlagRight"], "returnedQtyRight": c4["returnedQtyRight"],
                                "fitReasonRight": c4["fitReasonRight"], "linesWithReturns": c4["linesWithReturns"],
                                "note": "A Shopify CSV export has no per-item refunds or return reasons, so returns only come in for fully refunded orders."}

            # agreement between the ways in
            lines_only = lambda d: {k: v for k, v in d.items() if len(k) == 3}  # noqa: E731  (leave out duplicate markers)
            g1, g2, g3 = lines_only(stored(b1)), lines_only(stored(b2)), lines_only(stored(b3))
            got4 = lines_only(got4)
            new = {k: v for k, v in g1.items() if not w1.truth[k[0]]["old"]}
            out["agreement"] = {
                "liveVsLateShuffled": f"{sum(g2.get(k) == v for k, v in g1.items())}/{len(g1)} lines identical",
                "liveVsLast60Days": f"{sum(g3.get(k) == v for k, v in new.items())}/{len(new)} lines identical (orders under 60 days)",
                "liveVsCsvLinesSizesAndSizedFlag": f"{sum(k in got4 and got4[k][:2] == v[:2] and got4[k][4] == v[4] for k, v in g1.items())}/{len(g1)} lines identical",
            }

            # 5. tampering, on a sample of real messages
            out["forgedWebhooks"] = tampering(live, w1.shop, rng.sample(w1.events_done, 60))
            out["forgedWebhooks"]["salesChanged"] = lines_only(stored(b1)) != g1
            real_rejected = sum(v for k, v in sent.items() if k.startswith("status ") and k != "status 200") + \
                sum(v for k, v in d2.items() if k.startswith("status ") and k != "status 200")
            out["realWebhooksRejected"] = f"{real_rejected}/{sent['sent'] + d2['sent']}"

            # 6. privacy webhooks and uninstall
            import re as _re
            fields = set(_re.findall(r"[A-Za-z_]+", S.ORDER_FIELDS)) - {"on", "first", "nodes", "ReturnLineItem"}
            IDENTITY = {"customer", "email", "phone", "billingAddress", "shippingAddress", "displayName", "firstName", "lastName",
                        "note", "clientIp", "browserIp", "contactEmail", "customerLocale"}
            before = len(stored(b1))
            ids = [t["oid"] for t in list(w1.truth.values())[:20]]
            body, h = S.Simulator.webhook(w1.shop, "customers/redact", {"shop_domain": w1.shop, "orders_to_redact": ids})
            red = live.post("/api/v1/shopify/webhooks", data=body, headers=h, content_type="application/json").get_json()["result"]
            body, h = S.Simulator.webhook(w1.shop, "app/uninstalled", {"id": 1})
            un = live.post("/api/v1/shopify/webhooks", data=body, headers=h, content_type="application/json").get_json()["result"]
            o = S.Simulator.place_order(w1.shop, [{"sku": "KUR-A-M", "title": "Ajrakh kurta", "size": "M"}])
            body, h = S.Simulator.webhook(w1.shop, "orders/create", {"id": S.gid_number(o["id"])})
            after_un = live.post("/api/v1/shopify/webhooks", data=body, headers=h, content_type="application/json").get_json()["result"]
            body, h = S.Simulator.webhook(w1.shop, "shop/redact", {"shop_domain": w1.shop})
            gone = live.post("/api/v1/shopify/webhooks", data=body, headers=h, content_type="application/json").get_json()["result"]
            out["privacy"] = {"customersRedact": red, "uninstalled": un, "orderAfterUninstall": after_un,
                              "shopRedact": gone, "salesBeforeShopRedact": before, "salesAfterShopRedact": len(stored(b1)),
                              "otherBrandsUntouched": lines_only(stored(b2)) == g2,
                              "fieldsAskedFor": sorted(fields),
                              "identityFieldsAskedFor": sorted(fields & IDENTITY),
                              "freeTextReadNotStored": "returnReasonNote and customerNote are read for fit words (too tight, too long) and never stored",
                              "saleColumns": sorted(c.name for c in Sale.__table__.columns)}

        # 7. return reasons → fit, hand-labelled
        right = [(S.return_fit(item) == expect) for item, expect in REASONS]
        wrong = [{"reason": item, "expected": expect, "got": S.return_fit(item)} for item, expect in REASONS if S.return_fit(item) != expect]
        fit_cases = [(i, e) for i, e in REASONS if e in ("small", "large", "short", "long")]
        out["returnReasons"] = {"labelled": len(REASONS), "right": sum(right), "accuracy": round(sum(right) / len(REASONS), 4),
                                "fitReasonsFound": f"{sum(S.return_fit(i) == e for i, e in fit_cases)}/{len(fit_cases)}",
                                "nonFitCalledFit": sum(1 for i, e in REASONS if e in ("other", None) and S.return_fit(i) in ("small", "large", "short", "long")),
                                "wrong": wrong}
    finally:
        SessionLocal.remove()
        Base.metadata.drop_all(engine)

    text = json.dumps(out, indent=2, ensure_ascii=False)
    (ROOT / "docs" / "eval-phase20.json").write_text(text + "\n", encoding="utf-8")
    sys.stdout.write(text + "\n")


if __name__ == "__main__":
    main()
