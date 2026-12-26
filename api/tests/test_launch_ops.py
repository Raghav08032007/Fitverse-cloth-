"""Phase 27: data export, retention, background jobs, usage counts, Realism QA and admin analytics."""

import os
import time
from datetime import timedelta

import pytest
from sqlalchemy import select

import manage
from conftest import signup
from fitverse_api import jobs, privacy, storage
from fitverse_api.db import SessionLocal, utcnow
from fitverse_api.models import (Brand, FitIdClient, FitIdCode, FitIdToken, Job, Sale, StoreEvent, UsageDaily, User)
from test_stores import BODY, add_product, brand_owner, shopper

STAFF = "ops@fitverse.in"


def _admin(app):
    c = app.test_client()
    signup(c, email=STAFF, name="Ops Person")
    assert manage.main(["admin", "grant", STAFF], app) == 0
    return c


# ---------------------------------------------------------------- data export

def test_export_has_everything_about_me_and_no_secrets(client):
    signup(client)
    client.put("/api/v1/measurements", json={"values": BODY})
    client.post("/api/v1/looks/saved", json={"name": "Wedding", "accessories": [], "hair": {"shade": "Espresso", "hex": "#2b1a10", "style": "full", "strength": 0.6}})
    r = client.get("/api/v1/me/export")
    assert r.status_code == 200 and "attachment" in r.headers["Content-Disposition"]
    d = r.get_json()
    assert d["account"]["email"] == "asha@example.com"
    assert "password_hash" not in d["account"] and "token_version" not in d["account"]
    assert d["data"]["body_profiles"][0]["chest"] == BODY["chest"]
    assert d["data"]["saved_looks"][0]["name"] == "Wedding"
    flat = str(d)
    assert "pbkdf2" not in flat and "scrypt" not in flat and "$argon" not in flat


def test_export_is_only_mine(client):
    signup(client, email="other@example.com", name="Other Person")
    client.put("/api/v1/measurements", json={"values": {**BODY, "chest": 120}})
    client.post("/api/v1/auth/logout")
    signup(client)
    d = client.get("/api/v1/me/export").get_json()
    assert "other@example.com" not in str(d) and "body_profiles" not in d["data"]


def test_export_needs_sign_in(client):
    assert client.get("/api/v1/me/export").status_code == 401


# ---------------------------------------------------------------- retention

@pytest.fixture()
def tmp_media(tmp_path, monkeypatch):
    """The clean-up job on a throwaway media folder (never the developer's real files)."""
    for st in (storage.DESIGNS, storage.LOOKS, storage.WARDROBE, storage.PRODUCTS, storage.PLACE):
        d = tmp_path / (st.area or "root")
        d.mkdir(exist_ok=True)
        monkeypatch.setattr(st, "dir", d)
    return tmp_path


def test_retention_removes_only_stray_app_files_older_than_a_day(app, client, tmp_media):
    signup(client)
    old = time.time() - 2 * 86400
    names = {
        "stray": tmp_media / "wardrobe" / "w1-0123456789abcdef.png",
        "fresh": tmp_media / "wardrobe" / "w1-fedcba9876543210.png",
        "foreign": tmp_media / "wardrobe" / "keep-me.txt",
        "product": tmp_media / "root" / "p9-0123abcd.png",
        "model": tmp_media / "root" / "pl3-0123abcd.glb",
    }
    for k, p in names.items():
        p.write_bytes(b"x")
        if k != "fresh":
            os.utime(p, (old, old))
    with app.app_context():
        out = privacy.retention_run()
    assert out["orphanFiles"] == 3
    assert not names["stray"].exists() and not names["product"].exists() and not names["model"].exists()
    assert names["fresh"].exists() and names["foreign"].exists()


def test_retention_keeps_files_a_record_points_to(app, client, tmp_media):
    signup(client)
    with app.app_context():
        from fitverse_api.models import WardrobeItem
        u = SessionLocal.scalar(select(User))
        SessionLocal.add(WardrobeItem(user_id=u.id, name="Kurta", category="kurta", kind="top", style="ethnic", image="w1-aaaaaaaaaaaaaaaa.png",
                                      colors=[], auto_tags={}))
        SessionLocal.commit()
        p = tmp_media / "wardrobe" / "w1-aaaaaaaaaaaaaaaa.png"
        p.write_bytes(b"x")
        os.utime(p, (time.time() - 5 * 86400,) * 2)
        assert privacy.retention_run()["orphanFiles"] == 0 and p.exists()


def test_retention_expires_store_codes_and_old_tokens(app, client, tmp_media):
    brand_owner(client)
    with app.app_context():
        u = SessionLocal.scalar(select(User))
        cl = FitIdClient(brand_id=SessionLocal.scalar(select(Brand.id)), client_id="c1", name="Shop",
                         redirect_uris=["https://x.in/cb"], origins=["https://x.in"], scopes="size")
        SessionLocal.add(cl)
        SessionLocal.flush()
        now = utcnow()
        common = dict(client_id=cl.id, user_id=u.id, redirect_uri="https://x.in/cb", scope="size", code_challenge="c",
                      code_challenge_method="S256")
        SessionLocal.add_all([FitIdCode(code_hash="a" * 64, expires_at=now - timedelta(days=2), **common),
                              FitIdCode(code_hash="b" * 64, expires_at=now + timedelta(minutes=5), **common)])
        tok = dict(client_id=cl.id, user_id=u.id, scope="size", expires_in=3600)
        SessionLocal.add_all([FitIdToken(access_hash="1" * 64, issued_at=now - timedelta(days=200), **tok),
                              FitIdToken(access_hash="2" * 64, issued_at=now - timedelta(days=40), revoked_at=now - timedelta(days=31), **tok),
                              FitIdToken(access_hash="3" * 64, issued_at=now - timedelta(days=10), **tok)])
        SessionLocal.commit()
        out = privacy.retention_run()
        assert out["storeCodes"] == 1 and out["storeTokens"] == 2
        assert [t.access_hash[0] for t in SessionLocal.scalars(select(FitIdToken))] == ["3"]


def test_retention_command(app, tmp_media, capsys):
    assert manage.main(["retention", "run"], app) == 0
    assert '"orphanFiles": 0' in capsys.readouterr().out


# ---------------------------------------------------------------- background jobs

@pytest.fixture()
def via_jobs(app, monkeypatch):
    monkeypatch.setitem(app.config, "MAIL_VIA_JOBS", True)
    sent = []
    monkeypatch.setattr("fitverse_api.mailer.deliver_now", lambda to, subject, text, html=None: sent.append((to, subject)))
    return sent


def test_an_email_job_is_sent_and_its_body_wiped(app, via_jobs):
    with app.test_request_context():
        from fitverse_api.mailer import send
        send("brand@example.com", "Your results", "Hello")
        assert jobs.run(once=True)["ran"] == 1
        j = SessionLocal.scalar(select(Job))
        assert via_jobs == [("brand@example.com", "Your results")] and j.status == "done" and j.payload is None


def test_failures_back_off_then_become_a_dead_letter_staff_can_retry(app, monkeypatch):
    monkeypatch.setitem(app.config, "MAIL_VIA_JOBS", True)
    fails = {"n": 0}

    def broken(*a, **k):
        fails["n"] += 1
        raise ConnectionError("smtp down")
    monkeypatch.setattr("fitverse_api.mailer.deliver_now", broken)
    with app.test_request_context():
        from fitverse_api.mailer import send
        send("brand@example.com", "Results", "Hi")
        j = SessionLocal.scalar(select(Job))
        waits = []
        for _ in range(6):
            j.run_at = utcnow() - timedelta(seconds=1)
            SessionLocal.commit()
            before = utcnow()
            jobs.run_one()
            SessionLocal.refresh(j)
            if j.status == "queued":
                waits.append(round((j.run_at - before).total_seconds()))
        assert fails["n"] == 6 and j.status == "dead" and "smtp down" in j.last_error
        assert all(abs(w - e) <= 2 for w, e in zip(waits, [30, 120, 480, 1920, 7680])) and len(waits) == 5
        assert j.payload["to"] == "brand@example.com"            # kept so a retry can send it
        assert jobs.retry(j.id) and SessionLocal.get(Job, j.id).status == "queued"


def test_a_job_left_running_by_a_dead_worker_is_picked_up_again(app, via_jobs):
    with app.test_request_context():
        j = Job(kind="email", payload={"to": "a@b.in", "subject": "s", "text": "t"}, status="running",
                started_at=utcnow() - timedelta(hours=1), attempts=1)
        SessionLocal.add(j)
        SessionLocal.commit()
        assert jobs.run(once=True)["ran"] == 1 and SessionLocal.get(Job, j.id).status == "done"


def test_password_reset_links_are_never_queued(app, client, via_jobs, monkeypatch):
    signup(client)
    monkeypatch.setattr("fitverse_api.mailer._smtp", lambda cfg, msg: None)
    monkeypatch.setitem(app.config, "SMTP_HOST", "smtp.example.com")
    client.post("/api/v1/auth/logout")
    assert client.post("/api/v1/auth/forgot", json={"email": "asha@example.com"}).status_code in (200, 202, 204)
    with app.app_context():
        assert SessionLocal.scalar(select(Job)) is None


def test_finished_jobs_are_deleted_after_a_week(app, tmp_media):
    with app.app_context():
        SessionLocal.add_all([Job(kind="email", status="done", done_at=utcnow() - timedelta(days=8)),
                              Job(kind="email", status="done", done_at=utcnow() - timedelta(days=1)),
                              Job(kind="email", status="dead", payload={"to": "x"})])
        SessionLocal.commit()
        assert privacy.retention_run()["finishedJobs"] == 1
        assert SessionLocal.query(Job).count() == 2


def test_admin_sees_dead_letters_without_who_they_were_for_and_can_retry(app):
    staff = _admin(app)
    with app.app_context():
        j = Job(kind="email", status="dead", attempts=6, last_error="smtp down", payload={"to": "secret@shop.in"})
        SessionLocal.add(j)
        SessionLocal.commit()
        jid = j.id
    d = staff.get("/api/v1/admin/ops").get_json()
    assert d["jobs"]["counts"]["dead"] == 1 and "secret@shop.in" not in str(d)
    assert d["storage"] == "disk" and d["cache"]["backend"] == "memory"
    assert staff.post(f"/api/v1/admin/jobs/{jid}/retry").get_json()["jobs"]["counts"]["queued"] == 1
    assert staff.post(f"/api/v1/admin/jobs/{jid}/retry").status_code == 404


# ---------------------------------------------------------------- usage counts (anonymous)

def test_ai_try_on_is_counted_per_day_without_the_user(app, client, monkeypatch):
    import requests

    from test_hardening import _jpeg
    brand_owner(client)
    signup(client, email="s@example.com", name="Shopper")

    class R:
        status_code = 202
        def json(self):
            return {"id": "j1", "position": 0}
    monkeypatch.setitem(app.config, "TRYON_URL", "http://gpu.test:5201")
    monkeypatch.setattr(requests, "post", lambda *a, **k: R())
    import io
    for _ in range(3):
        r = client.post("/api/v1/trial/realistic/jobs", data={"person": (io.BytesIO(_jpeg()), "p.jpg"),
                                                             "garment": (io.BytesIO(_jpeg()), "g.jpg"), "brand": "trichy-threads"},
                        headers={"X-FitVerse": "1"}, content_type="multipart/form-data")
        assert r.status_code == 202, r.get_json()
    with app.app_context():
        rows = SessionLocal.scalars(select(UsageDaily)).all()
        assert len(rows) == 1 and rows[0].count == 3 and rows[0].kind == "ai_tryon"
        assert rows[0].brand_id == SessionLocal.scalar(select(Brand.id))
        assert not any(c.name == "user_id" for c in UsageDaily.__table__.columns)


# ---------------------------------------------------------------- Realism QA

def test_realism_qa_release_needs_every_check_to_pass(app):
    staff = _admin(app)
    r = staff.post("/api/v1/admin/qa", json={"name": "2027.01"})
    assert r.status_code == 201
    rel = r.get_json()["release"]
    areas = {c["area"] for c in rel["checks"]}
    assert {"tryon", "sizes", "accessories", "place", "ar", "ai"} <= areas and rel["counts"]["todo"] == len(rel["checks"])
    assert staff.post(f"/api/v1/admin/qa/{rel['id']}/sign-off").status_code == 409
    first = rel["checks"][0]["id"]
    assert staff.patch(f"/api/v1/admin/qa/checks/{first}", json={"status": "fail"}).status_code == 422   # a fail needs a note
    out = staff.patch(f"/api/v1/admin/qa/checks/{first}", json={"status": "fail", "note": "Left edge gaps at the hip"}).get_json()
    assert out["release"]["counts"]["fail"] == 1 and out["release"]["checks"][0]["reviewedBy"] == STAFF
    for c in rel["checks"]:
        staff.patch(f"/api/v1/admin/qa/checks/{c['id']}", json={"status": "pass"})
    done = staff.post(f"/api/v1/admin/qa/{rel['id']}/sign-off").get_json()["release"]
    assert done["signedOffBy"] == STAFF and done["ready"]
    assert staff.patch(f"/api/v1/admin/qa/checks/{first}", json={"status": "todo"}).status_code == 409


# ---------------------------------------------------------------- analytics

def _sales(bid, start, n, returned, checked, size_reason=False, prefix="o"):
    for i in range(n):
        SessionLocal.add(Sale(brand_id=bid, order_ref=f"{prefix}{i}", line=1, sku="KUR-001", size_label="M", qty=1,
                              amount_paise=149900, checked_size="M" if checked else None,
                              returned_qty=1 if i < returned else 0, return_fit=("small" if size_reason else "other") if i < returned else None,
                              source="csv", ordered_at=start + timedelta(hours=i)))


def test_analytics_returns_before_and_after_accuracy_and_gpu_cost(app, client):
    brand_owner(client)
    add_product(client)
    staff = _admin(app)
    with app.app_context():
        b = SessionLocal.scalar(select(Brand))
        now = utcnow()
        first = now - timedelta(days=20)
        _sales(b.id, now - timedelta(days=80), 40, 12, False, prefix="before")       # 30% returned before FitVerse
        SessionLocal.add(StoreEvent(brand_id=b.id, kind="fit_check", created_at=first))
        _sales(b.id, first + timedelta(hours=1), 40, 4, True, size_reason=True, prefix="sized")   # 10% after, sized
        SessionLocal.add(UsageDaily(day=now.replace(hour=0, minute=0, second=0, microsecond=0), brand_id=b.id, kind="ai_tryon", count=50))
        SessionLocal.commit()
    d = staff.get("/api/v1/admin/analytics").get_json()
    a = d["brands"][0]
    assert a["returns"]["beforeFitVerse"]["rate"] == pytest.approx(0.30)
    assert a["returns"]["afterFitVerse"]["rate"] == pytest.approx(0.10)
    assert a["returns"]["beforeFitVerse"]["low"] < 0.30 < a["returns"]["beforeFitVerse"]["high"]
    this_month = d["accuracy"][-1]
    assert this_month["items"] >= 1                                                   # sized items this month counted
    g = d["gpu"][-1]
    assert g["aiTryOns"] == 50 and g["gpuCostInr"] == pytest.approx(50 * d["gpuCostPerTryOnInr"])


def test_small_samples_show_no_rate(app, client):
    brand_owner(client)
    staff = _admin(app)
    with app.app_context():
        b = SessionLocal.scalar(select(Brand))
        _sales(b.id, utcnow() - timedelta(days=5), 5, 2, True)
        SessionLocal.commit()
    a = staff.get("/api/v1/admin/analytics").get_json()["brands"][0]
    assert a["returns"]["sizedOrders"]["rate"] is None and a["returns"]["sizedOrders"]["items"] == 5
