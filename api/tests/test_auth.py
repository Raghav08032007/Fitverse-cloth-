import pytest

from conftest import signup
from samples import SIGNUP_SAMPLES


def test_health_reports_database_ok(client):
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    assert r.get_json() == {"status": "ok", "database": "ok"}


@pytest.mark.parametrize("name,email,password,accept,ok,why", SIGNUP_SAMPLES, ids=[s[5] for s in SIGNUP_SAMPLES])
def test_signup_validation_samples(client, name, email, password, accept, ok, why):
    r = signup(client, email=email, password=password, name=name, accept=accept)
    assert (r.status_code == 201) == ok, (why, r.get_json())
    if not ok:
        body = r.get_json()["error"]
        assert body["code"] == "invalid_input" and body["fields"], "rejections must say which field is wrong"


def test_signup_signs_in_and_normalises(client):
    r = signup(client, email="  Asha@Example.COM ", name="  Asha   Raman ")
    assert r.status_code == 201
    cookie = r.headers["Set-Cookie"]
    assert "fv_session=" in cookie and "HttpOnly" in cookie and "SameSite=Lax" in cookie
    me = client.get("/api/v1/me").get_json()["user"]
    assert me["email"] == "asha@example.com" and me["name"] == "Asha Raman"
    assert "password" not in str(me).lower()


def test_session_endpoint_never_errors(client):
    assert client.get("/api/v1/auth/session").get_json() == {"user": None}
    signup(client)
    assert client.get("/api/v1/auth/session").get_json()["user"]["email"] == "asha@example.com"


def test_duplicate_email_is_rejected_case_insensitively(client):
    assert signup(client).status_code == 201
    r = signup(client, email="ASHA@example.com")
    assert r.status_code == 409 and r.get_json()["error"]["fields"]["email"]


def test_login_logout_cycle(client):
    signup(client)
    client.post("/api/v1/auth/logout")
    assert client.get("/api/v1/me").status_code == 401
    r = client.post("/api/v1/auth/login", json={"email": "asha@example.com", "password": "Saree2026"})
    assert r.status_code == 200
    assert client.get("/api/v1/me").status_code == 200


@pytest.mark.parametrize("email,password", [
    ("asha@example.com", "wrong-password1"),
    ("nobody@example.com", "Saree2026"),
    ("ASHA@example.com", "saree2026"),
])
def test_wrong_credentials_give_one_generic_message(client, email, password):
    signup(client)
    client.post("/api/v1/auth/logout")
    r = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert r.status_code == 401
    assert r.get_json()["error"]["message"] == "Email or password is incorrect."


def test_tampered_cookie_is_rejected(client):
    signup(client)
    token = client.get_cookie("fv_session").value
    client.set_cookie("fv_session", token[:-2] + ("aa" if not token.endswith("aa") else "bb"))
    assert client.get("/api/v1/me").status_code == 401


def test_update_name(client):
    signup(client)
    r = client.patch("/api/v1/me", json={"name": "Asha R."})
    assert r.status_code == 200 and r.get_json()["user"]["name"] == "Asha R."
    assert client.patch("/api/v1/me", json={"name": "   "}).status_code == 422


def test_logout_everywhere_invalidates_old_tokens(client, app):
    signup(client)
    old = client.get_cookie("fv_session").value
    assert client.post("/api/v1/auth/logout-all").status_code == 204
    client.set_cookie("fv_session", old)
    assert client.get("/api/v1/me").status_code == 401


def test_delete_account_requires_password_and_wipes_user(client):
    signup(client)
    assert client.delete("/api/v1/me", json={"password": "nope12345"}).status_code == 403
    assert client.delete("/api/v1/me", json={"password": "Saree2026"}).status_code == 204
    assert client.get("/api/v1/me").status_code == 401
    r = client.post("/api/v1/auth/login", json={"email": "asha@example.com", "password": "Saree2026"})
    assert r.status_code == 401
    assert signup(client).status_code == 201  # email is free again


def test_protected_routes_need_sign_in(client):
    assert client.get("/api/v1/me").status_code == 401
    assert client.patch("/api/v1/me", json={"name": "x"}).status_code == 401
    assert client.delete("/api/v1/me", json={"password": "x"}).status_code == 401


def test_form_posts_are_refused(client):
    r = client.post("/api/v1/auth/login", data="email=a&password=b",
                    content_type="application/x-www-form-urlencoded")
    assert r.status_code == 415


def test_non_object_json_is_rejected(client):
    r = client.post("/api/v1/auth/login", json=["not", "an", "object"])
    assert r.status_code == 400


def test_auth_rate_limit_blocks_bursts():
    from fitverse_api import create_app
    from fitverse_api.config import TestConfig

    class Tight(TestConfig):
        AUTH_RATE_LIMIT = "3 per minute"

    app = create_app(Tight)
    with app.test_client() as c:
        codes = [c.post("/api/v1/auth/login", json={"email": "x@example.com", "password": "nope12345"}).status_code for _ in range(5)]
    assert codes[:3] == [401, 401, 401] and codes[3:] == [429, 429]
    # restore the shared engine for later tests
    create_app(TestConfig)
