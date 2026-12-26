"""Phase 8 · Bulk Fitting: one link sizes a group; the organiser sees sizes, not measurements."""

import pytest

from conftest import signup
from fitverse_api import fit
from test_designs import login

CUSTOM_SHIRT = [  # a uniform supplier's chart, garment cm
    {"label": "s", "chest": 96, "waist": 90, "shoulder": 41, "sleeve": 58},
    {"label": "M", "chest": 102, "waist": 96, "shoulder": 43, "sleeve": 59},
    {"label": "L", "chest": 108, "waist": 102, "shoulder": 45, "sleeve": 60},
]


def organiser(client, **kw):
    signup(client, email="principal@example.com", name="Mrs Principal")
    body = {"name": "Class 10 shirts", "organisation": "St. Joseph's School", "category": "shirt", "refLabel": "Roll number", **kw}
    r = client.post("/api/v1/bulk", json=body)
    assert r.status_code == 201, r.get_json()
    return r.get_json()["group"]


def test_standard_chart_puts_a_standard_body_in_the_middle_of_every_range():
    for cat in fit.CATEGORIES:
        chart = fit.standard_chart(cat)
        assert [r["label"] for r in chart] == ["XS", "S", "M", "L", "XL", "XXL", "3XL"]
        for (label, *vals), row in zip(fit.STANDARD_BODY_SIZES, chart):
            body = dict(zip(("chest", "waist", "hip", "shoulder", "sleeve", "inseam"), vals))
            best, _ = fit.recommend(body, [(r["label"], r) for r in chart], cat)
            assert best.label == label and best.verdict == "green", (cat, label)


def test_create_with_each_chart_source(client):
    g = organiser(client)
    assert g["chartSource"] == "standard" and g["sizes"][0] == "XS"
    assert [f["key"] for f in g["required"]] == ["chest", "waist"]            # a shirt needs chest and waist
    g2 = client.post("/api/v1/bulk", json={"name": "Nurses' kurtas", "organisation": "City Hospital", "category": "kurta",
                                           "chartSource": "custom", "chart": [{"label": "S", "chest": 96, "waist": 90}]}).status_code
    assert g2 == 422                                                          # one size, and a kurta needs hips
    r = client.post("/api/v1/bulk", json={"name": "Staff shirts", "organisation": "Acme", "category": "shirt",
                                          "chartSource": "custom", "chart": CUSTOM_SHIRT})
    assert r.status_code == 201 and r.get_json()["group"]["sizes"] == ["S", "M", "L"]
    bad = [dict(CUSTOM_SHIRT[0]), {**CUSTOM_SHIRT[1], "chest": "wide"}]
    assert client.post("/api/v1/bulk", json={"name": "X", "organisation": "Y", "category": "shirt", "chartSource": "custom", "chart": bad}).status_code == 422
    dup = [CUSTOM_SHIRT[0], {**CUSTOM_SHIRT[1], "label": "S"}]
    assert client.post("/api/v1/bulk", json={"name": "XX", "organisation": "YY", "category": "shirt", "chartSource": "custom", "chart": dup}).status_code == 422
    # from a Brand Hub product
    client.post("/api/v1/brand", json={"name": "Uniform House", "city": "Trichy"})
    p = client.post("/api/v1/brand/products", json={"sku": "SH1", "name": "School shirt", "category": "shirt", "fitStyle": "regular",
                                                    "sizes": [{"label": "S", "chest": 96, "waist": 90}, {"label": "M", "chest": 102, "waist": 96}]})
    assert p.status_code == 201, p.get_json()
    r = client.post("/api/v1/bulk", json={"name": "From product", "organisation": "Acme", "category": "kurta",
                                          "chartSource": "product", "productId": p.get_json()["product"]["id"]})
    assert r.status_code == 201 and r.get_json()["group"]["category"] == "shirt"        # the product decides
    assert client.post("/api/v1/bulk", json={"name": "Bad", "organisation": "Acme", "category": "shirt",
                                             "chartSource": "product", "productId": 999999}).status_code == 404


def test_joining_by_typing_and_what_the_organiser_sees(client):
    g = organiser(client, chartSource="custom", chart=CUSTOM_SHIRT)
    code = g["code"]
    client.post("/api/v1/auth/logout")
    pub = client.get(f"/api/v1/fit/{code}").get_json()
    assert pub["group"]["organisation"] == "St. Joseph's School" and pub["signedIn"] is False and "chart" not in pub["group"]
    url = f"/api/v1/fit/{code}"
    assert client.post(url, json={"name": "Arun", "measurements": {"chest": 88}}).status_code == 422         # waist missing
    assert client.post(url, json={"name": "Arun", "ref": "10A-01", "measurements": {"chest": 880, "waist": 76}}).status_code == 422
    assert client.post(url, json={"name": "Arun", "measurements": {"chest": 88, "waist": 76}}).status_code == 422  # roll number
    r = client.post(url, json={"name": "Arun Kumar", "ref": "10A-01", "measurements": {"chest": 88, "waist": 76}})
    assert r.status_code == 201
    me = r.get_json()["me"]
    assert me["size"] == "S" and me["measurements"] == {"chest": 88.0, "waist": 76.0}       # 96 − 88 = 8 cm ease
    # the same roll number again replaces the entry (re-measured)
    r = client.post(url, json={"name": "Arun Kumar", "ref": "10A-01", "measurements": {"chest": 94, "waist": 82}, "shareMeasurements": True})
    assert r.get_json()["me"]["size"] == "M"
    client.post(url, json={"name": "Divya", "ref": "10A-02", "measurements": {"chest": 82, "waist": 70}})
    client.post(url, json={"name": "=HYPERLINK(\"x\")", "ref": "10A-03", "measurements": {"chest": 100, "waist": 92}})

    login(client, "principal@example.com")
    v = client.get(f"/api/v1/bulk/{g['id']}").get_json()
    assert v["group"]["members"] == 3
    assert v["sizeCounts"] == [{"size": "S", "count": 1}, {"size": "M", "count": 1}, {"size": "L", "count": 1}]
    by = {m["ref"]: m for m in v["members"]}
    assert by["10A-01"]["measurements"] == {"chest": 94.0, "waist": 82.0}      # shared
    assert "measurements" not in by["10A-02"]                                     # not shared
    csv = client.get(f"/api/v1/bulk/{g['id']}/csv")
    text = csv.get_data(as_text=True)
    assert csv.mimetype == "text/csv" and "Roll number" in text and "Arun Kumar,10A-01,M" in text
    assert "'=HYPERLINK" in text                                                  # formula injection defused
    divya = next(line for line in text.splitlines() if line.startswith("Divya"))
    assert divya.endswith(",,,,")                                                 # no measurements in the CSV either
    # close it: no more entries
    client.patch(f"/api/v1/bulk/{g['id']}", json={"closed": True})
    client.post("/api/v1/auth/logout")
    assert client.post(url, json={"name": "Late", "ref": "10A-09", "measurements": {"chest": 88, "waist": 76}}).status_code == 409


def test_joining_with_saved_measurements(client):
    g = organiser(client)
    signup(client, email="nurse@example.com", name="Priya Nurse")
    url = f"/api/v1/fit/{g['code']}"
    r = client.post(url, json={"useProfile": True, "ref": "N-7"})
    assert r.status_code == 409 and r.get_json()["error"]["code"] == "no_measurements"
    client.put("/api/v1/measurements", json={"values": {"height": 165, "chest": 92, "waist": 78}})
    r = client.post(url, json={"useProfile": True, "ref": "N-7"})
    assert r.status_code == 201
    me = r.get_json()["me"]
    assert me["size"] == "M" and me["source"] == "profile" and me["name"] == "Priya Nurse"
    assert client.get(url).get_json()["me"]["size"] == "M"
    # signed-in people update their own entry rather than adding another
    client.put("/api/v1/measurements", json={"values": {"chest": 99, "waist": 85}})
    assert client.post(url, json={"useProfile": True, "ref": "N-7"}).get_json()["me"]["size"] == "L"
    assert client.delete(f"{url}/me").status_code == 204
    assert client.get(url).get_json()["me"] is None
    client.post("/api/v1/auth/logout")
    assert client.post(url, json={"useProfile": True, "name": "X", "ref": "N-8"}).status_code == 401


def test_only_the_organiser_manages_a_fitting(client):
    g = organiser(client)
    signup(client, email="other@example.com", name="Other")
    for call in (client.get(f"/api/v1/bulk/{g['id']}"), client.get(f"/api/v1/bulk/{g['id']}/csv"),
                 client.patch(f"/api/v1/bulk/{g['id']}", json={"closed": True}), client.delete(f"/api/v1/bulk/{g['id']}")):
        assert call.status_code == 404
    assert client.get("/api/v1/bulk").get_json()["groups"] == []
    assert client.get("/api/v1/fit/not-a-code").status_code == 404
    login(client, "principal@example.com")
    assert client.delete(f"/api/v1/bulk/{g['id']}").status_code == 204
    assert client.get(f"/api/v1/fit/{g['code']}").status_code == 404


@pytest.mark.parametrize("chest,waist,size", [(78, 66, "XS"), (86, 72, "S"), (92, 78, "M"), (104, 90, "XL"), (116, 102, "3XL")])
def test_standard_chart_sizes(client, chest, waist, size):
    g = organiser(client)
    client.post("/api/v1/auth/logout")
    r = client.post(f"/api/v1/fit/{g['code']}", json={"name": "Someone", "ref": "R1", "measurements": {"chest": chest, "waist": waist}})
    assert r.get_json()["me"]["size"] == size


def test_one_account_can_enter_several_people_by_reference(client):
    g = organiser(client)                       # the organiser types in a class, signed in
    url = f"/api/v1/fit/{g['code']}"
    for name, ref, chest, waist in (("Arun", "10A-01", 88, 76), ("Divya", "10A-02", 82, 70), ("Sam", "10A-03", 100, 90)):
        assert client.post(url, json={"name": name, "ref": ref, "measurements": {"chest": chest, "waist": waist}}).status_code == 201
    # the same roll number again corrects that entry, not a new one
    client.post(url, json={"name": "Arun", "ref": "10A-01", "measurements": {"chest": 94, "waist": 82}})
    v = client.get(f"/api/v1/bulk/{g['id']}").get_json()
    assert v["group"]["members"] == 3 and {m["ref"]: m["size"] for m in v["members"]} == {"10A-01": "M", "10A-02": "XS", "10A-03": "L"}
    # someone else's account can't take over an entry made by an account
    signup(client, email="other@example.com", name="Other Parent")
    r = client.post(url, json={"name": "Not Arun", "ref": "10A-01", "measurements": {"chest": 80, "waist": 70}})
    assert r.status_code == 409 and r.get_json()["error"]["code"] == "ref_taken"
