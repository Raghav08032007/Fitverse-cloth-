"""Anonymous daily counts (no user, no photo): how many AI try-ons went to the GPU, per brand page.
Feeds the admin cost report (GPU cost per try-on vs revenue). Never fails the request."""

from __future__ import annotations

from datetime import datetime

from flask import current_app
from sqlalchemy import select
from sqlalchemy.dialects.mysql import insert

from .db import SessionLocal, utcnow
from .models import Brand, UsageDaily


def count(kind: str, brand_slug: str | None = None) -> None:
    try:
        bid = 0
        if brand_slug:
            bid = SessionLocal.scalar(select(Brand.id).where(Brand.slug == brand_slug[:60])) or 0
        now = utcnow()
        day = datetime(now.year, now.month, now.day)
        stmt = insert(UsageDaily).values(day=day, brand_id=bid, kind=kind, count=1)
        SessionLocal.execute(stmt.on_duplicate_key_update(count=UsageDaily.count + 1))
        SessionLocal.commit()
    except Exception:
        SessionLocal.rollback()
        current_app.logger.warning("usage count failed for %s", kind)
