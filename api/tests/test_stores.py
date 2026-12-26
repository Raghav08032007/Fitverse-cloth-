import io

import cv2
import numpy as np
import pytest
from sqlalchemy import text

from conftest import signup
from fitverse_api import fit as fitlib

HDR = {"X-FitVerse": "1"}

SHIRT = {
    "sku": "KUR-001", "name": "Marigold cotton kurta", "category": "kurta", "fitStyle": "regular", "priceInr": 1499,
    "sizes": [
        {"label": "S", "chest": 98, "waist": 92, "hip": 100, "shoulder": 40, "sleeve": 58},
        {"label": "M", "chest": 104, "waist": 98, "hip": 106, "shoulder": 42, "sleeve": 59.5},
        {"label": "L", "chest": 110, "waist": 104, "hip": 112, "shoulder": 44, "sleeve": 61},
    ],
}
BODY = {"height": 172, "chest": 92, "waist": 82, "hip": 96, "shoulder": 41.5, "sleeve": 59}


def brand_owner(client, email="owner@example.com", name="Trichy Threads"):
    signup(client, email=email, name="Owner")
    r = client.post("/api/v1/brand", json={"name": name, "city": "Tiruchirappalli"})
    assert r.status_code == 201, r.get_json()
    return r.get_json()["brand"]


def add_product(client, data=SHIRT):
    r = client.post("/api/v1/brand/products", json=data)
    assert r.status_code == 201, r.get_json()
    return r.get_json()["product"]


def shopper(client, email="shopper@example.com", body=BODY):
    client.post("/api/v1/auth/logout")
    signup(client, email=email, name="Shopper")
    assert client.put("/api/v1/measurements", json={"values": body}).status_code == 200


# ---------------------------------------------------------------- Brand Hub

def test_brand_needs_sign_in_and_is_unique(client):
    assert client.post("/api/v1/brand", json={"name": "X Shop"}).status_code == 401
    b = brand_owner(client)
    assert b["slug"] == "trichy-threads"
    assert client.post("/api/v1/brand", json={"name": "Again"}).status_code == 409


def test_slugs_stay_unique_across_brands(client):
    brand_owner(client, "a@example.com", "Kala Silks")
    client.post("/api/v1/auth/logout")
    b2 = brand_owner(client, "b@example.com", "Kala Silks")
    assert b2["slug"] == "kala-silks-2"


@pytest.mark.parametrize("patch,field", [
    ({"sku": "bad sku!"}, "sku"), ({"category": "saree-x"}, "category"), ({"fitStyle": "baggy"}, "fitStyle"),
    ({"sizes": [{"label": "M", "chest": 500}]}, "sizes"), ({"sizes": [{"label": "M"}, {"label": "m"}]}, "sizes"),
    ({"name": "x"}, "name"),
])
def test_product_validation(client, patch, field):
    brand_owner(client)
    r = client.post("/api/v1/brand/products", json={**SHIRT, **patch})
    assert r.status_code == 422 and field in r.get_json()["error"]["fields"], r.get_json()


def test_duplicate_sku(client):
    brand_owner(client)
    add_product(client)
    r = client.post("/api/v1/brand/products", json=SHIRT)
    assert r.status_code == 409 and r.get_json()["error"]["fields"]["sku"]


def test_update_and_delete_product(client):
    brand_owner(client)
    p = add_product(client)
    r = client.put(f"/api/v1/brand/products/{p['id']}", json={**SHIRT, "name": "Marigold kurta v2", "sizes": SHIRT["sizes"][:2]})
    assert r.status_code == 200 and len(r.get_json()["product"]["sizes"]) == 2
    assert client.delete(f"/api/v1/brand/products/{p['id']}").status_code == 204
    assert client.get(f"/api/v1/brand/products/{p['id']}").status_code == 404


def test_other_owner_cannot_touch_my_products(client):
    brand_owner(client, "a@example.com", "Shop A")
    p = add_product(client)
    client.post("/api/v1/auth/logout")
    brand_owner(client, "b@example.com", "Shop B")
    assert client.get(f"/api/v1/brand/products/{p['id']}").status_code == 404
    assert client.delete(f"/api/v1/brand/products/{p['id']}").status_code == 404


def test_csv_import_creates_updates_and_reports_errors(client):
    brand_owner(client)
    csv_text = (
        "sku,name,category,fit_style,price_inr,size,chest,waist,hip,shoulder,sleeve,length,inseam\n"
        "TEE-1,Indigo tee,tshirt,regular,599,S,96,94,,40,,68,\n"
        "TEE-1,Indigo tee,tshirt,regular,599,M,102,100,,42,,70,\n"
        "JN-32,Slim jeans,jeans,slim,1899,30,,78,96,,,,78\n"
        "JN-32,Slim jeans,jeans,slim,1899,32,,83,100,,,,79\n"
        "BAD-1,Mystery,spacesuit,regular,10,M,100,,,,,,\n"
        "TEE-2,Bad numbers,tshirt,regular,599,M,abc,,,,,,\n"
    )
    r = client.post("/api/v1/brand/products/import", data={"file": (io.BytesIO(csv_text.encode()), "p.csv")},
                    headers=HDR, content_type="multipart/form-data")
    body = r.get_json()
    assert r.status_code == 200 and body["created"] == 2 and len(body["errors"]) == 2, body
    # re-import updates instead of duplicating
    r = client.post("/api/v1/brand/products/import", data={"file": (io.BytesIO(csv_text.encode()), "p.csv")},
                    headers=HDR, content_type="multipart/form-data")
    assert r.get_json()["updated"] == 2
    assert len(client.get("/api/v1/brand/products").get_json()["products"]) == 2


def test_csv_missing_columns(client):
    brand_owner(client)
    r = client.post("/api/v1/brand/products/import", data={"file": (io.BytesIO(b"sku,name\nA,B\n"), "p.csv")},
                    headers=HDR, content_type="multipart/form-data")
    assert r.status_code == 422 and "category" in r.get_json()["error"]["message"]


def test_shop_scan_photo_becomes_cutout(client):
    brand_owner(client)
    p = add_product(client)
    g = np.full((600, 500, 3), 240, np.uint8)
    cv2.fillPoly(g, [np.array([[150, 60], [350, 60], [460, 160], [400, 210], [360, 170], [360, 560], [140, 560], [140, 170], [100, 210], [40, 160]])], (30, 120, 200))
    ok, buf = cv2.imencode(".jpg", g)
    r = client.post(f"/api/v1/brand/products/{p['id']}/photo", data={"photo": (io.BytesIO(buf.tobytes()), "k.jpg")},
                    headers=HDR, content_type="multipart/form-data")
    prod = r.get_json()["product"]
    assert r.status_code == 200 and prod["image"].startswith("/api/v1/media/") and prod["anchors"]["sleeves"]
    img = client.get(prod["image"])
    assert img.status_code == 200 and img.mimetype == "image/png"
    assert client.get("/api/v1/media/../config.py").status_code == 404


# ---------------------------------------------------------------- shoppers

def test_public_product_page_and_qr_tag(client):
    brand_owner(client)
    p = add_product(client)
    client.post("/api/v1/auth/logout")
    r = client.get("/api/v1/p/trichy-threads/KUR-001?src=qr")
    assert r.status_code == 200 and r.get_json()["product"]["sizes"][1]["label"] == "M"
    t = client.get(f"/api/v1/t/{p['tagCode']}")
    assert t.get_json() == {"brand": "trichy-threads", "sku": "KUR-001"}
    assert client.get("/api/v1/t/NOPE1234").status_code == 404
    assert client.get("/api/v1/p/trichy-threads/NOPE").status_code == 404


def test_fit_check_needs_measurements(client):
    brand_owner(client)
    add_product(client)
    r = client.post("/api/v1/p/trichy-threads/KUR-001/fit", json={})
    assert r.status_code == 409 and r.get_json()["error"]["code"] == "no_measurements"


def test_fit_check_recommends_and_verifies(client):
    brand_owner(client)
    add_product(client)
    shopper(client)
    r = client.post("/api/v1/p/trichy-threads/KUR-001/fit", json={"src": "qr"})
    body = r.get_json()
    assert r.status_code == 200 and body["recommended"]["size"] == "M" and body["recommended"]["verdict"] == "green"
    assert {s["size"] for s in body["sizes"]} == {"S", "M", "L"}
    small = next(s for s in body["sizes"] if s["size"] == "S")
    assert small["verdict"] != "green" and "snug" in small["summary"].lower()

    # Fit Verified only for a green size
    assert client.post("/api/v1/p/trichy-threads/KUR-001/verify", json={"size": "S"}).status_code == 409
    v = client.post("/api/v1/p/trichy-threads/KUR-001/verify", json={"size": "M"})
    assert v.status_code == 201
    code = v.get_json()["verification"]["code"]
    assert code.startswith("FV-") and v.get_json()["verification"]["valid"]
    again = client.post("/api/v1/p/trichy-threads/KUR-001/verify", json={"size": "M"})
    assert again.status_code == 200 and again.get_json()["verification"]["code"] == code
    assert client.get("/api/v1/me/verifications").get_json()["verifications"][0]["code"] == code


def test_uncertain_measurements_block_verification(client):
    brand_owner(client)
    add_product(client)
    shopper(client)
    from fitverse_api.db import SessionLocal
    from fitverse_api.models import BodyProfile
    prof = SessionLocal.query(BodyProfile).order_by(BodyProfile.id.desc()).first()
    prof.confidence = {"waist": "low"}
    SessionLocal.commit()
    r = client.post("/api/v1/p/trichy-threads/KUR-001/verify", json={"size": "M"})
    assert r.status_code == 409 and r.get_json()["error"]["code"] == "uncertain"


def test_return_desk_lookup_and_redeem_with_secret_key(client):
    brand_owner(client)
    add_product(client)
    sk = client.post("/api/v1/brand/keys", json={"kind": "sk", "mode": "live"}).get_json()["secret"]
    shopper(client)
    code = client.post("/api/v1/p/trichy-threads/KUR-001/verify", json={"size": "M"}).get_json()["verification"]["code"]
    client.post("/api/v1/auth/logout")
    auth = {"Authorization": f"Bearer {sk}"}
    assert client.get(f"/api/v1/verifications/{code}").status_code == 401  # no key, no session
    look = client.get(f"/api/v1/verifications/{code.lower()}", headers=auth)
    assert look.status_code == 200 and look.get_json()["verification"]["size"] == "M"
    assert client.post(f"/api/v1/verifications/{code}/redeem", headers=auth).status_code == 200
    second = client.post(f"/api/v1/verifications/{code}/redeem", headers=auth)
    assert second.status_code == 409
    bad = client.get(f"/api/v1/verifications/{code}", headers={"Authorization": "Bearer sk_live_nope"})
    assert bad.status_code == 401


def test_another_brand_cannot_read_my_codes(client):
    brand_owner(client, "a@example.com", "Shop A")
    add_product(client)
    shopper(client, "s@example.com")
    code = client.post("/api/v1/p/shop-a/KUR-001/verify", json={"size": "M"}).get_json()["verification"]["code"]
    client.post("/api/v1/auth/logout")
    brand_owner(client, "b@example.com", "Shop B")
    assert client.get(f"/api/v1/verifications/{code}").status_code == 404


# ---------------------------------------------------------------- keys and widget

def test_keys_are_hashed_shown_once_and_revocable(client, app):
    brand_owner(client)
    r = client.post("/api/v1/brand/keys", json={"kind": "pk", "mode": "live", "domains": ["https://shop.example.in/x"]})
    assert r.status_code == 201
    secret = r.get_json()["secret"]
    assert secret.startswith("pk_live_") and r.get_json()["key"]["domains"] == ["shop.example.in"]
    with app.extensions["engine"].connect() as conn:
        stored = conn.execute(text("SELECT key_hash FROM api_keys")).scalar()
    assert secret not in stored and len(stored) == 64
    listed = client.get("/api/v1/brand/keys").get_json()["keys"][0]
    assert "secret" not in listed and listed["hint"].endswith(secret[-4:])
    assert client.post("/api/v1/brand/keys", json={"kind": "pk", "mode": "live"}).status_code == 422  # live pk needs a domain
    assert client.delete(f"/api/v1/brand/keys/{listed['id']}").status_code == 204
    assert client.post("/api/v1/widget/session", json={"key": secret, "origin": "https://shop.example.in"}).status_code == 401


@pytest.mark.parametrize("origin,mode,ok", [
    ("https://shop.example.in", "live", True),
    ("https://www.shop.example.in", "live", True),
    ("https://evil-shop.example.in.attacker.com", "live", False),
    ("https://example.in", "live", False),
    ("http://localhost:3000", "live", False),
    ("http://localhost:3000", "test", True),
    ("", "live", False),
])
def test_widget_domain_allowlist(client, origin, mode, ok):
    brand_owner(client)
    secret = client.post("/api/v1/brand/keys", json={"kind": "pk", "mode": mode, "domains": ["shop.example.in"]}).get_json()["secret"]
    r = client.post("/api/v1/widget/session", json={"key": secret, "origin": origin})
    assert (r.status_code == 200) == ok, (origin, r.get_json())


def test_secret_key_cannot_open_widget_and_publishable_cannot_redeem(client):
    brand_owner(client)
    sk = client.post("/api/v1/brand/keys", json={"kind": "sk", "mode": "test"}).get_json()["secret"]
    pk = client.post("/api/v1/brand/keys", json={"kind": "pk", "mode": "test"}).get_json()["secret"]
    assert client.post("/api/v1/widget/session", json={"key": sk, "origin": "http://localhost"}).status_code == 401
    client.post("/api/v1/auth/logout")
    assert client.get("/api/v1/verifications/FV-AAAA-BBBB", headers={"Authorization": f"Bearer {pk}"}).status_code == 401


# ---------------------------------------------------------------- returns, insights, deletion

def test_returns_and_insights(client):
    brand_owner(client)
    p = add_product(client)
    sk = client.post("/api/v1/brand/keys", json={"kind": "sk", "mode": "live"}).get_json()["secret"]
    shopper(client)
    client.get("/api/v1/p/trichy-threads/KUR-001?src=qr")
    client.get(f"/api/v1/t/{p['tagCode']}")
    client.post("/api/v1/p/trichy-threads/KUR-001/fit", json={"src": "qr"})
    client.post("/api/v1/p/trichy-threads/KUR-001/tried", json={"src": "qr"})
    client.post("/api/v1/auth/logout")
    auth = {"Authorization": f"Bearer {sk}"}
    assert client.post("/api/v1/returns", json={"sku": "KUR-001", "size": "s", "reason": "too tight at chest"}, headers=auth).status_code == 201
    assert client.post("/api/v1/returns", json={"sku": "NOPE", "size": "M"}, headers=auth).status_code == 404
    client.post("/api/v1/auth/login", json={"email": "owner@example.com", "password": "Saree2026"})
    ins = client.get("/api/v1/brand/insights").get_json()
    assert ins["totals"]["view"] == 1 and ins["totals"]["qr_scan"] == 1 and ins["totals"]["fit_check"] == 1
    assert ins["totals"]["try_on"] == 1 and ins["returnsBySize"] == {"S": 1} and ins["recommendedSizes"] == {"M": 1}
    assert ins["viewSources"] == {"qr": 1} and "too tight at chest" in ins["returnReasons"]


def test_deleting_owner_account_removes_brand(client, app):
    brand_owner(client)
    add_product(client)
    client.delete("/api/v1/me", json={"password": "Saree2026"})
    with app.extensions["engine"].connect() as conn:
        assert conn.execute(text("SELECT COUNT(*) FROM brands")).scalar() == 0
        assert conn.execute(text("SELECT COUNT(*) FROM products")).scalar() == 0


# ---------------------------------------------------------------- engine

def test_fit_engine_alteration_and_styles():
    body = {"chest": 92, "waist": 80, "shoulder": 42, "sleeve": 59}
    loose_waist = {"chest": 102, "waist": 102, "shoulder": 42, "sleeve": 59}
    f = fitlib.fit_size(body, loose_waist, "shirt")
    assert f.verdict != "green" and "take in the waist" in fitlib.alteration(f)
    regular = fitlib.fit_size(body, {"chest": 98, "waist": 90}, "shirt", "regular")
    slim = fitlib.fit_size(body, {"chest": 98, "waist": 90}, "shirt", "slim")
    assert slim.misfit <= regular.misfit  # a slim cut expects less ease
    with pytest.raises(ValueError):
        fitlib.ranges("spacesuit")
