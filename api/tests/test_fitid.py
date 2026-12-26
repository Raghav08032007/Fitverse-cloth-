"""Phase 9 · Fit ID: OAuth 2.0 + PKCE consent, what stores can read, and withdrawing it."""

import base64
import hashlib
import secrets
from urllib.parse import parse_qs, urlencode, urlparse

import pytest

from conftest import signup
from test_designs import login

WEB_CB = "http://127.0.0.1:5180/fitid/done"
SHIRT = {"sku": "OX-1", "name": "Oxford shirt", "category": "shirt", "fitStyle": "regular",
         "sizes": [{"label": "M", "chest": 102, "waist": 96}, {"label": "L", "chest": 108, "waist": 102}]}


def pkce():
    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    return verifier, challenge


def brand_with_client(client, email="owner@example.com", brand="Loom House", kind="public", scopes=("size", "profile"), **kw):
    signup(client, email=email, name="Brand Owner")
    assert client.post("/api/v1/brand", json={"name": brand, "city": "Chennai"}).status_code == 201
    assert client.post("/api/v1/brand/products", json=SHIRT).status_code == 201
    body = {"name": f"{brand} website", "kind": kind, "scopes": list(scopes), "origins": ["http://localhost:3000"], **kw}
    r = client.post("/api/v1/brand/fitid", json=body)
    assert r.status_code == 201, r.get_json()
    out = r.get_json()
    client.post("/api/v1/auth/logout")
    return out["client"], out["clientSecret"]


def shopper(client, email="asha@example.com", measured=True):
    signup(client, email=email, name="Asha Raman")
    if measured:
        client.put("/api/v1/measurements", json={"values": {"height": 165, "chest": 92, "waist": 84, "hip": 98, "shoulder": 40, "sleeve": 58}})


def auth_query(c, challenge, scope="size profile", redirect=WEB_CB, state="st-123", **extra):
    q = {"response_type": "code", "client_id": c["clientId"], "redirect_uri": redirect, "scope": scope, "state": state,
         "code_challenge": challenge, "code_challenge_method": "S256", **extra}
    return urlencode({k: v for k, v in q.items() if v is not None})


def allow(client, query, yes=True):
    r = client.post(f"/api/v1/oauth/authorize?{query}", json={"allow": yes})
    assert r.status_code == 200, r.get_json()
    loc = urlparse(r.get_json()["redirect"])
    return loc, {k: v[0] for k, v in parse_qs(loc.query).items()}


def exchange(client, c, code, verifier, redirect=WEB_CB, secret=None):
    data = {"grant_type": "authorization_code", "code": code, "redirect_uri": redirect, "client_id": c["clientId"], "code_verifier": verifier}
    if secret:
        data["client_secret"] = secret
    return client.post("/api/v1/oauth/token", data=data)


def connect(client, c, scope="size profile", secret=None, redirect=WEB_CB):
    verifier, challenge = pkce()
    _, q = allow(client, auth_query(c, challenge, scope=scope, redirect=redirect))
    r = exchange(client, c, q["code"], verifier, redirect=redirect, secret=secret)
    assert r.status_code == 200, r.get_json()
    return r.get_json()


def bearer(t):
    return {"Authorization": f"Bearer {t['access_token']}"}


def test_full_flow_size_only_by_default(client):
    c, _ = brand_with_client(client)
    shopper(client)
    verifier, challenge = pkce()
    q = auth_query(c, challenge)
    info = client.get(f"/api/v1/oauth/authorize?{q}").get_json()
    assert info["client"]["brand"] == "Loom House" and [s["key"] for s in info["scopes"]] == ["size", "profile"]
    assert info["alreadyAllowed"] is False and info["hasMeasurements"] is True
    loc, params = allow(client, q)
    assert f"{loc.scheme}://{loc.netloc}{loc.path}" == WEB_CB and params["state"] == "st-123" and "code" in params
    # the callback page learns where to hand the code (without using it up)
    assert client.get(f"/api/v1/oauth/code-origins?code={params['code']}").get_json() == {"origins": ["http://localhost:3000"], "store": "Loom House"}
    assert client.get("/api/v1/oauth/code-origins?code=nope").status_code == 404
    tok = exchange(client, c, params["code"], verifier).get_json()
    assert tok["token_type"].lower() == "bearer" and tok["expires_in"] == 3600 and tok["scope"] == "size profile"
    assert tok["access_token"].startswith("fvat_") and tok["refresh_token"].startswith("fvrt_")

    client.post("/api/v1/auth/logout")                      # the store has no cookie, only the token
    sizes = client.get("/api/v1/fitid/sizes?sku=OX-1&sku=NOPE", headers=bearer(tok)).get_json()
    assert sizes["sizes"]["OX-1"]["size"] == "M" and "NOPE" not in sizes["sizes"]
    me = client.get("/api/v1/fitid/me", headers=bearer(tok)).get_json()
    assert me["firstName"] == "Asha" and "measurements" not in me      # no measurements scope
    assert client.get("/api/v1/fitid/sizes?sku=OX-1").status_code == 401

    # the person sees who read what
    login(client, "asha@example.com")
    mine = client.get("/api/v1/me/fitid").get_json()
    assert mine["stores"][0]["brand"] == "Loom House" and mine["stores"][0]["active"]
    assert {a["scope"] for a in mine["log"]} == {"size", "profile"}
    assert any("OX-1" in (a["detail"] or "") for a in mine["log"])


def test_the_code_works_once_only_with_its_verifier_and_soon(client):
    c, _ = brand_with_client(client)
    shopper(client)
    verifier, challenge = pkce()
    _, p = allow(client, auth_query(c, challenge))
    assert exchange(client, c, p["code"], "x" * 50).get_json()["error"] == "invalid_grant"     # wrong verifier
    _, p = allow(client, auth_query(c, challenge))
    assert exchange(client, c, p["code"], verifier, redirect="http://localhost:3000/other").status_code == 400
    _, p = allow(client, auth_query(c, challenge))
    assert exchange(client, c, p["code"], verifier).status_code == 200
    assert exchange(client, c, p["code"], verifier).get_json()["error"] == "invalid_grant"        # used already


@pytest.mark.parametrize("extra,why", [
    ({"code_challenge": None, "code_challenge_method": None}, "no PKCE"),
    ({"code_challenge_method": "plain"}, "plain PKCE"),
    ({"redirect_uri": "https://evil.example/cb"}, "unregistered redirect"),
    ({"client_id": "fvc_nope"}, "unknown client"),
    ({"response_type": "token"}, "implicit flow"),
])
def test_bad_requests_are_refused_before_consent(client, extra, why):
    c, _ = brand_with_client(client)
    shopper(client)
    _, challenge = pkce()
    q = {"response_type": "code", "client_id": c["clientId"], "redirect_uri": WEB_CB, "scope": "size", "state": "s",
         "code_challenge": challenge, "code_challenge_method": "S256", **extra}
    q = urlencode({k: v for k, v in q.items() if v is not None})
    assert client.get(f"/api/v1/oauth/authorize?{q}").status_code == 400, why
    r = client.post(f"/api/v1/oauth/authorize?{q}", json={"allow": True})
    assert r.status_code == 400 or "error=" in r.get_json().get("redirect", ""), why
    assert client.get("/api/v1/me/fitid").get_json()["stores"] == [], why


def test_saying_no_and_scopes_the_store_wasnt_allowed(client):
    c, _ = brand_with_client(client, scopes=("size",))
    shopper(client)
    verifier, challenge = pkce()
    _, p = allow(client, auth_query(c, challenge), yes=False)
    assert p["error"] == "access_denied" and "code" not in p
    assert client.get("/api/v1/me/fitid").get_json()["stores"] == []
    # asks for measurements, but the brand only registered "size": only size is granted
    tok = connect(client, c, scope="size measurements")
    assert tok["scope"] == "size"
    assert client.get("/api/v1/fitid/me", headers=bearer(tok)).get_json().get("measurements") is None


def test_measurements_scope_and_a_different_id_per_store(client):
    c1, _ = brand_with_client(client, scopes=("size", "measurements"))
    c2, _ = brand_with_client(client, email="o2@example.com", brand="Silk Street", scopes=("size",))
    shopper(client)
    t1 = connect(client, c1, scope="measurements")
    t2 = connect(client, c2, scope="size")
    m1 = client.get("/api/v1/fitid/me", headers=bearer(t1)).get_json()
    assert m1["measurements"]["chest"] == 92 and m1["measurements"]["height"] == 165
    m2 = client.get("/api/v1/fitid/me", headers=bearer(t2)).get_json()
    assert m1["fitId"] != m2["fitId"]                      # two stores can't link their customers
    assert client.get("/api/v1/fitid/sizes?sku=OX-1", headers=bearer(t1)).status_code == 403    # no size scope
    # Silk Street's token only sees Silk Street's products: OX-1 there is its own product
    assert client.get("/api/v1/fitid/sizes?sku=OX-1", headers=bearer(t2)).get_json()["sizes"]["OX-1"]["size"] == "M"


def test_refresh_tokens_rotate_and_a_reused_one_revokes_everything(client):
    c, _ = brand_with_client(client)
    shopper(client)
    t = connect(client, c)
    r = client.post("/api/v1/oauth/token", data={"grant_type": "refresh_token", "refresh_token": t["refresh_token"], "client_id": c["clientId"]})
    assert r.status_code == 200, r.get_json()
    t2 = r.get_json()
    assert t2["refresh_token"] != t["refresh_token"]
    assert client.get("/api/v1/fitid/sizes?sku=OX-1", headers=bearer(t2)).status_code == 200
    # the old refresh token again: someone copied it, so all tokens for this person and store die
    r = client.post("/api/v1/oauth/token", data={"grant_type": "refresh_token", "refresh_token": t["refresh_token"], "client_id": c["clientId"]})
    assert r.status_code == 400
    assert client.get("/api/v1/fitid/sizes?sku=OX-1", headers=bearer(t2)).status_code == 401


def test_withdrawing_consent_stops_the_store_at_once(client):
    c, _ = brand_with_client(client)
    shopper(client)
    t = connect(client, c)
    store = client.get("/api/v1/me/fitid").get_json()["stores"][0]
    assert client.delete(f"/api/v1/me/fitid/{store['id']}").status_code == 204
    assert client.get("/api/v1/fitid/sizes?sku=OX-1", headers=bearer(t)).status_code == 401
    r = client.post("/api/v1/oauth/token", data={"grant_type": "refresh_token", "refresh_token": t["refresh_token"], "client_id": c["clientId"]})
    assert r.status_code == 400
    assert client.get("/api/v1/me/fitid").get_json()["stores"][0]["active"] is False
    # asking again shows the consent screen again
    _, challenge = pkce()
    assert client.get(f"/api/v1/oauth/authorize?{auth_query(c, challenge)}").get_json()["alreadyAllowed"] is False


def test_the_store_can_revoke_a_token_itself(client):
    c, _ = brand_with_client(client)
    shopper(client)
    t = connect(client, c)
    assert client.post("/api/v1/oauth/revoke", data={"token": t["access_token"], "client_id": c["clientId"]}).status_code == 200
    assert client.get("/api/v1/fitid/sizes?sku=OX-1", headers=bearer(t)).status_code == 401
    # its last live token: the connection is over, and the shopper's list says so
    assert [s["active"] for s in client.get("/api/v1/me/fitid").get_json()["stores"]] == [False]


def test_revoking_one_of_two_connections_keeps_the_other(client):
    c, _ = brand_with_client(client)
    shopper(client)
    t1, t2 = connect(client, c), connect(client, c)       # e.g. a phone and a laptop
    client.post("/api/v1/oauth/revoke", data={"token": t1["refresh_token"], "client_id": c["clientId"]})
    assert client.get("/api/v1/fitid/sizes?sku=OX-1", headers=bearer(t2)).status_code == 200
    assert [s["active"] for s in client.get("/api/v1/me/fitid").get_json()["stores"]] == [True]


def test_server_clients_need_their_secret(client):
    c, secret = brand_with_client(client, kind="server", origins=[], redirectUris=["https://shop.example.com/fitverse/callback"])
    assert secret.startswith("fvcs_") and c["kind"] == "server"
    shopper(client)
    cb = "https://shop.example.com/fitverse/callback"
    verifier, challenge = pkce()
    _, p = allow(client, auth_query(c, challenge, redirect=cb))
    assert exchange(client, c, p["code"], verifier, redirect=cb).status_code == 401              # no secret
    _, p = allow(client, auth_query(c, challenge, redirect=cb))
    assert exchange(client, c, p["code"], verifier, redirect=cb, secret="fvcs_wrong").status_code == 401
    _, p = allow(client, auth_query(c, challenge, redirect=cb))
    assert exchange(client, c, p["code"], verifier, redirect=cb, secret=secret).status_code == 200
    # a server client has no popup origins, so the FitVerse callback page isn't allowed for it
    _, challenge = pkce()
    assert client.get(f"/api/v1/oauth/authorize?{auth_query(c, challenge)}").status_code == 400


def test_brand_hub_connections_are_checked_and_revocable(client):
    signup(client, email="owner@example.com", name="Brand Owner")
    assert client.post("/api/v1/brand/fitid", json={"name": "Site", "origins": ["https://a.com"]}).status_code == 404   # no brand yet
    client.post("/api/v1/brand", json={"name": "Loom House", "city": "Chennai"})
    bad = [{"name": "Site", "origins": ["http://shop.com"]},                # http only for localhost
           {"name": "Site", "origins": ["https://shop.com/page"]},          # a site, not a page
           {"name": "Site", "origins": []},                                 # public needs a site
           {"name": "Site", "origins": ["https://shop.com"], "scopes": ["everything"]}]
    for b in bad:
        assert client.post("/api/v1/brand/fitid", json=b).status_code == 422, b
    r = client.post("/api/v1/brand/fitid", json={"name": "Site", "origins": ["https://Shop.com/"]})
    c = r.get_json()["client"]
    assert c["origins"] == ["https://shop.com"] and r.get_json()["clientSecret"] is None
    assert client.get(f"/api/v1/oauth/clients/{c['clientId']}/origins").get_json()["origins"] == ["https://shop.com"]
    listed = client.get("/api/v1/brand/fitid").get_json()
    assert listed["clients"][0]["connected"] == 0 and listed["callback"] == WEB_CB
    shopper(client)
    login(client, "owner@example.com")
    # another brand owner can't revoke it
    signup(client, email="other@example.com", name="Other")
    assert client.delete(f"/api/v1/brand/fitid/{c['id']}").status_code == 404
    login(client, "owner@example.com")
    assert client.delete(f"/api/v1/brand/fitid/{c['id']}").status_code == 204
    _, challenge = pkce()
    login(client, "asha@example.com")
    assert client.get(f"/api/v1/oauth/authorize?{auth_query(c, challenge)}").status_code == 400


def test_no_measurements_yet_and_deleting_the_account(client):
    c, _ = brand_with_client(client)
    shopper(client, measured=False)
    t = connect(client, c)
    assert client.get("/api/v1/fitid/sizes?sku=OX-1", headers=bearer(t)).get_json() == {"sizes": {}, "needsScan": True}
    assert client.delete("/api/v1/me", json={"password": "Saree2026"}).status_code == 204
    assert client.get("/api/v1/fitid/sizes?sku=OX-1", headers=bearer(t)).status_code == 401


def test_the_consent_screen_needs_sign_in(client):
    c, _ = brand_with_client(client)
    _, challenge = pkce()
    assert client.get(f"/api/v1/oauth/authorize?{auth_query(c, challenge)}").status_code == 401
    assert client.post(f"/api/v1/oauth/authorize?{auth_query(c, challenge)}", json={"allow": True}).status_code == 401
