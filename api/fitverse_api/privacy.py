"""Data rights and retention (DPDP, Phase 27).

export_for(user): everything FitVerse keeps about one person, as JSON (GET /me/export).
retention_run(): the daily clean-up (python manage.py retention run):
  - sign-in codes for stores (FitID) a day after they expire, tokens 30 days after they're revoked
    or a week after they can no longer be refreshed;
  - demo requests on their published schedule (growth.purge_old_demos);
  - files no record points to any more (a crash between saving a file and saving its record, or a
    delete that couldn't remove the file at once), a day after they were written.
Photos of people are never stored, so there is nothing of that kind to expire (test_no_photos_kept.py).
The cache expires on its own (Redis TTL / in-memory TTL).
"""

from __future__ import annotations

import re
import time
from datetime import date, datetime, timedelta
from decimal import Decimal

from flask import Blueprint, g, jsonify
from sqlalchemy import delete, or_, select

from .auth import login_required
from .db import Base, SessionLocal, utcnow
from .extensions import limiter
from .models import (Design, FitIdCode, FitIdToken, PlaceProduct, Product, SavedLook, User, WardrobeItem)

bp = Blueprint("privacy", __name__)

# never in an export: secrets, and hashes of secrets (they'd help nobody and could help an attacker)
_SECRET = re.compile(r"(password|hash|secret|token|challenge|api_key|webhook)", re.I)


def _plain(v):
    if isinstance(v, (datetime, date)):
        return v.isoformat() + ("Z" if isinstance(v, datetime) else "")
    if isinstance(v, Decimal):
        return float(v)
    if isinstance(v, bytes):
        return None
    return v


def _rows(table, col, uid) -> list[dict]:
    rows = SessionLocal.execute(select(table).where(table.c[col] == uid)).mappings().all()
    return [{k: _plain(v) for k, v in r.items() if not _SECRET.search(k)} for r in rows]


def export_for(user: User) -> dict:
    out = {
        "about": "Everything FitVerse keeps about you, as of the time below. Photos you take for a Body Scan or "
                 "a try-on are never stored, so none appear here. Pictures you chose to keep (wardrobe, saved "
                 "looks, designs) are listed with a link to download each one while you're signed in.",
        "exportedAt": utcnow().isoformat() + "Z",
        "account": {k: _plain(v) for k, v in SessionLocal.execute(select(User.__table__).where(User.id == user.id))
                    .mappings().one().items() if not _SECRET.search(k)},
        "data": {},
    }
    for table in Base.metadata.sorted_tables:
        for fk in table.foreign_keys:
            if fk.column.table.name == "users" and table.name != "users":
                rows = _rows(table, fk.parent.name, user.id)
                if rows:
                    out["data"].setdefault(table.name, []).extend(rows)
    files = []
    for i in SessionLocal.scalars(select(WardrobeItem).where(WardrobeItem.user_id == user.id, WardrobeItem.image.is_not(None))):
        files.append({"what": "wardrobe", "name": i.name, "url": f"/api/v1/wardrobe/items/{i.id}/image"})
    for lk in SessionLocal.scalars(select(SavedLook).where(SavedLook.user_id == user.id, SavedLook.photo.is_not(None))):
        files.append({"what": "saved look", "name": lk.name, "url": f"/api/v1/looks/saved/{lk.id}/photo"})
    for d in SessionLocal.scalars(select(Design).where(Design.user_id == user.id, Design.thumb.is_not(None))):
        files.append({"what": "design", "name": d.name, "url": f"/api/v1/designs/{d.id}/thumb"})
    out["files"] = files
    return out


@bp.get("/me/export")
@login_required
@limiter.limit("5 per hour")
def export_me():
    resp = jsonify(export_for(g.user))
    resp.headers["Content-Disposition"] = f'attachment; filename="fitverse-my-data-{date.today().isoformat()}.json"'
    return resp


# ------------------------------------------------------------------ retention

# Only names the app itself makes are ever swept; anything else in the folder is left alone.
_PATTERNS = {
    "designs": re.compile(r"^d\d+-[0-9a-f]{16}\.png$"),
    "looks": re.compile(r"^l\d+-[0-9a-f]{16}\.jpg$"),
    "wardrobe": re.compile(r"^w\d+-[0-9a-f]{16}\.png$"),
    "": re.compile(r"^(p\d+-[0-9a-f]{8}\.png|pl\d+-[0-9a-f]{8}\.(glb|jpg))$"),
}
ORPHAN_GRACE_S = 24 * 3600


def _referenced() -> dict[str, set[str]]:
    def col(c):
        return {x for x in SessionLocal.scalars(select(c).where(c.is_not(None)))}
    return {
        "designs": col(Design.thumb), "looks": col(SavedLook.photo), "wardrobe": col(WardrobeItem.image),
        "": col(Product.image) | col(PlaceProduct.model_file) | col(PlaceProduct.ar_file) | col(PlaceProduct.photo),
    }


def sweep_orphans(now: float | None = None) -> int:
    from .storage import DESIGNS, LOOKS, PRODUCTS, WARDROBE
    now = now or time.time()
    keep = _referenced()
    gone = 0
    for store in (DESIGNS, LOOKS, WARDROBE, PRODUCTS):
        pat = _PATTERNS[store.area]
        for name, mtime in store.names():
            if pat.match(name) and name not in keep[store.area] and now - mtime > ORPHAN_GRACE_S:
                store.delete(name)
                gone += 1
    return gone


def retention_run() -> dict:
    from .fitid import REFRESH_DAYS
    from .growth import purge_old_demos
    now = utcnow()
    codes = SessionLocal.execute(delete(FitIdCode).where(FitIdCode.expires_at < now - timedelta(days=1))).rowcount or 0
    tokens = SessionLocal.execute(delete(FitIdToken).where(or_(
        FitIdToken.revoked_at < now - timedelta(days=30),
        FitIdToken.issued_at < now - timedelta(days=REFRESH_DAYS + 7)))).rowcount or 0
    demos = purge_old_demos()
    from .jobs import purge_done
    finished = purge_done()
    SessionLocal.commit()
    return {"storeCodes": codes, "storeTokens": tokens, "demoRequests": demos, "finishedJobs": finished,
            "orphanFiles": sweep_orphans()}
