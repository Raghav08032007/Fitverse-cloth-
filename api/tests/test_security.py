"""Phase 10 · Security review: every route either needs sign-in or is on a reviewed public list,
nothing crashes on odd input, and one person can never reach another person's things."""

import re

from conftest import signup

# Reviewed one by one. Public on purpose: sign-in itself, shop-facing links (shared boards,
# product pages, the widget, Fit ID for shops), and public catalogues. Each one is either
# read-only or protected another way (rate limits, tokens, a shop's key).
PUBLIC = {
    ("GET", "/api/v1/auth/session"), ("POST", "/api/v1/auth/logout"), ("POST", "/api/v1/auth/signup"),
    ("POST", "/api/v1/auth/login"), ("POST", "/api/v1/auth/forgot"), ("POST", "/api/v1/auth/reset"),
    ("GET", "/api/v1/health"), ("GET", "/api/v1/health/ip"), ("GET", "/api/v1/features"),
    ("GET", "/api/v1/media/<path:name>"),
    ("GET", "/api/v1/bulk/charts/standard"), ("GET", "/api/v1/designs/options"), ("GET", "/api/v1/looks/basics"),
    ("GET", "/api/v1/tailors/options"), ("GET", "/api/v1/wardrobe/vocabulary"),
    ("GET", "/api/v1/pincodes/<pin>"), ("GET", "/api/v1/tailors"), ("GET", "/api/v1/tailors/<slug>"),
    ("GET", "/api/v1/trends"), ("GET", "/api/v1/trends/<int:did>"), ("GET", "/api/v1/designs/<int:did>/thumb"),
    ("GET", "/api/v1/designs/<int:did>/production"), ("GET", "/api/v1/shop"),
    # try-on and Lens work before signing up (nothing is saved)
    ("POST", "/api/v1/trial/garment"), ("POST", "/api/v1/trial/accessory"), ("POST", "/api/v1/trial/arms"), ("POST", "/api/v1/trial/clean"), ("POST", "/api/v1/lens"),
    ("POST", "/api/v1/looks/analyse"), ("POST", "/api/v1/looks/colours"), ("POST", "/api/v1/looks/suggest"),
    ("POST", "/api/v1/designs/describe"),
    # shared boards: the long random token in the link is the key
    ("GET", "/api/v1/boards/<token>"), ("GET", "/api/v1/boards/<token>/items/<int:iid>/image"),
    ("GET", "/api/v1/boards/<token>/looks/<int:lid>/photo"), ("POST", "/api/v1/boards/<token>/votes"),
    # shop pages and the widget
    ("GET", "/api/v1/t/<code>"), ("GET", "/api/v1/p/<slug>/<sku>"), ("POST", "/api/v1/p/<slug>/<sku>/tried"),
    ("POST", "/api/v1/widget/session"), ("GET", "/api/v1/size-report"),
    # Fit ID for shops (OAuth: client id, PKCE, bearer tokens)
    ("GET", "/api/v1/fit/<code>"), ("POST", "/api/v1/fit/<code>"), ("POST", "/api/v1/oauth/token"),
    ("POST", "/api/v1/oauth/revoke"), ("GET", "/api/v1/oauth/code-origins"),
    ("GET", "/api/v1/oauth/clients/<client_id>/origins"),
    # Razorpay calls this; the HMAC signature on the body is the key
    ("POST", "/api/v1/billing/razorpay/webhook"),
    # For brands page: prices, "Book a demo" (rate limited, bot trap) and the inviting brand's public name
    ("GET", "/api/v1/plans"), ("POST", "/api/v1/demo-requests"), ("GET", "/api/v1/referrals/<code>"),
    # Size Translator: brand names, categories and size labels only; nothing personal in or out
    ("GET", "/api/v1/size-translator/brands"), ("POST", "/api/v1/size-translator"),
    # Brands' published size charts, copied from their own public pages, with the source link; nothing personal
    ("GET", "/api/v1/brand-charts"),
    # Approved wording for a language: text every visitor sees on screen anyway; nothing personal
    ("GET", "/api/v1/wording/<lang>"),
    # Phase 20: Shopify sends these itself; both check Shopify's signature instead of a sign-in.
    ("GET", "/api/v1/shopify/callback"), ("POST", "/api/v1/shopify/webhooks"),
    # Phase 25 Place mode: shoppers see live products only (drafts are owner-only media); rooms save without an
    # account, and editing a saved room needs its edit key (X-Room-Key), checked in the handler
    ("GET", "/api/v1/place/media/<name>"), ("GET", "/api/v1/place/<slug>"), ("GET", "/api/v1/place/<slug>/<sku>"),
    ("POST", "/api/v1/place/rooms"), ("GET", "/api/v1/place/rooms/<share_id>"), ("PUT", "/api/v1/place/rooms/<share_id>"),
}


def _routes(app):
    for r in app.url_map.iter_rules():
        if r.rule.startswith("/api/v1"):
            for m in sorted(r.methods - {"HEAD", "OPTIONS"}):
                url = re.sub(r"<int:\w+>", "1", r.rule)
                url = re.sub(r"<path:\w+>", "x/y.jpg", url)
                yield m, r.rule, re.sub(r"<[\w:]+>", "abc", url)


def test_every_private_route_needs_sign_in(client, app):
    open_routes = []
    for method, rule, url in _routes(app):
        code = client.open(url, method=method, json=None if method == "GET" else {}).status_code
        assert code < 500, f"{method} {rule} crashed ({code})"
        if rule.startswith("/api/v1/admin/"):
            assert code == 404, f"{method} {rule} -> {code}: the admin console must look absent"
            continue
        if code != 401 and (method, rule) not in PUBLIC:
            open_routes.append(f"{method} {rule} -> {code}")
    assert not open_routes, "Routes answer without sign-in and are not on the reviewed list:\n" + "\n".join(open_routes)


def test_the_public_list_has_no_stale_entries(app):
    known = {(m, rule) for m, rule, _ in _routes(app)}
    assert PUBLIC <= known, PUBLIC - known


def test_signed_in_nothing_crashes_on_odd_input(client, app):
    """Empty bodies, wrong types and unknown ids give a 4xx, never a 500 (a 500 can leak details)."""
    signup(client)
    crashed = []
    for method, rule, url in _routes(app):
        if rule.endswith(("/logout", "/logout-all")) or (method == "DELETE" and rule == "/api/v1/me"):
            continue
        for body in ({}, {"name": 5, "values": "x", "items": None}, []):
            if method == "GET" and body != {}:
                continue
            r = client.open(url, method=method, json=None if method == "GET" else body)
            if r.status_code >= 500:
                crashed.append(f"{method} {rule} body={body!r} -> {r.status_code}")
    assert not crashed, "\n".join(crashed)


def test_one_person_cannot_reach_anothers_things(app):
    """Asha makes things; Ravi, signed in, tries every one of her ids and gets 403/404 each time."""
    asha, ravi = app.test_client(), app.test_client()
    signup(asha)
    signup(ravi, email="ravi@example.com", name="Ravi Kumar")
    asha.put("/api/v1/measurements", json={"values": {"height": 160, "chest": 90, "waist": 76, "hip": 98}})
    from test_wardrobe import _add
    from test_designs import KURTA
    item = {"id": _add("asha@example.com", "kurta", "red")}
    occ = asha.post("/api/v1/occasions", json={"title": "Diwali", "kind": "festival", "startsOn": "2027-11-08"}).get_json().get("occasion")
    design = asha.post("/api/v1/designs", json={"name": "Mine", "params": KURTA}).get_json().get("design")
    ids = {k: (v or {}).get("id") for k, v in {"item": item, "occ": occ, "design": design}.items()}
    tries = []
    if ids["item"]:
        i = ids["item"]
        tries += [("GET", f"/api/v1/wardrobe/items/{i}/image"), ("PATCH", f"/api/v1/wardrobe/items/{i}"),
                  ("DELETE", f"/api/v1/wardrobe/items/{i}")]
    if ids["occ"]:
        o = ids["occ"]
        tries += [("PUT", f"/api/v1/occasions/{o}"), ("DELETE", f"/api/v1/occasions/{o}"),
                  ("GET", f"/api/v1/occasions/{o}/suggestions"), ("GET", f"/api/v1/occasions/{o}/packing")]
    if ids["design"]:
        d = ids["design"]
        tries += [("GET", f"/api/v1/designs/{d}"), ("PATCH", f"/api/v1/designs/{d}"), ("DELETE", f"/api/v1/designs/{d}"),
                  ("GET", f"/api/v1/designs/{d}/spec"), ("POST", f"/api/v1/designs/{d}/publish")]
    assert len(tries) >= 8, f"setup failed: {ids}"
    leaks = []
    for method, url in tries:
        r = ravi.open(url, method=method, json=None if method == "GET" else {"name": "x"})
        if r.status_code not in (403, 404, 422):
            leaks.append(f"{method} {url} -> {r.status_code}")
    assert not leaks, "\n".join(leaks)
    # and Ravi sees none of Asha's things in his own lists
    assert ravi.get("/api/v1/wardrobe/items").get_json()["items"] == []
    assert ravi.get("/api/v1/measurements").get_json().get("values") in (None, {})


def test_uploads_refuse_non_images(client):
    signup(client)
    for name, data in (("x.jpg", b"<?php echo 1; ?>"), ("x.svg", b"<svg onload=alert(1)>"), ("x.html", b"<script>")):
        from io import BytesIO
        r = client.post("/api/v1/measurements/scan", data={"photo": (BytesIO(data), name), "height": "160"},
                        headers={"X-FitVerse": "1"}, content_type="multipart/form-data")
        assert 400 <= r.status_code < 500, (name, r.status_code)


def test_media_cannot_escape_its_folder(client):
    for path in ("../../etc/passwd", "..%2f..%2fetc%2fpasswd", "%2e%2e/%2e%2e/wsgi.py", "/etc/passwd"):
        r = client.get(f"/api/v1/media/{path}", follow_redirects=True)   # "//etc" is tidied to "/etc" first
        assert r.status_code in (400, 403, 404), (path, r.status_code)
        assert b"root:" not in r.data and b"create_app" not in r.data
