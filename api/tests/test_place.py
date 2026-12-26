"""Phase 25 · Place mode: true-size products, model checks, brand approval, and saved rooms."""
import io
import json
import struct
from pathlib import Path

from test_stores import brand_owner

FIX = Path(__file__).resolve().parents[2] / "web" / "e2e" / "fixtures" / "place"
SOFA = {"sku": "SOFA-210", "name": "Kaveri 3-seater sofa", "kind": "sofa", "widthCm": 210, "depthCm": 90, "heightCm": 85, "priceInr": 38999}
MP = {"X-FitVerse": "1"}


def glb(name: str) -> bytes:
    return (FIX / name).read_bytes()


def make(client, body=SOFA):
    r = client.post("/api/v1/brand/place-products", json=body)
    assert r.status_code == 201, r.get_json()
    return r.get_json()["product"]


def up(client, pid, data: bytes, name="m.glb"):
    return client.post(f"/api/v1/brand/place-products/{pid}/model", data={"model": (io.BytesIO(data), name)},
                       content_type="multipart/form-data", headers=MP)


def shifted(data: bytes, dy: float) -> bytes:
    """The same GLB with its root node moved up by dy metres (a model floating off the floor)."""
    clen = struct.unpack_from("<I", data, 12)[0]
    g = json.loads(data[20:20 + clen])
    g["nodes"][g["scenes"][0]["nodes"][0]]["translation"] = [0, dy, 0]
    js = json.dumps(g).encode()
    js += b" " * ((4 - len(js) % 4) % 4)
    rest = data[20 + clen:]
    body = struct.pack("<II", len(js), 0x4E4F534A) + js + rest
    return b"glTF" + struct.pack("<II", 2, 12 + len(body)) + body


def test_real_size_is_required(client):
    brand_owner(client)
    r = client.post("/api/v1/brand/place-products", json={**SOFA, "depthCm": None})
    assert r.status_code == 422 and "depthCm" in r.get_json()["error"]["fields"]
    r = client.post("/api/v1/brand/place-products", json={k: v for k, v in SOFA.items() if k != "heightCm"})
    assert r.status_code == 422
    p = make(client)
    assert p["status"] == "draft" and p["mount"] == "floor" and p["model"] is None
    tv = make(client, {"sku": "TV-55", "name": "55-inch TV", "kind": "tv", "widthCm": 124, "depthCm": 6, "heightCm": 71, "screenInches": 55})
    assert tv["mount"] == "wall"


def test_true_size_model_is_measured_from_its_geometry(client):
    brand_owner(client)
    p = make(client)
    r = up(client, p["id"], glb("sofa-210.glb"))
    assert r.status_code == 200, r.get_json()
    c = r.get_json()["product"]["check"]
    assert c["sizeCm"] == {"w": 210.0, "h": 85.0, "d": 90.0}
    assert c["trueSize"] and not c["proportionsOff"] and c["worstPct"] == 0.0
    assert {"seat", "back", "arm_left", "leg_1"} <= set(c["nodes"])
    assert r.get_json()["product"]["status"] == "draft"


def test_wrong_units_lying_down_and_floating_models_are_refused(client):
    brand_owner(client)
    p = make(client)
    r = up(client, p["id"], glb("sofa-210-cm-corner.glb"))           # centimetres: 100× too big
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "wrong_size"
    fridge = make(client, {"sku": "FR-70", "name": "Fridge", "kind": "fridge", "widthCm": 70, "depthCm": 75, "heightCm": 180})
    r = up(client, fridge["id"], glb("fridge-70.glb"))                 # lying on its back (Z-up)
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "wrong_size"
    r = up(client, p["id"], shifted(glb("sofa-210.glb"), 0.2))         # 20 cm off the floor
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "not_on_floor"
    r = up(client, p["id"], b"not a model at all")
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "bad_model"


def test_different_proportions_need_the_brand_to_confirm(client):
    brand_owner(client)
    p = make(client, {**SOFA, "heightCm": 77})                         # model is 85 cm high: 10% off
    c = up(client, p["id"], glb("sofa-210.glb")).get_json()["product"]["check"]
    assert c["proportionsOff"] and not c["trueSize"] and c["worstPct"] == 10.4
    r = client.post(f"/api/v1/brand/place-products/{p['id']}/approve", json={})
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "check_proportions"
    r = client.post(f"/api/v1/brand/place-products/{p['id']}/approve", json={"confirmProportions": True})
    assert r.status_code == 200 and r.get_json()["product"]["status"] == "live"


def test_shoppers_never_see_a_draft(client, app):
    b = brand_owner(client)
    p = make(client)
    product = up(client, p["id"], glb("sofa-210.glb")).get_json()["product"]
    model_url = product["model"]
    assert client.get(model_url).status_code == 200                    # the brand can look at its draft
    shopper = app.test_client()
    assert shopper.get(f"/api/v1/place/{b['slug']}/SOFA-210").status_code == 404
    assert shopper.get(model_url).status_code == 404
    assert shopper.get(f"/api/v1/place/{b['slug']}").get_json()["products"] == []
    client.post(f"/api/v1/brand/place-products/{p['id']}/approve", json={})
    one = shopper.get(f"/api/v1/place/{b['slug']}/SOFA-210").get_json()["product"]
    assert one["widthCm"] == 210 and "check" not in one and "status" not in one
    r = shopper.get(model_url)
    assert r.status_code == 200 and r.data[:4] == b"glTF" and r.mimetype == "model/gltf-binary"
    # a new model goes back to draft until approved again
    up(client, p["id"], glb("sofa-210.glb"))
    assert shopper.get(f"/api/v1/place/{b['slug']}/SOFA-210").status_code == 404
    # changing the real size re-measures and hides it too
    client.post(f"/api/v1/brand/place-products/{p['id']}/approve", json={})
    r = client.put(f"/api/v1/brand/place-products/{p['id']}", json={**SOFA, "widthCm": 180})
    assert r.get_json()["product"]["status"] == "draft" and r.get_json()["product"]["check"]["proportionsOff"]


def test_brands_only_see_their_own(client, app):
    brand_owner(client)
    p = make(client)
    other = app.test_client()
    brand_owner(other, email="other@example.com", name="Madurai Homes")
    assert other.get("/api/v1/brand/place-products").get_json()["products"] == []
    for call in (other.put(f"/api/v1/brand/place-products/{p['id']}", json=SOFA),
                 other.post(f"/api/v1/brand/place-products/{p['id']}/approve", json={}),
                 other.delete(f"/api/v1/brand/place-products/{p['id']}"),
                 up(other, p["id"], glb("sofa-210.glb"))):
        assert call.status_code == 404


def test_parts_must_name_real_parts_of_the_model(client):
    brand_owner(client)
    p = make(client)
    r = client.put(f"/api/v1/brand/place-products/{p['id']}/setup", json={"parts": [{"node": "back", "role": "recline", "hinge": "bottom"}]})
    assert r.status_code == 422                                        # no model yet: no parts to name
    assert up(client, p["id"], glb("sofa-210.glb")).status_code == 200
    r = client.put(f"/api/v1/brand/place-products/{p['id']}/setup", json={"parts": [{"node": "back", "role": "door"}]})
    assert r.status_code == 422 and "parts.0.hinge" in r.get_json()["error"]["fields"]
    r = client.put(f"/api/v1/brand/place-products/{p['id']}/setup", json={
        "parts": [{"node": "back", "role": "recline", "hinge": "bottom", "angle": 25}],
        "specs": [{"label": "Seats", "value": "3"}], "variants": [{"name": "Indigo", "color": "#2b3a67"}],
        "hotspots": [{"label": "Pocket springs", "text": "Seat with pocket springs", "pos": [0, 0.45, 0.4]}]})
    assert r.status_code == 200, r.get_json()
    got = r.get_json()["product"]
    assert got["parts"][0]["role"] == "recline" and got["specs"][0]["value"] == "3" and got["variants"][0]["color"] == "#2b3a67"
    r = client.put(f"/api/v1/brand/place-products/{p['id']}/setup", json={"variants": [{"name": "x", "color": "red"}]})
    assert r.status_code == 422


def test_rooms_save_share_and_only_the_saver_can_change_them(client, app):
    b = brand_owner(client)
    p = make(client)
    up(client, p["id"], glb("sofa-210.glb"))
    room = {"name": "Living room", "width": 400, "length": 450, "height": 280,
            "items": [{"product": p["id"], "x": -50, "z": 120, "rot": 90, "state": {"back": True}}]}
    r = client.post("/api/v1/place/rooms", json=room)
    assert r.status_code == 422                                        # draft products can't go in a shared room
    client.post(f"/api/v1/brand/place-products/{p['id']}/approve", json={})
    r = client.post("/api/v1/place/rooms", json=room)
    assert r.status_code == 201
    saved = r.get_json()
    assert saved["path"] == f"/room/{saved['shareId']}" and saved["editKey"]
    family = app.test_client()
    got = family.get(f"/api/v1/place/rooms/{saved['shareId']}").get_json()
    assert got["room"] == {"width": 400, "length": 450, "height": 280} and "editKey" not in got
    assert got["items"][0]["x"] == -50 and got["items"][0]["state"] == {"back": True}
    assert got["items"][0]["item"]["brand"]["slug"] == b["slug"]
    moved = {**room, "items": [{**room["items"][0], "x": 0}]}
    assert family.put(f"/api/v1/place/rooms/{saved['shareId']}", json=moved).status_code == 404
    assert family.put(f"/api/v1/place/rooms/{saved['shareId']}", json=moved, headers={"X-Room-Key": "guess"}).status_code == 404
    r = family.put(f"/api/v1/place/rooms/{saved['shareId']}", json=moved, headers={"X-Room-Key": saved["editKey"]})
    assert r.status_code == 200 and r.get_json()["items"][0]["x"] == 0
    # a product hidden later drops out of the room, and the room says so
    client.post(f"/api/v1/brand/place-products/{p['id']}/unpublish")
    got = family.get(f"/api/v1/place/rooms/{saved['shareId']}").get_json()
    assert got["items"] == [] and got["missing"] == 1
    assert family.post("/api/v1/place/rooms", json={**room, "width": 50}).status_code == 422


def test_a_plain_ar_copy_must_be_the_same_model(client, app):
    brand_owner(client)
    p = make(client)
    sofa = glb("sofa-210.glb")
    def both(model, ar):
        return client.post(f"/api/v1/brand/place-products/{p['id']}/model",
                           data={"model": (io.BytesIO(model), "m.glb"), "ar": (io.BytesIO(ar), "a.glb")},
                           content_type="multipart/form-data", headers=MP)
    r = both(sofa, glb("lamp-160.glb"))
    assert r.status_code == 422 and "ar" in r.get_json()["error"]["fields"]
    r = both(sofa, sofa)
    assert r.status_code == 200
    got = r.get_json()["product"]
    assert got["arModel"] != got["model"] and got["arModel"].endswith(".glb")
    assert client.get(got["arModel"]).status_code == 200
    assert app.test_client().get(got["arModel"]).status_code == 404     # draft: not for shoppers yet
