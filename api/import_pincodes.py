"""Load India Post's All-India Pincode Directory into the pincodes table (Tailor Connect search).

Source: data.gov.in, "All India Pincode Directory" (resource 5c2f62fe-5afa-4119-a499-fec9d604d5bd),
Government Open Data Licence – India: commercial use allowed, credit "India Post / data.gov.in".

Either:
  .venv\\Scripts\\python import_pincodes.py --csv path\\to\\downloaded.csv
  .venv\\Scripts\\python import_pincodes.py --api [--state "TAMIL NADU"]     (needs DATA_GOV_IN_KEY in .env;
                                                                         a free key from data.gov.in → sign in → My Account)

Rows are grouped by pincode: the post-office names become `areas`, and the position is the mean
of the offices' latitude/longitude that are numeric and inside India (the directory has "NA" and
some swapped or zero values, which are skipped).
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from dotenv import load_dotenv  # noqa: E402

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

RESOURCE = "5c2f62fe-5afa-4119-a499-fec9d604d5bd"
SUFFIX = re.compile(r"\s+(B\.?O|S\.?O|H\.?O|BO|SO|HO|GPO)\.?$", re.I)


def _num(v) -> float | None:
    try:
        x = float(str(v).strip())
    except (TypeError, ValueError):
        return None
    return x


def _key(row: dict, *names: str) -> str:
    low = {k.strip().lower().replace(" ", "").replace("_", ""): v for k, v in row.items() if k}
    for n in names:
        v = low.get(n)
        if v not in (None, ""):
            return str(v).strip()
    return ""


def aggregate(rows) -> dict[str, dict]:
    out: dict[str, dict] = defaultdict(lambda: {"areas": [], "district": "", "state": "", "pts": []})
    for row in rows:
        pin = _key(row, "pincode")
        if not re.fullmatch(r"[1-9]\d{5}", pin):
            continue
        p = out[pin]
        office = SUFFIX.sub("", _key(row, "officename")).strip().title()
        if office and office not in p["areas"] and len(p["areas"]) < 12:
            p["areas"].append(office[:60])
        p["district"] = p["district"] or _key(row, "district", "districtname").title()[:60]
        p["state"] = p["state"] or _key(row, "statename", "state").title()[:60]
        lat, lng = _num(_key(row, "latitude")), _num(_key(row, "longitude"))
        if lat is not None and lng is not None:
            if not (6 <= lat <= 37.5 and 68 <= lng <= 97.5) and (6 <= lng <= 37.5 and 68 <= lat <= 97.5):
                lat, lng = lng, lat                        # swapped in the source
            if 6 <= lat <= 37.5 and 68 <= lng <= 97.5:
                p["pts"].append((lat, lng))
    return out


def from_csv(path: str):
    with open(path, newline="", encoding="utf-8-sig") as f:
        yield from csv.DictReader(f)


def from_api(state: str | None):
    key = os.environ.get("DATA_GOV_IN_KEY")
    if not key:
        sys.exit("Set DATA_GOV_IN_KEY in .env (free key: data.gov.in → sign in → My Account → API key).")
    offset, limit = 0, 1000
    while True:
        q = {"api-key": key, "format": "json", "offset": offset, "limit": limit}
        if state:
            q["filters[statename]"] = state.upper()
        url = f"https://api.data.gov.in/resource/{RESOURCE}?{urllib.parse.urlencode(q)}"
        for attempt in range(5):
            try:
                with urllib.request.urlopen(url, timeout=60) as r:
                    data = json.load(r)
                break
            except Exception as e:  # rate limits and timeouts: back off
                if attempt == 4:
                    raise
                time.sleep(5 * (attempt + 1))
                print("retrying:", e, file=sys.stderr)
        if data.get("error"):
            sys.exit(f"data.gov.in said: {data['error']}")
        recs = data.get("records") or []
        yield from recs
        offset += len(recs)
        print(f"  {offset} of {data.get('total', '?')} rows", file=sys.stderr)
        if len(recs) < limit:
            return


def main():
    ap = argparse.ArgumentParser()
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--csv")
    src.add_argument("--api", action="store_true")
    ap.add_argument("--state")
    a = ap.parse_args()
    agg = aggregate(from_csv(a.csv) if a.csv else from_api(a.state))

    from sqlalchemy.dialects.mysql import insert

    from fitverse_api import create_app
    from fitverse_api.db import SessionLocal
    from fitverse_api.models import Pincode
    app = create_app()
    with app.app_context():
        rows = []
        for pin, p in agg.items():
            pts = p["pts"]
            rows.append({"pincode": pin, "areas": p["areas"] or [pin], "district": p["district"] or "?", "state": p["state"] or "?",
                         "lat": round(sum(x for x, _ in pts) / len(pts), 5) if pts else None,
                         "lng": round(sum(y for _, y in pts) / len(pts), 5) if pts else None})
        for i in range(0, len(rows), 2000):
            chunk = rows[i:i + 2000]
            stmt = insert(Pincode).values(chunk)
            stmt = stmt.on_duplicate_key_update(areas=stmt.inserted.areas, district=stmt.inserted.district,
                                                state=stmt.inserted.state, lat=stmt.inserted.lat, lng=stmt.inserted.lng)
            SessionLocal.execute(stmt)
        SessionLocal.commit()
        located = sum(1 for r in rows if r["lat"] is not None)
        print(f"Loaded {len(rows)} pincodes ({located} with a map position).")


if __name__ == "__main__":
    main()
