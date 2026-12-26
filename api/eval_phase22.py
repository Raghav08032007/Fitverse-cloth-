"""Phase 22 evaluation: compare what FitVerse stored for each WooCommerce plugin version with what
really happened in the shop (plugins/woocommerce/tests/out/eval22-truth.json, written by
tests/eval_phase22.php). Writes docs/eval-phase22.json.

    php tests/eval_phase22.php host.docker.internal      (in plugins/woocommerce, PHP 8.3)
    .venv/Scripts/python eval_phase22.py
"""

from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path

from sqlalchemy import select

from fitverse_api import create_app
from fitverse_api.db import SessionLocal
from fitverse_api.models import Brand, Sale

ROOT = Path(__file__).resolve().parent.parent
TRUTH = ROOT / "plugins/woocommerce/tests/out/eval22-truth.json"
OUT = ROOT / "docs/eval-phase22.json"


def pct(a: int, b: int) -> float | None:
    return round(100 * a / b, 1) if b else None


def stored(brand_name: str) -> dict[str, dict]:
    b = SessionLocal.scalar(select(Brand).where(Brand.name == brand_name))
    assert b, brand_name
    out: dict[str, dict] = defaultdict(lambda: {"sold": defaultdict(int), "returned": defaultdict(int), "fits": defaultdict(set)})
    for s in SessionLocal.scalars(select(Sale).where(Sale.brand_id == b.id)):
        k = (s.sku.upper(), s.size_label)
        o = out[s.order_ref]
        o["sold"][k] += s.qty
        o["returned"][k] += s.returned_qty
        if s.returned_qty:
            o["fits"][k].add(s.return_fit)
    return out


def truth_order(t: dict) -> dict:
    o = {"sold": defaultdict(int), "returned": defaultdict(int), "fits": defaultdict(set)}
    for ln in t["lines"]:
        k = (ln["sku"].upper(), ln["size"].upper())
        o["sold"][k] += ln["qty"]
        o["returned"][k] += max(0, ln["returned"])
        if ln["returned"] > 0:
            o["fits"][k].add(ln["fit"])
    return o


def score(orders: dict, got: dict, which: str) -> dict:
    groups = {"all": lambda t: True, "past orders (before set-up)": lambda t: t["past"], "new orders": lambda t: not t["past"]}
    res = {}
    for name, keep in groups.items():
        refs = {r: t for r, t in orders.items() if keep(t)}
        paid = {r for r, t in refs.items() if t["paid"]}
        have = {r for r in refs if r in got}
        both = paid & have
        items_right = sum(1 for r in both if dict(got[r]["sold"]) == dict(truth_order(refs[r])["sold"]))
        tp = gsum = tsum = over = under = 0
        exact_orders = 0
        fit_n = fit_ok = 0
        for r in paid | have:
            tr = truth_order(refs[r]) if r in paid else {"sold": {}, "returned": {}, "fits": {}}
            gr = got.get(r, {"sold": {}, "returned": {}, "fits": {}})
            keys = set(tr["returned"]) | set(gr["returned"])
            ok = r in both
            for k in keys:
                a, b = tr["returned"].get(k, 0), gr["returned"].get(k, 0)
                tp += min(a, b)
                tsum += a
                gsum += b
                over += max(0, b - a)
                under += max(0, a - b)
                ok = ok and a == b
                if a and b:
                    fit_n += 1
                    fit_ok += tr["fits"].get(k, set()) == gr["fits"].get(k, set())
            exact_orders += ok and dict(gr["sold"]) == dict(tr["sold"])
        res[name] = {
            "paid orders": len(paid), "orders in FitVerse": len(have),
            "orders: precision %": pct(len(both), len(have)), "orders: recall %": pct(len(both), len(paid)),
            "orders that shouldn't be there (cancelled, failed, binned)": len(have - paid),
            "orders missing": len(paid - have),
            "items sold exactly right %": pct(items_right, len(both)),
            "returned items, really": tsum, "returned items, in FitVerse": gsum,
            "returns: precision %": pct(tp, gsum), "returns: recall %": pct(tp, tsum),
            "returns counted that didn't happen": over, "returns missed": under,
            "fit reason right %": pct(fit_ok, fit_n), "fit reasons checked": fit_n,
            "orders exactly right %": pct(exact_orders, len(paid | have)),
        }
    return res


def main() -> None:
    data = json.loads(TRUTH.read_text(encoding="utf-8"))
    app = create_app()
    with app.app_context():
        report = {"what": "The same WooCommerce shop history (100 orders from before set-up, 400 live orders with refunds, "
                          "deleted refunds, full refunds by status, money-only refunds, shipping refunds, cancellations, "
                          "bin moves, failed payments, and FitVerse unreachable at 10% of moments) sent by plugin 1.2 "
                          "and by plugin 1.1's logic, each into its own brand on the live dev API.",
                  "events": data["stats"]}
        for which in ("new", "old"):
            got = stored(data["brands"][which])
            report["plugin 1.2 (Phase 22)" if which == "new" else "plugin 1.1 (before)"] = score(data["orders"], got, which)
        SessionLocal.remove()
    OUT.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    for v in ("plugin 1.2 (Phase 22)", "plugin 1.1 (before)"):
        a = report[v]["all"]
        over = a["returns counted that didn't happen"]
        print(f"{v}: orders P {a['orders: precision %']} R {a['orders: recall %']} | returns P {a['returns: precision %']} "
              f"R {a['returns: recall %']} (over {over}, missed {a['returns missed']}) | "
              f"fit {a['fit reason right %']} of {a['fit reasons checked']} | exact orders {a['orders exactly right %']}")


if __name__ == "__main__":
    main()
