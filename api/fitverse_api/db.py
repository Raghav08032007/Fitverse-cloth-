from datetime import datetime, timezone

from sqlalchemy import DateTime, Float, create_engine, event
from sqlalchemy import inspect as sa_inspect
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, scoped_session, sessionmaker


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Base(DeclarativeBase):
    pass


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)


SessionLocal = scoped_session(sessionmaker(autoflush=False, expire_on_commit=False))


def init_engine(url: str):
    engine = create_engine(url, pool_pre_ping=True, pool_recycle=280)
    SessionLocal.remove()
    SessionLocal.configure(bind=engine)
    return engine


def six_digits(v: float) -> float:
    """MySQL FLOAT keeps ~7 digits, and mysqldump writes FLOATs with 6, so a value with more would
    come back slightly different after a backup is restored (found in the Phase 10 restore drill).
    6 significant digits is still 0.001 cm for a 159.443 cm height."""
    return float(f"{v:.6g}")


@event.listens_for(Session, "before_flush")
def _round_floats(session, _ctx, _instances):
    for obj in (*session.new, *session.dirty):
        state = sa_inspect(obj)
        for col in state.mapper.columns:
            if type(col.type) is Float:                     # FLOAT only; DOUBLE (map positions) dumps exactly
                key = state.mapper.get_property_by_column(col).key
                v = getattr(obj, key, None)
                if isinstance(v, float):
                    r = six_digits(v)
                    if r != v:
                        setattr(obj, key, r)
