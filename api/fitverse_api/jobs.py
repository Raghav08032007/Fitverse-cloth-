"""Background jobs kept in MySQL (durable and backed up with everything else), Phase 27.

enqueue("email", {...}) saves a job and tries it at once in a background thread; if that fails it
waits 30 s, 2 min, 8 min, 32 min, ~2 h, then becomes a dead letter (status "dead") that staff
see and can retry in the admin console. The worker (python manage.py jobs run, a Render worker)
picks up anything due, so a server restart in the middle never loses work. Two workers never take
the same job (SELECT ... FOR UPDATE SKIP LOCKED).

Payloads are wiped when a job finishes. Never queue secrets (password-reset links are sent
directly instead; see auth.py).
"""

from __future__ import annotations

import threading
import time
from datetime import timedelta

from flask import current_app
from sqlalchemy import delete, func, select

from .db import SessionLocal, utcnow
from .models import Job

STUCK_AFTER = timedelta(minutes=15)


def _due_now():
    """'Now' for run_at: a second back, because MySQL rounds fractional seconds (up, sometimes)."""
    return utcnow() - timedelta(seconds=1)


def _backoff(attempts: int) -> timedelta:
    return timedelta(seconds=min(30 * 4 ** (attempts - 1), 6 * 3600))


def _email(payload: dict) -> None:
    from .mailer import deliver_now
    deliver_now(payload["to"], payload["subject"], payload["text"], payload.get("html"))


HANDLERS = {"email": _email}


def enqueue(kind: str, payload: dict, max_attempts: int = 6, try_now: bool = True) -> int:
    if kind not in HANDLERS:
        raise ValueError(kind)
    job = Job(kind=kind, payload=payload, max_attempts=max_attempts, run_at=_due_now())
    SessionLocal.add(job)
    SessionLocal.commit()
    if try_now:
        app = current_app._get_current_object()
        jid = job.id

        def go():
            with app.app_context():
                try:
                    run_one(jid)
                finally:
                    SessionLocal.remove()
        threading.Thread(target=go, daemon=True).start()
    return job.id


def _take(jid: int | None = None) -> Job | None:
    """Claim one due job (or this one), marking it running in its own transaction."""
    now = utcnow()
    q = select(Job).where(Job.status == "queued", Job.run_at <= now)
    if jid is not None:
        q = q.where(Job.id == jid)
    job = SessionLocal.scalar(q.order_by(Job.run_at, Job.id).limit(1).with_for_update(skip_locked=True))
    if job is None:
        SessionLocal.rollback()
        return None
    job.status, job.started_at, job.attempts = "running", now, job.attempts + 1
    SessionLocal.commit()
    return job


def _finish(job: Job, error: Exception | None) -> None:
    if error is None:
        job.status, job.done_at, job.payload, job.last_error = "done", utcnow(), None, None
    else:
        job.last_error = f"{type(error).__name__}: {error}"[:300]
        if job.attempts >= job.max_attempts:
            job.status = "dead"
            current_app.logger.error("job %s (%s) is a dead letter after %s tries", job.id, job.kind, job.attempts)
        else:
            job.status, job.run_at = "queued", utcnow() + _backoff(job.attempts)
    SessionLocal.commit()


def run_one(jid: int | None = None) -> bool:
    job = _take(jid)
    if job is None:
        return False
    try:
        HANDLERS[job.kind](job.payload or {})
        err = None
    except Exception as e:                     # any failure is retried; the error text is kept for staff
        err = e
    _finish(job, err)
    return True


def _unstick() -> int:
    """A worker that died mid-job leaves it 'running': put it back in the queue."""
    r = SessionLocal.execute(Job.__table__.update().where(Job.status == "running", Job.started_at < utcnow() - STUCK_AFTER)
                             .values(status="queued", run_at=_due_now()))
    SessionLocal.commit()
    return r.rowcount or 0


def run(once: bool = False, idle_sleep: float = 5.0) -> dict:
    done = 0
    while True:
        _unstick()
        while run_one():
            done += 1
        if once:
            return {"ran": done, **summary()["counts"]}
        time.sleep(idle_sleep)


def retry(jid: int) -> bool:
    job = SessionLocal.get(Job, jid)
    if job is None or job.status != "dead":
        return False
    job.status, job.attempts, job.run_at, job.last_error = "queued", 0, _due_now(), None
    SessionLocal.commit()
    return True


def purge_done(days: int = 7) -> int:
    r = SessionLocal.execute(delete(Job).where(Job.status == "done", Job.done_at < utcnow() - timedelta(days=days)))
    return r.rowcount or 0


def summary() -> dict:
    counts = {s: 0 for s in ("queued", "running", "done", "dead")}
    for s, n in SessionLocal.execute(select(Job.status, func.count()).group_by(Job.status)):
        counts[s] = n
    dead = SessionLocal.scalars(select(Job).where(Job.status == "dead").order_by(Job.id.desc()).limit(50)).all()
    oldest = SessionLocal.scalar(select(func.min(Job.run_at)).where(Job.status == "queued"))
    return {
        "counts": counts,
        "oldestQueuedMinutes": round((utcnow() - oldest).total_seconds() / 60, 1) if oldest else 0,
        # who an email was for stays out of this list: kind, tries and the error are enough to act on
        "dead": [{"id": j.id, "kind": j.kind, "attempts": j.attempts, "error": j.last_error,
                  "createdAt": j.created_at.isoformat() + "Z"} for j in dead],
    }
