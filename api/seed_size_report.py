"""Seed the dev database with synthetic people who opted in to the India Size Report, so the report
page has groups to show. Synthetic only: emails end in @seed.fitverse.test, and each run replaces
the previous seed.

    .venv/Scripts/python seed_size_report.py            # 240 women South, 60 men West
    .venv/Scripts/python seed_size_report.py --clear    # remove the seed
"""

import sys

import numpy as np
from sqlalchemy import delete, select

from fitverse_api import create_app
from fitverse_api.db import SessionLocal, utcnow
from fitverse_api.models import BodyProfile, SizeReportOptIn, User

DOMAIN = "@seed.fitverse.test"
GROUPS = [("south", "women", 240, 158, 90), ("west", "men", 60, 170, 98)]   # region, sizes, n, height, chest


def clear():
    ids = SessionLocal.scalars(select(User.id).where(User.email.like(f"%{DOMAIN}"))).all()
    if ids:
        SessionLocal.execute(delete(User).where(User.id.in_(ids)))     # profiles and opt-ins cascade
    SessionLocal.commit()
    return len(ids)


def seed():
    rng = np.random.default_rng(2026)
    for region, sizes_of, n, h, c in GROUPS:
        for i in range(n):
            u = User(email=f"seed{i}.{region}.{sizes_of}{DOMAIN}", name=f"Seed {i}", password_hash="!", privacy_accepted_at=utcnow())
            SessionLocal.add(u)
            SessionLocal.flush()
            chest = float(rng.normal(c, 7))
            SessionLocal.add(BodyProfile(user_id=u.id, source="manual", height=float(rng.normal(h, 6)), chest=chest,
                                         waist=chest - float(rng.normal(12, 3)), hip=chest + float(rng.normal(6, 3))))
            SessionLocal.add(SizeReportOptIn(user_id=u.id, region=region, sizes_of=sizes_of))
    SessionLocal.commit()


if __name__ == "__main__":
    with create_app().app_context():
        removed = clear()
        if "--clear" not in sys.argv:
            seed()
        print(f"removed {removed}, added {0 if '--clear' in sys.argv else sum(g[2] for g in GROUPS)}")
