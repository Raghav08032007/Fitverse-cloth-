"""Phase 8 · Tailor Connect: shops, search, orders, privacy of measurements, ratings."""

from datetime import date, timedelta

import pytest

from conftest import signup
from fitverse_api import tailors as tl
from fitverse_api.db import SessionLocal
from fitverse_api.models import Pincode, TailorOrder
from test_designs import KURTA, create, login

TRICHY = (10.7905, 78.7047)          # Tiruchirappalli
SRIRANGAM = (10.8620, 78.6930)       # ~8 km north
THILLAI = (10.8231, 78.6837)         # Thillai Nagar, ~4 km
MADURAI = (9.9252, 78.1198)          # ~115 km in a straight line

BODY = {"height": 160, "chest": 88, "waist": 74, "hip": 98, "shoulder": 37, "sleeve": 56, "neck": 34}


def shop(client, email, name, at, services=None, **kw):
    signup(client, email=email, name=f"{name} Owner")
    data = {"name": name, "phone": "98430 12345", "address": "12, Big Bazaar Street, near the temple", "area": kw.pop("area", "Main Guard Gate"),
            "city": "Tiruchirappalli", "pincode": kw.pop("pincode", "620008"), "lat": at[0], "lng": at[1],
            "services": services or {"alteration": 80, "blouse": 450, "kurta": 650}, "languages": ["ta", "en"], **kw}
    r = client.post("/api/v1/tailor/me", json=data)
    assert r.status_code == 201, r.get_json()
    client.post("/api/v1/auth/logout")
    return r.get_json()["tailor"]


def customer(client, email="meena@example.com", name="Meena Kumari", body=BODY):
    signup(client, email=email, name=name)
    if body:
        assert client.put("/api/v1/measurements", json={"values": body}).status_code == 200


# ------------------------------------------------------------------ distance maths

def test_haversine_matches_known_distances():
    assert tl.haversine_km(*TRICHY, *TRICHY) == 0
    # independent check: spherical law of cosines, a different formula for the same distance
    import math
    p1, p2 = math.radians(TRICHY[0]), math.radians(MADURAI[0])
    law = math.acos(math.sin(p1) * math.sin(p2) + math.cos(p1) * math.cos(p2) * math.cos(math.radians(MADURAI[1] - TRICHY[1]))) * 6371.0088
    assert tl.haversine_km(*TRICHY, *MADURAI) == pytest.approx(law, abs=0.01)
    # one degree of latitude is ~111.2 km everywhere
    assert tl.haversine_km(10, 78, 11, 78) == pytest.approx(111.2, abs=0.2)


# ------------------------------------------------------------------ shop profile

def test_shop_is_checked_and_one_per_person(client):
    signup(client, email="raju@example.com", name="Raju")
    base = {"name": "Raju Tailors", "phone": "12345", "address": "12, Big Bazaar Street", "area": "Fort", "city": "Trichy",
            "pincode": "620008", "lat": 10.8, "lng": 78.7, "services": {"blouse": 400}, "languages": ["ta"]}
    assert client.post("/api/v1/tailor/me", json=base).status_code == 422                       # bad phone
    assert client.post("/api/v1/tailor/me", json={**base, "phone": "9843012345", "pincode": "62008"}).status_code == 422
    assert client.post("/api/v1/tailor/me", json={**base, "phone": "9843012345", "lat": 51.5, "lng": -0.1}).status_code == 422  # London
    assert client.post("/api/v1/tailor/me", json={**base, "phone": "9843012345", "services": {"tattoo": 10}}).status_code == 422
    assert client.post("/api/v1/tailor/me", json={**base, "phone": "9843012345", "services": {}}).status_code == 422
    r = client.post("/api/v1/tailor/me", json={**base, "phone": "+91 98430 12345"})
    assert r.status_code == 201 and r.get_json()["tailor"]["phone"] == "9843012345"
    assert r.get_json()["tailor"]["slug"] == "raju-tailors"
    assert client.post("/api/v1/tailor/me", json={**base, "phone": "9843012345"}).status_code == 409
    r = client.patch("/api/v1/tailor/me", json={"accepting": False, "services": {"blouse": 450, "alteration": 60}})
    assert r.status_code == 200 and r.get_json()["tailor"]["accepting"] is False
    assert {s["key"] for s in r.get_json()["tailor"]["services"]} == {"blouse", "alteration"}


def test_public_profile_hides_phone_and_exact_address(client):
    t = shop(client, "raju@example.com", "Raju Tailors", TRICHY)
    p = client.get(f"/api/v1/tailors/{t['slug']}").get_json()["tailor"]
    assert "phone" not in p and "address" not in p
    assert p["area"] == "Main Guard Gate" and p["lat"] == round(TRICHY[0], 3)
    assert client.get("/api/v1/tailors/nobody").status_code == 404


# ------------------------------------------------------------------ search

def test_search_by_location_is_nearest_first_within_radius(client):
    shop(client, "a@example.com", "Srirangam Stitch", SRIRANGAM)
    shop(client, "b@example.com", "Thillai Tailors", THILLAI, womenRun=True)
    shop(client, "c@example.com", "Madurai Modes", MADURAI)
    shop(client, "d@example.com", "Fort Fashions", TRICHY, services={"alteration": 50}, homeVisit=True)
    r = client.get(f"/api/v1/tailors?lat={TRICHY[0]}&lng={TRICHY[1]}&radius=10").get_json()
    names = [t["name"] for t in r["tailors"]]
    assert names == ["Fort Fashions", "Thillai Tailors", "Srirangam Stitch"]        # Madurai is ~115 km away
    d = [t["distanceKm"] for t in r["tailors"]]
    assert d == sorted(d) and d[0] == 0
    assert d[2] == pytest.approx(tl.haversine_km(*TRICHY, *SRIRANGAM), abs=0.1)
    # filters
    q = f"/api/v1/tailors?lat={TRICHY[0]}&lng={TRICHY[1]}&radius=10"
    assert [t["name"] for t in client.get(q + "&service=blouse").get_json()["tailors"]] == ["Thillai Tailors", "Srirangam Stitch"]
    assert [t["name"] for t in client.get(q + "&women=1").get_json()["tailors"]] == ["Thillai Tailors"]
    assert [t["name"] for t in client.get(q + "&home=1").get_json()["tailors"]] == ["Fort Fashions"]
    assert len(client.get(q.replace("radius=10", "radius=500")).get_json()["tailors"]) == 3   # capped at 50 km: Madurai is still out
    assert client.get(q.replace("radius=10", "radius=500")).get_json()["radiusKm"] == 50
    assert client.get("/api/v1/tailors?lat=51.5&lng=-0.1").status_code == 422
    assert client.get("/api/v1/tailors").status_code == 422
    assert client.get(q + "&service=tattoo").status_code == 422


def test_shop_position_is_stored_to_the_metre(client):
    # MySQL FLOAT came back with ~6 digits (78.70473 -> 78.7047, ~10 m), enough to move a tailor
    # across the edge of a search; positions are DOUBLE now.
    at = (10.7905123, 78.7047391)
    shop(client, "p@example.com", "Precise Tailors", at)
    SessionLocal.remove()
    from fitverse_api.models import Tailor
    t = SessionLocal.query(Tailor).one()
    assert (t.lat, t.lng) == at
    # a radius half a metre past the tailor finds them; half a metre short doesn't
    d = tl.haversine_km(10.80, 78.7047391, *at)
    assert [x["name"] for x in client.get(f"/api/v1/tailors?lat=10.80&lng=78.7047391&radius={d + 0.0005}").get_json()["tailors"]] == ["Precise Tailors"]
    assert client.get(f"/api/v1/tailors?lat=10.80&lng=78.7047391&radius={d - 0.0005}").get_json()["tailors"] == []


def test_tailors_not_taking_orders_come_last(client):
    shop(client, "a@example.com", "Busy Tailors", TRICHY, accepting=False)
    shop(client, "b@example.com", "Thillai Tailors", THILLAI)
    r = client.get(f"/api/v1/tailors?lat={TRICHY[0]}&lng={TRICHY[1]}").get_json()["tailors"]
    assert [t["name"] for t in r] == ["Thillai Tailors", "Busy Tailors"] and r[1]["accepting"] is False


def test_search_by_pincode(client):
    shop(client, "a@example.com", "Thillai Tailors", THILLAI, pincode="620018")
    shop(client, "b@example.com", "Fort Fashions", TRICHY, pincode="620002")
    # unknown pincode position: tailors who gave that pincode, no distances
    r = client.get("/api/v1/tailors?pincode=620018").get_json()
    assert r["where"]["source"] == "pincode_only" and [t["name"] for t in r["tailors"]] == ["Thillai Tailors"]
    assert "distanceKm" not in r["tailors"][0]
    assert client.get("/api/v1/pincodes/620018").status_code == 404
    # with the directory loaded, the pincode's position is used
    SessionLocal.add(Pincode(pincode="620018", areas=["Thillai Nagar"], district="Tiruchirappalli", state="Tamil Nadu",
                             lat=THILLAI[0], lng=THILLAI[1]))
    SessionLocal.commit()
    r = client.get("/api/v1/tailors?pincode=620018").get_json()
    assert r["where"]["source"] == "pincode" and r["where"]["area"] == "Thillai Nagar"
    assert [t["name"] for t in r["tailors"]] == ["Thillai Tailors", "Fort Fashions"]
    assert client.get("/api/v1/pincodes/620018").get_json()["district"] == "Tiruchirappalli"
    assert client.get("/api/v1/pincodes/12").status_code == 422


def test_pincode_import_groups_offices_and_skips_bad_positions():
    import import_pincodes as ip
    rows = [
        {"officename": "Thillai Nagar S.O", "pincode": "620018", "district": "TIRUCHIRAPPALLI", "statename": "TAMIL NADU", "latitude": "10.82", "longitude": "78.68"},
        {"officename": "Woraiyur B.O", "pincode": "620018", "district": "TIRUCHIRAPPALLI", "statename": "TAMIL NADU", "latitude": "78.70", "longitude": "10.84"},  # swapped
        {"officename": "Somewhere BO", "pincode": "620018", "district": "TIRUCHIRAPPALLI", "statename": "TAMIL NADU", "latitude": "NA", "longitude": "NA"},
        {"officename": "Zero BO", "pincode": "620018", "district": "TIRUCHIRAPPALLI", "statename": "TAMIL NADU", "latitude": "0", "longitude": "0"},
        {"officename": "Bad", "pincode": "62001", "district": "X", "statename": "Y", "latitude": "1", "longitude": "1"},
    ]
    agg = ip.aggregate(rows)
    assert list(agg) == ["620018"]
    p = agg["620018"]
    assert p["areas"] == ["Thillai Nagar", "Woraiyur", "Somewhere", "Zero"]
    assert p["district"] == "Tiruchirappalli" and p["state"] == "Tamil Nadu"
    assert p["pts"] == [(10.82, 78.68), (10.84, 78.70)]


# ------------------------------------------------------------------ orders and privacy

def book_stitching(client, t, design_id, share=True):
    return client.post("/api/v1/orders", json={"tailor": t["slug"], "service": "kurta", "designId": design_id,
                                               "notes": "Lining, please", "shareMeasurements": share})


def test_stitching_order_privacy_through_its_whole_life(client):
    t = shop(client, "raju@example.com", "Raju Tailors", TRICHY)
    customer(client)
    d = create(client, params=KURTA)
    # consent is required for stitching
    r = book_stitching(client, t, d["id"], share=False)
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "consent_needed"
    r = book_stitching(client, t, d["id"])
    assert r.status_code == 201, r.get_json()
    o = r.get_json()["order"]
    code = o["code"]
    assert o["status"] == "requested" and o["measurements"]["chest"] == 88
    assert "phone" not in o["tailor"]                                   # not until accepted
    assert o["design"]["name"] == d["name"]

    # the tailor sees a request without measurements
    login(client, "raju@example.com")
    v = client.get(f"/api/v1/orders/{code}").get_json()["order"]
    assert v["customer"] == "Meena" and "Kumari" not in str(v)
    assert v["measurements"] is None
    assert client.get(f"/api/v1/orders/{code}/spec").status_code == 403
    assert client.post(f"/api/v1/orders/{code}/status", json={"status": "accepted"}).status_code == 422   # price + date needed
    due = (date.today() + timedelta(days=6)).isoformat()
    r = client.post(f"/api/v1/orders/{code}/status", json={"status": "accepted", "quoteInr": 700, "dueDate": due, "note": "Bring the fabric"})
    assert r.status_code == 200
    v = r.get_json()["order"]
    assert v["measurements"]["chest"] == 88 and v["quoteInr"] == 700 and v["dueDate"] == due
    spec = client.get(f"/api/v1/orders/{code}/spec").get_json()
    assert spec["spec"]["measurements"] and spec["for"] == "Meena"
    chest = next(r for r in spec["spec"]["measurements"] if r["key"] == "chest")
    assert chest["value"] == 98.0                                       # 88 + kurta regular ease 10

    # the customer now sees the tailor's phone and address
    login(client, "meena@example.com")
    v = client.get(f"/api/v1/orders/{code}").get_json()["order"]
    assert v["tailor"]["phone"] == "9843012345" and "Big Bazaar" in v["tailor"]["address"]
    assert v["moves"] == ["cancelled"]

    # editing the design later doesn't change the order
    client.patch(f"/api/v1/designs/{d['id']}", json={"params": {**KURTA, "color": "#ff0000"}})
    assert client.get(f"/api/v1/orders/{code}").get_json()["order"]["design"]["params"]["color"] == KURTA["color"]

    # the tailor works through it; skipping steps backwards is refused
    login(client, "raju@example.com")
    for st in ("cutting", "trial", "ready"):
        assert client.post(f"/api/v1/orders/{code}/status", json={"status": st}).status_code == 200
    assert client.post(f"/api/v1/orders/{code}/status", json={"status": "requested"}).status_code == 409
    assert client.post(f"/api/v1/orders/{code}/status", json={"status": "delivered"}).status_code == 200
    # closed: measurements wiped, the tailor can't see the spec any more
    v = client.get(f"/api/v1/orders/{code}").get_json()["order"]
    assert v["measurements"] is None and v["measurementsWiped"] is True
    assert client.get(f"/api/v1/orders/{code}/spec").status_code == 403
    row = SessionLocal.query(TailorOrder).filter_by(code=code).one()
    SessionLocal.refresh(row)
    assert row.measurements is None and row.measurements_wiped_at is not None
    events = [e["status"] for e in client.get(f"/api/v1/orders/{code}").get_json()["order"]["events"]]
    assert events == ["requested", "accepted", "cutting", "trial", "ready", "delivered"]


def test_other_people_cannot_see_an_order(client):
    t = shop(client, "raju@example.com", "Raju Tailors", TRICHY)
    shop(client, "other@example.com", "Other Tailors", THILLAI)
    customer(client)
    code = client.post("/api/v1/orders", json={"tailor": t["slug"], "service": "alteration", "garment": "Blue jeans",
                                                "work": "Shorten by 3 cm"}).get_json()["order"]["code"]
    for email in ("other@example.com",):
        login(client, email)
        assert client.get(f"/api/v1/orders/{code}").status_code == 404
        assert client.post(f"/api/v1/orders/{code}/status", json={"status": "accepted"}).status_code == 404
        assert client.post(f"/api/v1/orders/{code}/messages", json={"body": "hi"}).status_code == 404
    signup(client, email="nosy@example.com", name="Nosy")
    assert client.get(f"/api/v1/orders/{code}").status_code == 404
    client.post("/api/v1/auth/logout")
    assert client.get(f"/api/v1/orders/{code}").status_code == 401


def test_alteration_without_sharing_measurements(client):
    t = shop(client, "raju@example.com", "Raju Tailors", TRICHY)
    customer(client)
    r = client.post("/api/v1/orders", json={"tailor": t["slug"], "service": "alteration", "garment": "Kurti from Trichy Threads"})
    assert r.status_code == 422                                          # say what needs doing
    r = client.post("/api/v1/orders", json={"tailor": t["slug"], "service": "alteration", "garment": "Kurti",
                                            "work": "A tailor can take in the waist by 2 cm."})
    o = r.get_json()["order"]
    assert r.status_code == 201 and o["kind"] == "alteration" and o["measurements"] is None
    assert o["measurementsShared"] is False


def test_booking_rules(client):
    t = shop(client, "raju@example.com", "Raju Tailors", TRICHY, services={"alteration": 80})
    busy = shop(client, "busy@example.com", "Busy Tailors", THILLAI, accepting=False)
    customer(client, body=None)
    d = create(client, params=KURTA)
    base = {"tailor": t["slug"], "service": "kurta", "designId": d["id"], "shareMeasurements": True}
    assert client.post("/api/v1/orders", json=base).status_code == 422                       # Raju doesn't stitch kurtas
    assert client.post("/api/v1/orders", json={**base, "tailor": busy["slug"]}).status_code == 409
    assert client.post("/api/v1/orders", json={**base, "tailor": "nobody"}).status_code == 404
    assert client.post("/api/v1/orders", json={"tailor": t["slug"], "service": "alteration", "work": "hem",
                                                "handover": "home_visit"}).status_code == 422   # no home visits
    login(client, "busy@example.com")
    client.patch("/api/v1/tailor/me", json={"accepting": True})
    login(client, "meena@example.com")
    r = client.post("/api/v1/orders", json={**base, "tailor": busy["slug"]})
    assert r.status_code == 409 and r.get_json()["error"]["code"] == "no_measurements"
    client.put("/api/v1/measurements", json={"values": BODY})
    blouse = create(client, name="Blouse", params={**KURTA, "template": "blouse", "level": -1})
    r = client.post("/api/v1/orders", json={**base, "tailor": busy["slug"], "designId": blouse["id"]})
    assert r.status_code == 422                                          # design is a blouse, service is kurta
    # you can't book yourself
    login(client, "raju@example.com")
    assert client.post("/api/v1/orders", json={"tailor": t["slug"], "service": "alteration", "work": "hem"}).status_code == 409


def test_someone_elses_private_design_cannot_be_ordered(client):
    t = shop(client, "raju@example.com", "Raju Tailors", TRICHY)
    signup(client, email="asha@example.com", name="Asha")
    private = create(client)
    customer(client)
    r = book_stitching(client, t, private["id"])
    assert r.status_code == 404


def test_customer_cancels_and_tailor_declines(client):
    t = shop(client, "raju@example.com", "Raju Tailors", TRICHY)
    customer(client)
    d = create(client)
    a = book_stitching(client, t, d["id"]).get_json()["order"]["code"]
    b = book_stitching(client, t, d["id"]).get_json()["order"]["code"]
    assert client.post(f"/api/v1/orders/{a}/status", json={"status": "cancelled"}).status_code == 200
    assert client.post(f"/api/v1/orders/{a}/status", json={"status": "accepted"}).status_code == 409   # customers can't accept
    login(client, "raju@example.com")
    assert client.post(f"/api/v1/orders/{a}/status", json={"status": "accepted", "quoteInr": 500,
                                                            "dueDate": date.today().isoformat()}).status_code == 409
    r = client.post(f"/api/v1/orders/{b}/status", json={"status": "declined", "note": "Too busy this week"})
    assert r.status_code == 200 and r.get_json()["order"]["measurements"] is None
    for code in (a, b):
        row = SessionLocal.query(TailorOrder).filter_by(code=code).one()
        SessionLocal.refresh(row)
        assert row.measurements is None
    # messages on a closed order are refused
    assert client.post(f"/api/v1/orders/{b}/messages", json={"body": "sorry"}).status_code == 409
    counts = client.get("/api/v1/tailor/orders").get_json()["counts"]
    assert counts == {"cancelled": 1, "declined": 1}
    assert client.get("/api/v1/tailor/orders?status=open").get_json()["orders"] == []


def test_ready_date_must_be_sensible(client):
    t = shop(client, "raju@example.com", "Raju Tailors", TRICHY)
    customer(client)
    code = client.post("/api/v1/orders", json={"tailor": t["slug"], "service": "alteration", "work": "hem"}).get_json()["order"]["code"]
    login(client, "raju@example.com")
    for due in ((date.today() - timedelta(days=1)).isoformat(), (date.today() + timedelta(days=200)).isoformat(), "next week"):
        assert client.post(f"/api/v1/orders/{code}/status", json={"status": "accepted", "quoteInr": 100, "dueDate": due}).status_code == 422


def test_messages_both_ways(client):
    t = shop(client, "raju@example.com", "Raju Tailors", TRICHY)
    customer(client)
    code = client.post("/api/v1/orders", json={"tailor": t["slug"], "service": "alteration", "work": "hem"}).get_json()["order"]["code"]
    assert client.post(f"/api/v1/orders/{code}/messages", json={"body": "  Can I drop it at 6 pm?  "}).status_code == 201
    assert client.post(f"/api/v1/orders/{code}/messages", json={"body": ""}).status_code == 422
    login(client, "raju@example.com")
    r = client.post(f"/api/v1/orders/{code}/messages", json={"body": "Yes, see you then."}).get_json()["order"]["messages"]
    assert [(m["body"], m["fromTailor"], m["mine"]) for m in r] == [("Can I drop it at 6 pm?", False, False), ("Yes, see you then.", True, True)]


def test_rating_once_after_delivery_and_shown_on_the_profile(client):
    t = shop(client, "raju@example.com", "Raju Tailors", TRICHY)
    customer(client)
    code = client.post("/api/v1/orders", json={"tailor": t["slug"], "service": "alteration", "work": "hem"}).get_json()["order"]["code"]
    assert client.post(f"/api/v1/orders/{code}/rating", json={"rating": 5}).status_code == 409     # not delivered
    login(client, "raju@example.com")
    client.post(f"/api/v1/orders/{code}/status", json={"status": "accepted", "quoteInr": 80, "dueDate": date.today().isoformat()})
    client.post(f"/api/v1/orders/{code}/status", json={"status": "ready"})
    client.post(f"/api/v1/orders/{code}/status", json={"status": "delivered"})
    assert client.post(f"/api/v1/orders/{code}/rating", json={"rating": 5}).status_code == 403     # tailors can't rate
    login(client, "meena@example.com")
    assert client.post(f"/api/v1/orders/{code}/rating", json={"rating": 6}).status_code == 422
    r = client.post(f"/api/v1/orders/{code}/rating", json={"rating": 4, "review": "Neat work, on time."})
    assert r.status_code == 200 and r.get_json()["order"]["canRate"] is False
    assert client.post(f"/api/v1/orders/{code}/rating", json={"rating": 1}).status_code == 409
    p = client.get(f"/api/v1/tailors/{t['slug']}").get_json()
    assert p["tailor"]["rating"] == 4.0 and p["tailor"]["ratings"] == 1
    assert p["reviews"][0] == {**p["reviews"][0], "rating": 4, "by": "Meena", "review": "Neat work, on time."}
    found = client.get(f"/api/v1/tailors?lat={TRICHY[0]}&lng={TRICHY[1]}").get_json()["tailors"][0]
    assert found["rating"] == 4.0


def test_my_orders_list(client):
    t = shop(client, "raju@example.com", "Raju Tailors", TRICHY)
    customer(client)
    for w in ("hem", "waist"):
        client.post("/api/v1/orders", json={"tailor": t["slug"], "service": "alteration", "work": w})
    orders = client.get("/api/v1/orders").get_json()["orders"]
    assert len(orders) == 2 and {o["work"] for o in orders} == {"hem", "waist"}
    assert all(o["tailor"]["name"] == "Raju Tailors" for o in orders)


def test_deleting_the_customer_account_deletes_their_orders(client):
    t = shop(client, "raju@example.com", "Raju Tailors", TRICHY)
    customer(client)
    client.post("/api/v1/orders", json={"tailor": t["slug"], "service": "alteration", "work": "hem"})
    assert client.delete("/api/v1/me", json={"password": "Saree2026"}).status_code == 204
    assert SessionLocal.query(TailorOrder).count() == 0
