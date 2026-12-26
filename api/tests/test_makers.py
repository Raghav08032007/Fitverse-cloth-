"""Phase 8 · Maker Network (production requests) and Creator Shop (paid templates)."""

import pytest

from conftest import signup
from fitverse_api import design_spec as ds
from fitverse_api.db import SessionLocal
from fitverse_api.designs import DESIGN_MEDIA
from fitverse_api.models import Design
from test_designs import KURTA, create, login


def designer_with_published(client, email="asha@example.com", name="Indigo buta kurta"):
    signup(client, email=email, name="Asha Raman")
    d = create(client, name=name)
    assert client.post(f"/api/v1/designs/{d['id']}/publish").status_code == 200
    return d


def brand(client, email="owner@example.com", name="Trichy Threads"):
    signup(client, email=email, name="Owner Person")
    assert client.post("/api/v1/brand", json={"name": name, "city": "Tiruchirappalli"}).status_code == 201


# ------------------------------------------------------------------ grading

def test_graded_bodies_step_by_size():
    m, l, xs = ds.graded_body("M"), ds.graded_body("L"), ds.graded_body("XS")
    assert m == ds.STANDARD_M
    assert l["chest"] - m["chest"] == 5 and l["shoulder"] - m["shoulder"] == pytest.approx(1.2) and l["neck"] - m["neck"] == 1
    assert xs["chest"] == m["chest"] - 10 and xs["height"] == m["height"]
    # spec chest rises by exactly the grade step from size to size
    chests = [next(r["value"] for r in ds.spec(ds.validate(KURTA), ds.graded_body(s))["measurements"] if r["key"] == "chest")
              for s in ds.SIZE_LABELS]
    assert [round(b - a, 1) for a, b in zip(chests, chests[1:])] == [5.0] * 5


# ------------------------------------------------------------------ Maker Network

def test_production_request_flow(client):
    d = designer_with_published(client)
    brand(client)
    body = {"sizes": {"S": 40, "M": 60, "L": 50, "XL": 0}, "offerInr": 15000, "message": "For our Pongal collection"}
    r = client.post(f"/api/v1/trends/{d['id']}/production-requests", json=body)
    assert r.status_code == 201, r.get_json()
    req = r.get_json()["request"]
    assert req["quantity"] == 150 and req["sizes"] == {"S": 40, "M": 60, "L": 50} and "designerEmail" not in req
    assert client.post(f"/api/v1/trends/{d['id']}/production-requests", json=body).status_code == 409   # one open request
    assert client.get(f"/api/v1/production-requests/{req['id']}/spec").status_code == 403              # not accepted yet
    assert client.post(f"/api/v1/production-requests/{req['id']}/accept").status_code == 403           # brand can't accept

    login(client, "asha@example.com")
    mine = client.get("/api/v1/production-requests?role=designer").get_json()["requests"]
    assert [x["id"] for x in mine] == [req["id"]] and mine[0]["brand"]["name"] == "Trichy Threads"
    assert client.post(f"/api/v1/production-requests/{req['id']}/withdraw").status_code == 403
    r = client.post(f"/api/v1/production-requests/{req['id']}/accept", json={"reply": "Happy to!"})
    assert r.status_code == 200 and r.get_json()["request"]["status"] == "accepted"
    assert client.post(f"/api/v1/production-requests/{req['id']}/decline").status_code == 409

    login(client, "owner@example.com")
    sent = client.get("/api/v1/production-requests?role=brand").get_json()["requests"][0]
    assert sent["designerEmail"] == "asha@example.com" and sent["reply"] == "Happy to!"
    spec = client.get(f"/api/v1/production-requests/{req['id']}/spec").get_json()
    assert [s["label"] for s in spec["sizes"]] == ["S", "M", "L"] and spec["sizes"][1]["pieces"] == 60
    m = spec["sizes"][1]["spec"]["measurements"]
    assert next(r for r in m if r["key"] == "chest")["body"] == 90.0
    assert client.get(f"/api/v1/designs/{d['id']}/production").get_json()["brands"] == ["Trichy Threads"]


def test_production_request_rules(client):
    d = designer_with_published(client)
    private = create(client, name="Private one")
    # a designer can't ask for their own design, and needs a brand anyway
    assert client.post(f"/api/v1/trends/{d['id']}/production-requests", json={"sizes": {"M": 1}, "offerInr": 500}).status_code == 404
    brand(client)
    url = f"/api/v1/trends/{d['id']}/production-requests"
    assert client.post(f"/api/v1/trends/{private['id']}/production-requests", json={"sizes": {"M": 1}, "offerInr": 500}).status_code == 404
    assert client.post(url, json={"sizes": {"Huge": 3}, "offerInr": 500}).status_code == 422
    assert client.post(url, json={"sizes": {"M": 0}, "offerInr": 500}).status_code == 422
    assert client.post(url, json={"sizes": {"M": 10}, "offerInr": 5}).status_code == 422
    assert client.post(url, json={"sizes": {"M": -1}, "offerInr": 500}).status_code == 422
    r = client.post(url, json={"sizes": {"M": 10}, "offerInr": 500})
    rid = r.get_json()["request"]["id"]
    assert client.post(f"/api/v1/production-requests/{rid}/withdraw").get_json()["request"]["status"] == "withdrawn"
    signup(client, email="nosy@example.com", name="Nosy")
    assert client.post(f"/api/v1/production-requests/{rid}/accept").status_code == 404
    assert client.get("/api/v1/production-requests?role=brand").status_code == 404     # no brand


# ------------------------------------------------------------------ Creator Shop

def test_creator_shop_full_flow(client):
    d = designer_with_published(client)
    remix = client.post(f"/api/v1/trends/{d['id']}/remix").get_json()["design"]
    # only your own published originals can be listed
    assert client.put(f"/api/v1/designs/{remix['id']}/listing", json={"priceInr": 99}).status_code == 403
    unpub = create(client, name="Not yet published")
    assert client.put(f"/api/v1/designs/{unpub['id']}/listing", json={"priceInr": 99}).status_code == 409
    assert client.put(f"/api/v1/designs/{d['id']}/listing", json={"priceInr": 5}).status_code == 422
    r = client.put(f"/api/v1/designs/{d['id']}/listing", json={"priceInr": 149, "note": "Includes the spec sheet"})
    assert r.status_code == 200
    lid = r.get_json()["listing"]["id"]
    mine = {x["id"]: x for x in client.get("/api/v1/designs").get_json()["designs"]}
    assert mine[d["id"]]["forSale"]["priceInr"] == 149

    signup(client, email="buyer@example.com", name="Kavya Buyer")
    listing = client.get("/api/v1/shop").get_json()["listings"]
    assert [x["id"] for x in listing] == [lid] and listing[0]["designer"] == "Asha" and listing[0]["myRequest"] is None
    board = client.get("/api/v1/trends?sort=new").get_json()["designs"]
    assert next(x for x in board if x["id"] == d["id"])["forSale"]["priceInr"] == 149
    # listed: no free remix
    r = client.post(f"/api/v1/trends/{d['id']}/remix")
    assert r.status_code == 403 and r.get_json()["error"]["code"] == "for_sale"
    r = client.post(f"/api/v1/shop/{lid}/requests", json={"message": "For my sister's wedding"})
    assert r.status_code == 201
    qid = r.get_json()["request"]["id"]
    assert client.post(f"/api/v1/shop/{lid}/requests", json={}).status_code == 409
    assert client.post(f"/api/v1/shop/requests/{qid}/paid").status_code == 403               # buyer can't mark paid

    login(client, "asha@example.com")
    got = client.get("/api/v1/shop/requests?role=seller").get_json()["requests"]
    assert got[0]["buyer"] == "Kavya" and got[0]["message"] == "For my sister's wedding"
    assert client.post(f"/api/v1/shop/requests/{qid}/payment", json={}).status_code == 422    # say how to pay
    r = client.post(f"/api/v1/shop/requests/{qid}/payment", json={"note": "UPI: asha@okbank"})
    assert r.get_json()["request"]["status"] == "awaiting_payment"
    r = client.post(f"/api/v1/shop/requests/{qid}/paid")
    assert r.get_json()["request"]["status"] == "completed"

    login(client, "buyer@example.com")
    req = client.get("/api/v1/shop/requests?role=buyer").get_json()["requests"][0]
    assert req["sellerNote"] == "UPI: asha@okbank" and req["copyId"]
    copy = SessionLocal.get(Design, req["copyId"])
    assert copy.bought and copy.params == SessionLocal.get(Design, d["id"]).params and copy.remix_of == d["id"]
    assert (DESIGN_MEDIA / copy.thumb).exists()
    mine = {x["id"]: x for x in client.get("/api/v1/designs").get_json()["designs"]}
    assert mine[copy.id]["bought"] is True
    r = client.post(f"/api/v1/designs/{copy.id}/publish")
    assert r.status_code == 403 and r.get_json()["error"]["code"] == "bought"
    assert client.put(f"/api/v1/designs/{copy.id}/listing", json={"priceInr": 99}).status_code == 403
    # the buyer can still get the spec sheet for their own copy
    assert client.get(f"/api/v1/designs/{copy.id}/spec").status_code == 200
    # deleting the buyer's account removes the copy's picture
    f = DESIGN_MEDIA / copy.thumb
    assert client.delete("/api/v1/me", json={"password": "Saree2026"}).status_code == 204
    assert not f.exists()


def test_unlisting_and_declining(client):
    d = designer_with_published(client)
    lid = client.put(f"/api/v1/designs/{d['id']}/listing", json={"priceInr": 99}).get_json()["listing"]["id"]
    signup(client, email="buyer@example.com", name="Kavya")
    qid = client.post(f"/api/v1/shop/{lid}/requests", json={}).get_json()["request"]["id"]
    assert client.post(f"/api/v1/shop/requests/{qid}/cancel").get_json()["request"]["status"] == "cancelled"
    qid = client.post(f"/api/v1/shop/{lid}/requests", json={}).get_json()["request"]["id"]       # ask again after cancelling
    login(client, "asha@example.com")
    assert client.post(f"/api/v1/shop/requests/{qid}/decline", json={"note": "Sold out"}).get_json()["request"]["status"] == "declined"
    assert client.post(f"/api/v1/shop/requests/{qid}/paid").status_code == 409
    assert client.delete(f"/api/v1/designs/{d['id']}/listing").status_code == 204
    assert client.get("/api/v1/shop").get_json()["listings"] == []
    # unlisted: free remix again
    login(client, "buyer@example.com")
    assert client.post(f"/api/v1/trends/{d['id']}/remix").status_code == 201
    assert client.post(f"/api/v1/shop/{lid}/requests", json={}).status_code == 404
    # the owner can't buy their own
    login(client, "asha@example.com")
    client.put(f"/api/v1/designs/{d['id']}/listing", json={"priceInr": 99})
    assert client.post(f"/api/v1/shop/{lid}/requests", json={}).status_code == 422
