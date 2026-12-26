"""Phase 10 · Launch readiness: forgot password, production start-up checks, security headers,
proxies and rate limits, optional features, and error alerts without personal data."""

import re
from urllib.parse import parse_qs, urlparse

import pytest

from conftest import signup
from fitverse_api import check_production, create_app
from fitverse_api.config import TestConfig


def outbox(app):
    return app.extensions.setdefault("outbox", [])


def reset_token(app):
    body = outbox(app)[-1].get_content()
    link = re.search(r"https?://\S+/reset-password\?token=\S+", body).group(0)
    return parse_qs(urlparse(link).query)["token"][0]


# ------------------------------------------------------------------ forgot password

def test_forgot_password_end_to_end(client, app):
    outbox(app).clear()
    signup(client)
    client.post("/api/v1/auth/logout")
    r = client.post("/api/v1/auth/forgot", json={"email": " Asha@Example.com "})
    assert r.status_code == 200 and len(outbox(app)) == 1
    msg = outbox(app)[0]
    assert msg["To"] == "asha@example.com" and "Reset your FitVerse password" in msg["Subject"]
    assert "Hi Asha" in msg.get_content() and "30 minutes" in msg.get_content()
    token = reset_token(app)
    # a weak new password is refused, and the link still works afterwards
    assert client.post("/api/v1/auth/reset", json={"token": token, "password": "short"}).status_code == 422
    r = client.post("/api/v1/auth/reset", json={"token": token, "password": "NewPass2027"})
    assert r.status_code == 200 and r.get_json()["user"]["email"] == "asha@example.com"
    assert client.get("/api/v1/auth/session").get_json()["user"] is not None            # signed in
    client.post("/api/v1/auth/logout")
    assert client.post("/api/v1/auth/login", json={"email": "asha@example.com", "password": "Saree2026"}).status_code == 401
    assert client.post("/api/v1/auth/login", json={"email": "asha@example.com", "password": "NewPass2027"}).status_code == 200
    # the link works once
    r = client.post("/api/v1/auth/reset", json={"token": token, "password": "Another2028"})
    assert r.status_code == 400 and r.get_json()["error"]["code"] == "link_used"


def test_forgot_password_does_not_reveal_who_has_an_account(client, app):
    outbox(app).clear()
    signup(client)
    a = client.post("/api/v1/auth/forgot", json={"email": "asha@example.com"})
    b = client.post("/api/v1/auth/forgot", json={"email": "nobody@example.com"})
    assert a.status_code == b.status_code == 200 and a.get_json() == b.get_json()
    assert [m["To"] for m in outbox(app)] == ["asha@example.com"]


def test_resetting_signs_out_every_other_device(app):
    phone, laptop = app.test_client(), app.test_client()
    signup(phone)
    assert laptop.post("/api/v1/auth/login", json={"email": "asha@example.com", "password": "Saree2026"}).status_code == 200
    outbox(app).clear()
    laptop.post("/api/v1/auth/forgot", json={"email": "asha@example.com"})
    laptop.post("/api/v1/auth/reset", json={"token": reset_token(app), "password": "NewPass2027"})
    assert phone.get("/api/v1/auth/session").get_json()["user"] is None
    assert laptop.get("/api/v1/auth/session").get_json()["user"] is not None


def test_bad_expired_and_forged_links(client, app, monkeypatch):
    signup(client)
    for bad in ("not-a-token-at-all", "x" * 60):
        r = client.post("/api/v1/auth/reset", json={"token": bad, "password": "NewPass2027"})
        assert r.status_code == 400 and r.get_json()["error"]["code"] == "link_invalid"
    # signed with another key (e.g. someone guessing the format)
    from itsdangerous import URLSafeTimedSerializer
    forged = URLSafeTimedSerializer("not-the-key", salt="fv-reset").dumps({"uid": 1, "fp": "x"})
    assert client.post("/api/v1/auth/reset", json={"token": forged, "password": "NewPass2027"}).get_json()["error"]["code"] == "link_invalid"
    # expired: a link older than 30 minutes
    outbox(app).clear()
    client.post("/api/v1/auth/forgot", json={"email": "asha@example.com"})
    token = reset_token(app)
    from fitverse_api import auth
    monkeypatch.setattr(auth, "RESET_SECONDS", -1)
    assert client.post("/api/v1/auth/reset", json={"token": token, "password": "NewPass2027"}).get_json()["error"]["code"] == "link_expired"


def test_forgot_is_rate_limited_per_email(client, app):
    signup(client)
    codes = [client.post("/api/v1/auth/forgot", json={"email": "asha@example.com"}).status_code for _ in range(7)]
    assert codes[:5] == [200] * 5 and codes[5] == 429


# ------------------------------------------------------------------ production start-up

GOOD = {"SECRET_KEY": "k" * 48, "WEB_ORIGIN": "https://fitverse.in", "COOKIE_SECURE": True,
        "DATABASE_URL": "mysql+pymysql://u:p@db.aivencloud.com:12345/fitverse?ssl_ca=/etc/ssl/ca.pem"}


@pytest.mark.parametrize("bad,why", [
    ({"SECRET_KEY": "dev"}, "SECRET_KEY"),
    ({"SECRET_KEY": "short-key"}, "SECRET_KEY"),
    ({"WEB_ORIGIN": "http://fitverse.in"}, "WEB_ORIGIN"),
    ({"COOKIE_SECURE": False}, "Secure"),
    ({"DATABASE_URL": "mysql+pymysql://u:p@127.0.0.1:3317/fitverse"}, "DATABASE_URL"),
    ({"RAZORPAY_KEY_ID": "rzp_live_x"}, "RAZORPAY_KEY_SECRET"),
    ({"RAZORPAY_KEY_ID": "rzp_live_x", "RAZORPAY_KEY_SECRET": "s"}, "RAZORPAY_WEBHOOK_SECRET"),
    ({"RAZORPAY_KEY_ID": "rzp_test_x", "RAZORPAY_KEY_SECRET": "s", "RAZORPAY_WEBHOOK_SECRET": "w"}, "test key"),
    ({"SELLER_GSTIN": "27AAPFU0939F1ZW", "SELLER_STATE_CODE": "27"}, "SELLER_GSTIN"),
    ({"SELLER_GSTIN": "27AAPFU0939F1ZV", "SELLER_STATE_CODE": "33", "SELLER_ADDRESS": "x", "SELLER_LEGAL_NAME": "FV Pvt Ltd"}, "SELLER_STATE_CODE"),
    ({"SELLER_GSTIN": "27AAPFU0939F1ZV", "SELLER_STATE_CODE": "27"}, "SELLER_ADDRESS"),
    ({"SHOPIFY_API_KEY": "abc123"}, "SHOPIFY_API_SECRET"),
    ({"SHOPIFY_API_SECRET": "shpss_x"}, "SHOPIFY_API_KEY"),
])
def test_production_refuses_unsafe_settings(bad, why):
    check_production({**GOOD, "RAZORPAY_KEY_ID": "rzp_live_x", "RAZORPAY_KEY_SECRET": "s", "RAZORPAY_WEBHOOK_SECRET": "w",
                      "SELLER_GSTIN": "27AAPFU0939F1ZV", "SELLER_STATE_CODE": "27", "SELLER_ADDRESS": "Pune",
                      "SELLER_LEGAL_NAME": "FitVerse Technologies Pvt Ltd",
                      "SHOPIFY_API_KEY": "abc123", "SHOPIFY_API_SECRET": "shpss_x"})     # a full, valid live set-up passes
    check_production(GOOD)                                  # the good settings pass
    with pytest.raises(RuntimeError, match=why):
        check_production({**GOOD, **bad})


def test_production_app_does_not_start_with_the_dev_key(monkeypatch):
    class Prod(TestConfig):
        PRODUCTION = True
        COOKIE_SECURE = True
        SECRET_KEY = "dev"
        WEB_ORIGIN = "https://fitverse.in"
    with pytest.raises(RuntimeError, match="Not safe to start"):
        create_app(Prod)


# ------------------------------------------------------------------ headers, proxies, features

def test_api_security_headers(client):
    signup(client)
    r = client.get("/api/v1/me")
    h = r.headers
    assert h["X-Content-Type-Options"] == "nosniff" and h["X-Frame-Options"] == "DENY"
    assert "frame-ancestors 'none'" in h["Content-Security-Policy"]
    assert h["Cache-Control"] == "no-store"                            # personal data: never cached
    assert "Strict-Transport-Security" not in h                         # only in production (https)


def test_ip_behind_two_proxies():
    class Behind(TestConfig):
        PROXY_HOPS = 2
    app = create_app(Behind)
    with app.test_client() as c:
        # the visitor sends a fake header; Vercel adds the real IP, Render adds Vercel's
        r = c.get("/api/v1/health/ip", headers={"X-Forwarded-For": "6.6.6.6, 49.36.1.2, 76.76.21.9"})
        assert r.get_json()["ip"] == "49.36.1.2"


def test_rate_limits_are_per_visitor_behind_the_proxy():
    """Without the proxy setting every visitor would share the proxy's IP, and one busy person
    would lock everyone out of signing in."""
    class Behind(TestConfig):
        PROXY_HOPS = 2
        AUTH_RATE_LIMIT = "3 per minute"
    app = create_app(Behind)
    with app.test_client() as c:
        def login(ip):
            return c.post("/api/v1/auth/login", json={"email": "x@example.com", "password": "nope1234"},
                          headers={"X-Forwarded-For": f"{ip}, 76.76.21.9"}).status_code
        assert [login("49.36.1.2") for _ in range(4)] == [401, 401, 401, 429]
        assert login("117.200.5.5") == 401                         # someone else is not blocked


def test_features_follow_the_settings():
    class NoGpu(TestConfig):
        TRYON_URL = ""
        BODY3D_URL = ""
    app = create_app(NoGpu)
    with app.test_client() as c:
        assert c.get("/api/v1/features").get_json() == {"realisticTryOn": False, "body3d": False, "email": False}
        signup(c)
        c.put("/api/v1/measurements", json={"values": {"height": 160, "chest": 90, "waist": 76, "hip": 98}})
        r = c.get("/api/v1/measurements/body3d")
        assert r.status_code == 503 and r.get_json()["error"]["code"] == "body3d_unavailable"


# ------------------------------------------------------------------ error alerts

def test_error_alerts_carry_no_personal_data(monkeypatch):
    """What Sentry would receive about a failed request: no body, cookies, auth, IP, query or user."""
    import sentry_sdk
    captured = {}
    monkeypatch.setattr(sentry_sdk, "init", lambda **kw: captured.update(kw))
    from fitverse_api import init_sentry
    init_sentry("https://key@o0.ingest.sentry.io/0")
    assert captured["send_default_pii"] is False and captured["max_request_body_size"] == "never"
    event = {"request": {"data": {"chest": 92}, "cookies": {"fv_session": "x"}, "query_string": "code=abc",
                         "headers": {"Cookie": "fv_session=x", "Authorization": "Bearer fvat_x", "X-Forwarded-For": "49.36.1.2", "User-Agent": "UA"}},
             "user": {"email": "asha@example.com"}}
    out = captured["before_send"](event, None)
    assert out["request"]["headers"] == {"User-Agent": "UA"}
    assert "data" not in out["request"] and "cookies" not in out["request"] and "user" not in out
    assert out["request"]["query_string"] == "[removed]"


def test_crashes_reach_the_error_alerts(monkeypatch):
    """The catch-all error handler swallows exceptions, so it must pass them to Sentry itself."""
    import sentry_sdk
    sent = []
    monkeypatch.setattr(sentry_sdk, "init", lambda **kw: None)
    monkeypatch.setattr(sentry_sdk, "capture_exception", lambda e: sent.append(e))

    class WithSentry(TestConfig):
        SENTRY_DSN = "https://key@o0.ingest.sentry.io/0"
    app = create_app(WithSentry)

    @app.get("/api/v1/boom")
    def boom():
        raise OSError("libEGL.so.1: cannot open shared object file")
    r = app.test_client().get("/api/v1/boom")
    assert r.status_code == 500 and "libEGL" not in r.get_data(as_text=True)      # no details to the visitor
    assert len(sent) == 1 and isinstance(sent[0], OSError)


def test_measurements_survive_a_backup_and_restore(client):
    """mysqldump writes FLOATs with 6 digits; values are stored that way so a restore is exact."""
    from fitverse_api.db import SessionLocal
    from fitverse_api.models import BodyProfile, User
    from sqlalchemy import select
    signup(client)
    u = SessionLocal.scalar(select(User))
    p = BodyProfile(user_id=u.id, source="manual", height=159.44342041015625, chest=84.4481430053711)
    SessionLocal.add(p)
    SessionLocal.commit()
    SessionLocal.expire_all()
    p = SessionLocal.get(BodyProfile, p.id)
    assert (round(p.height, 4), round(p.chest, 4)) == (159.443, 84.4481)


def test_photo_jobs_take_turns_and_pages_stay_fast(monkeypatch):
    """With every photo slot busy, another photo job gets "busy, try again" after a short wait
    (not a stuck thread), and ordinary pages still answer at once."""
    import threading
    import time

    import fitverse_api

    class OneSlot(TestConfig):
        HEAVY_JOBS = 1
        HEAVY_WAIT = 0.3
    monkeypatch.setattr(fitverse_api, "HEAVY_ENDPOINTS", {"slow_photo"})
    app = create_app(OneSlot)
    release = threading.Event()

    @app.post("/api/v1/slow-photo", endpoint="slow_photo")
    def slow_photo():
        release.wait(5)
        return {"ok": True}

    first = {}
    t = threading.Thread(target=lambda: first.update(r=app.test_client().post("/api/v1/slow-photo")))
    t.start()
    time.sleep(0.2)                                          # the first job holds the only slot
    c = app.test_client()
    t0 = time.time()
    r = c.post("/api/v1/slow-photo")
    assert r.status_code == 503 and r.get_json()["error"]["code"] == "busy" and r.headers["Retry-After"] == "5"
    assert time.time() - t0 < 2
    assert c.get("/api/v1/features").status_code == 200       # pages are not held up
    release.set()
    t.join()
    assert first["r"].status_code == 200
    assert c.post("/api/v1/slow-photo").status_code == 200    # the slot was given back
